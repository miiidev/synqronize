# Tasks: Phase 4.2 — Multimodal AI Brief Parsing, Workload Splitting & Sprint Planner

## Phase 1: Setup
- [x] T001 Update `.specify/feature.json` and create SpecKit docs in `specs/005-ai-brief-sprint/`
- [x] T002 Install `ai`, `@ai-sdk/openai`, and `@ai-sdk/google` in `@synqronize/api`

## Phase 2: Backend AI Pipeline & Endpoints (Red → Green)
- [x] T003 [US1] [US2] [US3] Write failing tests for LPT workload splitting, heuristic fallback, mocked multimodal AI generation, and `/api/ai/*` routes in `apps/api/tests/aiPipeline.test.ts`
- [x] T004 [US1] [US2] [US3] Implement `apps/api/src/lib/aiPipeline.ts`
- [x] T005 [US1] [US2] [US3] Wire `POST /api/ai/parse-brief`, `POST /api/ai/split-workload`, and `POST /api/ai/catch-up` in `apps/api/src/app.ts`

## Phase 3: Frontend Sprint Helpers & UI (Red → Green)
- [x] T006 [P] [US2] Write failing unit tests for `parseTeamMembersInput` and `computeWorkloadPercentages` in `apps/web/tests/sprintView.test.ts`
- [x] T007 [P] [US2] Implement `apps/web/src/lib/sprintView.ts`
- [x] T008 [US1] [US2] [US3] Extend `apps/web/src/lib/workspaceApi.ts` with AI endpoints
- [x] T009 [US1] [US2] [US3] Wire **Brief & Specs** multimodal upload + workload split UI and **✦ Catch-Up** summary in `apps/web/src/pages/index.astro` and `apps/web/src/scripts/workspaceController.ts`

## Phase 4: Verification
- [x] T010 Run `npm test`, `npm run typecheck`, `npm run build`, and single-command production server smoke probe
