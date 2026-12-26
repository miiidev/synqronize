# API Contract: Academic Hierarchy CRUD (`Courses → Topics → Assignments`)

**Base Path:** `/api`  
**Content-Type:** `application/json`

## Courses

### `GET /api/courses`
- **200 OK:** Returns array of `Course` objects with nested `topics` (ordered by `order ASC`) and `assignments` (ordered by `createdAt ASC`).

### `POST /api/courses`
- **Body:** `{ "code": string, "title": string }`
- **201 Created:** Returns created `Course` with `topics: []`.
- **400 Bad Request:** Missing/blank `code` or `title`, or exceeds length limits (`code` 1–32, `title` 1–120).

### `PATCH /api/courses/:courseId`
- **Body:** `{ "code"?: string, "title"?: string }` (at least one field required)
- **200 OK:** Returns updated `Course` with nested `topics` and `assignments`.
- **400 Bad Request:** Empty update body or invalid/blank field.
- **404 Not Found:** Course does not exist.

### `DELETE /api/courses/:courseId`
- **204 No Content:** Course and its cascaded Topics/Assignments deleted.
- **404 Not Found:** Course does not exist.

---

## Topics

### `POST /api/courses/:courseId/topics`
- **Body:** `{ "title": string, "order"?: number }` (`order` integer `>= 0`, default `0`)
- **201 Created:** Returns created `Topic` with `assignments: []`.
- **400 Bad Request:** Blank/invalid `title` or invalid `order`.
- **404 Not Found:** Parent Course does not exist.

### `PATCH /api/topics/:topicId`
- **Body:** `{ "title"?: string, "order"?: number }` (at least one field required)
- **200 OK:** Returns updated `Topic` with nested `assignments`.
- **400 Bad Request:** Empty update body, blank `title`, or invalid `order`.
- **404 Not Found:** Topic does not exist.

### `DELETE /api/topics/:topicId`
- **204 No Content:** Topic and its cascaded Assignments deleted.
- **404 Not Found:** Topic does not exist.

---

## Assignments

### `POST /api/topics/:topicId/assignments`
- **Body:** `{ "title": string, "description"?: string | null, "weightPct"?: number, "dueAt"?: string | null, "status"?: "TODO" | "IN_PROGRESS" | "DONE" }`
- **201 Created:** Returns created `Assignment`.
- **400 Bad Request:** Blank/invalid `title`, `weightPct` not integer `0..100`, invalid `status`, or invalid `dueAt`.
- **404 Not Found:** Parent Topic does not exist.

### `GET /api/assignments/:assignmentId`
- **200 OK:** Returns single `Assignment`.
- **404 Not Found:** Assignment does not exist.

### `PATCH /api/assignments/:assignmentId`
- **Body:** `{ "title"?: string, "description"?: string | null, "weightPct"?: number, "dueAt"?: string | null, "status"?: "TODO" | "IN_PROGRESS" | "DONE" }` (at least one field required)
- **200 OK:** Returns updated `Assignment`.
- **400 Bad Request:** Empty update body or invalid field values.
- **404 Not Found:** Assignment does not exist.

### `DELETE /api/assignments/:assignmentId`
- **204 No Content:** Assignment deleted.
- **404 Not Found:** Assignment does not exist.
