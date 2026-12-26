# Data Model: Phase 4.2 AI Brief Parsing & Sprint Planner

**Feature Directory:** `specs/005-ai-brief-sprint`

## Entities

### `SprintTask`
- `id: string`
- `title: string`
- `estimatedHours: number` (`>= 0.5`)
- `priority: "HIGH" | "MEDIUM" | "LOW"`
- `assignee: string`

### `ParsedBriefResult`
- `mode: "ai" | "heuristic"`
- `summary: string`
- `weightPct: number | null`
- `dueAt: string | null`
- `requirements: string[]`
- `tasks: SprintTask[]`
- `memberLoads: Record<string, number>`

### `CatchUpSummary`
- `mode: "ai" | "heuristic"`
- `headline: string`
- `keyDecisions: string[]`
- `actionItems: string[]`
- `blockers: string[]`
- `messageCount: number`
