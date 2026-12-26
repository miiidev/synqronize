# Tasks: Phase 4.3 — Bring Your Own Key (BYOK) Multi-Provider AI

## Phase 1: Setup
- [x] T001 Update `.specify/feature.json` and create SpecKit docs in `specs/006-byok-multi-provider-ai/`

## Phase 2: Backend BYOK Vault & API (Red → Green)
- [x] T002 [US1] [US2] [US3] Write failing tests for AES-256-GCM encryption, masking/redaction, per-user isolation, test ping, and AI routing in `apps/api/tests/byok.test.ts`
- [x] T003 [US1] [US2] [US3] Implement `apps/api/src/lib/byokVault.ts`
- [x] T004 [US1] [US2] [US3] Wire `/api/byok/*` routes and BYOK credential resolution on `/api/ai/*` in `apps/api/src/app.ts`

## Phase 3: Frontend BYOK Client & UI (Red → Green)
- [x] T005 [P] [US2] [US3] Write failing unit tests for `loadByokConfig`, `saveByokConfig`, `buildByokRequestHeaders`, and `formatByokBadge` in `apps/web/tests/byokClient.test.ts`
- [x] T006 [P] [US2] [US3] Implement `apps/web/src/lib/byokClient.ts`
- [x] T007 [US2] [US3] Extend `apps/web/src/lib/workspaceApi.ts` with BYOK key management and request headers
- [x] T008 [US2] [US3] Wire BYOK settings modal and live status badge in `apps/web/src/pages/index.astro` and `apps/web/src/scripts/workspaceController.ts`

## Phase 4: Verification
- [x] T009 Run `npm test`, `npm run typecheck`, `npm run build`, and single-command production server smoke probe
