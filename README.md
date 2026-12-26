# Synqronize

**Brief-first group project autopilot & personal study scheduler for university teams.**

Live App: [https://synqronize-58ae5e317e4c.herokuapp.com](https://synqronize-58ae5e317e4c.herokuapp.com)

---

## What It Does

1. **Drop an Assignment Brief** (PDF, DOCX, screenshot, or pasted rubric) — client-side document extraction + multimodal AI extracts the title, due date, grading weight, persisted rubric deliverables, and balanced sprint tasks.
2. **Review & Balance Workload (AI Studio)** — add teammates, balance hours fairly with an LPT (Longest Processing Time) scheduler, and launch with a 1-click team invite link.
3. **Execute in a 65/35 Workspace** — live Socket.IO task sync & presence, distinct per-member colors, unified Rubric & Deliverables checklist, **Live Report Progress Auditor** (Google Docs, Microsoft Word Online / university SharePoint public links, GitHub, or `.docx` upload), Team Workload breakdown, and Quick Links.
4. **Personal Weekly Timetable & Auto-Scheduler** — import your recurring class timetable from a screenshot, PDF, DOCX, `.ics` file, `Ctrl+V` paste, or EN/BM portal text. Incomplete sprint tasks assigned to you are automatically scheduled into real free time gaps around fixed classes, alongside a **Deadlines & Conflict Radar** with 1-click `Shift -24h` resolution and `.ics` export.
5. **Encrypted Multi-Provider BYOK AI** — connect Google Gemini, OpenAI, OpenRouter, Groq, DeepSeek, or xAI with AES-256-GCM encryption at rest and zero raw-key leakage, plus offline-ready PWA caching.

---

## Tech Stack

- **Frontend:** Astro 5, TypeScript, Tailwind CSS v4 (Warm Monochrome Flat Minimalist PWA)
- **Backend & Realtime:** Express 5, TypeScript, Socket.IO
- **Database & Auth:** Neon Postgres + Prisma ORM + Neon Auth (Google OAuth & Email/Password)
- **Deployment:** Multi-stage Docker container on Heroku (`Dockerfile` + `heroku.yml`)
- **Testing:** Vitest (API & Web unit/integration suites) + Playwright E2E

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env

# 3. Generate Prisma client & push schema
npm run db:generate
npx prisma db push --schema=apps/api/prisma/schema.prisma

# 4. Run API & Web dev servers
npm run dev:api
npm run dev:web
```

## Verification

```bash
npm run typecheck
npm run test
npm run build
npm run test:e2e
```
