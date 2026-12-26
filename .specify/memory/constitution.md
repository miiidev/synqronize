# Synqronize Project Constitution

## Core Principles

1. **Desktop-First PWA:** Synqronize is designed around a wide-screen 3-pane desktop productivity workspace (`260px / 1fr / 380px`) with responsive mobile support and offline-ready PWA capabilities.
2. **Academic Hierarchy Invariant (`Courses → Topics → Assignments`):** Every assignment lives under a Topic, which belongs to a Course. Rubrics, sprint tasks, schedules, chat logs, and resources attach cleanly to this hierarchy.
3. **Spec-Driven TDD (Red → Green → Refactor):** Every feature begins with a SpecKit spec, atomic `speckit-tasks`, and failing tests before implementation.
4. **BYOK Zero-Leakage Security:** User-provided AI keys (OpenAI, Gemini, Anthropic) are never logged or exposed in API responses; server-side storage uses AES-256-GCM encryption at rest.
5. **Single-Container Portability:** The Express API and built Astro static frontend run together inside a single Docker container (`heroku.yml`) with minimal external dependencies.
