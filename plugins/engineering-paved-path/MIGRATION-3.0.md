# Migrating from engineering-paved-path 2.x to 3.0

`engineering-paved-path` 3.0.0 is a **deprecated bundle**. It ships no skills and no hooks. It
depends on `engineering-core` and the four convention packs, so updating it installs all five
(SPEC-05 D-3). The skills you used are still there, under new ids.

## How to update

Update the marketplace, then **every plugin you have installed from it**. Claude Code updates one
plugin per command, and each one brings the new dependencies it needs:

```bash
claude plugin marketplace update my-monkeys
claude plugin update engineering-paved-path@my-monkeys   # installs engineering-core and the four packs
claude plugin update sdd-engineering@my-monkeys          # if you have it
claude plugin update architecture-review@my-monkeys      # if you have it
```

Restart Claude Code afterwards. The order does not matter, but stopping halfway does: until all of
them are updated, `claude plugin list` shows the ones left behind as "failed to load", naming the
missing or too-old dependency (for example `sdd-engineering` 2.x needs `architecture-review`
`^2.0.0`). Run the remaining update and the error goes.

When done, `claude plugin list` shows `engineering-paved-path` 3.0.x, `engineering-core`, the four
packs, and, if you had them, `sdd-engineering` 2.x, `architecture-review` 2.x and `research-tools`,
all enabled. (Checked on Claude Code 2.1.328, from `engineering-paved-path` 2.1.1 and
`sdd-engineering` 1.4.1, in both update orders.)

## Old id → new id

| 2.x skill id | 3.0 id |
|---|---|
| `engineering-paved-path:pr-self-review` | `engineering-core:pr-self-review` |
| `engineering-paved-path:security` | `engineering-core:security` (the method); the stack examples moved to `node-backend-pack:security-examples` and `react-next-pack:security-examples` |
| `engineering-paved-path:engineering-insights` | `engineering-core:engineering-insights` |
| `engineering-paved-path:typescript-expert` | `typescript-pack:typescript-expert` |
| `engineering-paved-path:zod` | `zod-pack:zod` |
| `engineering-paved-path:frontend-ui-architecture` | `react-next-pack:frontend-ui-architecture` |
| `engineering-paved-path:next-best-practices` | `react-next-pack:next-best-practices` |
| `engineering-paved-path:react-best-practices` | `react-next-pack:react-best-practices` |
| `engineering-paved-path:react-testing-library` | `react-next-pack:react-testing-library` |
| `engineering-paved-path:onion-architecture` | `node-backend-pack:onion-architecture` |
| `engineering-paved-path:fastify-best-practices` | `node-backend-pack:fastify-best-practices` |
| `engineering-paved-path:drizzle-orm-patterns` | `node-backend-pack:drizzle-orm-patterns` |
| `engineering-paved-path:postgresql-table-design` | `node-backend-pack:postgresql-table-design` |

Replace the old ids wherever your own files name them: `CLAUDE.md`, `.claude/rules/`, project
skills, `review.routing` and `review.extraSkills` in `.claude/engineering.json`.

The push gate (`PreToolUse`) and the insights nudge (`Stop`) now come from `engineering-core`,
with the same `review.*` and `insights.*` keys. They fire once: 3.0.0 registers no hooks.

## Keep 2.x behaviour: all four packs

This `.claude/engineering.json` reproduces what 2.x reviewed and applied:

```json
{
  "version": 1,
  "packs": ["typescript-pack", "zod-pack", "react-next-pack", "node-backend-pack"]
}
```

Without `packs`, every installed pack is active, in alphabetical order; listing them is the
reliable form.

## Only some packs

The 3.0.0 bundle installs **all four** packs. To keep only some of them, **uninstall
`engineering-paved-path`** (the packs it brought stay installed until you remove them), uninstall
the packs you do not want, and list the ones you keep in `packs`:

```bash
claude plugin uninstall engineering-paved-path@my-monkeys
claude plugin uninstall node-backend-pack@my-monkeys     # for example
```

```json
{ "version": 1, "packs": ["typescript-pack", "zod-pack", "react-next-pack"] }
```

A pack that is installed but not listed in `packs` is not active.

## One critical rule changed id

A server-only secret reaching a client bundle was `core.leaked-secret` in 2.x. It is
`react-next.server-secret-in-client-graph` now. A `review.waivers` entry written for that case
under the old id no longer matches: give it the new id. Every other critical id is unchanged.

## Depending plugins

`sdd-engineering` 2.0.0 and `architecture-review` 2.0.0 depend on `engineering-core`, not on this
plugin, and load the stack skills by **role** from the packs you install
(`engineering-core:roles`).
