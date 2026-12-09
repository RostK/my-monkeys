# Releases

This document is the release history of every plugin published from this marketplace: which
versions have shipped, when, and under which git tag. It follows the
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format — one top-level section per
plugin, versions newest-first — and this marketplace's plugins adhere to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each plugin also carries its own more detailed `plugins/<name>/CHANGELOG.md` with full
per-version release notes; the entries here are release-tracking summaries, cross-referenced to
the git tag (or pending tag) each version corresponds to.

For what a tag actually looks like — the two tag families, which one every real tag in this repo
uses, and how to cut one — see the **[README's "Tag grammar" section](README.md#tag-grammar)**.
That section is the single normative definition; it is not restated here.

## A note on the three backfilled tags

Three of the versions below shipped to `main` before a tag existed for them (the tag was cut
later, pointing at the historical commit that actually shipped the version — see
[`scripts/backfill-tags.sh`](scripts/backfill-tags.sh)). A maintainer created them with
`scripts/backfill-tags.sh --apply` and pushed the result; as of 2026-10-21 all seven tags cut so
far are on `origin`. Each affected entry below is marked **(backfilled tag)**.

## At a glance

All twenty-seven versions ever released, across all nine catalog plugins:

| Plugin | Version | Date | Tag | Status |
|---|---|---|---|---|
| `engineering-paved-path` | 1.0.0 | 2026-07-13 | `engineering-paved-path--v1.0.0` | tagged |
| `engineering-paved-path` | 1.0.1 | 2026-10-21 | `engineering-paved-path--v1.0.1` | tagged on merge |
| `engineering-paved-path` | 2.0.0 | 2026-12-05 | `engineering-paved-path--v2.0.0` | tagged on merge |
| `engineering-paved-path` | 2.0.1 | 2026-12-06 | `engineering-paved-path--v2.0.1` | tagged on merge |
| `engineering-paved-path` | 2.1.0 | 2026-12-06 | `engineering-paved-path--v2.1.0` | tagged on merge |
| `engineering-paved-path` | 2.1.1 | 2026-12-07 | `engineering-paved-path--v2.1.1` | tagged on merge; current |
| `engineering-core` | 1.0.0 | 2026-12-07 | `engineering-core--v1.0.0` | tagged on merge |
| `engineering-core` | 1.1.0 | 2026-12-09 | `engineering-core--v1.1.0` | tagged on merge; current |
| `typescript-pack` | 1.0.0 | 2026-12-07 | `typescript-pack--v1.0.0` | tagged on merge |
| `typescript-pack` | 1.1.0 | 2026-12-09 | `typescript-pack--v1.1.0` | tagged on merge; current |
| `zod-pack` | 1.0.0 | 2026-12-07 | `zod-pack--v1.0.0` | tagged on merge |
| `zod-pack` | 1.1.0 | 2026-12-09 | `zod-pack--v1.1.0` | tagged on merge; current |
| `react-next-pack` | 1.0.0 | 2026-12-07 | `react-next-pack--v1.0.0` | tagged on merge |
| `react-next-pack` | 1.1.0 | 2026-12-09 | `react-next-pack--v1.1.0` | tagged on merge; current |
| `node-backend-pack` | 1.0.0 | 2026-12-07 | `node-backend-pack--v1.0.0` | tagged on merge |
| `node-backend-pack` | 1.1.0 | 2026-12-09 | `node-backend-pack--v1.1.0` | tagged on merge; current |
| `research-tools` | 1.0.0 | 2026-07-13 | `research-tools--v1.0.0` | tagged |
| `architecture-review` | 1.0.0 | 2026-07-13 | `architecture-review--v1.0.0` | tagged |
| `architecture-review` | 1.1.0 | 2026-07-14 | `architecture-review--v1.1.0` | shipped before tagged; backfilled tag |
| `architecture-review` | 1.2.0 | 2026-12-05 | `architecture-review--v1.2.0` | tagged on merge; current |
| `sdd-engineering` | 1.0.0 | 2026-07-13 | `sdd-engineering--v1.0.0` | tagged |
| `sdd-engineering` | 1.1.0 | 2026-07-14 | `sdd-engineering--v1.1.0` | shipped before tagged; backfilled tag; **superseded by 1.1.1** |
| `sdd-engineering` | 1.1.1 | 2026-07-14 | `sdd-engineering--v1.1.1` | shipped before tagged; backfilled tag |
| `sdd-engineering` | 1.2.0 | 2026-10-21 | `sdd-engineering--v1.2.0` | tagged on merge |
| `sdd-engineering` | 1.3.0 | 2026-12-05 | `sdd-engineering--v1.3.0` | tagged on merge |
| `sdd-engineering` | 1.4.0 | 2026-12-06 | `sdd-engineering--v1.4.0` | tagged on merge |
| `sdd-engineering` | 1.4.1 | 2026-12-07 | `sdd-engineering--v1.4.1` | tagged on merge; current |

## engineering-paved-path

### [2.1.1] - 2026-12-07 — current

**Tag:** `engineering-paved-path--v2.1.1` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The bundled config reader is synced to reader version 2, which also reads the `packs`, `roles` and
`review.critical` keys that `engineering-core` uses (SPEC-05). This plugin does not act on them, and
nothing else changes. Shipped alongside the first release of `engineering-core` and the four packs.

### [2.1.0] - 2026-12-06

**Tag:** `engineering-paved-path--v2.1.0` — cut by the `Tag on merge` workflow when this version lands
on `main`.

Reads the project config file `.claude/engineering.json` (SPEC-04; reference
`docs/ENGINEERING-CONFIG.md`): the push gate takes its mode, base branch and gated commands from it
(GitLab's `glab mr create` can now be gated), `pr-self-review` adds project review skills, routing rows
and critical-rule waivers, and the insights hook can be turned off or pointed at one file,
`.claude/rules/` or ADRs. Environment variables still win over the file, and with no file nothing
changes. The critical rows of the severity rubric gain stable rule ids, and a config change that
weakens the gate is reported as `major`. Shipped alongside `sdd-engineering` 1.4.0.

### [2.0.1] - 2026-12-06

**Tag:** `engineering-paved-path--v2.0.1` — cut by the `Tag on merge` workflow when this version lands
on `main`.

Three statements in `security` corrected against their OWASP sources: password hashing order is
Argon2id, then scrypt, then bcrypt for systems that have neither; ASVS 5.0 Level 1 asks for passwords
of 8 or more characters, 15 recommended, with the breached-password check at Level 2; and the note on
the 2025 Top 10 no longer says A03 replaced Injection. The `pr-self-review` README now names the
`env` block of the project's `.claude/settings.json` as a place to set the gate mode.

### [2.0.0] - 2026-12-05

**Tag:** `engineering-paved-path--v2.0.0` — cut by the `Tag on merge` workflow when this version lands
on `main`.

**BREAKING:** `git push`, `gh pr create` and `gh pr merge` are now denied on an un-reviewed, stale
or blocked diff. The push gate was documented in 1.x but never registered; it is now registered for
the `Bash` and `PowerShell` tools and enforces by default. `PR_SELF_REVIEW_GATE=off` restores the old
behaviour and `ask` asks instead of denying.

Also in this release: project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win over a
skill on conflict, except for a leaked secret or an endpoint missing authorization; `pr-self-review`
loads its routed skills for every review and reports them per bucket; `zod` targets Zod 4;
`security` teaches a stack-neutral method with three per-stack example files; `onion-architecture`
states the pattern by role. Shipped alongside `architecture-review` 1.2.0 and `sdd-engineering` 1.3.0,
which move their dependency range to `^2.0.0`.

### [1.0.1] - 2026-10-21

**Tag:** `engineering-paved-path--v1.0.1` — cut by the `Tag on merge` workflow when this version lands
on `main`.

The `engineering-insights` Stop hook no longer blocks the first stop of a session that changed no
code: in a git repo it waits until the session has written a file or made a commit since it started
(older work-in-progress, pulls and checkouts do not count), and nudges once then, as before. Shipped
alongside `sdd-engineering` 1.2.0.

### [1.0.0] - 2026-07-13

**Tag:** `engineering-paved-path--v1.0.0` — cut at release.

Initial release: thirteen reusable engineering skills spanning architecture (onion architecture,
frontend UI architecture), framework conventions (React, Next.js, Fastify), language & validation
(TypeScript, Zod), data (Drizzle ORM, PostgreSQL table design), testing (React Testing Library),
quality & security (security review, PR self-review), and a hook-based `engineering-insights`
capture skill. Migrated and generalized from an internal engineering toolkit.

## research-tools

### [1.0.0] - 2026-07-13

**Tag:** `research-tools--v1.0.0` — cut at release.

Initial release: a read-only `researcher` agent for project and internet research, with citations,
confidence levels, and an interview-first flow.

## architecture-review

### [1.2.0] - 2026-12-05 — current

**Tag:** `architecture-review--v1.2.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

Depends on `engineering-paved-path` `^2.0.0` (was `^1.0.0`), so installing it now brings the enforced
push gate; `PR_SELF_REVIEW_GATE=off` or `ask` opts out. The agent and the `/version-check` command are
unchanged.

### [1.1.0] - 2026-07-14

**Tag:** `architecture-review--v1.1.0` **(backfilled tag)** — this version shipped to `main`
before a tag existed for it; see the note above.

Added a read-only `/version-check` command: reports the installed version of each my-monkeys
plugin and compares it against the version pinned in the marketplace manifest, flagging anything
stale.

### [1.0.0] - 2026-07-13

**Tag:** `architecture-review--v1.0.0` — cut at release.

Initial release: a generalized, read-only `architecture-reviewer` agent covering onion-architecture
and feature-based frontend topology checks, with Violation/Smell/Nit tiering and `path:line`
citations. Declares a dependency on `engineering-paved-path` `^1.0.0`.

## engineering-core

### [1.1.0] - 2026-12-09 — current

**Tag:** `engineering-core--v1.1.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The `setup` skill (SPEC-06): `init` proposes `.claude/engineering.json` from the repository's facts, `doctor` checks it against the repository, and `research` finds, stages and (on confirmation) attaches a pinned copy of a vendor skill for a technology no installed skill covers. New scripts `repo-facts`, `gap-report`, `vendor-skill` and `research-source` (eval-only), a technology catalogue and a generated list of known packs, and an offline eval suite. `pr-self-review` reports candidate critical rules as `major`; `roles` documents the registry keys `detect`, `covers` and `targets`. Additive: a project that never runs `setup` behaves as before.

### [1.0.0] - 2026-12-07

**Tag:** `engineering-core--v1.0.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

First release (SPEC-05): the stack-neutral half of `engineering-paved-path`, with no dependencies.
`pr-self-review` and its push gate, the `security` method, `engineering-insights`, and two new
skills: `architecture-principles` and `roles`. Review routing and critical rules are no longer
written into the skill; `scripts/resolve-conventions.mjs` merges them from the installed convention
packs and the project's `.claude/engineering.json` (`packs`, `roles`, `review.critical`). New and
opt-in: `engineering-paved-path` stays the base of `sdd-engineering` and `architecture-review`
until its 3.0 release, and the two must not be enabled together.

## typescript-pack

### [1.1.0] - 2026-12-09 — current

**Tag:** `typescript-pack--v1.1.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The registry declares `detect` and `covers`, so `engineering-core:setup` recognises the pack and does not report TypeScript as a gap. Routing, roles and critical rules are unchanged.

### [1.0.0] - 2026-12-07

**Tag:** `typescript-pack--v1.0.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

First release (SPEC-05): `typescript-expert`, copied from `engineering-paved-path` 2.1.0, with a
registry that fills the `language` role. Depends on `engineering-core` `^1.0.0`.

## zod-pack

### [1.1.0] - 2026-12-09 — current

**Tag:** `zod-pack--v1.1.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The registry declares `detect`, `covers` and `targets` (Zod 4), so `engineering-core:setup` recognises the pack and `doctor` can tell when the lockfile outgrows it. Routing, roles and critical rules are unchanged.

### [1.0.0] - 2026-12-07

**Tag:** `zod-pack--v1.0.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

First release (SPEC-05): `zod` (Zod 4), copied from `engineering-paved-path` 2.1.0, with a registry
that fills the `validation` role, routes contract files and declares the critical rules
`zod.forked-contract` and `zod.unvalidated-boundary`. Depends on `engineering-core` `^1.0.0`.

## react-next-pack

### [1.1.0] - 2026-12-09 — current

**Tag:** `react-next-pack--v1.1.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The registry declares `detect`, `covers` and `targets` (React 19, Next.js 15 and 16), so `engineering-core:setup` recognises the pack and `doctor` can tell when the lockfile outgrows it. Routing, roles and critical rules are unchanged.

### [1.0.0] - 2026-12-07

**Tag:** `react-next-pack--v1.0.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

First release (SPEC-05): `frontend-ui-architecture`, `react-best-practices`, `next-best-practices`
and `react-testing-library`, copied from `engineering-paved-path` 2.1.0, plus `security-examples`
for the Next.js App Router. Its registry fills `frontend-architecture`, `frontend-framework`,
`ui-testing` and `security-examples`, and declares `react-next.server-secret-in-client-graph`.
Depends on `engineering-core` `^1.0.0`.

## node-backend-pack

### [1.1.0] - 2026-12-09 — current

**Tag:** `node-backend-pack--v1.1.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The registry declares `detect` and `covers`, so `engineering-core:setup` recognises the pack and does not report its technologies as gaps. Routing, roles and critical rules are unchanged.

### [1.0.0] - 2026-12-07

**Tag:** `node-backend-pack--v1.0.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

First release (SPEC-05): `onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns` and
`postgresql-table-design`, copied from `engineering-paved-path` 2.1.0, plus `security-examples` for
Fastify + Drizzle + PostgreSQL (and Express + MongoDB + JWT as a secondary example). Its registry
fills the five backend roles and declares the four `node-backend.*` critical rules under the ids
they already had. Depends on `engineering-core` `^1.0.0`.

## sdd-engineering

### [1.4.1] - 2026-12-07 — current

**Tag:** `sdd-engineering--v1.4.1` — cut by the `Tag on merge` workflow when this version lands on
`main`.

The bundled config reader is synced to reader version 2 (see `engineering-paved-path` 2.1.1). No
behaviour change; it still depends on `engineering-paved-path` `^2.1.0`.

### [1.4.0] - 2026-12-06

**Tag:** `sdd-engineering--v1.4.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

Reads the project config file `.claude/engineering.json` (SPEC-04): spec, plan and retro directories,
the telemetry ledger, worktree setup commands for `run-plan`, and a sequential mode that runs one
implementer at a time in the main tree with a commit per unit. `implementer` no longer declares its
own isolation; `run-plan` passes it on every call in isolated mode. The planner splits units by size.
Depends on `engineering-paved-path` `^2.1.0` (was `^2.0.0`). Adds eval cases 07–09.

### [1.3.0] - 2026-12-05

**Tag:** `sdd-engineering--v1.3.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

Depends on `engineering-paved-path` `^2.0.0` (was `^1.0.0`), so installing it now brings the enforced
push gate; `PR_SELF_REVIEW_GATE=off` or `ask` opts out. `implementer` now loads its track's default
skill set when a unit names no skills, and names every skill it loaded in its summary. Adds a
behavioural eval suite with recorded baselines; the eval judge runs in an empty folder so the
checkout cannot sway it.

### [1.2.0] - 2026-10-21

**Tag:** `sdd-engineering--v1.2.0` — cut by the `Tag on merge` workflow when this version lands on
`main`.

`run-plan` changes that close the recommendations recurring across two retrospectives of one plan:
a fourth Phase 2 review gate for test quality (assertions that cannot fail, untested new branches,
real-time sleeps); a drift sweep and a per-unit context pack at intake; an explicit worktree-base
sync as step 0 of every implementer brief; a short human check before any fix to something a human
perceives (screen-reader speech, visual judgement); and a guardrail for a working branch shared with
a spawned session. Fix rounds are now dispatched without exception, read-only reviewers launched as
`general-purpose` get an explicit cheaper model, and a long run hands off to a fresh session at
phase boundaries.

Also in this release: `spec-creator` records a grounding pack that `write-spec` carries into each
resolve pass; `implementer` loads only the skills its unit names and stops at a ~400k-token context
budget, and `implementation-planner` sizes units to fit it; the telemetry ledger counts each model
call once (every earlier token figure was 1.9–3.0× too high), gains `modelCalls` and
`peakContextTokens`, and is written only for projects that opt in with a `retros/` folder.

### [1.1.1] - 2026-07-14

**Tag:** `sdd-engineering--v1.1.1` **(backfilled tag)** — this version shipped to `main` before a
tag existed for it; see the note above.

Fixed the telemetry ledger recording phantom agent rows: the harness's internal `SubagentStop`
events (not only real Task-tool agent launches) were being recorded as zero-cost agents, inflating
`retro`'s "N agents launched" count. Also fixed a case where a subagent's cost could be
misattributed to the main thread's transcript, and added `coldStart` bookkeeping so a
transcript-watermark reset is distinguishable from genuine cumulative usage. This release
**supersedes 1.1.0**, which is retained below for the historical record but is not the version any
consumer should install.

### [1.1.0] - 2026-07-14 — superseded by 1.1.1

**Tag:** `sdd-engineering--v1.1.0` **(backfilled tag)** — this version shipped to `main` before a
tag existed for it; see the note above.

> **Superseded.** 1.1.1 replaced this version the same day it shipped; it is listed here only
> because it is a real, distinct release that reached `main` on its own commit (naming its own
> backfilled tag, `sdd-engineering--v1.1.0`, per the note above). Install 1.1.1, not this version.

Fixed the telemetry ledger recording `null` for every cost field (the hook read a usage block the
event payload never carried; usage is now read from the transcript instead) and fixed
unattributable `SubagentStop` rows. Added `cacheReadTokens`/`cacheCreationTokens` and incremental,
watermark-based accounting so re-reading a growing transcript doesn't double-bill it.

### [1.0.0] - 2026-07-13

**Tag:** `sdd-engineering--v1.0.0` — cut at release.

Initial release of the Spec-Driven Development workflow: the `spec-creator`,
`implementation-planner`, `implementer`, and `plan-verifier` agents; the `write-spec`,
`requirements-engineering`, `plan-implementation`, `run-plan`, and `retro` skills; and a durable
`SubagentStop`/`Stop` telemetry hook writing to `retros/ledger.jsonl`. Depends on
`engineering-paved-path`, `research-tools`, and `architecture-review` (all `^1.0.0`), auto-installed
with this plugin.
