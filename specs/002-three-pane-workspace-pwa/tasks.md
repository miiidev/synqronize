# Tasks: Phase 4.0 — Desktop-First Three-Pane Workspace, Hierarchy CRUD & PWA

## Phase 1: Setup & Test Harness
- [x] T001 Update `.specify/feature.json` and create SpecKit docs in `specs/002-three-pane-workspace-pwa/`
- [x] T002 Configure Vitest for `@synqronize/web` in `apps/web/vitest.config.ts`, `apps/web/package.json`, and root `package.json`

## Phase 2: US1 — Full Academic Hierarchy CRUD (Red → Green)
- [x] T003 [US1] Write failing CRUD & validation tests (`PATCH`/`DELETE` Course/Topic/Assignment, `GET` Assignment, `POST` validation) in `apps/api/tests/hierarchy.test.ts`
- [x] T004 [US1] Extend `HierarchyRepository` and Prisma implementation (`Course.code`, `Course.title`, `Topic.title`, `Topic.order`, `Assignment.title`, `Assignment.description`, `Assignment.dueAt`, `Assignment.weightPct`, `Assignment.status` per `data-model.md`) in `apps/api/src/lib/hierarchyRepo.ts`
- [x] T005 [US1] Implement `PATCH`/`DELETE`/`GET` hierarchy routes, input validation, and PWA static headers in `apps/api/src/app.ts`

## Phase 3: US2 & US3 — Workspace State & PWA Cache Logic (Red → Green)
- [x] T006 [P] [US2] Write failing unit tests for `WorkspacePersistedState` persistence, selection reconciliation, filtering, and grid layout in `apps/web/tests/workspaceState.test.ts`
- [x] T007 [P] [US3] Write failing unit tests for PWA request classification, cache-first/network-first/network-only fetch strategies, and stale cache pruning in `apps/web/tests/pwaCache.test.ts`
- [x] T008 [P] [US2] Implement `apps/web/src/lib/workspaceState.ts`
- [x] T009 [P] [US3] Implement `apps/web/src/lib/pwaCache.ts`

## Phase 4: US2 & US3 — PWA Assets & Interactive 3-Pane UI
- [x] T010 [P] [US3] Create PWA icons (`apps/web/public/icons/icon-192.svg`, `apps/web/public/icons/icon-512.svg`), `apps/web/public/manifest.webmanifest`, and Service Worker `apps/web/public/sw.js`
- [x] T011 [US1] Implement typed hierarchy API client in `apps/web/src/lib/workspaceApi.ts`
- [x] T012 [US2] Implement interactive 3-pane workspace controller with CRUD modals, `⌘K` search, pane collapse, mobile tabs, and PWA install/offline handling in `apps/web/src/scripts/workspaceController.ts`
- [x] T013 [US2] Wire PWA metadata, interactive 3-pane layout, accessible modal dialog, and mobile bottom bar in `apps/web/src/layouts/BaseLayout.astro`, `apps/web/src/pages/index.astro`, and `apps/web/src/styles/global.css`

## Phase 5: Verification
- [x] T014 Run `npm test`, `npm run typecheck`, `npm run build`, and single-command production server smoke probe
