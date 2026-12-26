# Tasks: Phase 4.4 — Resource Hub & Final Polish

## Phase 1: Setup
- [x] T001 Update `.specify/feature.json` and create SpecKit docs in `specs/007-resource-hub-polish/`

## Phase 2: Backend Resource Hub (Red → Green)
- [x] T002 [US1] Write failing CRUD & URL safety tests in `apps/api/tests/resources.test.ts`
- [x] T003 [US1] Implement `apps/api/src/lib/resourceRepo.ts`
- [x] T004 [US1] Wire Resource Hub routes in `apps/api/src/app.ts`

## Phase 3: Frontend Resource Hub (Red → Green)
- [x] T005 [P] [US1] Write failing tests for `isSafeExternalUrl` and `filterResources` in `apps/web/tests/resourceView.test.ts`
- [x] T006 [P] [US1] Implement `apps/web/src/lib/resourceView.ts`
- [x] T007 [US1] Extend `apps/web/src/lib/workspaceApi.ts` and wire the **Resources** tab in `apps/web/src/scripts/workspaceController.ts`

## Phase 4: Verification & Deployment
- [x] T008 Run `npm test`, `npm run typecheck`, `npm run build`, commit, push to GitHub/Heroku, and verify all live endpoints
