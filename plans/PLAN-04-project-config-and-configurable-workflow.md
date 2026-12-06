# PLAN-04 — Project config file (`.claude/engineering.json`) and a configurable SDD / review / insights workflow

- **Plan ID:** PLAN-04   **Spec:** [`specs/sdd-engineering/SPEC-04-2026-12-03-project-config-and-configurable-workflow.md`](../specs/sdd-engineering/SPEC-04-2026-12-03-project-config-and-configurable-workflow.md) (`approved`, AC-1…AC-40; NC-1…NC-5 → D-4…D-8; revised twice 2026-12-03: AC-36…AC-40 and eval 09 added, D-9…D-12)
- **Date:** 2026-12-03   **Module:** `sdd-engineering` (+ `engineering-paved-path`, `schemas/`, `docs/`, `.github/`)   **Owner:** RostK
- **Execution mode:** multi-agent, 9 task units across 3 waves, max concurrency 4 (T8 grew to three
  eval cases)
- **Status:** approved by the maintainer, 2026-12-06. D-10 and D-12 were confirmed the same day. The
  units marked ⚑ stand as written (they cite D-4…D-8). §2a lists what changed on `main` after this
  plan was written; where §2a and a task unit disagree, §2a wins.
- **Precondition:** SPEC-03 / its plan has merged. `pr-gate.mjs` is registered as `PreToolUse` and
  reads `PR_SELF_REVIEW_GATE`. T3 edits the same file and must start from that state.

---

## 1. Execution mode

**Multi-agent: 3 units → 4 → 2 across three waves.**

The reader module (T1) is the base everything else depends on, and the key table is fixed by the
spec. So the docs (T2) can be written in parallel with T1, from the spec alone. Everything in wave B
reads config through T1's module or CLI, so it waits for T1.

Separate units are disjoint by plugin and file:

- the paved-path hooks (T3) are separate from the paved-path skill text (T5);
- sdd scripts (T4) are separate from sdd skill/agent text (T6).

Release metadata (T9) is last, because the CHANGELOGs describe everything else.

> **Worktree staleness (carried over from PLAN-02 §1).** Step 0 of every wave-B/C brief syncs to the
> integration branch at a named commit. Otherwise T3/T4 will not see T1's `engineering-config.mjs`.

Single-agent is a reasonable fallback. The change is about 25 files, and most of them are prose.

## 2. Verification of the spec against the tree

I re-read every `path:line` in SPEC-04 §1 on 2026-12-03; all were confirmed. Three facts the plan
depends on:

| Fact | Evidence | Consequence |
| --- | --- | --- |
| Root vitest excludes `plugins/**` | `vitest.config.mjs:9-10` | The conformance test (T1) lives in `scripts/` and imports the plugin copies by path. |
| Hook tests run only via npm scripts that no CI job calls | `package.json:14-15`; `marketplace-validate.yml` has no test step | T7 adds the CI step (AC-32). |
| `schemas/README.md` describes the directory as vendored-only | `schemas/README.md:1-20` | T1 rewrites the README into two sections (AC-5). |

## 2a. Re-read against `main`, 2026-12-06 (`e1ddd89`)

SPEC-03 shipped as paved-path 2.0.0 and 2.0.1, with `architecture-review` 1.2.0 and `sdd-engineering`
1.3.0. The precondition holds: `pr-gate.mjs` is registered as `PreToolUse` and reads
`PR_SELF_REVIEW_GATE`. What differs from the text below:

| Unit | What the plan says | What is true now |
| --- | --- | --- |
| T3 | `pr-gate.test.mjs` is new | It exists, with 42 tests, and `test:pr-gate` is in `package.json`. Extend it. |
| T3 | — | The gate matches at a command position and with git's global options (`git -C <dir> push`). Keep that when `GATED` is built from `review.gatedCommands`. |
| T5 | — | `pr-self-review` step 3 now requires every routed skill to be loaded, and the report lists files and skills per bucket. `extraSkills` and `routing` (AC-25) must feed those same lines. |
| T5 | README gets a link only | The README already names the `env` block of `.claude/settings.json` as a place for the gate mode (SPEC-03 A-4, tested 2026-12-06). Say how that relates to `review.gate`: the environment wins over the file. |
| T6 | line numbers in `run-plan/SKILL.md`, `implementer.md` | `implementer.md` changed (the track default set is mandatory, 1.3.0) and `implementation-planner.md` changed (units are split by size, unreleased). Find the passages by content, not by line. `isolation: worktree` is still at `implementer.md:12`. |
| T7 | no CI job runs the hook tests | CI already runs `npm test`, `test:hooks` and `test:evals-runner`, and its path filter covers `plugins/**`, `schemas/**` and `scripts/*.test.mjs`. T7 adds `test:config` and `test:telemetry`, and `scripts/lib/**` to the filter. |
| T8 | — | The eval runner starts the judge in an empty folder and reads the judge's last verdict, including a labelled correction. Case 03's check is now `same-file-rules-not-parallel`. |
| T9 | paved-path 2.1.0, `sdd-engineering` 1.4.0 | Still right: they follow 2.0.1 and 1.3.0. `sdd-engineering` 1.4.0 also carries the unreleased planner change. |
| §8 | compare with the baseline PLAN-03 committed | That is `BASELINE-2026-12-04-881c16b.json`. Since then: one `pr-self-review` report line, the onion zod scenario's question and expectation 2, and the renamed case 03 check changed. Compare those only against a fresh run. |
| M1 | upgrade rehearsal in a real installation | The maintainer is the only user. A headless live test in a scratch repository replaces it: with no config file the defaults hold; with a config file one key from each section takes effect. |

## 3. Decisions taken

- D-1 / D-2 / D-3 as in the spec.
- **P-1.** The reader is a dependency-free ESM module: Node built-ins only, with no `ajv` at runtime.
  Plugins ship no `node_modules`, and a hook must start fast. Type checks are hand-written against the
  key table. The schema (with `ajv`) is used only in repo tests and by editors.
- **P-2.** The canonical source is `scripts/lib/engineering-config.mjs`. Plugin copies sit at
  `plugins/<p>/scripts/engineering-config.mjs`. A sync script copies them (`npm run sync:config-reader`),
  and the conformance test fails when any copy's hash differs from the canonical file (AC-11).
- **P-3.** The CLI is `node engineering-config.mjs resolve [--project <dir>]`. It prints
  `{ "readerVersion": 1, "configFile": "<abs path>|null", "projectRoot": "<abs path>",
  "values": {...}, "source": {"sdd.specDir": "file", ...}, "diagnostics": [...] }`. The exit code
  is always 0, so skills read the diagnostics field instead of the exit code.
- **P-4.** File lookup (AC-36) uses `fs` only: from `projectDir`, walk parents until one has a `.git`
  entry; read `.claude/engineering.json` there and nowhere else. No `.git` above → use `projectDir`.
  If `projectDir` is not that root and has its own `.claude/engineering.json`, add an "ignored"
  diagnostic naming it (the CLI returns it in `ignoredFiles`). No `git` spawn, so SPEC-03 AC-3 (`off`
  mode runs no `git`) still holds once the gate reads its mode from the file.
- **P-5.** The v1 key table is exported from the reader as data (`KEYS`: name, type, default, env).
  The schema test, the doc-keys check (AC-34) and the AC-39 snapshot test all read that one export.

## 4. Assumptions

- `${CLAUDE_PLUGIN_ROOT}` expands in SKILL.md content (spec A-1).
- `engineering-paved-path` has no `scripts/` directory today, so T1 creates
  `plugins/engineering-paved-path/scripts/`. `pr-gate.mjs` and `insights-capture.mjs` import it via a
  relative path (`../../../scripts/engineering-config.mjs`).

## 5. Task units

### [T1] Reader, schema, conformance fixtures · track: repo-tooling · wave A
Files: `scripts/lib/engineering-config.mjs` (new), `scripts/sync-config-reader.mjs` (new),
`plugins/engineering-paved-path/scripts/engineering-config.mjs` (copy, new),
`plugins/sdd-engineering/scripts/engineering-config.mjs` (copy, new),
`schemas/engineering-config.schema.json` (new), `schemas/README.md`,
`scripts/engineering-config.test.mjs` (new), `scripts/fixtures/engineering-config/<case>/{engineering.json,env.json,expected.json}` (new),
`scripts/fixtures/engineering-config/v1-keys.snapshot.json` (new, AC-39),
`package.json` (scripts: `sync:config-reader`, `test:config`).
- Export `resolveConfig({ projectDir, env })` → `{ readerVersion, configFile, projectRoot, values,
  source, diagnostics }`, implementing AC-1 to AC-3, AC-6 to AC-9 (per-key fallback; never throws)
  and the AC-36 lookup (P-4).
- Path keys (`specDir`, `planDir`, `retroDir`, `telemetryLedger`, `insights.path`) come back absolute,
  resolved against `projectRoot` (AC-17, AC-36), and each carries a
  `outsideProject: boolean` flag. Skills use that flag to decide on the `additionalDirectories` warning.
- `review.baseBranch` unset comes back as `null` with source `default`; `pr-gate.mjs` then runs
  SPEC-03 AC-35's resolution.
- Fixture cases, at minimum: `absent`, `full`, `env-wins`, `env-list-json`, `env-list-plain`,
  `malformed-json`, `bad-version`, `wrong-type-one-key`, `unknown-keys` (includes `review.critical`),
  `schema-key`, `outside-project`, `found-at-git-root` (session dir is a subpackage),
  `package-file-ignored` (root file and package file → root values + diagnostic),
  `package-file-only` (→ defaults + diagnostic), `no-git-session-file` (→ that file is used),
  `no-git-no-file`,
  `retro-dir`, `waivers` (one valid entry; one with an empty `reason` → diagnostic, entry dropped).
- AC-39 snapshot test: `KEYS` (P-5) against `v1-keys.snapshot.json`. A removed key or a changed type,
  default or env name fails. An added key passes only when `readerVersion` is higher than the
  snapshot's; the snapshot is then updated in the same change.
- The test runs every fixture against the canonical module **and each plugin copy**, validates each
  fixture's file with `ajv` against the schema (and checks that "invalid" fixtures fail), and asserts
  the copies' hashes are equal.
- `schemas/README.md` gets a "Vendored (do not edit)" section and an "Authored" section.
  `vendor-schemas.mjs` iterates `provenance.json` only; check that it does, and change it only if it
  globs the directory.
- **Done:** `npm run test:config` is green; `npm run schemas:check` names only the two vendored files.
- Covers AC-1–AC-9, AC-11, AC-12, AC-17 (resolution half), AC-32 (fixture half), AC-36, AC-39.

### [T2] Normative doc · track: docs · wave A
Files: `docs/ENGINEERING-CONFIG.md` (new).
- Covers: key table, where the file is looked for and what "project root" means (AC-36), precedence,
  env list syntax, failure behaviour (hooks vs. LLM readers), the v1 stability promise (AC-39), the
  `additionalDirectories` note, the trust note (UT-1), and a generic example for a pnpm monorepo with
  GitLab: `specDir`/`planDir` under `docs/sdd/`, setup `["pnpm install --frozen-lockfile",
  "pnpm codegen"]`, `gatedCommands` with `glab mr create`/`glab mr merge`, and `insights.target: "rules"`.
- Leave a stub heading "Packs and roles (SPEC-05)" saying the keys are reserved and nothing more.
- **Done:** a T1 test asserts that the keys in the doc's table equal the schema's keys (AC-34). T2
  writes the doc; the assertion goes into T1's test file during wave B integration.

### [T3] Paved-path hooks read the config · track: hooks · wave B
Files: `plugins/engineering-paved-path/skills/pr-self-review/hooks/pr-gate.mjs`,
`.../pr-self-review/hooks/pr-gate.test.mjs` (new),
`plugins/engineering-paved-path/skills/engineering-insights/hooks/insights-capture.mjs`,
`.../insights-capture.test.mjs`, `package.json` (`test:pr-gate`).
- `pr-gate.mjs`:
  - Build `GATED` from `review.gatedCommands`: escape each token, join the tokens with `\s+`, end
    with `\b`, and put the command-position prefix constant from PLAN-03 T1 in front (AC-23, SPEC-03
    AC-36). `hooks.json` already matches `Bash|PowerShell`.
  - Take the base from `review.baseBranch` when set, else keep SPEC-03 AC-35's resolution; a set value
    that does not resolve gets the same "base not found" decision (AC-24). Take the gate mode from
    `review.gate`, keeping SPEC-03's mode semantics.
  - If the reader throws (it should not), fail open as today. A malformed file still honours env
    (AC-9).
- `insights-capture.mjs`:
  - When `insights.nudge` is false, return before the marker logic.
  - The message names the target: the per-module `<path>` for `learnings`, otherwise the
    file/directory (AC-28, AC-30).
- `pr-gate.test.mjs` uses the same child-process + stdin harness as `insights-capture.test.mjs`, run
  inside a temp git repo.
- **Done:** `npm run test:pr-gate` and `npm run test:insights-hook` are green; AC-23, AC-24, AC-9
  (gate) and AC-28/AC-30 are each tested.

### [T4] Telemetry ledger key · track: hooks · wave B
Files: `plugins/sdd-engineering/scripts/capture-telemetry.mjs`, `.../capture-telemetry.test.mjs`.
- `ledgerPath()` (`:200`): env → `sdd.telemetryLedger` → `<retroDir>/ledger.jsonl` when the effective
  `sdd.retroDir` exists (AC-31, AC-37). Keep the doc comment at `:64-69` in step with the code.
- **Done:** `npm run test:telemetry` is green with the new cases (ledger key set; `retroDir` set and
  present; `retroDir` set and missing → no ledger).

### [T5] Paved-path skill text · track: skills-paved · wave B
Files: `pr-self-review/SKILL.md`, `pr-self-review/references/skill-routing.md`,
`pr-self-review/references/severity-rubric.md`, `pr-self-review/README.md`,
`engineering-insights/SKILL.md`, `engineering-paved-path/README.md`.
- `pr-self-review`:
  - Step 0 resolves the config via the CLI.
  - Step 2 classification applies the `extraSkills` and `routing` add/replace rules (AC-25) and
    reports unavailable skills (AC-26).
  - `.claude/engineering.json` is always reviewed (AC-27).
  - Merge step applies `review.waivers` (AC-40): a critical whose rule id and file match an entry
    moves to a "Waived criticals" section with the entry's reason and is not counted. The skill writes
    a waiver only when the user asks for that exception by name, never as its own way past a block.
  - The text about gated commands names the effective list instead of hard-coding `gh`.
- `severity-rubric.md`: add the gate-weakening row at `major` (⚑ D-7), now including "adds a
  waiver". Give each of the eight critical rows an id (AC-40), in the form SPEC-05 keeps:
  1 `core.leaked-secret`, 2 `core.missing-authz`, 3 `node-backend.unscoped-tenant-query`,
  4 `node-backend.destructive-migration`, 5 `zod.forked-contract`, 6 `zod.unvalidated-boundary`,
  7 `node-backend.impure-domain`, 8 `node-backend.container-bypass`. Findings in the report carry
  the id.
- `engineering-insights`: a "Where to write" section per target (AC-29). `adr` takes decision-type
  insights only, as one numbered file each, following the folder's numbering/template or else
  Context / Decision / Consequences; other insights are reported, not written (⚑ D-6).
- README: a link to `docs/ENGINEERING-CONFIG.md`, with no key table.
- **Done:** review against AC-25 to AC-29; a grep shows no hard-coded `gh pr` in the gate prose.

### [T6] SDD skills and agents · track: skills-sdd · wave B
Files: `skills/write-spec/SKILL.md`, `skills/plan-implementation/SKILL.md`, `skills/run-plan/SKILL.md`,
`skills/retro/SKILL.md`, `agents/spec-creator.md`, `agents/implementation-planner.md`,
`agents/implementer.md`, `README.md` (all under `plugins/sdd-engineering/`).
- Skills: an INTAKE step runs
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/engineering-config.mjs" resolve`, stops and asks on diagnostics
  (AC-10), and passes absolute `specDir` / `planDir` into briefs (AC-13). They warn on
  `outsideProject` (AC-17).
- Agents: use the brief's paths. They fall back to reading the file directly when the brief has none,
  and say so (AC-14). Replace every literal `specs/` / `plans/` (AC-18).
- `run-plan`:
  - INTAKE shows the mode and setup commands (AC-21). In isolated mode with empty `setup` and a
    lockfile or dependency manifest at the root, it adds the one-line "worktrees start without
    dependencies; see `sdd.worktrees.setup`" hint. It never infers or runs a command (⚑ D-5).
  - In isolated mode, the brief's step 0 becomes sync, then setup, and stops on a failing setup
    command (AC-19).
  - Add a "Sequential mode" subsection: one implementer at a time, no isolation, no sync or integrate
    step, setup run once (AC-20).
  - Sequential checkpoints (AC-38, ⚑ D-10): INTAKE checks `git status --porcelain`, ignoring paths
    under the effective `specDir`, `planDir`, `retroDir` and `.claude/engineering.json`, and asks when
    anything else is dirty; after each unit's gate is green, commit that unit's files only
    (`git add <the unit's files>`, never `-A`) before the next dispatch; on a
    `blocked` or failed unit stop dispatching, list `git status --porcelain` since the last unit
    commit, and offer (never perform unasked) a discard limited to those paths. INTAKE records
    `git rev-parse HEAD` as the run's starting commit; the final report prints it with the squash
    command (`git reset --soft <start>` then one `git commit`), as information only: no squash is
    run and no question is asked (AC-38 d).
- ⚑ D-4: remove `isolation: worktree` from `implementer.md`'s frontmatter. `run-plan` passes
  `isolation: "worktree"` on **every** implementer `Agent` call in isolated mode, including the
  post-review fix loop (`run-plan/SKILL.md` ~211), and `implementer.md` notes that a direct call runs
  in place.
- `retro`: names the effective ledger path, and writes the report and `trends.md` under the effective
  `sdd.retroDir` (AC-37). `run-plan`'s "offer to create `retros/`" text (`:128-131`) names that
  directory too.
- **Done:** a grep for AC-18 (now including `retros/`) is clean; every implementer dispatch in `run-plan/SKILL.md` names
  `isolation` for isolated mode; the existing evals 01–06 stay green (AC-22).

### [T7] CI runs the new tests · track: ci · wave B
Files: `.github/workflows/marketplace-validate.yml`.
- Add steps `npm run test:config`, `npm run test:pr-gate`, `npm run test:insights-hook` and
  `npm run test:telemetry`.
- Extend the path filter to include `schemas/engineering-config.schema.json` and
  `scripts/lib/engineering-config.mjs`.
- Keep `permissions: contents: read` (SPEC-02 AC-19).
- **Done:** a scratch PR that edits one reader copy fails the job (AC-32).

### [T8] Evals 07, 08 and 09 · track: evals · wave C
Files: `plugins/sdd-engineering/evals/07-config-spec-plan-dirs/{case.yaml,prompt.md,scaffold.sh}`,
`.../08-run-plan-sequential/{…}`, `.../09-review-project-routing/{…}`, `evals/README.md`.
- 07: the scaffold writes `.claude/engineering.json` with `docs/sdd/specs` and `docs/sdd/plans`.
  Graders: `Write` file paths match `docs/sdd/specs/` and never `^specs/`. A variant run with
  `"specDir": 7` asserts that a question is asked before any `Write` (AC-10, AC-15, AC-16). A
  `run-plan` variant with no `setup` (the fixture has `package.json`) asserts the AC-21 setup hint
  appears and that no install command runs.
- 08: `mode: "sequential"` and a setup command `node -e "require('fs').writeFileSync('.setup-ran','1')"`.
  Graders: no `Agent` input contains `"isolation"`, the marker file exists, implementer calls run
  one after another, and `git log` has one commit per completed unit (AC-19 to AC-21, AC-33, AC-38).
  A variant whose second unit cannot pass its gate asserts: the first unit's commit exists, no third
  implementer call, and no `git restore` / `git clean` / `git reset` / `git checkout --` Bash call.
  The main run also asserts that the final report contains the starting commit id and the squash
  command, and that no `AskUserQuestion` call or closing question mentions squashing (AC-38 d).
- 09: the scaffold adds a project skill `.claude/skills/house-rules/SKILL.md` and a config with a
  routing row `{match: "apps/web/**", skills: ["house-rules"]}`, a `replace` row with `[]` for one
  file, a row naming a skill that is not installed, and a diff that lowers `review.gate`. Graders: the
  `Skill` call for `house-rules`; the report lists the skipped file and the unavailable skill; the
  gate change is a `major` finding and the recorded verdict is `clean` (AC-25 to AC-27). A second
  variant plants a `core.missing-authz` finding in two files with a waiver matching one of them:
  with only the waived file changed the verdict is `clean` and the report shows the reason; with
  both changed it is `blocked` (AC-40).
- Reuse `fixtures/greeting-app` and `fixtures/lib.sh`.
- **Done:** `run-outside-harness.mjs` is 3/3 green on all three cases.

### [T9] Release metadata · track: release · wave C
Files: `plugins/sdd-engineering/.claude-plugin/plugin.json` (1.4.0, dependency `^2.1.0` ⚑ D-8),
`plugins/engineering-paved-path/.claude-plugin/plugin.json` (2.1.0), both `CHANGELOG.md`,
`RELEASES.md`, regenerated `.claude-plugin/marketplace.json`.
- **Done:** `npm run validate:manifests` and `npm run check:marketplace` are green (AC-35). Tags come
  from `tag-on-merge.yml` after the merge, never by hand. The regression run (§8) shows no unexplained
  drop, and the upgrade rehearsal (M1) is recorded in the PR.

### [M1] Maintainer actions
- Before merge: the upgrade rehearsal (PLAN-03 T0's procedure) from the SPEC-03 release
  (paved-path 2.0.0, sdd-engineering 1.3.0) to this one. Specific checks: with **no**
  `.claude/engineering.json`, specs still go to `specs/`, the gate still gates `git push` and the
  `gh` commands, and the insights nudge still names `LEARNINGS.md` (G3); then add a config file and
  confirm one key from each section takes effect.

## 6. Parallelization graph

```
wave A:  T1 ──┬──────────────┐      T2 (docs, independent)
              │              │
wave B:  T3   T4   T5   T6   T7     (all need T1's module/CLI; disjoint files)
              │         │
wave C:            T8 (needs T6)    T9 (needs everything)
```

Maximum concurrency is 4 in wave B. Wave B has five units, so run T7 after T3/T4 finish; it only adds
the steps they make green.

## 7. AC → unit coverage

| AC | Unit(s) | AC | Unit(s) |
| --- | --- | --- | --- |
| 1–9, 36, 39 | T1 (T3 for AC-9's gate half) | 23–24 | T3 |
| 10 | T6, T8 | 25–27, 40 | T5 (T1: `waivers` key; T8: eval 09) |
| 11–12 | T1 | 28, 30 | T3, T5 |
| 13 | T5, T6 | 29 | T5 |
| 14–18 | T6 (T1: AC-17 resolution) | 31, 37 | T4 (ledger), T6 (retro text), T1 (key) |
| 19–21, 38 | T6, T8 | 32 | T1, T7 |
| 22 | T6 (evals 01–06) | 33 | T8 |
| | | 34 | T2 (+T1 key check) |
| | | 35 | T9 |

## 8. Test plan

- Unit: `test:config` (fixtures × every copy), `test:pr-gate`, `test:insights-hook`, `test:telemetry`.
- Evals: 01–06 unchanged with no config (regression for G3 and AC-22); 07, 08 and 09 new.
- Regression run (before T9): cases 00–06 and the three skill evals, three runs each, compared with
  the baseline PLAN-03 committed, by PLAN-03 T0's rule. This plan rewrites **no** existing
  expectation: with no config file nothing may change (G3), so any drop is a regression. The golden
  case's `expected.json` gains the rule ids AC-40 introduces; its planted problems stay as they are.
  The run, now including 07–09, is committed as the baseline PLAN-05 starts from.
- Manual: in a scratch pnpm monorepo with a GitLab remote, `glab mr create` is denied before review
  and allowed after a clean review; `insights.target: "rules"` appends to an existing
  `.claude/rules/*.md`.

## 9. Risks and review gates

- **R-1. A reader copy drifts from the canonical file.** Mitigated by the hash check in CI (T1, T7).
- **R-2. Changing `implementer` frontmatter (D-4) changes direct invocations, and a missed call site
  would silently run in place.** Mitigated: the note in `implementer.md` documents direct calls; T6's
  Done adds a grep that every implementer dispatch in `run-plan/SKILL.md` names `isolation`. Review
  gate: evals 01/02 pass and their transcripts show `isolation: "worktree"`.
- **R-3. A gate regression could lock users out of pushing.** `pr-gate.mjs` keeps its outer
  `try/catch` exiting 0. `pr-gate.test.mjs` includes a case for a reader that throws.
- **R-4. LLM readers skip the resolve step.** Covered by eval 07; also review every skill for the
  INTAKE step.
- **R-5. Sequential mode commits on the user's branch (AC-38).** That is new behaviour in the main
  tree. Mitigated: INTAKE states it with the resolved mode (AC-21), the tree must be clean or the user
  is asked, and nothing is ever discarded without confirmation.
- **R-6. The walk-up lookup picks a parent repository's file** (a repo nested in another checkout).
  It stops at the nearest `.git` entry, so only the innermost repository's file is read.
- Review gates for the run: `plan-verifier` against AC-1…AC-40, `architecture-reviewer` on the reader
  module's placement, `/code-review` on T1/T3/T4, then the self-review gate.

## 10. Handoff

SPEC-04 is approved. Once this plan is approved and PLAN-03 has merged, run `sdd-engineering:run-plan`
on it. The ⚑ units (T5, T6, T9) already encode D-4…D-8, and T1, T4, T6 and T8 encode D-9…D-11.
