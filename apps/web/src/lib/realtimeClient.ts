import { io, type Socket } from "socket.io-client";
import type {
  CanvasStroke,
  ChatMessage,
  CollabDocState,
  PresenceMember,
  RoomSnapshot,
} from "./collabState.js";

export interface RealtimeHandlers {
  onConnectChange?: (connected: boolean) => void;
  onRoomState?: (snapshot: RoomSnapshot) => void;
  onPresenceUpdate?: (members: PresenceMember[]) => void;
  onCursorUpdate?: (cursor: {
    socketId: string;
    userName: string;
    color: string;
    x: number;
    y: number;
  }) => void;
  onDocSync?: (doc: CollabDocState) => void;
  onCanvasStroke?: (stroke: CanvasStroke) => void;
  onCanvasClear?: () => void;
  onChatMessage?: (message: ChatMessage) => void;
}

export class RealtimeClient {
  private socket: Socket;
  private activeRoomId: string | null = null;
  private userName: string;
  private initials: string;

  constructor(
    handlers: RealtimeHandlers,
    identity: { userName: string; initials: string }
  ) {
    this.userName = identity.userName;
    this.initials = identity.initials;
    this.socket = io({
      transports: ["websocket", "polling"],
    });

    this.socket.on("connect", () => {
      handlers.onConnectChange?.(true);
      if (this.activeRoomId) {
        this.socket.emit("room:join", {
          roomId: this.activeRoomId,
          userName: this.userName,
          initials: this.initials,
        });
      }
    });

    this.socket.on("disconnect", () => {
      handlers.onConnectChange?.(false);
    });

    this.socket.on("room:state", (snapshot: RoomSnapshot) => {
      if (snapshot.roomId === this.activeRoomId) {
        handlers.onRoomState?.(snapshot);
      }
    });

    this.socket.on(
      "presence:update",
      (payload: { roomId: string; members: PresenceMember[] }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onPresenceUpdate?.(payload.members);
        }
      }
    );

    this.socket.on(
      "cursor:update",
      (payload: {
        roomId: string;
        socketId: string;
        userName: string;
        color: string;
        x: number;
        y: number;
      }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onCursorUpdate?.(payload);
        }
      }
    );

    this.socket.on("doc:sync", (payload: { roomId: string; doc: CollabDocState }) => {
      if (payload.roomId === this.activeRoomId) {
        handlers.onDocSync?.(payload.doc);
      }
    });

    this.socket.on(
      "canvas:stroke",
      (payload: { roomId: string; stroke: CanvasStroke }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onCanvasStroke?.(payload.stroke);
        }
      }
    );

    this.socket.on("canvas:clear", (payload: { roomId: string }) => {
      if (payload.roomId === this.activeRoomId) {
        handlers.onCanvasClear?.();
      }
    });

    this.socket.on(
      "chat:message",
      (payload: { roomId: string; message: ChatMessage }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onChatMessage?.(payload.message);
        }
      }
    );
  }

  joinRoom(roomId: string | null): void {
    if (this.activeRoomId && this.activeRoomId !== roomId) {
      this.socket.emit("room:leave", { roomId: this.activeRoomId });
    }
    this.activeRoomId = roomId;
    if (roomId && this.socket.connected) {
      this.socket.emit("room:join", {
        roomId,
        userName: this.userName,
        initials: this.initials,
      });
    }
  }

  sendDocUpdate(content: string): void {
    if (!this.activeRoomId) return;
    this.socket.emit("doc:update", {
      roomId: this.activeRoomId,
      content,
      userName: this.userName,
    });
  }

  sendStroke(stroke: CanvasStroke): void {
    if (!this.activeRoomId) return;
    this.socket.emit("canvas:stroke", {
      roomId: this.activeRoomId,
      stroke,
    });
  }

  clearCanvas(): void {
    if (!this.activeRoomId) return;
    this.socket.emit("canvas:clear", { roomId: this.activeRoomId });
  }

  sendCursor(x: number, y: number): void {
    if (!this.activeRoomId) return;
    this.socket.emit("cursor:move", {
      roomId: this.activeRoomId,
      x,
      y,
    });
  }

  sendChat(text: string): void {
    if (!this.activeRoomId) return;
    this.socket.emit("chat:send", {
      roomId: this.activeRoomId,
      text,
      author: this.userName,
      initials: this.initials,
    });
  }
}
