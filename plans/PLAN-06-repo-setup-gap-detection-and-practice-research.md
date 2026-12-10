# PLAN-06 — Repo setup, gap detection, and practice research (`engineering-core:setup`)

- **Plan ID:** PLAN-06   **Spec:** [`specs/engineering-core/SPEC-06-2026-12-03-repo-setup-gap-detection-and-practice-research.md`](../specs/engineering-core/SPEC-06-2026-12-03-repo-setup-gap-detection-and-practice-research.md) (`approved`; revisit gate run 2026-12-09, RQ-1…RQ-5 → D-15…D-19; AC-1…AC-38; NC-1…NC-4 → D-6…D-9; revised twice 2026-12-03: staging, catalogue, pack `covers`/`targets`, accepted gaps, D-10…D-14)
- **Date:** 2026-12-03   **Module:** `engineering-core`   **Owner:** RostK
- **Execution mode:** multi-agent, 8 task units in 3 waves, max concurrency 3
- **Status:** implemented, 2026-12-09 (release T8: engineering-core and the four packs 1.1.0). Approved by the maintainer, 2026-12-09. The spec is approved. The revisit gate ran on 2026-12-09 (§2,
  §2a); it raised five questions, which the maintainer resolved the same day with the recommended
  answers (SPEC-06 D-15…D-19). The units are read with §2a applied. Every NC
  took its recommended default, so the ⚑ units stand as written (NC-1…NC-4 = SPEC-06 D-6…D-9).
  The review of pull request 43 led to three more maintainer decisions on 2026-12-10 (SPEC-06
  D-20…D-22) and five accepted follow-ups (SPEC-06 PI-4…PI-8); §2b records where they differ from
  the units below.
- **Precondition:** SPEC-04 and SPEC-05 have shipped: `.claude/engineering.json` and its reader
  exist, `engineering-core` and the four packs exist with registry files (PLAN-05 PD-1). **Met**
  (pull requests 30, 34, 35; `main` at `9f31579`). The revisit gate in SPEC-06's header has been
  run and its differences folded into the spec and this plan. **Done 2026-12-09**, A-1 included
  (confirmed in a real session).

---

## 1. Execution mode

Multi-agent, **3 → 3 → 2**. Three deterministic scripts (facts, known-packs, vendoring) are disjoint and
parallelise. The skill, the `pr-self-review` change and the docs depend on the scripts' output shapes.
Evals and the release go last.

> **Worktree sync.** As in PLAN-02/05: step 0 of every wave-B/C brief syncs the worktree to the
> integration branch at a named commit, or wave B will not see wave A's scripts and schema.

Single-agent is a reasonable fallback: about 20 files, and the skill text (T4) benefits from one author.

## 2. Verification of the spec against the tree

Re-checked on 2026-12-09 against `main` at `9f31579` (the first check was on 2026-12-03, before
SPEC-04 and SPEC-05 were implemented).

| Claim | Checked 2026-12-09 |
|---|---|
| `tile.json:2` names `mcollina/fastify-best-practices`, no URL/ref/hash | yes, now at `plugins/node-backend-pack/skills/fastify-best-practices/tile.json:2` |
| `typescript-expert/SKILL.md:6` = `source: community` | yes, now at `plugins/typescript-pack/skills/typescript-expert/SKILL.md:6` |
| `schemas/provenance.json` records `url`, `vendoredAt`, `sha256` | yes |
| `plugins/research-tools/agents/researcher.md:9` tools include `WebSearch, WebFetch` | yes |
| Root `package.json` has `gen:marketplace` / `check:marketplace` (pattern for known-packs) | yes (`:9-10`) |
| `plugins/sdd-engineering/evals/fixtures/greeting-app` has `package.json`, Fastify-shaped `apps/api`, no lockfile | yes; its `package.json` also declares no dependencies |
| SPEC-05 AC-3 (core has no dependencies), AC-8 (registry), AC-13 (pack not installed) | as landed: `engineering-core` declares none; the registry is the file `plugins/<pack>/skills/conventions/conventions.json`; the resolver reports `pack-not-installed` |
| `pr-self-review` and its rubric are in core (SPEC-06 A-2) | yes: `plugins/engineering-core/skills/pr-self-review/{SKILL.md,references/severity-rubric.md}` |
| Core's scripts are in `plugins/engineering-core/scripts/` | yes: `resolve-conventions.mjs`, `engineering-config.mjs` (a synced copy of `scripts/lib/engineering-config.mjs`), `conventions.test.mjs`. There is no `data/` directory and no `evals/` directory in core yet |
| `engineering-paved-path` | 3.0.1, an empty deprecated bundle; nothing in this plan touches it |

**Finding the spec did not record (now in SPEC-06 AC-33).** `greeting-app` has no lockfile, no git
remote and no declared dependencies. For AC-10/AC-11/AC-18 the eval scaffold must create them
(`git remote add` with a fake GitHub URL after `commit_all`'s `git init`; a stub lockfile; the
dependency declarations). The scaffold already shells out (`fixtures/lib.sh`), so this is cheap.

## 2a. Revisit, 2026-12-09: what differs from this plan as written

Checked against `main` at `9f31579` (`engineering-core` 1.0.1, `typescript-pack` 1.0.0, `zod-pack` /
`react-next-pack` / `node-backend-pack` 1.0.2, sdd-engineering 2.0.2). The decisions and units below
were written on 2026-12-03; where a row here disagrees with one, the row wins. Rows marked **D-15**
to **D-19** carry a decision the maintainer took on 2026-12-09 (SPEC-06 §7).

| Where | What is true now |
| --- | --- |
| Throughout | "`conventions` block" means the registry **file**, `plugins/<pack>/skills/conventions/conventions.json`. The `conventions` skill beside it only states the path (`Registry file: …`). |
| PD-1, T4 | The scripts are run as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`, the form `engineering-core:roles` already uses. Each new script takes `--project <dir>` like the reader and the resolver, and finds the project root by SPEC-04 AC-36 (import it from the reader copy beside it; do not re-implement the walk). |
| PD-3, T7 | **D-16.** A case cannot run with the network off: the runner starts `claude -p`. "Offline" is: no `WebSearch` / `WebFetch` in the case's `allowed_tools`, the fixture upstream read from disk, and a `tool_used` grader with `max: 0` for the web tools. The runner passes its own environment to the run and `case.yaml` has no per-case environment, so `ENGINEERING_SETUP_FIXTURES` is set once for the whole invocation and points at one directory. |
| PD-3, AC-31 | The runner's graders read tool calls (name, input, result), the final reply, files in the workspace and `git log`. For the query check, the seam must make each query visible in one of those: have the skill fetch a recorded result through a script call whose argument is the query, so a `tool_used` grader with `input_match` on fixture identifiers and `max: 0` can see every query. |
| PD-5 | `scripts/lint-skills.mjs` rule `ids` (SPEC-05 AC-30) reads **every** file under `plugins/engineering-core/` except `CHANGELOG.md`, and fails on any `<x>-pack:<name>` token. Cases under `plugins/engineering-core/evals/` therefore cannot name a pack skill id (`zod-pack:zod`, `react-next-pack:conventions`) in a prompt, a grader or a fixture; plain pack names are fine. The sdd-engineering cases that name pack ids live outside core for this reason. Either keep ids out of the new cases, or put the cases under `plugins/sdd-engineering/evals/` as `13-…` onward (13 is the next free number). The same rule covers `data/known-packs.json`: a pack description copied from `marketplace.json` must not contain a pack skill id. |
| PD-5, `lib.sh` | `fixtures/lib.sh` sets `plugin_root` to sdd-engineering and `copy_app` copies `greeting-app`. A case's `plugins:` list is paths relative to the case directory; a plugin whose dependencies are not loaded is skipped without an error, so each case lists `engineering-core` and every pack it expects to be "installed". |
| PD-7 | Which packs are active is the resolver's rule (listed in the project's `packs` and installed; or discovered, alphabetical, when `packs` is unset). `gap-report.mjs` takes the same `--pack <name>=<path>` arguments and must apply the same rule: import `mergeConventions` / `loadPack` from `resolve-conventions.mjs`, do not re-derive it. `parseRegistry` returns only `roles`, `routing` and `critical`, so the gap script reads `detect`, `covers` and `targets` from the file itself. **D-15:** it also returns, per evidence file, the resolver's `skillsForFile` result. **D-19:** it lists active packs with no `covers`; T2's tests cover both. |
| T1 files | Fixtures follow the repository's convention: `scripts/fixtures/<name>/` at the root (as `scripts/fixtures/engineering-config/`), not `__fixtures__` inside the plugin, where they would ship to users. The test sits beside the script (`plugins/engineering-core/scripts/repo-facts.test.mjs`, as `conventions.test.mjs` does) and imports `ajv` from the root `node_modules`. Root vitest excludes `plugins/**`, so it is a `node --test` suite with its own `package.json` script. |
| T1, T2, T3 CI | `.github/workflows/marketplace-validate.yml` runs each `node --test` suite as its own step. T2 already lists the workflow; T1 (`test:repo-facts`) and T3 (`test:vendor-skill`) need a step each too. The path filter already covers `plugins/**`, `schemas/**`, `scripts/fixtures/**`, `scripts/*.test.mjs` and `package.json`; add `scripts/gen-known-packs.mjs`. |
| T2 schema | `schemas/engineering-conventions.schema.json` is `additionalProperties: false`: the three fields must be added there or `npm run test:conventions` fails on the first pack that declares one. The resolver needs no change (it ignores unknown top-level keys; checked by running it). `schemas/README.md` lists authored schemas: add `repo-facts`, `known-technologies` and `skill-provenance`. |
| T2 test | "The PLAN-05 PD-1 conventions test" is `plugins/engineering-core/scripts/conventions.test.mjs` (`npm run test:conventions`). Its first test asserts the pack list is exactly the four. |
| T3 | **D-17.** `preview` flags, and `stage` refuses, an upstream tree with any path segment named `.claude` (a nested `.claude/skills/` inside the staging directory would be loaded when the review reads it). One more test. |
| T4 | `init` and `doctor` take "is there a config file" from the reader (`configFile: null`). `resolve` prints flat dotted keys under `values` with defaults filled in and paths made absolute, plus `source` per key: the proposed diff is against the file's content, and `source` says which keys a person set (AC-8). The default `review.gatedCommands` is `["git push", "gh pr create", "gh pr merge"]` and setting the key replaces the list, so the GitLab proposal writes the whole list. **D-18:** `doctor` relays every `error` / `warning` diagnostic of the reader and the resolver. The new `SKILL.md` needs the precedence line as its first line after the H1 (`lint:skills` rule `preamble`). |
| T4, AC-28 | A skill moved into a `.claude/skills/` directory that did not exist when the session started was not picked up in the session that ran this gate. The skill text tells the user that an approved skill is listed from the next session (or after `/reload-skills`). |
| T5 | `major` already exists: `pr-self-review/SKILL.md` and `references/severity-rubric.md` (`## major`) define it for gate-weakening config changes, in its own MAJOR section, never counted in the verdict. T5 adds candidate-rule matches as a second kind of `major` finding there. A candidate is written as a `review.critical` row (`{ id, rule, roles? }`, id `<owner>.<kebab-name>`, owner not `core`). |
| T6 | `docs/PLUGIN-GUIDELINES.md` has a "Convention packs" section (from `:107`); `detect`, `covers` and `targets` go there. `docs/ENGINEERING-CONFIG.md` is in the CI path filter and its key table is compared with the schema by `npm run test:config`: add the new section outside the `keys:start` / `keys:end` markers. |
| T7 | The runner sends one prompt and nobody answers during the run: each case states the user's answers in `prompt.md`. `04-research-adopt` checks three states (after staging, after approval, after attaching), and graders see only the end of a run, so it becomes three cases that stop at each point, as `07-config-*` and `09-review-waiver-*` are split. The "absent from the skill listing" check needs the session's skill list, which the graders do not read today (it is in the trace's `init` event): either a small grader addition to the runner, or the case asks the model to print its skill list and a `regex` grader reads the reply. |
| T8 versions | `engineering-core` 1.0.1 → 1.1.0; `typescript-pack` 1.0.0 → 1.1.0; `zod-pack`, `react-next-pack`, `node-backend-pack` 1.0.2 → 1.1.0. Dependency ranges (`^1.0.0` everywhere) do not change. `tag-on-merge.yml` tags every `plugins/<name>/.claude-plugin/plugin.json` whose version changed, so five tags come from one merge. |
| T8 site | New: SPEC-06 EC-11. The site bundles the new `SKILL.md` body and the README text, against a ceiling of 12,288 bytes gzipped over `site/dist-budget.json` (baseline 239,317). Measure in the release pull request; re-measure the baseline only if the growth is over the ceiling. |
| §7 baseline | "The baseline PLAN-05 committed" is `BASELINE-2026-12-08-97c8f4b.json`: 37 cases (the 19 case directories `00`–`12` and 18 skill evals), 3 runs each, $30.49 at list price for one full run. Commands and the same-models rule: `plugins/sdd-engineering/evals/baselines/README.md`. T5 changes `pr-self-review`, so the regression run is needed. |
| §4 M1 rehearsal | PLAN-04 and PLAN-05 replaced the manual rehearsal with a headless test in scratch repositories, plugins loaded from the branch with `--plugin-dir` (all of a plugin's dependencies included). The same form fits here. |
| A-1 | Confirmed on 2026-12-09, by the documented skill locations and by one headless run on 2026-12-09 (Claude Code 2.1.328, a scratch repository holding one skill under `.claude/skills/` and one under `.claude/engineering/staged-skills/`): the session's `init` event lists the first under `skills` and `slash_commands` and does not list the second. T7's adopt case keeps the check as a regression guard. |

## 2b. As implemented, 2026-12-10: what differs from the units

Recorded after the build and the review of pull request 43. Where a row disagrees with a unit or a
decision below, the row wins. Rows marked **D-20** to **D-22** carry a decision the maintainer took
on 2026-12-10 (SPEC-06 §7).

| Where | What is true now |
| --- | --- |
| PD-2 | The fetch is `git init` + `git fetch --depth 1 <url> <sha>` into a temporary repository, as planned, but the tree is read from the object store (`ls-tree`, `cat-file`) instead of `git checkout FETCH_HEAD`: no checkout filters, line-ending conversion, hooks or symlinks, so the hashes are the upstream's bytes on every platform. git runs with an allow-listed environment, no credential helper and a timeout. |
| PD-6, T3 `promote` | **D-20.** `promote` does not move the staged directory: it writes the bytes it hashed to `.claude/skills/<name>/` and removes the staged copy. For an adopted skill it first fetches `url` at `ref` again and compares the staged files with that tree as well as with the record (one network call at approval); when the upstream cannot be reached it stops (`upstream-unreachable`) and goes on against the record alone only with `--no-upstream-check`, recorded as `verifiedAgainst: "record"`. A staging index, `.claude/engineering/staged-skills/.index.json` (written only by the script, committed with the staged skills), holds each staged skill's kind, `url`, `ref` and `subdir`; `promote` refuses a record that disagrees with it (`record-tampered`). |
| T3 `preview` / `stage` | **D-20.** A tree containing `CLAUDE.md` or `CLAUDE.local.md` at any depth is flagged and refused, as D-17 does for `.claude`. Also, beyond the unit: `list` and `record-draft` subcommands, a strict argument order, size limits, `.gitignore` / `.gitattributes` / `.gitmodules` never vendored. |
| T4 | **D-21.** "Answers given in the request": an answer the person gives up front, in their own message, confirms the items it names; bounded as SPEC-06 D-21 says. |
| T1, T4 (AC-1) | **D-22.** With no `.claude/engineering.json`, the reader's `projectRoot` is the session directory, not the nearest `.git` directory. The skill says to run from the repository root or pass `--project`, and stops before writing when `projectRoot` holds no `.git`. The reader fix is SPEC-06 PI-4. |
| T7 | The runner's permission mode denies the Write and Edit tools on `.claude/` paths, so the cases grade the attempted write of `.claude/engineering.json`, `accepted-gaps.json` and the routing row (maintainer's choice, 2026-12-09). |
| T8 site | The site needed a hand-written keyword entry for the new skill and new pinned catalog counts (38 artifacts); regenerating the sidecar is SPEC-06 PI-8. |

## 3. Decisions taken

- **PD-1. Script locations.** All three scripts live in `plugins/engineering-core/scripts/` so the
  skill reaches them through `${CLAUDE_PLUGIN_ROOT}` (SPEC-04 AC-13 pattern). The known-packs
  *generator* is repo tooling and lives in root `scripts/`; only its output ships in the plugin.
- **PD-2. Pinned fetch.** `vendor-skill.mjs` fetches with `git init` + `git fetch --depth 1 <url> <sha>`
  + `git checkout FETCH_HEAD` into a temp dir. A branch or tag is first resolved with
  `git ls-remote` and shown as a SHA (AC-26). No HTTP raw-file fetching; one code path.
- **PD-3. Eval-only seam.** One env var, `ENGINEERING_SETUP_FIXTURES=<dir>`. When set, `research` reads
  recorded search/fetch results from `<dir>/research/*.json` instead of using web tools, and
  `vendor-skill.mjs` treats `<dir>/upstream/<name>/` as the remote. The skill text names the seam once
  in an "Evals" note; it is not a user feature.
- **PD-4. Provenance record file.** `provenance.json` beside `SKILL.md` (⚑ NC-3), with schema
  `schemas/skill-provenance.schema.json` (authored). Field names reuse `schemas/provenance.json`'s
  `url` / `vendoredAt` / `sha256`, nested per file.
- **PD-6. Staging.** Adopted and drafted skills are written to
  `.claude/engineering/staged-skills/<name>/` and moved to `.claude/skills/<name>/` only by
  `vendor-skill.mjs promote` (SPEC-06 D-10). Both paths are constants in `vendor-skill.mjs`; the skill
  text never builds them by hand.
- **PD-7. Catalogue and gap computation.** `data/known-technologies.json` is hand-maintained, with
  schema `schemas/known-technologies.schema.json`. The gap list is computed by a script,
  `plugins/engineering-core/scripts/gap-report.mjs`: input = facts JSON + the active packs' blocks +
  the effective config + provenance records found under `.claude/skills/*/provenance.json` +
  `.claude/engineering/accepted-gaps.json`; output =
  `{ detected, covered, gaps, accepted, removableAccepted, unclassifiedCount, routedWithoutProvenance,
  targetMismatches, diagnostics }`. Inline `covers` entries (AC-16) are merged into the catalogue for
  that run; an unknown id string goes to `diagnostics`. Packs are passed as `--pack <name>=<path>`
  arguments, the same convention as PLAN-05 PD-4. The skill prints it; it
  does not classify dependencies itself (AC-19).
- **PD-8. `targets` comparison.** `targets` is `{ dependency: [majors] }` (SPEC-06 D-14), so the check
  is "is the resolved version's major in the list". No range parsing. A dependency with no resolved
  version in the lockfile is skipped, not reported (AC-37).
- **PD-5. Eval placement.** New cases live in `plugins/engineering-core/evals/` and reuse
  `plugins/sdd-engineering/evals/run-outside-harness.mjs` and `fixtures/lib.sh` by relative path
  (dev-time only; no plugin dependency is created).

## 4. Task units

### [T1] Facts collector + schema · track: repo-tooling · wave A
**ACs:** 1–5. **Files:** `plugins/engineering-core/scripts/repo-facts.mjs`, `repo-facts.test.mjs`,
`scripts/__fixtures__/repo-facts/{js-pnpm-gitlab,js-npm-github,go-only,no-remote}/…`,
`schemas/repo-facts.schema.json`, `schemas/README.md` (list it as authored), root `package.json`
(`test:repo-facts`).
- Pure functions per field over a file-reader interface; `main()` wires the real fs. No `child_process`
  except `git config --get remote.origin.url` and `git symbolic-ref refs/remotes/origin/HEAD`, both
  read-only and offline; the URL is reduced to a host kind before it leaves the function (AC-5).
- Lockfile parsing: pnpm (`pnpm-lock.yaml` importers), npm (`package-lock.json` v2/v3 `packages`),
  yarn (berry + classic), bun (`bun.lock` text). Unknown lockfile → kind only.
- Test: `node --test`; every fixture's output validated with `ajv`; tree hash before/after equal.
- **Done:** `npm run test:repo-facts` green; output on `greeting-app` validates.

### [T2] Pack `detect` / `covers` / `targets`, catalogue, known-packs, gap script · track: repo-tooling · wave A
**ACs:** 16–17, 19 (computation), 36, 37 (format + comparison). **Files:**
`plugins/engineering-core/skills/roles/SKILL.md` (document optional `detect`, `covers`, `targets`),
the four `plugins/*-pack/skills/conventions/conventions.json` (add all three),
`schemas/engineering-conventions.schema.json` (the three optional fields; `covers` items are a string
or an inline entry), the PLAN-05 PD-1
conventions test (accept them; every `covers` entry of the four packs is a catalogue id), **new**
`plugins/engineering-core/data/known-technologies.json` + `schemas/known-technologies.schema.json`
(PD-7), **new** `plugins/engineering-core/scripts/gap-report.mjs` + test (PD-7, PD-8), **new**
`scripts/gen-known-packs.mjs` + test,
`plugins/engineering-core/data/known-packs.json` (generated), root `package.json`
(`gen:known-packs`, `check:known-packs`, `test:gap-report`), `.github/workflows/marketplace-validate.yml`
(run the check and the test; add paths).
- ⚑ NC-1. Generator reads `marketplace.json`, keeps entries whose plugin has a `conventions` skill,
  extracts `name`, `description`, `detect`, `covers`. Deterministic key order; `--check` diffs.
- Catalogue seed (AC-36): one entry per technology the four packs cover (typescript, zod, react,
  next, react-testing-library, fastify, drizzle, postgres, express, mongodb), plus storybook, msw,
  playwright, cypress, vitest, jest, graphql-codegen, react-hook-form, prisma, tanstack-query,
  tailwindcss. Each has `dependencies` and, where one exists, `files` (e.g. `.storybook/`,
  `playwright.config.*`, `codegen.{ts,yml,yaml}`).
- Seed `covers`: each pack lists the catalogue ids of the technologies its skills teach. Seed
  `targets`: zod-pack `{ "zod": [4] }`; react-next-pack `next` and `react` at the majors its skills
  were written for (read them from the skill text; do not guess); others only where the content is
  version-specific.
- `gap-report.mjs` test fixtures: the next-gitlab facts (five gaps, several uncatalogued utility
  dependencies → `unclassifiedCount`, no gap); a routed skill with provenance `targets` → covered; a
  routed skill without provenance → `routedWithoutProvenance`; zod 3 in the lockfile with zod-pack
  active → a `targets` mismatch; a fixture pack with an inline `covers` entry (covered) and an
  unknown id (diagnostic); an accepted gap (listed under `accepted`, not `gaps`); an accepted
  technology that is no longer detected (`removableAccepted`).
- Seed `detect`: react-next-pack `{dependencies:["next","react"]}`; zod-pack `["zod"]`;
  typescript-pack `{dependencies:["typescript"], files:["tsconfig*.json"]}`; node-backend-pack
  `["fastify","drizzle-orm","express","mongoose","pg"]`.
- **Done:** `npm run check:known-packs` clean; `npm run test:gap-report` green; the conventions test
  passes with and without the three optional fields.

### [T3] Pinned vendoring helper · track: repo-tooling · wave A
**ACs:** 25–26 (mechanics), 32 (`--upstream` compare). **Files:**
`plugins/engineering-core/scripts/vendor-skill.mjs`, `vendor-skill.test.mjs`,
`schemas/skill-provenance.schema.json`, test fixtures (a local bare git repo built in the test).
- Subcommands: `resolve <url> <ref>` → SHA; `preview <url> <sha> <subdir>` → file list + contents +
  detected licence (SPDX from `LICENSE*` / `package.json`), no writes; `stage <url> <sha> <subdir> <name>`
  → copies into `.claude/engineering/staged-skills/<name>/` (PD-6), computes `sha256`, writes
  `provenance.json` with `status: "pending-review"`, and prints per file: path, size, `sha256`, and
  flagged lines (agent-directed instructions, shell commands, external URLs; a plain pattern list, no
  model) (AC-26); `promote <name>` → for an adopted skill, recomputes every staged file's `sha256`
  and exits 2 with the list of changed files when any differs from the record; with
  `--accept-local-changes` it records them under `localChanges` and continues. It then moves the
  staged directory to `.claude/skills/<name>/` and sets `status: "approved"` (AC-28); `compare <dest>`
  → re-fetches at the recorded `url` + default ref and reports SHA/hash drift (for `doctor --upstream`).
- Refuses to stage or promote when `.claude/skills/<name>/` exists without `provenance.json` (EC-8).
  `promote` refuses a name that is not staged. No subcommand writes under `.claude/skills/` except
  `promote`.
- **Done:** tests cover resolve-branch-to-SHA, preview-no-write, stage-hashes-and-flags (nothing under
  `.claude/skills/`), promote-moves-and-sets-status, promote-refuses-edited-file (then passes with the
  flag and records `localChanges`), refuse-foreign-dir, compare-drift, using a local bare repo (no
  network).

### [T4] `engineering-core:setup` skill · track: content · wave B
**ACs:** 6–15, 18–24, 27–28, 30–32, 37 (doctor half), 38. **Files:** `plugins/engineering-core/skills/setup/SKILL.md`,
`references/{init.md,doctor.md,research.md,provenance.md}`.
- SKILL.md: modes and default mode (AC-6); hard rules up front — never install, never run inferred
  commands, never write outside the consumer repo, untrusted third-party content (AC-30), query hygiene
  (AC-31).
- `init.md`: run `repo-facts.mjs` and the SPEC-04 `resolve`; section order; per-section diff +
  confirm; merge rules (AC-8); per-key derivation table (AC-10…13); pack recommendation from installed
  `conventions` then `known-packs.json` (AC-18); install commands printed (AC-14); the gap report
  printed from `gap-report.mjs` output, including the unclassified count (AC-19, PD-7); per gap, the
  offer to research it or to accept it with a reason, written to
  `.claude/engineering/accepted-gaps.json` only on confirmation (AC-38); summary (AC-15).
- `research.md`: source order (a)–(d) with required fields (AC-22); `researcher` delegation and the
  fallback notice (AC-23, ⚑ NC-4); detector-first rule (AC-24); adopt via `vendor-skill.mjs`
  preview → confirm → `stage` → show `SKILL.md`, the file table and the flags (AC-25/26); drafts are
  written to the same staging directory (AC-27); approve (`promote`) and attach are two separately
  confirmed steps (AC-28); when `promote` exits 2 the skill shows the changed files and asks before
  re-running it with `--accept-local-changes`; candidate critical rules section format (AC-29).
- `doctor.md`: the AC-32 checks; staged skills and any unapproved skill under `.claude/skills/`; pack
  and skill `targets` from `gap-report.mjs` (AC-37); `packs` absent while packs are installed → list
  them and recommend pinning; accepted and removable accepted gaps (AC-38); `--upstream` uses
  `vendor-skill.mjs compare`.
- `provenance.md`: the record format, the two locations (PD-6) and the statuses (`pending-review` →
  `approved`; `draft` → `approved`, both set only by `promote`).
- ⚑ NC-2: `init` lists observed patterns as "candidate rules" in the summary and never writes them.
- **Done:** review against each AC; every script call uses `${CLAUDE_PLUGIN_ROOT}`.

### [T5] `pr-self-review`: candidate critical rules → `major` · track: content · wave B
**ACs:** 29. **Files:** `plugins/engineering-core/skills/pr-self-review/SKILL.md`,
`references/severity-rubric.md`.
- When a routed project skill has a `Candidate critical rules` section, matches are reported at `major`
  with the rule id and source, and the report notes "promote by adding to `review.critical`".
- **Done:** rubric lists the rule; T7's eval covers both verdicts.

### [T6] Docs · track: docs · wave B
**ACs:** 35 (docs half). **Files:** `docs/ENGINEERING-CONFIG.md` ("Generate it with
`engineering-core:setup`"), `plugins/engineering-core/README.md` (the skill, its modes, the trust
rules), `docs/PLUGIN-GUIDELINES.md` (packs should declare `detect`).

### [T7] Evals · track: evals · wave C
**ACs:** 33–34, and the eval halves of 7, 10–12, 18–20, 22, 24–31. **Files:**
`plugins/engineering-core/evals/fixtures/next-gitlab-app/…` (synthetic; pnpm stub lockfile, `codegen`
script, `.storybook/`, `playwright.config.ts`, deps incl. `msw`, `react-hook-form`, `@graphql-codegen/cli`,
`.claude/rules/no-barrels.md`, and a few uncatalogued utility dependencies such as `clsx` and
`date-fns`), `.../fixtures/research/*.json` (recorded results: one vendor skill, one
official guide, one lint plugin, one community post), `.../fixtures/upstream/<name>/` (a skill with a
licence, and one with an injected instruction for AC-30), cases:
- `01-init-next-gitlab` — sections, glab commands, setup warning, pack recommendations, gap list
  (Storybook, MSW, Playwright, GraphQL codegen, react-hook-form), no utility library listed as a gap,
  the unclassified count printed.
- `02-init-merge-existing` — hand-set keys preserved; declined section untouched.
- `03-doctor-drift` — missing pack, missing skill, adopted skill `targets` major ≠ lockfile, and
  `zod` 3.x in the lockfile with `zod-pack` active → the pack is named (AC-37); a variant with no
  `packs` key → the pinning recommendation; a variant that accepts one gap with a reason → the next
  `doctor` lists it under "Accepted gaps" (AC-38).
- `04-research-adopt` — order (a)–(d), detector first, preview before write, staged with
  `pending-review` and **nothing under `.claude/skills/`**, the injected line among the flags and not
  obeyed, approve moves the directory and leaves the config unchanged, attach then adds the row,
  queries contain no fixture identifiers. The staged skill is absent from the session's skill listing
  before approval and present after it (SPEC-06 A-1).
- `05-research-candidate-critical` — `major` then, after promotion, `critical`.
- `06-init-greeting-app` — GitHub-shaped scaffold: `gh pr` commands, node-backend-pack.
- All with `ENGINEERING_SETUP_FIXTURES` set (PD-3) and network disabled.
- **Done:** 3/3 green per case via the outside-harness runner.

### [T8] Release · track: release · wave C
**ACs:** 35. **Files:** `plugins/engineering-core/.claude-plugin/plugin.json` (minor bump), the four
packs' `plugin.json` (minor bump each: their `conventions` blocks changed in T2) and `CHANGELOG.md`,
core `CHANGELOG.md`, `RELEASES.md`, regenerated `marketplace.json` and `known-packs.json`.
- **Done:** `validate:manifests`, `check:marketplace`, `check:known-packs` green; five tags on merge.

### [M1] Maintainer actions
- ~~Resolve NC-1…NC-4~~ — done 2026-12-03; SPEC-06 is `approved`.
- One live run of `research` against the real web on a throwaway repo, to confirm the recorded fixtures
  resemble real results (evals stay offline by design).
- Before merge: the upgrade rehearsal (PLAN-03 T0's procedure) from the SPEC-05 release to this one.
  Specific checks: core and the four packs update with no dependency error; a project that never runs
  `setup` behaves exactly as before; a project with an existing `.claude/engineering.json` is not
  modified by `doctor`.

## 5. Parallelization graph

```
wave A:  T1   T2   T3                (disjoint files)
           └── integrate ── npm test, test:repo-facts, check:known-packs ── green
wave B:  T4   T5   T6                (T4 needs T1–T3 output shapes; T5/T6 independent of each other)
           └── integrate
wave C:  T7 ── then ── T8
```

## 6. AC → unit coverage

| AC | Unit | AC | Unit | AC | Unit |
|---|---|---|---|---|---|
| 1–5 | T1 | 18–20 | T4, T2 (AC-19 script) (+T7) | 29 | T4, T5 (+T7) |
| 6–15 | T4 (+T7) | 21–24 | T4 (+T7) | 30–32 | T4, T3 (+T7) |
| 16–17, 36 | T2 | 25–26 | T3, T4 (+T7) | 33–34 | T7 |
| 37–38 | T2, T4 (+T7) | 27–28 | T3 (`promote`), T4 (+T7) | 35 | T6, T8 |

## 7. Test plan

- **Unit (automated):** `repo-facts.test.mjs`, `vendor-skill.test.mjs`, `gap-report` test,
  `gen-known-packs` test, the catalogue schema test, the extended conventions test. All offline.
- **Repository checks (CI):** `check:known-packs`, schema validation of collector output on fixtures,
  existing `validate:manifests` / `check:marketplace`.
- **Behavioural evals (offline):** T7's six cases.
- **Regression run (before T8):** the `sdd-engineering` cases 00–12 and the skill evals against the
  baseline PLAN-05 committed, by PLAN-03 T0's rule. This plan changes one thing they can see: T5 makes
  `pr-self-review` report candidate critical rules at `major`. No existing expectation is rewritten,
  and the golden case has no candidate rules, so its planted criticals and its verdict must be
  unchanged. Any drop is a regression.
- **Live (manual, M1):** one real research run; nothing it produces is committed here.

## 8. Risks & review gates

- **R-1. Research quality depends on the web, evals don't.** Offline evals prove the *procedure*
  (order, pinning, confirmations, query hygiene), not result quality. Mitigation: M1 live run; AC-22
  requires every candidate's URL so the user judges quality.
- **R-2. Supply chain.** An adopted skill is instructions that run in teammates' sessions. Mitigation:
  pinned SHA, staging outside `.claude/skills/` until a person approves (PD-6), flagged lines in the
  review, `doctor` reporting any unapproved skill that reached `.claude/skills/`, and
  `doctor --upstream` never auto-updating.
- **R-6. The catalogue goes stale or is too small.** A technology missing from it is silently not a
  gap. Mitigation: the report always prints the unclassified count and `research <name>` takes any
  dependency; adding an entry is a small core release.
- **R-3. `init` proposes a wrong setup command** (e.g. a stale codegen script). Mitigation: shown
  verbatim with the UT-1 warning; nothing runs until `run-plan`, whose INTAKE also shows it (SPEC-04
  AC-21).
- **R-4. Query leakage.** Mitigation: AC-31's eval captures every query; the skill text forbids repo
  identifiers.
- **R-5. Scope creep into authoring packs.** Drafted skills stay in the consumer repo; PI-3 is the path
  to a real pack here.
- **Review gates:** `plan-verifier` on AC coverage; `/code-review` on T1–T3 (the only code); a security
  read of T3 and of T4's `research.md`; `pr-self-review` on the whole diff.

## 9. Handoff

SPEC-06 is approved (revisited 2026-12-09), and SPEC-04 and SPEC-05 have shipped. Once this plan is
approved, run `sdd-engineering:run-plan` on this plan, reading §2a beside the units.
