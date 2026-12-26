# Data Model: Phase 4.4 Resource Hub

**Feature Directory:** `specs/007-resource-hub-polish`

## Entities
- `ResourceKind`: `"CODE" | "DIAGRAM" | "LINK"`
- `ResourceItem`: `{ id: string; assignmentId: string; kind: ResourceKind; title: string; content: string | null; url: string | null; language: string | null; createdAt: string }`
