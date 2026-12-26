# Synqronize Hackathon Plan - Project Blueprint

## 1. Project Concept
**Synqronize** is an intelligent, real-time collaboration and synchronization platform designed for distributed teams and student hackathon/group projects. Built as a **desktop-first Progressive Web App (PWA)**, it acts as a group project autopilot that bridges asynchronous updates and real-time brainstorming—organizing coursework hierarchically (**Courses → Topics → Assignments**) while combining a three-pane workspace, multimodal AI-assisted workload splitting and summarization, conflict-free scheduling, and live shared canvases.

## 2. Tech Stack
- **Frontend:** Astro, TypeScript, Tailwind CSS (Desktop-First PWA with responsive mobile support)
- **Backend & Realtime:** Express.js, Node.js, Socket.io for real-time WebSockets
- **Database & Storage:** Neon Postgres database with Prisma ORM
- **Deployment:** Self-hosted Docker container deployment on **Heroku** (`heroku.yml` via GitHub Student credits), maintaining container-based portability with minimal external dependencies
- **AI Integration:** OpenAI / Gemini API via **Vercel AI SDK** (multimodal extraction + Bring Your Own Key support)
- **Spec & Testing Workflow:** **SpecKit** & **`speckit-tasks`** for spec-driven task breakdown and Test-Driven Development (TDD)

## 3. Architecture
- **Client Layer:** Desktop-first Single Page Application (SPA) / PWA communicating via REST API and persistent WebSocket connections, structured around the **Courses → Topics → Assignments** navigation hierarchy.
- **API Gateway / Service Layer:** Express.js router handling authentication (JWT), hierarchical workspace management, multimodal file parsing, and AI prompt orchestration.
- **Realtime Engine:** Redis-backed WebSocket cluster ensuring low-latency state synchronization across active rooms.
- **Database Layer:** Relational DB (Neon Postgres) storing user profiles, academic hierarchy (**Courses → Topics → Assignments**), rubrics, versioned documents, optional encrypted BYOK credentials, and activity logs.

## 4. Key Features
- **Academic Hierarchy (`Courses → Topics → Assignments`):** Structured organization for student group projects so every assignment houses its own rubrics, discussions, tasks, and schedule.
- **Desktop-First Three-Pane Autopilot Workspace & PWA:** Wide-screen multi-pane productivity layout for managing assignment rubrics, chat logs, and shared schedules side-by-side, with offline caching and cross-device PWA installability.
- **Conflict-Free Calendar Synchronization:** Universal `.ics` export/import and one-click Google Calendar deep links to prevent scheduling collisions across team members.
- **Live Collaborative Workspace:** Real-time multi-user document editing and canvas sketching with live presence/cursors.
- **Multimodal AI Brief Parsing, Workload Splitting & Sprint Planner:** Upload assignment brief PDFs or screenshots for automatic requirement/deadline extraction, team workload splitting, and instant catch-up summaries.
- **Bring Your Own Key (BYOK) Multi-Provider AI:** Multi-provider support (OpenAI, Gemini, etc.) via Vercel AI SDK with local or encrypted server-side key storage.
- **Resource Hub:** Centralized repository for sharing code snippets, architecture diagrams, and external links.

## 5. Hackathon Development Roadmap

### Phase 1: Figma Design & UX Wireframing
- Create core UI/UX wireframes and mockups in Figma for the **desktop-first three-pane autopilot layout**, the **Courses → Topics → Assignments** hierarchy navigation, live collaborative workspace, and AI sprint planner.
- Review and approve the design layout before moving into implementation.

### Phase 2: Minimal Working Base Project & SpecKit Initialization
- Initialize the GitHub repository and configure the Astro frontend and Express.js backend.
- Establish basic routing, TypeScript/Tailwind CSS configuration, initial Prisma schema for **Courses → Topics → Assignments**, and test runner setup.
- **SpecKit & TDD Setup:** Initialize **SpecKit** to define core MVP specifications and generate atomic tasks via **`speckit-tasks`**. Write failing baseline tests (API health check, DB connection, and core hierarchy models) before implementing the minimal skeleton logic.

### Phase 3: Immediate Skeleton Deployment to Heroku via Docker
- Create a multi-stage `Dockerfile`, `docker-compose.yml`, and `heroku.yml` deployment manifest.
- Ensure all baseline `speckit-tasks` tests pass locally inside the Docker container.
- Connect the GitHub repository to Heroku (using GitHub Student credits) and deploy the minimal skeleton immediately to validate the CI/CD and container hosting pipeline early.

### Phase 4: Iterative Feature Development (Spec-Driven TDD)
Before building each module below, run **SpecKit** to draft the feature spec and break it down into **`speckit-tasks`**, following a strict **Red → Green → Refactor** TDD loop before deploying to Heroku:

- **4.0 Desktop-First Three-Pane Autopilot Workspace, Hierarchy & PWA Capabilities**
  - **SpecKit / TDD:** Generate `speckit-tasks` and write unit/integration tests for **Courses → Topics → Assignments** CRUD operations, three-pane state persistence, and PWA service worker caching.
  - **Implementation:** Build the desktop-first responsive three-pane interface for managing assignment rubrics, chat logs, and shared schedules side-by-side, plus PWA manifest, install prompt, and offline resilience.

- **4.0b Conflict-Free Calendar Synchronization**
  - **SpecKit / TDD:** Generate `speckit-tasks` and write tests verifying valid RFC 5545 `.ics` file generation, date/timezone parsing, and scheduling conflict detection logic.
  - **Implementation:** Implement shared schedule syncing with universal `.ics` export/import and one-click Google Calendar deep links so teammates can add milestones and deadlines without collisions.

- **4.1 Real-Time Collaboration & WebSockets**
  - **SpecKit / TDD:** Generate `speckit-tasks` and write WebSocket integration tests covering room join/leave events, Redis pub/sub sync, and concurrent document/canvas state updates.
  - **Implementation:** Implement persistent Socket.io connections backed by Redis for low-latency room synchronization, live cursor/presence indicators, and collaborative document editing & canvas sketching.

- **4.2 Multimodal AI Brief Parsing, Workload Splitting & Sprint Planner**
  - **SpecKit / TDD:** Generate `speckit-tasks` and write mocked AI pipeline tests validating structured JSON extraction from PDFs/screenshots, fair task distribution logic, and summary formatting.
  - **Implementation:** Integrate OpenAI / Gemini multimodal orchestration to parse uploaded assignment brief documents (PDFs) and screenshots, split workloads across team members, extract actionable sprint tasks, and generate instant catch-up summaries of chat logs and document updates.

- **4.3 Bring Your Own Key (BYOK) Multi-Provider AI Feature (Vercel AI SDK)**
  - **SpecKit / TDD:** Generate `speckit-tasks` and write security/routing tests verifying AES-256-GCM encryption/decryption, zero raw-key leakage in API responses/logs, provider switching, and fallback behavior.
  - **Implementation:** Allow users to configure and use their own API keys across multiple AI providers (OpenAI, Gemini, etc.) via the Vercel AI SDK, supporting both client-side browser `localStorage` and optional server-side encrypted storage.
  - **Key Management & UX:** Dedicated settings panel for adding, validating (test ping), updating, and revoking personal API keys.
  - **Security & Storage:** Encrypt user-provided keys at rest in Neon Postgres (AES-256-GCM via server-side secret) or keep them strictly in browser `localStorage` / ephemeral session memory; never expose raw keys in client responses or logs.
  - **Request Routing & Fallback:** Route AI calls through the active user's key when configured, with clear error handling for invalid/quota-exceeded keys and optional fallback to a workspace default key with usage limits.
  - **Privacy & Isolation:** Scope AI usage and logs per user so keys remain isolated across teams and participants.

- **4.4 Resource Hub & Final Polish**
  - **SpecKit / TDD:** Run the full `speckit-tasks` verification suite and end-to-end smoke tests across all modules.
  - **Implementation:** Build the centralized repository for code snippets, architecture diagrams, and external links, verify end-to-end flows on the live Heroku deployment, and prepare the final demo.