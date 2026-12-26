# Contract: AI Brief, Workload & Catch-Up API

## `POST /api/ai/parse-brief`
- **Body:** `{ "text"?: string, "fileBase64"?: string, "mimeType"?: string, "fileName"?: string, "teamMembers"?: string[] }`
- **200 OK:** `ParsedBriefResult`
- **400 Bad Request:** Neither `text` nor `fileBase64` provided.

## `POST /api/ai/split-workload`
- **Body:** `{ "tasks": Array<{ id?: string; title: string; estimatedHours: number; priority?: "HIGH" | "MEDIUM" | "LOW" }>, "teamMembers": string[] }`
- **200 OK:** `{ tasks: SprintTask[], memberLoads: Record<string, number> }`
- **400 Bad Request:** Missing/empty `tasks` or `teamMembers`.

## `POST /api/ai/catch-up`
- **Body:** `{ "assignmentTitle": string, "docContent"?: string, "messages"?: Array<{ author: string; text: string; createdAt?: string }> }`
- **200 OK:** `CatchUpSummary`
- **400 Bad Request:** Missing/blank `assignmentTitle`.
