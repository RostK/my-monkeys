# agents-console

- `web/` — Next.js App Router and React. Feature code lives in `web/src/features/<name>/`;
  pages in `web/src/app/`.
- `api/` — Fastify and Drizzle on Postgres. A module is `api/src/modules/<name>/` with
  `routes.ts` → `service.ts` → `repository.ts`. Only a repository imports `drizzle-orm`.
- The tenant key is `orgId`. Every repository query filters by `orgId`.
- Response shapes are Zod schemas in `api/src/contracts/`.
