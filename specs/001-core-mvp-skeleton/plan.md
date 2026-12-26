# Implementation Plan: Core MVP Skeleton

## Tech Stack
- **Monorepo:** `npm workspaces` (`apps/web`, `apps/api`)
- **Frontend (`apps/web`):** Astro (static output), TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`)
- **Backend (`apps/api`):** Express.js, TypeScript (`tsx` dev, `tsc` build), Prisma ORM (`@prisma/client` + `prisma@^6.8.0`)
- **Database:** Neon Postgres (`DATABASE_URL`)
- **Testing:** Vitest + Supertest (`apps/api/tests/`)

## Project Structure
```text
synqronize/
├── package.json
├── .env.example
├── .gitignore
├── .specify/
├── specs/001-core-mvp-skeleton/
└── apps/
    ├── api/
    │   ├── package.json
    │   ├── tsconfig.json
    │   ├── vitest.config.ts
    │   ├── prisma/schema.prisma
    │   ├── src/
    │   │   ├── app.ts
    │   │   ├── server.ts
    │   │   └── lib/
    │   │       ├── prisma.ts
    │   │       └── hierarchyRepo.ts
    │   └── tests/
    │       ├── health.test.ts
    │       └── hierarchy.test.ts
    └── web/
        ├── package.json
        ├── tsconfig.json
        ├── astro.config.mjs
        └── src/
            ├── styles/global.css
            ├── layouts/BaseLayout.astro
            └── pages/index.astro
```
