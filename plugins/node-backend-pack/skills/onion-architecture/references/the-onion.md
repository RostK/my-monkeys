# The onion — rings, trace, and recipes

The concentric rings and the roles in each, a worked request trace, and step-by-step recipes. Roles are
named, not placed: for one possible folder layout see [worked-example.md](worked-example.md). Dependencies point **inward**: an outer ring may call any inner ring; an inner ring never
imports an outer one. (The canonical statement of that rule — Palermo's tenets, Martin's Dependency
Rule — is in the skill README.)

## The four rings

```
            ┌──────────────────────────────────────────────────────────┐
            │  PRESENTATION   each module's routes                      │   Fastify plugins
            │  ┌────────────────────────────────────────────────────┐  │
            │  │  INFRASTRUCTURE                                     │  │
            │  │   adapters          (port implementations)         │  │
            │  │   composition root  (Container) + platform services│  │
            │  │   DB access         (schema, client, migrations)   │  │
            │  │  ┌──────────────────────────────────────────────┐  │  │
            │  │  │  APPLICATION                                 │  │  │
            │  │  │   each module's service        (use-cases)   │  │  │
            │  │  │   each module's repository     (data access) │  │  │
            │  │  │  ┌────────────────────────────────────────┐  │  │  │
            │  │  │  │  DOMAIN CORE                           │  │  │  │
            │  │  │  │   contracts           (Zod)            │  │  │  │
            │  │  │  │   ports               (interfaces)     │  │  │  │
            │  │  │  │   pure domain logic                    │  │  │  │
            │  │  │  └────────────────────────────────────────┘  │  │  │
            │  │  └──────────────────────────────────────────────┘  │  │
            │  └────────────────────────────────────────────────────┘  │
            └──────────────────────────────────────────────────────────┘
```

**Domain core** — your shared contracts/ports package. The Zod contracts and the
adapter *interfaces* — the ports (e.g. `LLMProvider`, `GitHubClient`, `GitClient`,
`SecretsProvider`). Plus the pure domain core — framework-free logic whose only side effects
arrive through injected ports. Imports `zod` and nothing else infrastructural.

**Application** — one folder per module. `service.ts` orchestrates a use-case (it takes a `Container`,
calls the repository, pulls adapters off the Container, may call the pure core). `repository.ts` is the
data-access facade — the **only** layer that touches the DB for that domain — composing query modules
under `repository/` split by aggregate.

**Infrastructure** — the outer ring that *implements* the ports and wires everything. The adapters are
the concrete port implementations (e.g. an Octokit GitHub client, a simple-git client, an OpenAI
provider, a local secrets provider). The platform services are the Container (composition root), a job
runner, an event/SSE bus, the shared error types, config. DB access is the Drizzle schema, client, and
migrations.

**Presentation** — each module's `routes.ts`, a Fastify plugin doing schema-first validation and
delegating to the service, registered once — through a module registry or by explicit registration in
the app bootstrap (equivalent options).

## Why it is an *onion*, not just layers

The defining move: a **port is declared in the innermost ring and implemented in the outermost**. For
example `LLMProvider` is a port in the shared package (core), while
`OpenAIProvider`/`AnthropicProvider` are adapters (infrastructure). The application (a
service) depends on the **interface**, and the **Container** injects the concrete at the edge:

```ts
// service.ts (application) — depends on the PORT, resolves via the Container
const llm = await this.container.llm(job.provider);   // LLMProvider, not OpenAIProvider
const result = await runJob({ input, llm, /* … */ });
```

Tests substitute a mock through the Container's override slot without touching the service — that
substitutability is the whole point of the inversion.

## A request trace (an order submission)

1. **Presentation** — the orders module's routes receive `POST /orders/:id/submit`. Zod
   `params`/`body` contracts validate it (422 before the handler). It resolves the tenant key from
   the request context and calls `new OrderService(app.container).submit(...)`.
2. **Application** — `OrderService` (`service.ts`) loads the order via its `OrderRepository`, applies
   the business rules, and records the state transition.
3. **Infrastructure (via ports)** — for any external effect it pulls adapters off the **Container**
   (e.g. `await container.payments()` or `await container.github()`), concrete implementations resolved
   from secrets there, and streams progress over `container.eventBus`.
4. **Domain core** — it calls a pure function from the core (e.g. `priceOrder(...)` /
   `validateTransition(...)`): a decision or computation with no I/O of its own; any side effect arrives
   through an injected port.
5. **Application → Infrastructure** — results persist through `OrderRepository` (the only Drizzle
   caller), scoped by the tenant key.
6. **Presentation** — the handler maps rows → a Zod-contract DTO (`helpers.ts: orderToDto`) and
   returns; Fastify serializes against the response contract.

Every arrow points inward or is mediated by the Container. No ring reaches around another.

## Recipe — add a new module

Say you add a module (CRUD over a simple resource):

1. A module folder with `routes.ts`, `service.ts`, `repository.ts` (+ `helpers.ts` for DTO mapping). Relative
   imports carry `.js`.
2. Add the request/response shapes as Zod contracts in your shared package (or reuse).
   These are the boundary type *and* the DTO type.
3. `repository.ts`: a `<Name>Repository` class taking `Db`; all `drizzle-orm` + DB-schema use lives
   here, every query filtered by the tenant key (`where(eq(<table>.<tenantKey>, tenantId))`).
4. `service.ts`: a `<Name>Service` taking `Container`. Business rules here; data via the repository;
   any external call via a Container adapter. Throw `NotFoundError` etc. from the shared error types.
5. `routes.ts`: a Fastify plugin — declare contracts in the route `schema`, the request context for the
   tenant key, delegate to the service, map rows → contract DTO before returning.
6. Register once: add the module to the module registry, or register it explicitly in the app
   bootstrap — equivalent options; use whichever the project already has. No barrel file is required.

If the module needs a brand-new external dependency, do the adapter recipe **first**.

## Recipe — add a new adapter / port

Say the product needs to send Slack notifications:

1. **Port (core)** — add an interface to your shared package's ports:
   ```ts
   export interface SlackClient {
     postMessage(channel: string, text: string): Promise<{ ts: string }>;
   }
   ```
2. **Implementation (infrastructure)** — a Slack adapter implements `SlackClient` using the
   Slack SDK; it imports the port + its SDK + the shared error types, nothing else.
3. **Wire it in the composition root** — add `slack?: SlackClient` to `ContainerOverrides` and a lazy
   getter on `Container` that resolves the token via `this.secrets.get('SLACK_TOKEN')` (mirroring the
   `github()` getter).
4. **Mock** — add a `SlackClient` mock next to the other adapter mocks so the test-app bootstrap injects it;
   unit tests never hit the network.

Now any service depends on the **interface** and gets the concrete from `container.slack` — the new
capability obeys the inward rule from day one.

## The pure core — the reference ring

The domain core is the cleanest ring: pure modules (an algorithm, a decision function, a state machine)
that import only your shared contracts and `zod`. It has **no** Fastify, DB, HTTP, or filesystem
dependency — its side effects arrive exclusively through injected ports. Treat it as the yardstick: if
a change would make the core import anything from an outer ring (routes, adapters, DB, platform services), the
change belongs in the application ring instead.
