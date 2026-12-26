import type http from "node:http";
import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { Server as SocketIOServer } from "socket.io";
import {
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type AuthUser,
} from "./auth.js";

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

export type CanvasNodeBadge = "LEADER" | "SYNCED" | "WARN" | "INFO";

export interface CanvasNode {
  id: string;
  title: string;
  badge: CanvasNodeBadge;
  line1: string;
  line2: string;
  x: number;
  y: number;
}

export interface CanvasEdge {
  id: string;
  fromId: string;
  toId: string;
  label: string;
}

export interface CanvasSticky {
  id: string;
  text: string;
  isAi?: boolean;
  x: number;
  y: number;
}

export interface CanvasBoardState {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  stickies: CanvasSticky[];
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
  canvas: CanvasBoardState;
  chat: ChatMessage[];
}

export interface CollabPersistence {
  loadRoom(roomId: string): Promise<{
    doc: CollabDocState;
    canvas: CanvasBoardState;
    chat: ChatMessage[];
  } | null>;
  saveDoc(roomId: string, doc: CollabDocState): Promise<void>;
  saveCanvas(roomId: string, canvas: CanvasBoardState): Promise<void>;
  saveChatMessage(roomId: string, message: ChatMessage): Promise<void>;
}

export type PubSubMessage =
  | { originInstanceId: string; type: "doc:sync"; roomId: string; doc: CollabDocState }
  | { originInstanceId: string; type: "canvas:sync"; roomId: string; canvas: CanvasBoardState }
  | { originInstanceId: string; type: "chat:message"; roomId: string; message: ChatMessage };

export interface RealtimePubSub {
  publish(message: PubSubMessage): void;
  subscribe(listener: (message: PubSubMessage) => void): () => void;
}

export function createEmptyCanvasBoard(): CanvasBoardState {
  return { nodes: [], edges: [], stickies: [] };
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

function parseCanvasJson(raw: string): CanvasBoardState {
  try {
    const parsed = JSON.parse(raw) as Partial<CanvasBoardState>;
    return {
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      edges: Array.isArray(parsed.edges) ? parsed.edges : [],
      stickies: Array.isArray(parsed.stickies) ? parsed.stickies : [],
    };
  } catch {
    return createEmptyCanvasBoard();
  }
}

export function createPrismaCollabPersistence(prisma: PrismaClient): CollabPersistence {
  return {
    async loadRoom(roomId) {
      try {
        const [collab, chatRows] = await Promise.all([
          prisma.assignmentCollab.findUnique({ where: { assignmentId: roomId } }),
          prisma.chatMessage.findMany({
            where: { assignmentId: roomId },
            orderBy: { createdAt: "asc" },
            take: 100,
          }),
        ]);
        if (!collab && chatRows.length === 0) return null;
        return {
          doc: {
            content: collab?.docContent ?? "",
            version: collab?.docVersion ?? 0,
            updatedAt: (collab?.updatedAt ?? new Date()).toISOString(),
            updatedBy: collab?.docUpdatedBy ?? "System",
          },
          canvas: collab ? parseCanvasJson(collab.canvasJson) : createEmptyCanvasBoard(),
          chat: chatRows.map((m) => ({
            id: m.id,
            author: m.author,
            initials: m.initials,
            text: m.text,
            createdAt: m.createdAt.toISOString(),
          })),
        };
      } catch {
        return null;
      }
    },

    async saveDoc(roomId, doc) {
      try {
        const exists = await prisma.assignment.findUnique({
          where: { id: roomId },
          select: { id: true },
        });
        if (!exists) return;
        await prisma.assignmentCollab.upsert({
          where: { assignmentId: roomId },
          create: {
            assignmentId: roomId,
            docContent: doc.content,
            docVersion: doc.version,
            docUpdatedBy: doc.updatedBy,
          },
          update: {
            docContent: doc.content,
            docVersion: doc.version,
            docUpdatedBy: doc.updatedBy,
          },
        });
      } catch {
        // Ignore persistence errors for ephemeral rooms
      }
    },

    async saveCanvas(roomId, canvas) {
      try {
        const exists = await prisma.assignment.findUnique({
          where: { id: roomId },
          select: { id: true },
        });
        if (!exists) return;
        const canvasJson = JSON.stringify(canvas);
        await prisma.assignmentCollab.upsert({
          where: { assignmentId: roomId },
          create: {
            assignmentId: roomId,
            canvasJson,
          },
          update: {
            canvasJson,
          },
        });
      } catch {
        // Ignore persistence errors for ephemeral rooms
      }
    },

    async saveChatMessage(roomId, message) {
      try {
        const exists = await prisma.assignment.findUnique({
          where: { id: roomId },
          select: { id: true },
        });
        if (!exists) return;
        await prisma.chatMessage.create({
          data: {
            id: message.id,
            assignmentId: roomId,
            author: message.author,
            initials: message.initials,
            text: message.text,
            createdAt: new Date(message.createdAt),
          },
        });
      } catch {
        // Ignore persistence errors for ephemeral rooms
      }
    },
  };
}

const PEER_COLORS = ["#4338ca", "#059669", "#d97706", "#dc2626", "#7c3aed", "#0284c7"];
const MAX_CHAT_HISTORY = 100;

interface InternalRoomState {
  presence: Map<string, PresenceMember>;
  doc: CollabDocState;
  canvas: CanvasBoardState;
  chat: ChatMessage[];
  loadedFromDb: boolean;
}

export interface RealtimeServerHandle {
  io: SocketIOServer;
  getRoomSnapshot(roomId: string): RoomSnapshot;
  close(): Promise<void>;
}

export function attachRealtimeServer(
  httpServer: http.Server,
  options: {
    pubSub?: RealtimePubSub;
    instanceId?: string;
    persistence?: CollabPersistence;
  } = {}
): RealtimeServerHandle {
  const instanceId = options.instanceId ?? crypto.randomUUID();
  const pubSub = options.pubSub ?? createInMemoryPubSub();
  const persistence = options.persistence;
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
        canvas: createEmptyCanvasBoard(),
        chat: [],
        loadedFromDb: false,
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
      canvas: room.canvas,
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
    } else if (msg.type === "canvas:sync") {
      room.canvas = msg.canvas;
      io.to(msg.roomId).emit("canvas:sync", {
        roomId: msg.roomId,
        canvas: msg.canvas,
      });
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
    const cookies = parseCookies(socket.handshake.headers.cookie);
    const authUser: AuthUser | null = cookies[SESSION_COOKIE_NAME]
      ? verifySessionToken(cookies[SESSION_COOKIE_NAME])
      : null;

    socket.on(
      "room:join",
      async (payload: { roomId?: string; userName?: string; initials?: string }) => {
        const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
        if (!roomId) return;

        const room = getOrCreateRoom(roomId);
        if (!room.loadedFromDb && persistence) {
          room.loadedFromDb = true;
          const persisted = await persistence.loadRoom(roomId);
          if (persisted) {
            if (room.doc.version === 0 && persisted.doc.version > 0) {
              room.doc = persisted.doc;
            }
            if (
              room.canvas.nodes.length === 0 &&
              room.canvas.stickies.length === 0 &&
              (persisted.canvas.nodes.length > 0 || persisted.canvas.stickies.length > 0)
            ) {
              room.canvas = persisted.canvas;
            }
            if (room.chat.length === 0 && persisted.chat.length > 0) {
              room.chat = persisted.chat;
            }
          }
        }

        const userName =
          authUser?.name ??
          (typeof payload?.userName === "string" && payload.userName.trim()
            ? payload.userName.trim()
            : "Teammate");
        const initials =
          authUser?.avatarInitials ??
          (typeof payload?.initials === "string" && payload.initials.trim()
            ? payload.initials.trim().slice(0, 3).toUpperCase()
            : userName.slice(0, 2).toUpperCase());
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
            authUser?.name ??
            (typeof payload.userName === "string" && payload.userName.trim()
              ? payload.userName.trim()
              : "Teammate"),
        };
        room.doc = doc;
        void persistence?.saveDoc(roomId, doc);

        socket.to(roomId).emit("doc:sync", { roomId, doc });
        pubSub.publish({ originInstanceId: instanceId, type: "doc:sync", roomId, doc });
      }
    );

    socket.on("canvas:update", (payload: { roomId?: string; canvas?: CanvasBoardState }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId || !payload?.canvas || !Array.isArray(payload.canvas.nodes)) return;

      const room = getOrCreateRoom(roomId);
      const canvas: CanvasBoardState = {
        nodes: payload.canvas.nodes,
        edges: Array.isArray(payload.canvas.edges) ? payload.canvas.edges : [],
        stickies: Array.isArray(payload.canvas.stickies) ? payload.canvas.stickies : [],
      };
      room.canvas = canvas;
      void persistence?.saveCanvas(roomId, canvas);

      socket.to(roomId).emit("canvas:sync", { roomId, canvas });
      pubSub.publish({
        originInstanceId: instanceId,
        type: "canvas:sync",
        roomId,
        canvas,
      });
    });

    socket.on(
      "chat:send",
      (payload: { roomId?: string; text?: string; author?: string; initials?: string }) => {
        const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
        const text = typeof payload?.text === "string" ? payload.text.trim() : "";
        if (!roomId || !text) return;

        const author =
          authUser?.name ??
          (typeof payload.author === "string" && payload.author.trim()
            ? payload.author.trim()
            : "Teammate");
        const initials =
          authUser?.avatarInitials ??
          (typeof payload.initials === "string" && payload.initials.trim()
            ? payload.initials.trim().slice(0, 3).toUpperCase()
            : author.slice(0, 2).toUpperCase());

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
        void persistence?.saveChatMessage(roomId, message);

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
