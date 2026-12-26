import type http from "node:http";
import crypto from "node:crypto";
import { Server as SocketIOServer } from "socket.io";

export interface PresenceMember {
  socketId: string;
  userName: string;
  initials: string;
  color: string;
  cursor?: { x: number; y: number };
}

export interface CollabDocState {
  content: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export interface CanvasStroke {
  id: string;
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
  author: string;
}

export interface ChatMessage {
  id: string;
  author: string;
  initials: string;
  text: string;
  createdAt: string;
}

export interface RoomSnapshot {
  roomId: string;
  presence: PresenceMember[];
  doc: CollabDocState;
  strokes: CanvasStroke[];
  chat: ChatMessage[];
}

export type PubSubMessage =
  | { originInstanceId: string; type: "doc:sync"; roomId: string; doc: CollabDocState }
  | { originInstanceId: string; type: "canvas:stroke"; roomId: string; stroke: CanvasStroke }
  | { originInstanceId: string; type: "canvas:clear"; roomId: string }
  | { originInstanceId: string; type: "chat:message"; roomId: string; message: ChatMessage };

export interface RealtimePubSub {
  publish(message: PubSubMessage): void;
  subscribe(listener: (message: PubSubMessage) => void): () => void;
}

export function createInMemoryPubSub(): RealtimePubSub {
  const listeners = new Set<(message: PubSubMessage) => void>();
  return {
    publish(message) {
      for (const listener of listeners) {
        listener(message);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const PEER_COLORS = ["#4338ca", "#059669", "#d97706", "#dc2626", "#7c3aed", "#0284c7"];
const MAX_CHAT_HISTORY = 100;

interface InternalRoomState {
  presence: Map<string, PresenceMember>;
  doc: CollabDocState;
  strokes: CanvasStroke[];
  chat: ChatMessage[];
}

export interface RealtimeServerHandle {
  io: SocketIOServer;
  getRoomSnapshot(roomId: string): RoomSnapshot;
  close(): Promise<void>;
}

export function attachRealtimeServer(
  httpServer: http.Server,
  options: { pubSub?: RealtimePubSub; instanceId?: string } = {}
): RealtimeServerHandle {
  const instanceId = options.instanceId ?? crypto.randomUUID();
  const pubSub = options.pubSub ?? createInMemoryPubSub();
  const io = new SocketIOServer(httpServer, {
    cors: { origin: "*" },
  });

  const rooms = new Map<string, InternalRoomState>();
  const socketRooms = new Map<string, Set<string>>();

  function getOrCreateRoom(roomId: string): InternalRoomState {
    let room = rooms.get(roomId);
    if (!room) {
      room = {
        presence: new Map(),
        doc: {
          content: "",
          version: 0,
          updatedAt: new Date().toISOString(),
          updatedBy: "System",
        },
        strokes: [],
        chat: [],
      };
      rooms.set(roomId, room);
    }
    return room;
  }

  function getRoomSnapshot(roomId: string): RoomSnapshot {
    const room = getOrCreateRoom(roomId);
    return {
      roomId,
      presence: Array.from(room.presence.values()),
      doc: room.doc,
      strokes: room.strokes,
      chat: room.chat,
    };
  }

  function leaveRoom(socketId: string, roomId: string): void {
    const room = rooms.get(roomId);
    if (!room) return;
    if (room.presence.delete(socketId)) {
      io.to(roomId).emit("presence:update", {
        roomId,
        members: Array.from(room.presence.values()),
      });
    }
    socketRooms.get(socketId)?.delete(roomId);
  }

  const unsubscribe = pubSub.subscribe((msg) => {
    if (msg.originInstanceId === instanceId) return;
    const room = getOrCreateRoom(msg.roomId);

    if (msg.type === "doc:sync") {
      room.doc = msg.doc;
      io.to(msg.roomId).emit("doc:sync", { roomId: msg.roomId, doc: msg.doc });
    } else if (msg.type === "canvas:stroke") {
      room.strokes.push(msg.stroke);
      io.to(msg.roomId).emit("canvas:stroke", {
        roomId: msg.roomId,
        stroke: msg.stroke,
      });
    } else if (msg.type === "canvas:clear") {
      room.strokes = [];
      io.to(msg.roomId).emit("canvas:clear", { roomId: msg.roomId });
    } else if (msg.type === "chat:message") {
      room.chat.push(msg.message);
      if (room.chat.length > MAX_CHAT_HISTORY) {
        room.chat = room.chat.slice(-MAX_CHAT_HISTORY);
      }
      io.to(msg.roomId).emit("chat:message", {
        roomId: msg.roomId,
        message: msg.message,
      });
    }
  });

  io.on("connection", (socket) => {
    socketRooms.set(socket.id, new Set());

    socket.on(
      "room:join",
      (payload: { roomId?: string; userName?: string; initials?: string }) => {
        const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
        if (!roomId) return;

        const room = getOrCreateRoom(roomId);
        const userName =
          typeof payload?.userName === "string" && payload.userName.trim()
            ? payload.userName.trim()
            : "Teammate";
        const initials =
          typeof payload?.initials === "string" && payload.initials.trim()
            ? payload.initials.trim().slice(0, 3).toUpperCase()
            : userName.slice(0, 2).toUpperCase();
        const color = PEER_COLORS[room.presence.size % PEER_COLORS.length];

        room.presence.set(socket.id, {
          socketId: socket.id,
          userName,
          initials,
          color,
        });
        socketRooms.get(socket.id)?.add(roomId);
        void socket.join(roomId);

        socket.emit("room:state", getRoomSnapshot(roomId));
        io.to(roomId).emit("presence:update", {
          roomId,
          members: Array.from(room.presence.values()),
        });
      }
    );

    socket.on("room:leave", (payload: { roomId?: string }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId) return;
      void socket.leave(roomId);
      leaveRoom(socket.id, roomId);
    });

    socket.on("cursor:move", (payload: { roomId?: string; x?: number; y?: number }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId || typeof payload.x !== "number" || typeof payload.y !== "number") return;
      const room = rooms.get(roomId);
      const member = room?.presence.get(socket.id);
      if (!member) return;

      member.cursor = { x: payload.x, y: payload.y };
      socket.to(roomId).emit("cursor:update", {
        roomId,
        socketId: socket.id,
        userName: member.userName,
        color: member.color,
        x: payload.x,
        y: payload.y,
      });
    });

    socket.on(
      "doc:update",
      (payload: { roomId?: string; content?: string; userName?: string }) => {
        const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
        if (!roomId || typeof payload?.content !== "string") return;

        const room = getOrCreateRoom(roomId);
        const doc: CollabDocState = {
          content: payload.content,
          version: room.doc.version + 1,
          updatedAt: new Date().toISOString(),
          updatedBy:
            typeof payload.userName === "string" && payload.userName.trim()
              ? payload.userName.trim()
              : "Teammate",
        };
        room.doc = doc;

        socket.to(roomId).emit("doc:sync", { roomId, doc });
        pubSub.publish({ originInstanceId: instanceId, type: "doc:sync", roomId, doc });
      }
    );

    socket.on("canvas:stroke", (payload: { roomId?: string; stroke?: CanvasStroke }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId || !payload?.stroke || !Array.isArray(payload.stroke.points)) return;

      const room = getOrCreateRoom(roomId);
      room.strokes.push(payload.stroke);

      socket.to(roomId).emit("canvas:stroke", { roomId, stroke: payload.stroke });
      pubSub.publish({
        originInstanceId: instanceId,
        type: "canvas:stroke",
        roomId,
        stroke: payload.stroke,
      });
    });

    socket.on("canvas:clear", (payload: { roomId?: string }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId) return;

      const room = getOrCreateRoom(roomId);
      room.strokes = [];

      io.to(roomId).emit("canvas:clear", { roomId });
      pubSub.publish({ originInstanceId: instanceId, type: "canvas:clear", roomId });
    });

    socket.on(
      "chat:send",
      (payload: { roomId?: string; text?: string; author?: string; initials?: string }) => {
        const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
        const text = typeof payload?.text === "string" ? payload.text.trim() : "";
        if (!roomId || !text) return;

        const author =
          typeof payload.author === "string" && payload.author.trim()
            ? payload.author.trim()
            : "Teammate";
        const initials =
          typeof payload.initials === "string" && payload.initials.trim()
            ? payload.initials.trim().slice(0, 3).toUpperCase()
            : author.slice(0, 2).toUpperCase();

        const message: ChatMessage = {
          id: crypto.randomUUID(),
          author,
          initials,
          text,
          createdAt: new Date().toISOString(),
        };

        const room = getOrCreateRoom(roomId);
        room.chat.push(message);
        if (room.chat.length > MAX_CHAT_HISTORY) {
          room.chat = room.chat.slice(-MAX_CHAT_HISTORY);
        }

        io.to(roomId).emit("chat:message", { roomId, message });
        pubSub.publish({
          originInstanceId: instanceId,
          type: "chat:message",
          roomId,
          message,
        });
      }
    );

    socket.on("disconnect", () => {
      const joined = socketRooms.get(socket.id);
      if (joined) {
        for (const roomId of Array.from(joined)) {
          leaveRoom(socket.id, roomId);
        }
      }
      socketRooms.delete(socket.id);
    });
  });

  return {
    io,
    getRoomSnapshot,
    async close() {
      unsubscribe();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
}
