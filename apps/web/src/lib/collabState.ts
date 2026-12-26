import type { CanvasBoardState } from "./canvasBoard.js";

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

export function applyDocSync(
  local: CollabDocState,
  incoming: CollabDocState
): CollabDocState {
  if (incoming.version < local.version) return local;
  return incoming;
}

export function appendChatMessage(
  messages: ChatMessage[],
  message: ChatMessage
): ChatMessage[] {
  if (messages.some((m) => m.id === message.id)) return messages;
  const next = [...messages, message];
  return next.length > 100 ? next.slice(-100) : next;
}

export function formatPresenceLabel(memberCount: number, connected: boolean): string {
  if (!connected) return "Offline";
  return `${Math.max(1, memberCount)} live`;
}
