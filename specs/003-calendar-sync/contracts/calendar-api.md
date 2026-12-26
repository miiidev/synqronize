# API Contract: Calendar Synchronization

**Base Path:** `/api/calendar`

## `GET /api/calendar/export.ics`
- **Query:** `assignmentId?: string`
- **200 OK:** `Content-Type: text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="synqronize-schedule.ics"`, RFC 5545 `VCALENDAR` body.
- **404 Not Found:** Returned when `assignmentId` is provided and does not exist.

## `POST /api/calendar/import`
- **Body:** `{ "icsContent": string, "topicId"?: string }`
- **200 OK (Preview):** When `topicId` is omitted; returns `{ importedCount: 0, events: CalendarEvent[], conflicts: ConflictPair[], conflictFree: boolean }`.
- **201 Created (Persist):** When `topicId` is provided; creates Assignments under `topicId` and returns `{ importedCount: number, assignments: Assignment[], events: CalendarEvent[], conflicts: ConflictPair[], conflictFree: boolean }`.
- **400 Bad Request:** Missing/empty `icsContent` or no valid `VEVENT` entries found.
- **404 Not Found:** `topicId` does not exist.

## `POST /api/calendar/conflicts`
- **Body:** `{ "icsContent"?: string }`
- **200 OK:** Returns `{ conflictFree: boolean, conflicts: ConflictPair[], events: CalendarEvent[] }`.
- **400 Bad Request:** `icsContent` provided as non-string or contains invalid `.ics` payload.
