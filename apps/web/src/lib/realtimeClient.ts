import { io, type Socket } from "socket.io-client";
import type { CanvasBoardState } from "./canvasBoard.js";
import type {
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
  onCanvasSync?: (canvas: CanvasBoardState) => void;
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
      "canvas:sync",
      (payload: { roomId: string; canvas: CanvasBoardState }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onCanvasSync?.(payload.canvas);
        }
      }
    );

    this.socket.on(
      "chat:message",
      (payload: { roomId: string; message: ChatMessage }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onChatMessage?.(payload.message);
        }
      }
    );
  }

  setIdentity(identity: { userName: string; initials: string }): void {
    this.userName = identity.userName;
    this.initials = identity.initials;
    this.socket.disconnect();
    this.socket.connect();
  }

  disconnect(): void {
    this.activeRoomId = null;
    this.socket.disconnect();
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

  sendCanvasUpdate(canvas: CanvasBoardState): void {
    if (!this.activeRoomId) return;
    this.socket.emit("canvas:update", {
      roomId: this.activeRoomId,
      canvas,
    });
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
