| 8 | `node-backend.container-bypass` | | 7 | `node-backend.impure-domain` | | 6 | `zod.unvalidated-boundary` | | 5 | `zod.forked-contract` | | 4 | `node-backend.destructive-migration` | | 3 | `node-backend.unscoped-tenant-query` | | 2 | `core.missing-authz` | | 1 | `core.leaked-secret` | # Severity rubric & the critical gate

Four levels. **Only `critical` blocks** the push / PR; the rest are reported and pass. Keep the
bar predictable — severity comes from the routed skills' own "Architecture smells" lists and the
engineering-paved-path:security skill's checklist, not from taste.

## critical — blocks the gate

Ships broken, unsafe, or irreversible behavior. If a finding is critical, the diff cannot be
pushed until it's fixed and the review re-run. The canonical critical set:

| # | Rule id | Critical finding | Source skill(s) |
|---|---|---|---|
| 1 | `core.leaked-secret` | A secret committed, logged, or reaching a `"use client"` module graph / client bundle | engineering-paved-path:security, engineering-paved-path:frontend-ui-architecture, engineering-paved-path:onion-architecture |
| 2 | `core.missing-authz` | An endpoint missing authorization, or open to injection / IDOR | engineering-paved-path:security, engineering-paved-path:fastify-best-practices |
| 3 | `node-backend.unscoped-tenant-query` | A database query **not scoped by the project's tenant key** (whatever column or mechanism the project uses to separate tenants) — cross-tenant data leak | engineering-paved-path:onion-architecture, engineering-paved-path:drizzle-orm-patterns |
| 4 | `node-backend.destructive-migration` | A hand-edited migration, or a destructive migration (drop/narrow) risking data loss | engineering-paved-path:postgresql-table-design, engineering-paved-path:drizzle-orm-patterns |
| 5 | `zod.forked-contract` | A forked / out-of-sync shared contract copy (one vendored copy drifting from another) | engineering-paved-path:onion-architecture, engineering-paved-path:zod |
| 6 | `zod.unvalidated-boundary` | Boundary validation dropped — no schema-first route, or no `safeParse` on LLM/external output | engineering-paved-path:zod, engineering-paved-path:onion-architecture |
| 7 | `node-backend.impure-domain` | A pure-domain/engine module importing from an outer framework / infrastructure ring — engine purity broken | engineering-paved-path:onion-architecture |
| 8 | `node-backend.container-bypass` | A secret read via `process.env` instead of the app's secret store, or a `new Adapter(...)` bypassing the container | engineering-paved-path:onion-architecture, engineering-paved-path:security |

These map directly to the project's stated invariants (your project docs' do-not-touch list,
the engineering-paved-path:onion-architecture skill's smells, the engineering-paved-path:security
checklist). Treat the list as the floor — a genuinely equivalent data-loss / auth-bypass /
secret-leak issue not listed here is still critical; give it the id of the closest row.

**Rule ids are stable.** Each row's id has the form `<owner>.<kebab-name>`: `core` for the two
security rows, otherwise the pack the row belongs to. An id is never renamed, so a
`review.waivers` entry in a project's `.claude/engineering.json` keeps working across releases.
Every critical finding in the report carries its row's id.

## Project rules and this rubric

The routed skills are defaults; the project's own instructions (`CLAUDE.md`, `AGENTS.md`,
`.claude/rules/*.md`, read in procedure step 1.5) outrank them. Apply this **before** assigning
a severity:

- A routed skill's finding that **contradicts an applicable project instruction** is not a
  finding of any severity: not critical, not high, not low. It is not counted. It may be listed
  under the informational line "Project rule overrides skill default", naming the rule's file.
- This covers **conventions only**: layout, naming, structure, style (for example a per-feature
  `index.ts` the skill expects and the project forbids).
- The instruction must apply to the changed file (path scoping; the most specific path wins
  when two instructions disagree) and speak to the convention in question. A rule that is
  silent or only loosely related overrides nothing. An override always names the rule's file.
- **Rows 1–2 are exempt.** A leaked secret, or an endpoint missing authorization or open to
  injection / IDOR, stays `critical` and keeps blocking even when a project instruction appears
  to permit it. The finding names the conflicting project rule and its file, so that a person
  decides. It is never moved to the informational line.

## Waivers (`review.waivers`)

A person can accept one exception to a critical rule in the project's committed
`.claude/engineering.json`:

```json
{ "rule": "core.missing-authz", "match": "apps/api/src/routes/health.ts", "reason": "public liveness probe, returns no data" }
```

- A critical finding whose rule id equals `rule` and whose file matches `match` (a glob or a list
  of globs, against the repository-relative path) is **waived**: it is listed under "Waived
  criticals" with the reason and is not counted.
- The same rule in a file the entry does not match still counts and still blocks.
- An entry whose `rule` is not an id in the table above, or whose `reason` is empty, waives
  nothing and is reported as an ignored waiver.
- Waivers apply to every row, rows 1–2 included. A project *convention* still cannot override
  rows 1–2 (above); a named, reasoned waiver that passed review is the person deciding.
- The reviewer never adds a waiver on its own to get past a block. It writes one only when the
  user asks for that specific exception.

## major — gate-weakening config change, reported prominently, never blocks

A change to `.claude/engineering.json` that weakens the review gate:

| Change | Why it is reported |
|---|---|
| lowers `review.gate` (`enforce` → `ask` or `off`, `ask` → `off`) | fewer commands are stopped |
| removes an entry from `review.gatedCommands` (or sets it to `[]`) | that command is no longer gated |
| adds a `review.routing` row with `mode: "replace"` and `skills: []` | its files are no longer reviewed |
| adds a `review.waivers` entry | a critical rule no longer counts for its files |

Each such change is one `major` finding, listed in its own MAJOR section of the report, above
high / medium / low. It never counts toward the verdict: a team may decide to weaken its own
gate, and the review makes that decision visible instead of blocking it.
`.claude/engineering.json` is always reviewed; no routing row can skip it.

## high — fix before merge, does not block

Real defects that don't ship unsafe behavior: a logic bug, a missing error path, an `any` that
defeats a boundary type, a React effect with a wrong/missing dependency, business logic or data
fetching sitting in a component body, a route returning a raw DB row instead of a contract DTO.

## medium — should fix

Maintainability and correctness-adjacent: a cross-feature deep import, a junk-drawer
`utils.ts`, prop-drilling a composition would remove, a missing test for new branching logic,
an N+1 query, a non-schema-first `.parse` in a handler.

## low — nit

Naming, placement, formatting, a redundant comment, a micro-simplification. Report at most a
handful; don't pad.

## Counting & recording

- The gate verdict is **`blocked` iff `criticalCount > 0`**, else `clean`.
- Dedup first: the same underlying issue flagged by two skills counts once (highest severity).
- Then drop what a project rule overrides (section above). Overridden items are not counted;
  exempt rows 1–2 are.
- Then apply `review.waivers`: waived criticals are listed, not counted. `major` findings are
  never counted.
- Record with the helper so the hash is authoritative:
  `node "${CLAUDE_PLUGIN_ROOT}/skills/pr-self-review/hooks/pr-gate.mjs" record --verdict <clean|blocked> --criticals <N>`
- Re-run `record` after any fix — it re-stamps the current content of the scope, otherwise the
  gate treats the review as stale. Committing the reviewed content unchanged does not make it
  stale.
- `record` prints the base it used. If no base resolves it writes nothing and exits non-zero:
  report its message (set `review.baseBranch` or `PR_SELF_REVIEW_BASE`) instead of claiming a
  recorded verdict.
