import type http from "node:http";
import crypto from "node:crypto";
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
}

export interface RoomSnapshot {
  roomId: string;
  presence: PresenceMember[];
}

export interface PubSubMessage {
  originInstanceId: string;
  type: "tasks:updated";
  roomId: string;
  updatedBy: string;
}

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

const PEER_COLORS = ["#4f46e5", "#047857", "#b45309", "#0369a1", "#7c3aed"];

export interface RealtimeServerHandle {
  io: SocketIOServer;
  close(): Promise<void>;
}

export function attachRealtimeServer(
  httpServer: http.Server,
  options: {
    pubSub?: RealtimePubSub;
    instanceId?: string;
  } = {}
): RealtimeServerHandle {
  const instanceId = options.instanceId ?? crypto.randomUUID();
  const pubSub = options.pubSub ?? createInMemoryPubSub();
  const io = new SocketIOServer(httpServer, {
    cors: { origin: "*" },
  });

  const rooms = new Map<string, Map<string, PresenceMember>>();
  const socketRooms = new Map<string, Set<string>>();

  function getOrCreatePresence(roomId: string): Map<string, PresenceMember> {
    let presence = rooms.get(roomId);
    if (!presence) {
      presence = new Map();
      rooms.set(roomId, presence);
    }
    return presence;
  }

  function leaveRoom(socketId: string, roomId: string): void {
    const presence = rooms.get(roomId);
    if (!presence) return;
    if (presence.delete(socketId)) {
      io.to(roomId).emit("presence:update", {
        roomId,
        members: Array.from(presence.values()),
      });
    }
    socketRooms.get(socketId)?.delete(roomId);
  }

  const unsubscribe = pubSub.subscribe((msg) => {
    if (msg.originInstanceId === instanceId) return;
    if (msg.type === "tasks:updated") {
      io.to(msg.roomId).emit("tasks:updated", {
        roomId: msg.roomId,
        updatedBy: msg.updatedBy,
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
      (payload: { roomId?: string; userName?: string; initials?: string }) => {
        const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
        if (!roomId) return;

        const presence = getOrCreatePresence(roomId);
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
        const color = PEER_COLORS[presence.size % PEER_COLORS.length];

        presence.set(socket.id, {
          socketId: socket.id,
          userName,
          initials,
          color,
        });
        socketRooms.get(socket.id)?.add(roomId);
        void socket.join(roomId);

        const snapshot: RoomSnapshot = {
          roomId,
          presence: Array.from(presence.values()),
        };
        socket.emit("room:state", snapshot);
        io.to(roomId).emit("presence:update", {
          roomId,
          members: snapshot.presence,
        });
      }
    );

    socket.on("room:leave", (payload: { roomId?: string }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId) return;
      void socket.leave(roomId);
      leaveRoom(socket.id, roomId);
    });

    socket.on("tasks:notify", (payload: { roomId?: string; userName?: string }) => {
      const roomId = typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      if (!roomId) return;

      const updatedBy =
        authUser?.name ??
        (typeof payload.userName === "string" && payload.userName.trim()
          ? payload.userName.trim()
          : "Teammate");

      socket.to(roomId).emit("tasks:updated", { roomId, updatedBy });
      pubSub.publish({
        originInstanceId: instanceId,
        type: "tasks:updated",
        roomId,
        updatedBy,
      });
    });

    socket.on("disconnect", () => {
      const joined = socketRooms.get(socket.id);
      if (joined) {
        for (const roomId of joined) {
          leaveRoom(socket.id, roomId);
        }
        socketRooms.delete(socket.id);
      }
    });
  });

  return {
    io,
    async close() {
      unsubscribe();
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
