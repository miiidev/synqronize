# Feature Specification: Core MVP Skeleton

**Feature Directory:** `specs/001-core-mvp-skeleton`  
**Status:** Draft (Phase 2)

## User Stories

### US1 — Service Health & Database Readiness (Priority: P1)
As a developer and deployment pipeline, I need a `/api/health` endpoint that verifies both the Express service and database connectivity so Heroku/Docker health checks and the frontend status pill know the backend is live.

- **Acceptance Criteria:**
  - `GET /api/health` returns `200` with `{ status: "ok", service: "synqronize-api", db: "connected" }` when the database check succeeds.
  - `GET /api/health` returns `503` with `{ status: "degraded", service: "synqronize-api", db: "disconnected" }` when the database check fails.

### US2 — Academic Hierarchy CRUD (`Courses → Topics → Assignments`) (Priority: P1)
As a student, I need to organize my group projects under Courses, Topics, and Assignments so every deliverable has a structured home.

- **Acceptance Criteria:**
  - `POST /api/courses` creates a Course (`201`) and returns `400` if `code` or `title` is missing.
  - `POST /api/courses/:courseId/topics` creates a Topic under a Course (`201`) and returns `404` if `courseId` does not exist.
  - `POST /api/topics/:topicId/assignments` creates an Assignment under a Topic (`201`) and returns `404` if `topicId` does not exist.
  - `GET /api/courses` returns the nested `Courses → Topics → Assignments` tree (`200`).

### US3 — Desktop-First 3-Pane Astro Shell (Priority: P2)
As a student, I want to open Synqronize in a clean Crisp Light Mode 3-pane workspace (`260px` sidebar, `1fr` center workspace, `380px` schedule & chat pane) matching the approved Figma design.
