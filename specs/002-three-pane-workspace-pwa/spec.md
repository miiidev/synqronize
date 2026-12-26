# Feature Specification: Phase 4.0 — Desktop-First Three-Pane Autopilot Workspace, Hierarchy CRUD & PWA Capabilities

**Feature Directory:** `specs/002-three-pane-workspace-pwa`  
**Status:** Approved for TDD Execution

## Overview
Phase 4.0 turns the Phase 2/3 static skeleton into an interactive, desktop-first Progressive Web App (PWA) for organizing student group projects under the **Courses → Topics → Assignments** academic hierarchy, backed by full CRUD persistence and offline resilience.

## User Stories

### US1 — Full Academic Hierarchy CRUD (`Courses → Topics → Assignments`) (Priority: P1)
As a student, I need to create, view, edit, and delete Courses, Topics, and Assignments so my team's coursework stays accurate and organized throughout the semester.

- **Acceptance Criteria:**
  - Users can create, update (`code`, `title`), and delete a Course; deleting a Course cascades to its Topics and Assignments.
  - Users can create, update (`title`, `order`), and delete a Topic under an existing Course; deleting a Topic cascades to its Assignments.
  - Users can create, view, update (`title`, `description`, `dueAt`, `weightPct`, `status`), and delete an Assignment under an existing Topic.
  - Invalid inputs (blank required fields, `weightPct` outside `0..100`, invalid `status`, invalid `dueAt`, negative `order`, or empty update payloads) are rejected with `400`.
  - Requests targeting non-existent parent or resource IDs return `404`.

### US2 — Desktop-First Three-Pane Autopilot Workspace & State Persistence (Priority: P1)
As a student working on a laptop or desktop, I want a wide-screen 3-pane workspace (`260px` hierarchy sidebar, `1fr` assignment workspace, `380px` shared schedule & chat pane) that remembers my selected assignment, expanded folders, active tab, and collapsed panes across reloads, and adapts cleanly to mobile screens.

- **Acceptance Criteria:**
  - Desktop (`>= 1024px`) renders the 3-pane grid (`260px 1fr 380px`) with independent toggle controls to collapse/expand the left and right panes.
  - Mobile (`< 1024px`) provides a bottom navigation bar switching between `Hierarchy`, `Workspace`, and `Schedule` panes.
  - Live search (`⌘K` / `Ctrl+K` shortcut or search input) filters Courses, Topics, and Assignments case-insensitively while preserving parent hierarchy context.
  - Workspace tabs (`Rubric & Tasks`, `Brief & Specs`, `Live Doc`, `Canvas`, `Resources`) switch cleanly and persist in `localStorage`.
  - Selected assignment, expanded Course/Topic IDs, active tab, mobile pane, and pane collapse flags persist in `localStorage` and recover gracefully from corrupt JSON or deleted records.
  - Empty workspaces offer a one-click sample workspace seeder (`CSCI 3302 → Consensus & Fault Tolerance → Raft Consensus Lab`) for instant onboarding.

### US3 — PWA Installability, Offline Caching & Resilience (Priority: P2)
As a student, I want to install Synqronize as a standalone desktop/mobile app and still view my cached coursework hierarchy when my connection drops.

- **Acceptance Criteria:**
  - A valid Web App Manifest (`/manifest.webmanifest`) and SVG app icons (`/icons/icon-192.svg`, `/icons/icon-512.svg`) make the app installable and surface an Install button when `beforeinstallprompt` fires.
  - A Service Worker (`/sw.js`) pre-caches the static app shell (`/` and `/manifest.webmanifest`), serves static assets `cache-first`, serves `GET /api/courses` and `GET /api/assignments/*` `network-first` with cached offline fallback, and leaves mutations (`POST`, `PATCH`, `DELETE`) and `/api/health` as `network-only`.
  - On Service Worker activation, stale caches not matching current cache names are pruned.
  - The header status pill clearly distinguishes `API · Live`, `API · Degraded`, and `PWA Offline`.

## Edge Cases
- **Corrupt `localStorage`:** Reset cleanly to default workspace state without crashing.
- **Deleted Selected Assignment:** Reconcile selection to the first remaining assignment in the tree, or `null` if the tree is empty.
- **Offline Mutation Attempt:** Surface a clear user-facing error message without corrupting cached state.
- **Invalid Assignment Fields:** Reject `weightPct < 0` or `> 100`, non-integer `weightPct`, unknown `status`, or malformed `dueAt` timestamps with `400`.

## Success Criteria
1. All hierarchy CRUD operations (`POST`, `GET`, `PATCH`, `DELETE`) pass automated integration tests with 100% status-code and validation coverage.
2. Workspace state persistence, selection reconciliation, hierarchy filtering, and grid computation pass automated unit tests including corrupt-state recovery.
3. PWA request classification, cache-first/network-first/network-only strategies, and stale cache pruning pass automated unit tests.
4. Built production bundle serves `/`, `/manifest.webmanifest`, `/sw.js` (`Cache-Control: no-cache`), and `/api/health` from a single Express + Astro container build.
