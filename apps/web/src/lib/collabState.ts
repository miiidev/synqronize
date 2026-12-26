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

export function formatPresenceLabel(memberCount: number, connected: boolean): string {
  if (!connected) return "Offline";
  return `${Math.max(1, memberCount)} live`;
}
