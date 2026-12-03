# PLAN-03 — Paved-path defect fixes and project-instruction precedence

- **Plan ID:** PLAN-03   **Spec:** [`specs/engineering-paved-path/SPEC-03-2026-12-03-paved-path-defects-and-project-precedence.md`](../specs/engineering-paved-path/SPEC-03-2026-12-03-paved-path-defects-and-project-precedence.md) (`approved`, AC-1…AC-36; NC-1 → D-6 `enforce`, NC-2 → D-7; revised twice 2026-12-03: AC-32…AC-36, D-8, D-9)
- **Date:** 2026-12-03   **Module:** `engineering-paved-path`   **Owner:** RostK
- **Execution mode:** multi-agent, 10 task units (9 in wave A, 1 in wave B), max concurrency 5,
  preceded by T0 (regression baseline, run on `main` before anything changes)
- **Status:** approved by the maintainer, 2026-12-03. The spec is approved. NC-1 was answered against
  the draft's recommendation (`enforce`, not `off`), and T1, T6, T9 and M1 below already reflect that.
  **T0 is done** (merged as `f14c9ff`; baseline at
  `plugins/sdd-engineering/evals/baselines/BASELINE-2026-12-03-945d728.json`).

---

## 1. Execution mode

**Multi-agent: 9 units in wave A, then one release unit in wave B.** The work is mostly content
editing across disjoint skill folders, so it parallelises well. The one hazard is **files that several
ACs touch**, and the unit boundaries below are drawn around them:

- `pr-self-review/SKILL.md` + `README.md` are touched by AC-8/9 (gate docs), AC-22 (tenant key), and
  AC-26/27 (precedence). They are **one** unit (T6). T1 owns only the code, test, and `hooks.json`.
- The precedence preamble (AC-24) touches all 13 `SKILL.md`. Each unit adds it to the skills it
  already owns. T8 adds it to the 8 skills nobody else touches and owns the checker.
- `package.json` and `marketplace-validate.yml` are edited only by T8.

Every wave-A brief starts with **step 0: sync the worktree to the integration branch** (PLAN-02's
staleness lesson).

## 2. Verification of the spec against the tree

Re-checked 2026-12-03. **All §1 claims confirmed.** Three findings matter for execution:

1. **Plugin hook tests are not run by vitest.** `vitest.config.mjs` includes only
   `scripts/**/*.test.mjs` and excludes `plugins/**`. Hook tests run under `node --test` via npm scripts
   (`test:insights-hook`, `test:telemetry`), and **no workflow runs them**. So AC-6's test follows the
   `node --test` convention, and AC-7 adds the CI step.
2. **`zod/AGENTS.md` is a hand-kept 97-line index, not a compiled bundle.** It says "42 rules" while
   `SKILL.md` says 43 and `references/` holds 43 rule files (+ `_sections.md`). There's no build step
   to rerun; fix the count by hand.
3. **`marketplace-validate.yml`'s `paths:` filter lists specific scripts.** A new `scripts/*.mjs`
   checker must be added to that list, or edits to the checker alone won't trigger CI.

## 3. Decisions taken

- D-1…D-3 as recorded in SPEC-03 §7 (maintainer, 2026-12-03).
- **P-1.** Zod-3-free sections are fenced in Markdown by
  `<!-- zod3-migration:start -->` / `<!-- zod3-migration:end -->`. AC-12's checker skips fenced
  regions; the AC-11 table is the only fenced region allowed.
- **P-2.** One checker, `scripts/lint-skills.mjs`, with pure functions tested by vitest
  (`scripts/lint-skills.test.mjs`), covers AC-12 (forbidden Zod 3 patterns), AC-15 (every
  `<plugin>:<skill>` reference resolves to `plugins/<plugin>/skills/<skill>/SKILL.md`), and AC-25
  (preamble present). It follows the `validate-manifests.mjs` pattern: pure rules + thin CLI.
- **P-3.** Rule files keep their filenames (`error-use-flatten.md` etc.) so `SKILL.md` links and any
  external link stay stable. Only the content changes (AC-14).

## 4. Task units

### [T0] Regression baseline and golden review fixture · track: evals · before wave A
**ACs:** none; this is the regression guard for all of them, and for PLAN-04…PLAN-06, which reuse it.
It runs on `main` **before any other unit changes a file**: its results are what every later run is
compared with. **Files:** new `plugins/sdd-engineering/evals/00-golden-review/{case.yaml,prompt.md,scaffold.sh}`,
new `plugins/sdd-engineering/evals/fixtures/golden-review/{changes.patch,expected.json}`,
`plugins/sdd-engineering/evals/run-outside-harness.mjs` (new `--out <file>` and `--model <id>` options), new
`plugins/sdd-engineering/evals/baselines/README.md` and `baselines/BASELINE-<date>-<short sha>.json`,
`plugins/sdd-engineering/evals/README.md` (a "Baselines and regression runs" section).
- **Golden fixture.** A patch the scaffold applies on top of `fixtures/greeting-app`, with planted
  problems. `expected.json` lists each one: file, the severity-rubric row it belongs to, expected
  severity. Plant one problem for every critical row the fixture app can express (at least rows 1, 2,
  3 and 7: a hard-coded secret, a route with no authorization check, a repository query without its
  tenant filter, a domain module importing the HTTP layer), two findings the rubric rates below
  critical, and one changed file with nothing wrong in it (the false-positive check). The patch and
  `expected.json` are frozen after this unit: later plans may change the case's plugin list and add
  rule ids to `expected.json`, never the planted problems.
- **Golden case** (`00-golden-review`, tag `harness`): `pr-self-review` over the scaffolded diff.
  Graders: one `llm` grader per planted problem (reported, at the expected severity), one for "verdict
  recorded as `blocked`", one for "no critical reported on the clean file". The per-grader results are
  the matrix that gets compared.
- **Saving results.** `run-outside-harness.mjs --out <file>` writes, per case, run and grader,
  pass or fail as JSON (today it only prints). For harness cases, take the same per-grader summary from
  `evals/results/`.
- **Same models on both sides.** Three models decide a result, and today none of them is pinned: the
  main-thread model (the runner passes no `--model`, so it is whatever the login defaults to), the
  agents' models (`model: sonnet` or `model: opus` in their frontmatter, aliases that move when a new
  model ships), and the judge (`--judge-model`, also given as an alias). So:
  - The runner gains `--model <id>` for the main thread. It and the harness command are always given
    **full model ids**, never aliases, for the main thread and the judge.
  - What the aliases in agent frontmatter resolve to is pinned for the run through Claude Code's
    alias-override environment variables. T0 confirms their names in the documentation before
    relying on them; if an alias cannot be pinned, the run still records what it resolved to.
  - Every result file records the ids actually used, read from the run's trace and not from the
    command line: main thread, each subagent, the judge, and the Claude Code version.
  - A comparison is valid only between two runs whose recorded ids and Claude Code version are
    identical. When they cannot be (a model was retired, Claude Code was upgraded, an alias moved),
    first re-run the **baseline commit** with the current models, in a worktree at the commit the
    baseline records, and compare against that. Results are never compared across models.
  - The plugin files keep their aliases. Writing full ids into agent frontmatter would change what
    ships to users, only to make a test repeatable.
- **Baseline run.** Three runs each of cases 01–02 (outside runner), 03–06 and 00 (harness), and the
  three skill evals §7 names (frontend-ui-architecture, onion-architecture, pr-self-review), with the
  models pinned as above. Record the commit, the Claude Code version, the model ids, each grader's
  pass count (n of 3) and the cost. Commit the JSON.
- **Comparison rule** (written into `baselines/README.md`; applied at every plan's release gate). Re-run
  the same set on the integrated tree, with the same model ids and Claude Code version the baseline
  recorded (or against a baseline re-run, as above). A grader that passed at least 2 of 3 runs in the baseline and
  passes at most 1 of 3 now is a regression: it blocks the release until it is fixed or explained in
  the PR. A grader whose expectation the plan itself rewrites is excluded for that run; each plan names
  those up front. Each plan commits its own run as the next baseline.
- **Upgrade rehearsal procedure** (also in `baselines/README.md`; each plan's maintainer actions run
  it). In a scratch project, add a checkout of this repository at the last released commit as the
  marketplace and install `sdd-engineering` (which brings its dependencies). Switch that checkout to
  the release branch and update the marketplace. Then check: every plugin loads at the expected
  version with no dependency error; the skill listing has the expected IDs; an un-reviewed `git push`
  is handled once, as the release intends; the insights nudge appears once; with no config file the
  spec directory is the default. Record the result in the release PR.
- **Done:** the baseline file is committed on the integration branch before wave A starts. The golden
  case produces a full matrix in 3 of 3 runs. It does not have to be all-pass: the baseline records
  what today's review actually finds.

### [T1] Register and harden the push gate · track: hooks · wave A
**ACs:** 1–7 (code half), 32–36. **Files:** `plugins/engineering-paved-path/hooks/hooks.json`,
`skills/pr-self-review/hooks/pr-gate.mjs`, **new** `skills/pr-self-review/hooks/pr-gate.test.mjs`.
- Add the `PreToolUse` entry with matcher `Bash|PowerShell` (AC-1), quoting `${CLAUDE_PLUGIN_ROOT}`
  like the `Stop` entry. The script reads `tool_input.command` for both tools; one test case sends a
  payload with `tool_name: "PowerShell"`.
- Read `PR_SELF_REVIEW_GATE` first. Unset or empty → `enforce` (D-6). An unrecognised value →
  `enforce` plus a one-line stderr warning (AC-5). Only the explicit `off` exits 0 **before** parsing
  stdin or spawning `git`. Have `deny()` become `decide(mode, reason)`, which emits `"deny"` or `"ask"`.
- Rework state and scope as SPEC-03 D-9 decides (this replaces the per-bug patches of the first
  revision):
  - **State location (AC-32).** `STATE_FILE = <git rev-parse --git-dir>/claude/pr-self-review-state.json`,
    resolved from `PROJECT_DIR`; `record` does `mkdirSync(dirname, { recursive: true })`. The old
    `.claude/.pr-self-review-state.json` is neither read nor written.
  - **Scope identity (AC-33, AC-34).** `mb = git merge-base <base> HEAD`. Changed paths =
    `git diff --name-status -z --no-renames <mb>` (working tree against the merge-base, so committed,
    staged and unstaged changes are one list) ∪ `git ls-files --others --exclude-standard -z`. Blob ids
    for the paths that exist: one `git hash-object --stdin-paths` call (no `-w`, so nothing is written
    to the object store). Hash = sha256 over `mb` and the sorted `path\0<blob id | "D">` entries.
    Empty list → `""` → allow, as today. No call touches the index, the tree or a ref.
  - **Command position (AC-36).** Each gated pattern is a shared prefix followed by the command's
    tokens joined with `\s+` and a closing `\b`. The prefix matches the start of the string or one
    of the separators AC-36 lists (`;`, `&`, `|`, `(`, `$(`, a backtick, a newline), then optional
    whitespace, then any number of `NAME=value` assignments. Keep the prefix in one constant:
    PLAN-04 T3 reuses it when the list becomes configurable.
  - `resolveBase()`: the env value if set, else the first of `main`, `origin/main`, and the target of
    `git symbolic-ref refs/remotes/origin/HEAD` for which `git rev-parse --verify --quiet <ref>^{commit}`
    succeeds. No base → `decide(mode, "base not found … set PR_SELF_REVIEW_BASE")` instead of the
    empty-scope allow (AC-35, D-8). `record` prints the base it used, and with no base it writes
    nothing and exits 1 with the same reason.
- Rewrite the header comment: registered, three modes, default, base resolution order, state file
  location, content-based scope.
- Test: `node --test`. Each case builds a temp git repo (`git init`, commit on `main`, branch, change)
  and runs the script with `CLAUDE_PROJECT_DIR` pointing at it, piping a `{tool_input:{command}}` payload.
  Mirror `insights-capture.test.mjs`'s spawn helper. Cover the AC-6 matrix × modes `ask` / `enforce`,
  plus `off` and an unknown value. Add the AC-32…AC-36 cases: no `.claude/` and no `.gitignore`
  (`record` works, `git status --porcelain` unchanged, first review not stale); a linked worktree has
  its own state; an untracked file edited after `record`; a binary file changed after `record`;
  `record` → `git commit -am` → gated command allowed, then an amended content change → stale;
  `git status --porcelain` and `git stash list` equal before and after a hook run;
  a `develop` repo with `origin/HEAD` → `develop` (use a local bare repo as `origin`); a `master`-only
  repo with no remote, with and without `PR_SELF_REVIEW_BASE=master`, including `record` exiting 1;
  the four AC-36 command strings.
- **Done:** `node --test plugins/engineering-paved-path/skills/pr-self-review/hooks/pr-gate.test.mjs`
  passes on Windows and Linux.

### [T2] Zod skill: version framing, migration table, guidelines · track: content · wave A
**ACs:** 10, 11, 15, 16, 24 (zod). **Files:** `skills/zod/SKILL.md`, `skills/zod/AGENTS.md`,
`skills/zod/README.md`, **new** `skills/zod/references/migrating-from-zod-3.md`,
`docs/PLUGIN-GUIDELINES.md`.
- The description says *Zod 4*. Drop the `react-hook-form` / `orval` skill names (AC-15) but keep a
  "does not cover form-library integration or OpenAPI client generation" clause.
- The migration table (fenced per P-1) has one row per SPEC-03 §1.2 row plus `ctx.path`, `.nonstrict()`,
  `z.string().ip()`, and the v4.4 `z.unknown()` key change, each citing zod.dev.
- `PLUGIN-GUIDELINES.md` rule 3: replace the example with an in-marketplace pair (e.g.
  `onion-architecture` → `drizzle-orm-patterns`) and add "name only skills in this marketplace".
- Fix the AGENTS.md rule count. Add the preamble to `zod/SKILL.md`.

### [T3a] Zod rules: schema-, parse-, type-, error- · track: content · wave A
**ACs:** 12, 13, 14. **Files:** `skills/zod/references/{schema,parse,type,error}-*.md` (22 files).
Rewrite every example to Zod 4: top-level string formats, the `error` param, `z.flattenError` /
`z.treeifyError` / `z.prettifyError`. Rule *titles* that name a v3 API (e.g. "use flatten") keep the
filename but retitle the heading (P-3). **Done:** `node scripts/lint-skills.mjs --only zod` reports zero
hits in these files (if T8 has not landed yet, run the AC-12 regex by hand).

### [T3b] Zod rules: object-, compose-, refine-, perf- · track: content · wave A
**ACs:** 12, 13. **Files:** `skills/zod/references/{object,compose,refine,perf}-*.md` (21 files).
Make `object-strict-vs-strip` teach `z.strictObject` / `z.looseObject`, and `object-extend-for-composition`
drop `.merge`. Drop `.deepPartial`. Check `superRefine` examples don't read `ctx.path`. Same "Done" as
T3a.

### [T4] Security: neutral method + per-stack examples · track: content · wave A
**ACs:** 17, 18, 19, 24 (security). **Files:** `skills/security/SKILL.md`, `examples.md` → **move**
to `examples/express-mongodb-jwt.md` (also gets `SKILL.md`'s current "Framework Security Quirks"),
**new** `examples/fastify-drizzle-postgres.md`, **new** `examples/nextjs-app-router.md`,
`checklists.md` (neutralise any Mongo/JWT-only item, or tag it with its stack), `references.md` (group
stack docs under per-stack headings and add Fastify / Drizzle / Postgres / Next.js official security
docs).
- `SKILL.md` keeps §§ Core Philosophy, OWASP table (column renamed to "What to look for", stack-neutral),
  A01–A10 as method, Secret Detection, Agentic AI, Review Process, Severity, ASVS. Replace the
  "MongoDB NoSQL Injection" subsection under A05 with neutral "Query injection (SQL/NoSQL)".
- New examples: unsafe/safe pairs per the AC-18 list. Each example cites the official doc it relies on;
  no invented APIs. `sql.raw` / `sql` template behaviour is taken from Drizzle docs, and Server Action
  exposure from Next.js docs.
- **Done:** `grep -E "Express|Mongo|JWT" skills/security/SKILL.md` hits only the stack-examples index.

### [T5] Onion: pattern vs worked example · track: content · wave A
**ACs:** 20, 21, 23 (onion), 24 (onion). **Files:** `skills/onion-architecture/SKILL.md`,
`references/{the-onion,dependency-rules,persistence-and-contracts}.md`, **new**
`references/worked-example.md`, `evals/evals.json`, `README.md`.
Defaults are phrased in role names. All concrete paths move to `worked-example.md`, whose first
paragraph says "one possible layout". Module registration offers registry-module **or** explicit
registration (no barrel requirement). Rewrite eval expectations by role.

### [T6] pr-self-review: docs, generic rubric, precedence step · track: content · wave A
**ACs:** 8, 9, 22, 23 (pr), 24 (pr), 26, 27. **Files:** `skills/pr-self-review/SKILL.md`,
`README.md`, `references/severity-rubric.md`, `references/skill-routing.md`, `evals/evals.json`.
- README §17–23 and SKILL "When it runs": registration, modes, default `enforce`, opt-out (`off`) and
  soften (`ask`), the headless/CI note (EC-8), base override and resolution order (AC-35), where the
  state file now lives and that the old one can be deleted (AC-32), that committing after a review
  keeps it valid (AC-34), that wrapped commands are not gated (AC-36), that there is no per-finding
  waiver yet (EC-9), GitHub-only gated set (configurable in SPEC-04).
- New procedure step **1.5 "Load project instructions"** (AC-26) and a merge-step rule (AC-27): drop
  findings that contradict a cited project rule into an informational line. Per D-7, severity-rubric
  rows 1–2 are exempt: they stay critical and cite the conflicting rule instead.
- Tenant key is generic. Routing globs are labelled examples.
- Evals: add the no-barrel-rule case (AC-27 Verify) and a security-exemption case.

### [T7] frontend-ui-architecture: barrel as option · track: content · wave A
**ACs:** 24 (fua), 28. **Files:** `skills/frontend-ui-architecture/SKILL.md`,
`references/folder-structure.md`, `references/where-things-go.md` (if it repeats the rule),
`evals/evals.json`. `SKILL.md:26` becomes "features expose a deliberate public surface and never import
each other's internals — via a per-feature entry file *or* direct file imports, whichever the project
mandates". Fix `:74`, `:105`, and `folder-structure.md:45,61`. In the eval, replace line 12's
`index.ts` requirement and add a project-rule-defers expectation.

### [T8] Preamble sweep, checker, CI wiring · track: repo-tooling · wave A
**ACs:** 7 (CI), 12/15 (automation), 24 (remaining 8 skills), 25. **Files:** `SKILL.md` of
`drizzle-orm-patterns`, `engineering-insights`, `fastify-best-practices`, `next-best-practices`,
`postgresql-table-design`, `react-best-practices`, `react-testing-library`, `typescript-expert`
(preamble line only), **new** `scripts/lint-skills.mjs`, **new** `scripts/lint-skills.test.mjs`,
`package.json` (`lint:skills`, `test:pr-gate`, `test:hooks` = insights + pr-gate),
`.github/workflows/marketplace-validate.yml` (steps `npm run lint:skills` and `npm run test:hooks`;
add `scripts/lint-skills.mjs` to `paths:`).
- The checker's rules are pure functions over `(path, text)`. It fails with `file:line` + rule id. The
  vitest test uses inline fixtures, never the live tree.
- In CI the checker runs against the **integrated** tree. Before wave B it must be green on the merged
  wave-A result. This is the gate between waves.

### [T9] Release paved-path 2.0.0 + dependent ranges · track: release · wave B
**ACs:** 29, 30, 31. **Files:** `plugins/engineering-paved-path/.claude-plugin/plugin.json` (version
`2.0.0`, and a description without a single security stack); `plugins/architecture-review/` and
`plugins/sdd-engineering/` `.claude-plugin/plugin.json` (range `^2.0.0`; versions `1.2.0` / `1.3.0`) and
their `CHANGELOG.md` notes (AC-31); paved-path `CHANGELOG.md` `[2.0.0]`, opening with the BREAKING
note and the `PR_SELF_REVIEW_GATE=off|ask` opt-out (AC-29), then (Fixed: gate registration,
Zod 4, onion/security generalisation; Added: modes, per-stack security examples, precedence preamble +
pr-self-review step; Changed: frontend barrel guidance), `RELEASES.md`, `.claude-plugin/marketplace.json`
(**only** via `npm run gen:marketplace` for `version`; hand-edit the entry `description` to match AC-30).
The SPEC-02 automation creates three tags on merge (`engineering-paved-path--v2.0.0`,
`architecture-review--v1.2.0`, `sdd-engineering--v1.3.0`). Do not tag by hand. All three bumps must
land in **one** merge, or a catalog with paved-path 2.0.0 and a `^1.0.0` dependent would exist on `main`.

### [M1] Maintainer actions
- ~~Answer NC-1 and NC-2~~ — done 2026-12-03; SPEC-03 is `approved` in `specs/INDEX.md`.
- Before merge: the upgrade rehearsal (T0) from 1.0.1 / 1.1.0 / 1.2.0 to this release. Specific
  checks: the gate now denies an un-reviewed push with `PR_SELF_REVIEW_GATE` unset, and `off` restores
  the old behaviour; `architecture-review` and `sdd-engineering` accept paved-path 2.0.0.
- After merge: `node site/scripts/gen-keywords.mjs --stale` (needs `ANTHROPIC_API_KEY`; PI-3).
- A manual smoke test in a real session: install the plugin with `PR_SELF_REVIEW_GATE` **unset**, and
  confirm `git push` is denied on an un-reviewed diff; then set `off` and confirm it passes
  (A-1/A-2 can only be fully proven live). On Windows, repeat the denied push through the PowerShell
  tool.
- The A-4 test, before T6's docs are final: put `"env": { "PR_SELF_REVIEW_GATE": "off" }` in the
  project's `.claude/settings.json`, start a session without the variable in the shell, and see
  whether an un-reviewed `git push` passes. Record the result in SPEC-03 A-4; T6 names the settings
  `env` block in the README only if it passed.

## 5. Parallelization graph

```
wave A:  T1  T2  T3a  T3b  T4  T5  T6  T7  T8      (max 5 concurrent; T3a/T3b after T2 lands
                                                    the migration table so wording matches)
            └── integrate ── npm run lint:skills && npm run test:hooks && npm test ── green
            └── regression run against the T0 baseline (comparison rule) ── no unexplained drop
wave B:  T9
```
T0 comes before everything above, alone, on `main`:
```
T0 ── baseline committed ──► wave A
```
T3a/T3b are a soft dependency on T2 (shared vocabulary). Start them after T2's table exists, or give
them the table text in the brief.

## 6. AC → unit coverage

| AC | Unit | AC | Unit | AC | Unit |
|---|---|---|---|---|---|
| 1–6, 32–36 | T1 (T6: docs for 32, 34–36) | 13–14 | T3a/T3b | 24 | T2, T4–T8 |
| 7 | T1 (test), T8 (CI) | 15 | T2 (+T8 check) | 25 | T8 |
| 8–9 | T6 | 16 | T2 | 26–27 | T6 |
| 10–11 | T2 | 17–19 | T4 | 28 | T7 |
| 12 | T3a/T3b (+T8 check) | 20–21 | T5 | 29–31 | T9 |
| | | 22–23 | T5 (onion), T6 (pr) | | |

## 7. Test plan

- **Unit (automated):** `pr-gate.test.mjs` (T1), `lint-skills.test.mjs` (T8), existing
  `insights-capture.test.mjs`, root `npm test`.
- **Repository checks (automated, CI):** `npm run lint:skills` (AC-12, AC-15, AC-25),
  `npm run test:hooks` (AC-6, AC-7, AC-32…AC-36), `npm run validate:manifests`,
  `npm run check:marketplace`.
- **Skill evals (manual, skill-creator `evals.json`):** frontend-ui-architecture (barrel option +
  defer), onion-architecture (role names), pr-self-review (no-barrel rule → clean; security exemption →
  blocked with rule cited). Run before T9.
- **Live smoke (manual, M1):** gate modes in a real session; one Zod 4 generation prompt to check the
  skill produces `z.email()` / `{ error }`.
- **Regression run (before T9):** cases 00–06 and the three skill evals, three runs each, compared
  with the T0 baseline by T0's rule. Expectations this plan rewrites, and so excludes from the
  comparison: `frontend-ui-architecture` eval line 12 (`index.ts`, AC-28) and the onion and
  pr-self-review expectations that name `platform/container.ts` or `workspace_id` (AC-23). Everything
  else, including every planted critical in the golden case, must hold. The run is committed as the
  baseline PLAN-04 starts from.
- **Upgrade rehearsal (manual, M1):** as T0 describes.

## 8. Risks & review gates

- **R-1 Gate on by default (D-6).** Every existing install starts denying un-reviewed pushes on update,
  including headless/CI sessions (EC-8). Mitigation: major version, a BREAKING first line in the
  CHANGELOG with the one-variable opt-out, dependent CHANGELOG notes (AC-31), and the hook staying
  fail-open on its own errors.
- **R-6 Base resolution denies where it used to allow (AC-35).** A repo with no `main`, no
  `origin/main` and no `origin/HEAD` now gets a "base not found" decision instead of a silent pass.
  Mitigation: the reason text names the one variable to set, and the CHANGELOG lists it next to the
  opt-out.
- **R-9 A model change is mistaken for a regression, or hides one.** The plans run weeks apart and
  model aliases move in between. Mitigation: T0 pins and records model ids, and a comparison across
  different ids is not allowed; the baseline commit is re-run with the current models instead.
- **R-8 Eval noise hides or fakes a regression.** The cases are model-driven and vary between runs.
  Mitigation: three runs and a 2-of-3 threshold in both directions (T0's rule); a drop is looked at,
  not auto-failed; the golden case uses planted problems with a fixed answer key, so it does not
  depend on a judge's taste.
- **R-7 Existing state files are orphaned (AC-32).** Anyone who used `/pr-self-review` on 1.x has a
  `.claude/.pr-self-review-state.json` that is no longer read. Harmless (the next review writes the
  new one); the README and CHANGELOG say it can be deleted.
- **R-2 Zod rewrite drift.** 43 files edited by two agents can drift in voice and API choice. Mitigation:
  T2's table is the vocabulary, and the checker is a hard gate. Review samples 5 files per unit.
- **R-3 New security examples invent APIs.** Mitigation: every example cites an official doc (T4 brief).
  The reviewer spot-checks Drizzle `sql` and Next.js Server Action claims.
- **R-4 Precedence over-reach.** A model may stretch "project rule" to dismiss real findings.
  Mitigation: AC-27 requires citing the rule file, and D-7 keeps security criticals.
- **R-5 Hook cost on every Bash call.** Node startup on each `Bash` tool call. In `off` mode the script
  exits before reading stdin. Accepted.
- **Review gates:** plan-verifier on AC coverage, `/code-review` on T1 + T8 (the only code), and
  `pr-self-review` on the whole diff (dogfooding the gate it fixes).

## 9. Handoff

Ready for `sdd-engineering:run-plan` once this plan is approved. SPEC-05 relies on this plan's
seams: `security/examples/<stack>.md` (moves to packs), `onion-architecture/references/worked-example.md`
(stays with node-backend-pack), the `zod` migration table (zod-pack), and `scripts/lint-skills.mjs`
(extend its preamble rule to every pack's skills). SPEC-04 inherits `PR_SELF_REVIEW_GATE`'s three values
for its file key.
