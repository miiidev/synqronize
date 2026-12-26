# Implementation Plan: Phase 4.2 AI Brief Parsing & Sprint Planner

**Feature Directory:** `specs/005-ai-brief-sprint`

## Technical Context
- **Backend:** `apps/api/src/lib/aiPipeline.ts` using Vercel AI SDK (`ai`, `@ai-sdk/openai`, `@ai-sdk/google`) when a provider key is present, with deterministic heuristic fallback for offline/keyless environments, plus LPT fair workload balancing.
- **Frontend:** `apps/web/src/lib/sprintView.ts` + interactive **Brief & Specs** tab and **✦ Catch-Up** panel in `workspaceController.ts`.
