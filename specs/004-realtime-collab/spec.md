# Feature Specification: Phase 4.1 — Real-Time Collaboration & WebSockets

**Feature Directory:** `specs/004-realtime-collab`  
**Status:** Approved for TDD Execution

## Overview
Phase 4.1 adds persistent Socket.io WebSocket rooms scoped to each Assignment so distributed student teams can collaborate in real time with live presence/cursors, concurrent Live Doc editing, shared Canvas sketching, and assignment team chat.

## User Stories

### US1 — Room Join/Leave & Live Presence/Cursors (Priority: P1)
As a team member, I want to see who is currently viewing and editing the same assignment so we can coordinate without stepping on each other.

- **Acceptance Criteria:**
  - Joining an assignment room broadcasts `presence:update` with the active member list; leaving or disconnecting removes the member and notifies remaining peers.
  - Newly joined clients receive a full `room:state` snapshot (`presence`, `doc`, `strokes`, `chat`).
  - Moving a pointer on the shared canvas emits `cursor:move` and broadcasts `cursor:update` to peers in the same room.

### US2 — Multi-Node Pub/Sub Sync & Concurrent Live Doc Editing (Priority: P1)
As a distributed team, we need our Live Doc edits to synchronize immediately across peers and across server instances via a Pub/Sub bus.

- **Acceptance Criteria:**
  - `doc:update` increments the room's document `version` and broadcasts `doc:sync` to peers.
  - Two independent server instances sharing a `RealtimePubSub` bus synchronize `doc:sync`, `canvas:stroke`, `canvas:clear`, and `chat:message` without echo loops.

### US3 — Live Shared Canvas Sketching & Assignment Team Chat (Priority: P1)
As a team member, I want to sketch architecture diagrams on a shared canvas and discuss updates in an assignment-scoped team chat.

- **Acceptance Criteria:**
  - `canvas:stroke` appends a stroke and broadcasts it to peers; `canvas:clear` clears room strokes for all peers.
  - `chat:send` trims and broadcasts `chat:message` (ignoring blank messages) and caps room chat history at 100 messages.
