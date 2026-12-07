# Worked example — one possible layout

This file is a **worked example: one possible layout** of the onion pattern, taken from a single
Fastify + Drizzle application. Nothing here is a rule. The pattern itself — the roles and the direction
of their dependencies — is stated in [../SKILL.md](../SKILL.md) and the other reference files; the
paths, file names, and identifiers below are just one way to give those roles a home. If your project
names or places them differently, your project's layout wins.

## Role → where it lives in this example

| Role | In this example |
|---|---|
| **Composition root** | `platform/container.ts` — a `Container` class with lazy getters and a `ContainerOverrides` type for tests |
| **Ports** (adapter interfaces) | `shared/adapters.ts` — plain TS interfaces (`LLMProvider`, `GitHubClient`, `GitClient`, `SecretsProvider`, …) |
| **Contracts** (Zod) | `shared/contracts/*` |
| **Adapters** (port implementations) | `adapters/<kind>/<impl>.ts` (e.g. `adapters/github/octokit.ts`, `adapters/llm/openai.ts`, `adapters/secrets/local.ts`); mocks in `adapters/mocks.ts` |
| **Repository** | `modules/<name>/repository.ts` (+ `modules/<name>/repository/<aggregate>.repo.ts`) |
| **Tenant key** | the `workspace_id` column (`workspaceId` in TypeScript), resolved per request by `getContext()` |
| **Module registry** | `modules/index.ts` — one import + one `app.register` per module |
| **Service** (use-cases) | `modules/<name>/service.ts` |
| **Routes** (presentation) | `modules/<name>/routes.ts` |
| **Shared error types** | `platform/errors.ts` (`AppError`, `NotFoundError`, `ValidationError`, `ConfigError`) |
| **DB schema / client / row types** | `db/schema.ts`, `db/client.ts`, `db/rows.ts` |
| **Pure domain core** | `core/*` |

## The four rings as folders

```
            ┌──────────────────────────────────────────────────────────┐
            │  PRESENTATION   modules/<name>/routes.ts                  │   Fastify plugins
            │  ┌────────────────────────────────────────────────────┐  │   (registered in
            │  │  INFRASTRUCTURE                                     │  │    modules/index.ts)
            │  │   adapters/*      (port implementations)           │  │
            │  │   platform/*      (Container, jobs, sse…)          │  │
            │  │   db/*            (schema, client, migrations)     │  │
            │  │  ┌──────────────────────────────────────────────┐  │  │
            │  │  │  APPLICATION                                 │  │  │
            │  │  │   modules/<name>/service.ts    (use-cases)   │  │  │
            │  │  │   modules/<name>/repository.ts (data access) │  │  │
            │  │  │  ┌────────────────────────────────────────┐  │  │  │
            │  │  │  │  DOMAIN CORE                           │  │  │  │
            │  │  │  │   shared/contracts/*  (Zod)            │  │  │  │
            │  │  │  │   shared/adapters.ts  (ports)          │  │  │  │
            │  │  │  │   core/*  (pure domain logic)          │  │  │  │
            │  │  │  └────────────────────────────────────────┘  │  │  │
            │  │  └──────────────────────────────────────────────┘  │  │
            │  └────────────────────────────────────────────────────┘  │
            └──────────────────────────────────────────────────────────┘
```

## Module registration in this example

This application uses a **registry module**: `modules/index.ts` imports each module's route plugin and
registers it, so adding a module is one import + one `app.register` there.

```ts
// modules/index.ts — the module registry
import { ordersRoutes } from './orders/routes.js';
import { labelsRoutes } from './labels/routes.js';

export async function registerModules(app: FastifyInstance) {
  await app.register(ordersRoutes, { prefix: '/orders' });
  await app.register(labelsRoutes, { prefix: '/labels' });
}
```

The equivalent **explicit registration** has no registry file: the app bootstrap registers each module
itself. Either satisfies the pattern — the module is registered exactly once, in one known place.

```ts
// app.ts — explicit registration, no registry module
await app.register(ordersRoutes, { prefix: '/orders' });
await app.register(labelsRoutes, { prefix: '/labels' });
```

## The request trace, with this example's names

The role-level trace is in [the-onion.md](the-onion.md). With this layout's names filled in:

1. `modules/orders/routes.ts` receives `POST /orders/:id/submit`, validates with the Zod contracts from
   `shared/contracts/*`, resolves `getContext()` → `{ workspaceId, userId }`, and calls
   `new OrderService(app.container).submit(...)`.
2. `modules/orders/service.ts` loads the order through `OrderRepository`, pulls adapters off the
   `Container` from `platform/container.ts` (their interfaces come from `shared/adapters.ts`), and calls
   a pure function in `core/*`.
3. `modules/orders/repository.ts` persists the result; every query carries
   `where(eq(t.orders.workspaceId, workspaceId))`, i.e. it is scoped by `workspace_id`.
4. The handler maps rows → a contract DTO (`helpers.ts: orderToDto`) and returns.

## The recipes, with this example's names

- **New module** — create `modules/<name>/{routes.ts, service.ts, repository.ts}` (+ `helpers.ts`), add
  contracts under `shared/contracts/*`, scope every query by `workspace_id`, then add one import + one
  `app.register` to `modules/index.ts`.
- **New adapter / port** — add the interface to `shared/adapters.ts`, implement it in
  `adapters/<kind>/<impl>.ts`, add it to `ContainerOverrides` + a lazy getter in
  `platform/container.ts` (resolving its secret there), and add a mock to `adapters/mocks.ts` so tests
  inject it via `buildApp({ overrides })`.

## The manual checks, with this example's paths

- `grep -n "drizzle-orm\|db/schema" modules/<m>/routes.ts modules/<m>/service.ts` → should be empty.
- `grep -rn "from '\.\./" modules/<m>/` for imports reaching into a *sibling* module → should be empty.
