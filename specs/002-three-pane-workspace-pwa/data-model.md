# Data Model: Phase 4.0 Three-Pane Workspace & Hierarchy CRUD

**Feature Directory:** `specs/002-three-pane-workspace-pwa`

## Persisted Database Entities (`apps/api/prisma/schema.prisma`)

*(No Prisma schema migration required; all fields already exist on Neon Postgres.)*

### `Course`
| Field | Type | Constraints |
| --- | --- | --- |
| `Course.id` | `String` | CUID primary key |
| `Course.code` | `String` | Required, trimmed non-empty, 1–32 chars |
| `Course.title` | `String` | Required, trimmed non-empty, 1–120 chars |
| `Course.ownerId` | `String?` | Optional FK → `User.id` (`SetNull`) |
| `Course.topics` | `Topic[]` | Ordered by `Topic.order ASC` |

### `Topic`
| Field | Type | Constraints |
| --- | --- | --- |
| `Topic.id` | `String` | CUID primary key |
| `Topic.title` | `String` | Required, trimmed non-empty, 1–120 chars |
| `Topic.order` | `Int` | Integer `>= 0`, default `0` |
| `Topic.courseId` | `String` | Required FK → `Course.id` (`Cascade` on delete) |
| `Topic.assignments` | `Assignment[]` | Ordered by `Assignment.createdAt ASC` |

### `Assignment`
| Field | Type | Constraints |
| --- | --- | --- |
| `Assignment.id` | `String` | CUID primary key |
| `Assignment.title` | `String` | Required, trimmed non-empty, 1–160 chars |
| `Assignment.description` | `String?` | Nullable text |
| `Assignment.dueAt` | `DateTime?` | Nullable ISO-8601 timestamp |
| `Assignment.weightPct` | `Int` | Integer `0..100`, default `0` |
| `Assignment.status` | `String` | Enum `"TODO" \| "IN_PROGRESS" \| "DONE"`, default `"TODO"` |
| `Assignment.topicId` | `String` | Required FK → `Topic.id` (`Cascade` on delete) |

---

## Client State & PWA Cache Models (`apps/web/src/lib/`)

### `WorkspacePersistedState`
| Field | Type | Constraints |
| --- | --- | --- |
| `selectedAssignmentId` | `string \| null` | Currently active assignment ID or `null` |
| `expandedCourseIds` | `string[]` | Unique list of expanded `Course.id` values |
| `expandedTopicIds` | `string[]` | Unique list of expanded `Topic.id` values |
| `activeTab` | `WorkspaceTab` | `"rubric" \| "brief" \| "doc" \| "canvas" \| "resources"`, default `"rubric"` |
| `activeMobilePane` | `MobilePane` | `"hierarchy" \| "workspace" \| "schedule"`, default `"workspace"` |
| `leftPaneCollapsed` | `boolean` | Default `false` |
| `rightPaneCollapsed` | `boolean` | Default `false` |

### `PwaCacheConfig`
| Constant | Value | Purpose |
| --- | --- | --- |
| `STATIC_CACHE_NAME` | `"synqronize-static-v1"` | App shell & static assets (`cache-first`) |
| `API_CACHE_NAME` | `"synqronize-api-v1"` | Read-only hierarchy API responses (`network-first`) |
| `APP_SHELL_URLS` | `["/", "/manifest.webmanifest"]` | Pre-cached on Service Worker `install` |
