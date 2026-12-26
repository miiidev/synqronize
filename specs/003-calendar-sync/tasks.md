# Tasks: Phase 4.0b — Conflict-Free Calendar Synchronization

## Phase 1: Setup
- [x] T001 Update `.specify/feature.json` and create SpecKit docs in `specs/003-calendar-sync/`

## Phase 2: Backend Calendar Engine & API (Red → Green)
- [x] T002 [US1] [US2] [US3] Write failing tests for RFC 5545 `.ics` generation/parsing, TZID dates, Google Calendar URLs, conflict detection, and `/api/calendar/*` routes in `apps/api/tests/calendar.test.ts`
- [x] T003 [US1] [US2] [US3] Implement `apps/api/src/lib/calendarSync.ts`
- [x] T004 [US1] [US2] [US3] Wire `GET /api/calendar/export.ics`, `POST /api/calendar/import`, and `POST /api/calendar/conflicts` in `apps/api/src/app.ts`

## Phase 3: Frontend Calendar Helpers & UI (Red → Green)
- [x] T005 [P] [US1] [US3] Write failing tests for `buildGoogleCalendarUrl` and `detectAssignmentConflicts` in `apps/web/tests/calendarLinks.test.ts`
- [x] T006 [P] [US1] [US3] Implement `apps/web/src/lib/calendarLinks.ts`
- [x] T007 [US1] [US2] [US3] Extend `apps/web/src/lib/workspaceApi.ts` with calendar export, import, and conflict check helpers
- [x] T008 [US1] [US2] [US3] Wire `.ics` export/import modal, live conflict-free status badge, and `GCal ↗` links in `apps/web/src/pages/index.astro` and `apps/web/src/scripts/workspaceController.ts`

## Phase 4: Verification
- [x] T009 Run `npm test`, `npm run typecheck`, `npm run build`, and single-command production server smoke probe
