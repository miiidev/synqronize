import { io, type Socket } from "socket.io-client";
import type { PresenceMember, RoomSnapshot } from "./collabState.js";

export interface RealtimeHandlers {
  onConnectChange?: (connected: boolean) => void;
  onRoomState?: (snapshot: RoomSnapshot) => void;
  onPresenceUpdate?: (members: PresenceMember[]) => void;
  onTasksUpdated?: (payload: { roomId: string; updatedBy: string }) => void;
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
      "tasks:updated",
      (payload: { roomId: string; updatedBy: string }) => {
        if (payload.roomId === this.activeRoomId) {
          handlers.onTasksUpdated?.(payload);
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

  notifyTasksUpdated(): void {
    if (!this.activeRoomId) return;
    this.socket.emit("tasks:notify", {
      roomId: this.activeRoomId,
      userName: this.userName,
    });
  }
}
