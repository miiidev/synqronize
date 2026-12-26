# Data Model: Phase 4.1 Real-Time Collaboration

**Feature Directory:** `specs/004-realtime-collab`

## Entities

### `PresenceMember`
- `socketId: string`
- `userName: string`
- `initials: string`
- `color: string`
- `cursor?: { x: number; y: number }`

### `CollabDocState`
- `content: string`
- `version: number` (monotonically increasing integer `>= 0`)
- `updatedAt: string` (ISO-8601)
- `updatedBy: string`

### `CanvasStroke`
- `id: string`
- `points: Array<{ x: number; y: number }>` (normalized `0..1` coordinates)
- `color: string`
- `width: number`
- `author: string`

### `ChatMessage`
- `id: string`
- `author: string`
- `initials: string`
- `text: string`
- `createdAt: string` (ISO-8601)

### `RoomSnapshot`
- `roomId: string`
- `presence: PresenceMember[]`
- `doc: CollabDocState`
- `strokes: CanvasStroke[]`
- `chat: ChatMessage[]` (max 100 entries)
