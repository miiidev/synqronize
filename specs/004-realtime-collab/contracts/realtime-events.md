# Contract: Socket.io Realtime Events

**Transport:** Socket.io (`/socket.io`)

## Client → Server
- `room:join`: `{ roomId: string; userName: string; initials: string }`
- `room:leave`: `{ roomId: string }`
- `cursor:move`: `{ roomId: string; x: number; y: number }`
- `doc:update`: `{ roomId: string; content: string; userName: string }`
- `canvas:stroke`: `{ roomId: string; stroke: CanvasStroke }`
- `canvas:clear`: `{ roomId: string }`
- `chat:send`: `{ roomId: string; text: string; author: string; initials: string }`

## Server → Client
- `room:state`: `RoomSnapshot` (sent to joining socket)
- `presence:update`: `{ roomId: string; members: PresenceMember[] }`
- `cursor:update`: `{ roomId: string; socketId: string; userName: string; color: string; x: number; y: number }`
- `doc:sync`: `{ roomId: string; doc: CollabDocState }`
- `canvas:stroke`: `{ roomId: string; stroke: CanvasStroke }`
- `canvas:clear`: `{ roomId: string }`
- `chat:message`: `{ roomId: string; message: ChatMessage }`
