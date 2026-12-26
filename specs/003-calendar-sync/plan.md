# Implementation Plan: Phase 4.0b Calendar Synchronization

**Feature Directory:** `specs/003-calendar-sync`

## Technical Context
- **Backend:** Pure TypeScript RFC 5545 `.ics` generator/parser and interval conflict detector in `apps/api/src/lib/calendarSync.ts`, exposed via Express routes in `apps/api/src/app.ts`. Zero external npm dependencies required.
- **Frontend:** Pure TypeScript Google Calendar URL builder and assignment conflict detector in `apps/web/src/lib/calendarLinks.ts`, wired into `workspaceApi.ts`, `workspaceController.ts`, and `index.astro`.

## Verification Plan
- `npm test` (API `calendar.test.ts` + Web `calendarLinks.test.ts` + all existing Phase 2/4.0 tests)
- `npm run typecheck`
- `$env:ASTRO_TELEMETRY_DISABLED = "1"; npm run build`
- Single-command local server smoke probe
