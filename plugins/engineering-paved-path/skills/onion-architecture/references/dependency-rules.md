# Dependency rules — the import matrix

The inward dependency rule, made enforceable. This is the heart of the skill: **source-code
dependencies may only point inward**, and the mechanism that lets an inner ring *use* an outer
capability without depending on it is **a port defined in the core and implemented outside**, injected
by the Container. (Theory + sources: the canonical onion/hexagonal literature — Palermo, Martin,
Cockburn; see the skill README.)

## The one rule

> An outer ring may import and call any inner ring. **An inner ring must never import an outer ring.**

Outer → inner (allowed): a route imports its service; a service imports a contract; an adapter
implements a port. Inner → outer (a violation): a contract importing Drizzle; the domain core
importing Fastify; a service `new`-ing a concrete adapter.

The Container is the single licensed exception: as the **composition root** it sits at the outermost
edge and is *allowed* to import every concrete thing, because its only job is to wire them together
and hand inner rings their dependencies as interfaces.

## The matrix

| Ring / file | May import | Must NOT import | Why |
|---|---|---|---|
| **A module's `routes.ts`** (presentation) | its own `service.ts`; your shared contracts; the shared error types; the request-context helper; Fastify types | `drizzle-orm` / the DB schema; an adapter implementation; another module's internals; the domain core directly | routes are thin glue; data + orchestration belong to the service |
| **A module's `service.ts`** (application) | `Container` (type); its `repository.ts`; your shared contracts + ports; the domain core; the shared error types; own `helpers`/`constants` | `drizzle-orm` / the DB schema (no queries); a concrete adapter class; `fastify` types; a sibling module's service/repository | business logic depends on abstractions, never on infrastructure or HTTP |
| **A module's `repository.ts`** (+ its per-aggregate query modules) | the DB client, schema, and row types; `drizzle-orm`; your shared contracts | a service; an adapter; `fastify` | the single home for persistence; **the only ring that imports Drizzle** |
| **An adapter** (infrastructure) | its SDK (octokit, simple-git, openai…); the port interface from your shared package; the shared error types | a module's service/repository; `fastify` | an adapter *implements* a port and knows nothing about callers |
| **The composition root** (Container) | everything concrete — adapters, module repositories, config, db | — | the licensed wiring point; the **only** place that names concrete implementations |
| **Your shared package** (domain core) | `zod`; other shared contracts | Drizzle; Fastify; adapters; any SDK; anything outside the shared package | the core must compile and run with zero infrastructure |
| **The domain core** (pure) | your shared contracts; `zod`; its own internals | **any outer ring** (routes, adapters, DB, platform services); Fastify; a DB client; `fs`; SDKs | proves the core is framework-free; its only side effects come through injected ports |

## Ports and the Container

A **port** is a plain TypeScript interface in your shared package — e.g. `LLMProvider`,
`GitHubClient`, `GitClient`, `SecretsProvider`, `Embedder`, `CodeIndex`, `AuthProvider`. Its
**adapter** is the concrete class in the infrastructure ring. The application depends on the port; the
Container resolves the adapter:

```ts
// application: depends on the interface
async runJob(/* … */) {
  const llm = await this.container.llm(job.provider);    // resolves OpenAIProvider | AnthropicProvider
  const gh  = await this.container.github();              // resolves OctokitGitHubClient (throws if no token)
}
```

The Container constructs adapters **lazily** and caches them, resolving secrets through
`SecretsProvider` at the edge — callers never see `process.env`. `ContainerOverrides` lets tests swap
any port for a mock without changing a single line of application code; that substitutability *is* the
return on the inversion.

### Cross-cutting data access

A module must not import another module's repository. Expose shared repositories on the Container
instead — e.g. `container.<a>Repo`, `container.<b>Repo` — constructed in the composition root. So a
service reads another aggregate via `container.<a>Repo`, never via
`import … from '../<other>/repository.js'`. If two modules need the same data access, lift it onto the
Container; do not reach sideways.

## Common violations and the fix

- **A query in a service** (`db.select()...` or `import { eq } from 'drizzle-orm'` in `service.ts`)
  → move it into `repository.ts` (or a `repository/<aggregate>.repo.ts`) and call it from the service.
- **`new OpenAIProvider(key)` in a service** → resolve `await container.llm('openai')`; let the
  Container own construction + secret lookup + caching.
- **`process.env.OPENAI_API_KEY` anywhere but the Container/secrets adapter** → `container.secrets.get('OPENAI_API_KEY')`.
- **`import { <Other>Service } from '../<other>/service.js'` in another module** → expose what's needed
  as a repository/adapter on the Container, or call the HTTP API; don't couple modules directly.
- **A Fastify type in the domain core or a shared contract** → the inner ring is reaching out; move
  the framework-dependent code to the application/presentation ring.
- **An inline `fetch`/SDK call in application code** → define a port, implement it as an
  adapter, wire it in the Container; only then call it from the service.

## Enforcement notes

If your project ships **no ESLint boundaries rules**, these constraints are enforced by **review +
this skill**, not a linter — do not add `eslint-plugin-boundaries` or `dependency-cruiser` config
unprompted. Two cheap manual checks when reviewing a module:

- grep the module's routes and service files for `drizzle-orm` and the DB-schema import → should be
  empty.
- grep the module's folder for relative imports reaching into a *sibling* module → should be empty
  (the Container is the sanctioned sharing point).

The exact commands for one layout are in [worked-example.md](worked-example.md).
