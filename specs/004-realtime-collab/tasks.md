# Tasks: Phase 4.1 — Real-Time Collaboration & WebSockets

## Phase 1: Setup
- [x] T001 Update `.specify/feature.json` and create SpecKit docs in `specs/004-realtime-collab/`
- [x] T002 Install `socket.io` & `socket.io-client` in `@synqronize/api` and `@synqronize/web`, and configure `/socket.io` WS proxy in `apps/web/astro.config.mjs`

## Phase 2: Backend Realtime Engine (Red → Green)
- [x] T003 [US1] [US2] [US3] Write failing Socket.io integration & Pub/Sub tests in `apps/api/tests/realtime.test.ts`
- [x] T004 [US1] [US2] [US3] Implement `apps/api/src/lib/realtimeServer.ts`
- [x] T005 [US1] Attach `attachRealtimeServer` to HTTP server in `apps/api/src/server.ts`

## Phase 3: Frontend Collab State & UI (Red → Green)
- [x] T006 [P] [US1] [US2] [US3] Write failing unit tests for `applyDocSync`, `appendStroke`, `appendChatMessage`, and `formatPresenceLabel` in `apps/web/tests/collabState.test.ts`
- [x] T007 [P] [US1] [US2] [US3] Implement `apps/web/src/lib/collabState.ts`
- [x] T008 [US1] [US2] [US3] Implement `apps/web/src/lib/realtimeClient.ts`
- [x] T009 [US1] [US2] [US3] Wire live presence, Live Doc, Canvas sketching, and Team Chat into `apps/web/src/pages/index.astro` and `apps/web/src/scripts/workspaceController.ts`

## Phase 4: Verification
- [x] T010 Run `npm test`, `npm run typecheck`, `npm run build`, and single-command production server smoke probe
