# Implementation Plan: Phase 4.3 BYOK Multi-Provider AI

**Feature Directory:** `specs/006-byok-multi-provider-ai`

## Technical Context
- **Backend:** `apps/api/src/lib/byokVault.ts` (AES-256-GCM encryption/decryption, masking, error redaction, per-user vault, Vercel AI SDK test ping, credential resolution) + `/api/byok/*` routes in `apps/api/src/app.ts`.
- **Frontend:** `apps/web/src/lib/byokClient.ts` + BYOK settings modal and footer badge in `apps/web/src/pages/index.astro` and `apps/web/src/scripts/workspaceController.ts`.
