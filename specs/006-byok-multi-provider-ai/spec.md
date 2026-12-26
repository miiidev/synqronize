# Feature Specification: Phase 4.3 — Bring Your Own Key (BYOK) Multi-Provider AI

**Feature Directory:** `specs/006-byok-multi-provider-ai`  
**Status:** Approved for TDD Execution

## Overview
Phase 4.3 enables users to configure personal API keys across multiple AI providers (`openai`, `google`) via the Vercel AI SDK, supporting both browser `localStorage` and AES-256-GCM encrypted server-side storage with zero raw-key leakage.

## User Stories

### US1 — AES-256-GCM Encryption & Zero Raw-Key Leakage (Priority: P1)
As a user, I want my server-stored API keys encrypted at rest with AES-256-GCM and never exposed in API responses, logs, or error messages.

### US2 — Multi-Provider Key Management & Test Ping (Priority: P1)
As a user, I want a dedicated settings panel to add, test-ping, update, and revoke personal OpenAI or Gemini keys.

### US3 — Per-User Isolation, Request Routing & Fallback (Priority: P1)
As a team participant, I want AI requests routed through my own configured key (browser or server) without leaking to other users, with safe fallback when no key is configured.
