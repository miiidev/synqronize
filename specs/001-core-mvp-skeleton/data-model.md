# Data Model: Core MVP Skeleton

## Entities

### `User`
- `id`: String (CUID, PK)
- `email`: String (Unique)
- `name`: String
- `avatarInitials`: String (default `"SJ"`)
- `courses`: Relation `Course[]`
- `createdAt`, `updatedAt`: DateTime

### `Course`
- `id`: String (CUID, PK)
- `code`: String (non-empty, e.g. `"CSCI 3302"`)
- `title`: String (non-empty)
- `ownerId`: String? (FK → `User.id`, optional)
- `topics`: Relation `Topic[]`
- `createdAt`, `updatedAt`: DateTime

### `Topic`
- `id`: String (CUID, PK)
- `title`: String (non-empty)
- `order`: Int (default `0`)
- `courseId`: String (FK → `Course.id`, `onDelete: Cascade`)
- `assignments`: Relation `Assignment[]`
- `createdAt`, `updatedAt`: DateTime

### `Assignment`
- `id`: String (CUID, PK)
- `title`: String (non-empty)
- `description`: String? (optional)
- `dueAt`: DateTime? (optional)
- `weightPct`: Int (default `0`)
- `status`: String (default `"TODO"`)
- `topicId`: String (FK → `Topic.id`, `onDelete: Cascade`)
- `createdAt`, `updatedAt`: DateTime
