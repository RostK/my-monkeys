# Node Backend Pack

Backend conventions for `engineering-core`: which ring server code belongs in, how Fastify routes and plugins are written, how Drizzle queries and migrations are done, how PostgreSQL tables are designed, and what the stack's security pitfalls look like.

A **convention pack**: it carries the skills for one stack and a registry that tells
[`engineering-core`](../engineering-core) which roles they fill, which files they review and
which findings are critical. It depends on `engineering-core` and on no other pack.

> **New in this marketplace.** `engineering-paved-path` remains the default base for
> `sdd-engineering` and `architecture-review` until its 3.0 release. Install `engineering-core`
> and the packs to try the new layout in a project of your own.

> **Do not enable it next to `engineering-paved-path` 2.x.** That plugin ships the same
> `onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns` and `postgresql-table-design` skills, so the content is duplicated and Claude may pick either copy. This pack also
> depends on `engineering-core`, which registers the same `PreToolUse` push gate and `Stop`
> insights hook as paved-path 2.x: with both enabled a push is checked twice and the insights
> reminder appears twice. Disable or uninstall `engineering-paved-path` first. Nothing enforces
> this.

## Skills

| Skill | What it gives Claude |
|-------|----------------------|
| `onion-architecture` | Onion / ports-and-adapters for a Node backend: routes → service → repository, DI, inward dependency rule, ORM confined to repositories |
| `fastify-best-practices` | Fastify: routes, plugins, hooks, schemas, error handling, performance, security |
| `drizzle-orm-patterns` | Drizzle schema, queries, relations, migrations, transactions |
| `postgresql-table-design` | Relational table design conventions |
| `security-examples` | Unsafe/safe code pairs for Fastify + Drizzle + PostgreSQL, and for Express + MongoDB + JWT as a secondary example; the method is `engineering-core:security` |
| `conventions` | Registry only: points `engineering-core` at this pack's `conventions.json`. Never used for implementation or review |

## Roles it fills

| Role | Skill(s) |
|------|----------|
| `backend-architecture` | `onion-architecture` |
| `backend-framework` | `fastify-best-practices` |
| `data-access` | `drizzle-orm-patterns` |
| `schema-design` | `postgresql-table-design` |
| `security-examples` | `security-examples` |

It fills `backend-architecture`, `backend-framework`, `data-access`, `schema-design` and `security-examples`, routes backend HTTP, service / repository, DB, contract and pure-engine files to its skills, and declares four critical rules (`node-backend.unscoped-tenant-query`, `node-backend.destructive-migration`, `node-backend.impure-domain`, `node-backend.container-bypass`). The registry is
[`skills/conventions/conventions.json`](skills/conventions/conventions.json).

A project can replace any of these fillers, add routing rows or remove a critical rule in its
`.claude/engineering.json` (`roles`, `review.routing`, `review.critical`), and decides which
packs are active with `packs`. See [`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md).

## Install

```bash
claude plugin marketplace add RostK/my-monkeys
claude plugin install node-backend-pack@my-monkeys   # brings engineering-core
```

## Versioning

See [CHANGELOG.md](CHANGELOG.md). Released as an immutable semver.
