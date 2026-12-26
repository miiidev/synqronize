# Tasks: Core MVP Skeleton

## Phase 1: Setup
- [x] T001 Initialize Git, `.gitignore`, `.env.example`, and `.specify/` configuration
- [x] T002 Create root `package.json`, `apps/api/package.json`, `apps/web/package.json`, and TypeScript configs
- [x] T003 Define `apps/api/prisma/schema.prisma` (`User`, `Course`, `Topic`, `Assignment`) and generate Prisma client

## Phase 2: TDD Red (Failing Baseline Tests)
- [x] T004 Create stub `apps/api/src/app.ts`
- [x] T005 Write failing health & DB readiness tests in `apps/api/tests/health.test.ts`
- [x] T006 Write failing `Courses → Topics → Assignments` CRUD tests in `apps/api/tests/hierarchy.test.ts`

## Phase 3: TDD Green (Implementation)
- [x] T007 Implement `apps/api/src/lib/prisma.ts` and `apps/api/src/lib/hierarchyRepo.ts`
- [x] T008 Implement `apps/api/src/app.ts` and `apps/api/src/server.ts`
- [x] T009 Implement `apps/web` Crisp Light Mode 3-pane Astro shell (`global.css`, `BaseLayout.astro`, `index.astro`)

## Phase 4: Verification
- [x] T010 Run `npm test`, `npm run typecheck`, and `npm run build` and verify all pass
