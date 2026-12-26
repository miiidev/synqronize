# Implementation Plan: Phase 4.0 Three-Pane Workspace, Hierarchy CRUD & PWA

**Feature Directory:** `specs/002-three-pane-workspace-pwa`

## Technical Context
- **Backend (`apps/api`):** Express 5, TypeScript, Prisma 6 (`Course`, `Topic`, `Assignment`), Vitest + Supertest.
- **Frontend (`apps/web`):** Astro 5 static build (`output: "static"`), Tailwind CSS v4, TypeScript strict mode, Vitest (node environment) for pure state/PWA logic.
- **Container Portability:** Built `apps/web/dist` is served directly by `apps/api` (`express.static`), with `Cache-Control: no-cache` on `/sw.js` and `application/manifest+json` on `.webmanifest`.

## Constitution Check
1. **Desktop-First PWA:** Preserves `260px / 1fr / 380px` 3-pane layout with collapsible sidebars, mobile bottom navigation, manifest, and Service Worker caching.
2. **Academic Hierarchy Invariant (`Courses → Topics → Assignments`):** Full CRUD endpoints and UI modals strictly enforce Course → Topic → Assignment nesting and cascading deletes.
3. **Spec-Driven TDD:** Failing tests written first in `apps/api/tests/hierarchy.test.ts`, `apps/web/tests/workspaceState.test.ts`, and `apps/web/tests/pwaCache.test.ts` before implementation.
4. **BYOK Zero-Leakage Security:** No AI keys handled in Phase 4.0.
5. **Single-Container Portability:** Zero new external services or runtime dependencies added.

## Verification Plan
- `npm test` (API + Web Vitest suites)
- `npm run typecheck` (`apps/api` + `apps/web`)
- `npm run build` (`apps/web` + `apps/api`)
- Single-command local server smoke probe (`/`, `/manifest.webmanifest`, `/sw.js`, `/api/health`)
