# Data Model: Phase 4.0b Calendar Sync

**Feature Directory:** `specs/003-calendar-sync`

## Entities

### `CalendarEvent`
| Field | Type | Constraints |
| --- | --- | --- |
| `uid` | `string` | Unique identifier (e.g. `synqronize-<assignmentId>@synqronize.app` or imported `UID`) |
| `title` | `string` | Required non-empty summary |
| `description` | `string \| null` | Optional event notes |
| `start` | `string` | ISO-8601 UTC timestamp |
| `end` | `string` | ISO-8601 UTC timestamp (`>= start`; defaults to `start + 60m` when `DTEND` omitted) |
| `source` | `"assignment" \| "import"` | Origin of event |
| `assignmentId` | `string \| undefined` | Present when `source === "assignment"` |
| `courseCode` | `string \| undefined` | Course code prefix for assignment events |

### `ConflictPair`
| Field | Type | Constraints |
| --- | --- | --- |
| `eventA` | `{ uid: string; title: string; start: string; end: string }` | First colliding event |
| `eventB` | `{ uid: string; title: string; start: string; end: string }` | Second colliding event |
| `overlapMinutes` | `number` | Positive integer `> 0` |
