# Implementation Plan: Phase 4.1 Real-Time Collaboration & WebSockets

**Feature Directory:** `specs/004-realtime-collab`

## Technical Context
- **Backend:** Socket.io server attached to Node `http.Server` in `apps/api/src/lib/realtimeServer.ts` and `apps/api/src/server.ts`, with pluggable `RealtimePubSub` bus for multi-instance synchronization.
- **Frontend:** `socket.io-client` wrapper (`apps/web/src/lib/realtimeClient.ts`), pure state helpers (`apps/web/src/lib/collabState.ts`), and interactive Live Doc, Canvas, Presence, and Team Chat UI in `apps/web/src/scripts/workspaceController.ts` and `apps/web/src/pages/index.astro`.

## Verification Plan
- `npm test` (API `realtime.test.ts` + Web `collabState.test.ts` + all existing tests)
- `npm run typecheck`
- `$env:ASTRO_TELEMETRY_DISABLED = "1"; npm run build`
- Single-command local server smoke probe (`/`, `/socket.io/?EIO=4&transport=polling`)
