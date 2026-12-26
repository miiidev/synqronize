# Feature Specification: Phase 4.0b — Conflict-Free Calendar Synchronization

**Feature Directory:** `specs/003-calendar-sync`  
**Status:** Approved for TDD Execution

## Overview
Phase 4.0b adds conflict-free schedule synchronization across student teams using universal RFC 5545 `.ics` export/import, scheduling conflict detection, and one-click Google Calendar deep links.

## User Stories

### US1 — RFC 5545 `.ics` Export & Google Calendar Deep Links (Priority: P1)
As a student, I want to export my workspace or selected assignment deadlines as a standards-compliant `.ics` file and open any deadline in Google Calendar with one click.

- **Acceptance Criteria:**
  - `GET /api/calendar/export.ics` returns `200` with `Content-Type: text/calendar; charset=utf-8` and valid RFC 5545 `VCALENDAR` / `VEVENT` output (`\r\n` endings, 75-char line folding, escaped text).
  - `?assignmentId=<id>` exports only that assignment (`404` if not found).
  - Google Calendar deep links (`https://calendar.google.com/calendar/render?action=TEMPLATE&...`) prefill event title, 1-hour UTC window ending at `dueAt`, and course/description details.

### US2 — `.ics` Import & Timezone/Date Parsing (Priority: P1)
As a student, I want to import `.ics` schedules (from teammates or university calendars) to either preview collisions or create assignments under a selected Topic.

- **Acceptance Criteria:**
  - Parser handles UTC (`...Z`), `TZID=...:...`, and all-day `VALUE=DATE` timestamps, unfolded lines, and escaped characters (`\n`, `\,`, `\;`).
  - `POST /api/calendar/import` rejects empty or event-less `.ics` payloads with `400`.
  - Without `topicId`, returns `200` with parsed events and detected conflicts against existing assignments.
  - With `topicId`, creates Assignment records (`201`) and returns `404` if `topicId` does not exist.

### US3 — Scheduling Conflict Detection (Priority: P1)
As a team member, I want Synqronize to automatically highlight overlapping assignment deadlines or external `.ics` events so we can avoid scheduling collisions.

- **Acceptance Criteria:**
  - Overlapping intervals (`a.start < b.end && b.start < a.end`) are flagged with exact `overlapMinutes`; back-to-back events (`a.end === b.start`) are conflict-free.
  - `POST /api/calendar/conflicts` returns `{ conflictFree, conflicts, events }` (`200`).
  - Pane 3 displays a live `Conflict-Free` or `N Conflict(s)` badge and marks colliding assignment cards.
