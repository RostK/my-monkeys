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

All fifteen versions ever released, across all four catalog plugins:

| Plugin | Version | Date | Tag | Status |
|---|---|---|---|---|
| `engineering-paved-path` | 1.0.0 | 2026-07-13 | `engineering-paved-path--v1.0.0` | tagged |
| `engineering-paved-path` | 1.0.1 | 2026-10-21 | `engineering-paved-path--v1.0.1` | tagged on merge |
| `engineering-paved-path` | 2.0.0 | 2026-12-05 | `engineering-paved-path--v2.0.0` | tagged on merge |
| `engineering-paved-path` | 2.0.1 | 2026-12-06 | `engineering-paved-path--v2.0.1` | tagged on merge |
| `engineering-paved-path` | 2.1.0 | 2026-12-06 | `engineering-paved-path--v2.1.0` | tagged on merge; current |
| `research-tools` | 1.0.0 | 2026-07-13 | `research-tools--v1.0.0` | tagged |
| `architecture-review` | 1.0.0 | 2026-07-13 | `architecture-review--v1.0.0` | tagged |
| `architecture-review` | 1.1.0 | 2026-07-14 | `architecture-review--v1.1.0` | shipped before tagged; backfilled tag |
| `architecture-review` | 1.2.0 | 2026-12-05 | `architecture-review--v1.2.0` | tagged on merge; current |
| `sdd-engineering` | 1.0.0 | 2026-07-13 | `sdd-engineering--v1.0.0` | tagged |
| `sdd-engineering` | 1.1.0 | 2026-07-14 | `sdd-engineering--v1.1.0` | shipped before tagged; backfilled tag; **superseded by 1.1.1** |
| `sdd-engineering` | 1.1.1 | 2026-07-14 | `sdd-engineering--v1.1.1` | shipped before tagged; backfilled tag |
| `sdd-engineering` | 1.2.0 | 2026-10-21 | `sdd-engineering--v1.2.0` | tagged on merge |
| `sdd-engineering` | 1.3.0 | 2026-12-05 | `sdd-engineering--v1.3.0` | tagged on merge |
| `sdd-engineering` | 1.4.0 | 2026-12-06 | `sdd-engineering--v1.4.0` | tagged on merge; current |

## engineering-paved-path

### [2.1.0] - 2026-12-06 — current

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

## sdd-engineering

### [1.4.0] - 2026-12-06 — current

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
