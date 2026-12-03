# SPEC-04 — Project config file (`.claude/engineering.json`) and a configurable SDD / review / insights workflow

- **Spec ID:** SPEC-04
- **Module:** `sdd-engineering` (cross-cutting: `engineering-paved-path` hooks + skills, `schemas/`, `docs/`)
- **Date:** 2026-12-03
- **Status:** approved (NC-1 … NC-5 resolved by the maintainer, 2026-12-03)
- **Owner:** RostK
- **Supersedes:** none
- **Sequence:** SPEC-03 → **SPEC-04** → SPEC-05. This spec assumes SPEC-03 has landed (the `pr-gate`
  `PreToolUse` hook is registered and has the modes `off | ask | enforce`). SPEC-05 adds the keys
  `packs`, `roles` and `review.critical` to the file defined here and must not rename any key below.

> **Module note.** First spec filed under `specs/sdd-engineering/`. Most readers live in that plugin;
> three readers live in `engineering-paved-path`, which SPEC-05 later splits.

---

## 1. Problem

The reporting consumer is a pnpm monorepo (Next.js 16 App Router, React 19, Zod 4, Vitest + Storybook
interaction tests + MSW + Playwright). It uses GitLab merge requests, gitignores its generated GraphQL
schemas (so they need a codegen step), and keeps its conventions in `CLAUDE.md` and `.claude/rules/*.md`.
When it adopted the marketplace, every workflow location and every outbound command turned out to be
hard-coded or configurable only by an undocumented per-machine env var. A team cannot commit any of it.

### 1.1 Spec and plan directories are named "default" but cannot be changed

Every reader says "default", yet nothing anywhere reads a different value:

| Location | Text |
| --- | --- |
| `plugins/sdd-engineering/skills/write-spec/SKILL.md:13,19` | "default `specs/`" |
| `plugins/sdd-engineering/agents/spec-creator.md:9,27` | writes "only under the project's spec directory (default `specs/`)" |
| `plugins/sdd-engineering/agents/spec-creator.md:82` | next id read from `specs/INDEX.md` (literal path) |
| `plugins/sdd-engineering/skills/plan-implementation/SKILL.md:14,26,33,47` | "default `plans/`", "default specs/" |
| `plugins/sdd-engineering/agents/implementation-planner.md:282,300` | "`plans/`", "(default `plans/`)" |

The only configurable locations in the plugin are `SDD_TELEMETRY_LEDGER`
(`plugins/sdd-engineering/scripts/capture-telemetry.mjs:64,200`) and `INSIGHTS_FILE`
(`plugins/engineering-paved-path/skills/engineering-insights/hooks/insights-capture.mjs:34`). Both are
env vars, so neither can be shared with a team through a committed file. In a shared repo, top-level
`specs/` and `plans/` folders are often not acceptable.

### 1.2 `run-plan` worktrees are unusable when a fresh checkout cannot typecheck

`run-plan` runs every implementer in its own git worktree (`skills/run-plan/SKILL.md:144`) and requires
"tests + typecheck green" before a hand-off (`:82`, `:144`). A fresh worktree has no `node_modules` and
no generated code. In the reporting consumer, typecheck therefore fails until `pnpm install` and
codegen have run, and nothing in the brief runs them: step 0 is only a git sync (`:146-152`). Isolation
is fixed in the agent's static frontmatter (`agents/implementer.md:12`, `isolation: worktree`), so there
is no way to run the units one after another in the main tree.

The vendored plugin-manifest schema lists `WorktreeCreate` / `WorktreeRemove` hook events
(`schemas/claude-code-plugin-manifest.json:141-142`). Nothing in this repository documents whether
`WorktreeCreate` runs *after* git creates the worktree or *replaces* that step (NC-2 → D-5: not used).

### 1.3 The push gate only recognises GitHub commands, and the review rubric is closed

- `pr-gate.mjs:27` hard-codes `GATED = [git push, gh pr create, gh pr merge]`, so `glab mr create`
  is never gated.
- `pr-gate.mjs:24` falls back to the base branch `main`, overridable only by the env var
  `PR_SELF_REVIEW_BASE`.
- `pr-self-review/SKILL.md:39,70` sends each file to the skills listed in the fixed
  `references/skill-routing.md`. A project cannot add its own review skills (for example one built on
  its `.claude/rules/`) or re-route a path.

### 1.4 Insights can only go to a file called `LEARNINGS.md`, or a renamed one

`insights-capture.mjs:34` lets `INSIGHTS_FILE` rename the per-module file, and `:115` sends Claude to
"each touched module's `${INSIGHTS_FILE}`". A project that already keeps its knowledge in
`.claude/rules/*.md`, in ADRs or in `docs/` cannot send insights there. The Stop-hook nudge cannot be
turned off without uninstalling the plugin.

### 1.5 Why not the plugin `userConfig` mechanism

The vendored schema's `userConfig` is "prompted at enable time" and saved to the user's settings. It is
per user and cannot be committed with the project, so it does not solve a team-shared setting (D-2).

### 1.6 Hook tests are not in CI

`vitest.config.mjs:9-10` excludes `plugins/**`, and the hook tests run only through
`npm run test:telemetry` / `test:insights-hook` (`package.json:14-15`). No workflow calls those scripts.
`marketplace-validate.yml` runs `validate:manifests` and `gen:marketplace` only, and `site-build.yml:57`
runs only the site's tests. Any reader added by this spec would ship without CI coverage unless that
changes. SPEC-03 AC-7 (which ships first) adds a CI step for the paved-path hook tests only; this spec
extends that step rather than adding a second one.

## 2. Goals

- **G1.** A team commits one file, `.claude/engineering.json`, that sets every location and outbound
  command in §1, and every teammate's session obeys it.
- **G2.** One machine can override the file through env vars without editing it. Precedence is
  **env > file > built-in default** (D-2).
- **G3.** With no file and no env vars, every plugin behaves exactly as it does today.
- **G4.** Every reader (three hook scripts and the LLM skills/agents) resolves the same effective value
  for the same inputs.
- **G5.** `run-plan` works in a monorepo whose fresh checkout needs install + codegen, and has a
  documented mode without worktrees.

## 3. Non-goals

- **NG-1.** Role and pack resolution (`packs`, `roles`, `review.critical`, the `<pack>:conventions`
  registry): that is SPEC-05 (D-1).
- **NG-2.** Swapping *which* skill acts as the review gate or the insights writer. This spec configures
  their targets; swapping them by role is SPEC-05.
- **NG-3.** A per-user config layer (plugin `userConfig`, `~/.claude`) or nested per-package config
  files. There is one file per project root (`$CLAUDE_PROJECT_DIR`).
- **NG-4.** Remote-only gating (CI, GitLab push rules). The gate stays a local guardrail
  (`pr-self-review/SKILL.md:107-109`).
- **NG-5.** Changing the spec or plan *format*, id grammar or `INDEX.md` layout. Only where they live
  changes.
- **NG-6.** Telling consumers which setup commands to run (pnpm/npm/codegen). The file holds whatever
  they choose.
- **NG-7.** Any private conventions of the reporting consumer. This public repo ships the mechanism
  and generic examples only.

## 4. User stories

- **US-1.** *As a team lead*, I commit `sdd.specDir: "docs/sdd/specs"` once, so every teammate's specs
  land there.
- **US-2.** *As a monorepo developer*, I list `pnpm install --frozen-lockfile` and `pnpm codegen` as
  worktree setup, so each implementer's typecheck can pass.
- **US-3.** *As a GitLab user*, I gate `glab mr create`, so un-reviewed diffs do not reach an MR.
- **US-4.** *As a project with house rules*, I add my own review skills and routing rows, so
  self-review judges code by my conventions too.
- **US-5.** *As a project using `.claude/rules/`*, I send captured insights into that directory
  instead of creating new `LEARNINGS.md` files.
- **US-6.** *As one developer*, I set `SDD_WORKTREE_MODE=sequential` on my low-RAM laptop without
  touching the shared file.

---

## 5. Acceptance criteria

### 5.1 The file and its schema

- **AC-1.** The project config shall be the file `.claude/engineering.json` under `$CLAUDE_PROJECT_DIR`
  (falling back to the cwd when that variable is unset, as `pr-gate.mjs:22` does). It is a JSON object
  with a required integer `version`, equal to `1` for this spec, and the optional sections `sdd`,
  `review` and `insights` with exactly the keys in the table below.
  *Verify:* unit test. The reader loads a fixture that sets every key and returns each value.

  | Key | Type | Default (no file, no env) | Env override |
  | --- | --- | --- | --- |
  | `sdd.specDir` | string (path) | `"specs"` | `SDD_SPEC_DIR` |
  | `sdd.planDir` | string (path) | `"plans"` | `SDD_PLAN_DIR` |
  | `sdd.telemetryLedger` | string (path) | unset → current rule (`capture-telemetry.mjs:64-65`) | `SDD_TELEMETRY_LEDGER` |
  | `sdd.worktrees.mode` | `"isolated"` \| `"sequential"` | `"isolated"` | `SDD_WORKTREE_MODE` |
  | `sdd.worktrees.setup` | string[] (shell commands) | `[]` | `SDD_WORKTREE_SETUP` |
  | `review.gate` | `"off"` \| `"ask"` \| `"enforce"` | `"enforce"` (SPEC-03 D-6) | `PR_SELF_REVIEW_GATE` (SPEC-03) |
  | `review.baseBranch` | string | `"main"` | `PR_SELF_REVIEW_BASE` |
  | `review.gatedCommands` | string[] | `["git push", "gh pr create", "gh pr merge"]` | `PR_GATE_COMMANDS` |
  | `review.extraSkills` | string[] (skill ids) | `[]` | — |
  | `review.routing` | `{ match: string \| string[], skills: string[], mode?: "add" \| "replace" }[]` | `[]` | — |
  | `insights.nudge` | boolean | `true` | `INSIGHTS_NUDGE` (`0`/`false` = off) |
  | `insights.target` | `"learnings"` \| `"file"` \| `"rules"` \| `"adr"` | `"learnings"` | `INSIGHTS_TARGET` |
  | `insights.path` | string | per target (AC-29) | `INSIGHTS_FILE` (existing; AC-30) |

- **AC-2.** For each key, the effective value shall be: the env var if it is set and non-empty, else
  the file value if present and valid, else the built-in default.
  *Verify:* table-driven unit test that sets each key three ways (env only, file only, both) and checks
  the winner.
- **AC-3.** Where an env override is list-valued (`SDD_WORKTREE_SETUP`, `PR_GATE_COMMANDS`), the
  reader shall parse it as a JSON array of strings. If the value is not a JSON array, the whole value
  is taken as a single-element list.
  *Verify:* unit test with `'["a","b"]'` → 2 entries, `'pnpm i && pnpm codegen'` → 1 entry.
- **AC-4.** The repository shall contain an authored JSON Schema for the file at
  `schemas/engineering-config.schema.json`. It uses draft-07, has a `description` on every key, and is
  strict (`additionalProperties: false`) inside `sdd`, `review` and `insights`, but allows unknown
  top-level keys, so that SPEC-05 can add new top-level keys without a version bump.
  *Verify:* `ajv` compiles it; every fixture in the AC-32 conformance set validates or fails as labelled.
- **AC-5.** `schemas/README.md` shall separate the vendored upstream schemas from this authored one.
  `scripts/vendor-schemas.mjs --check` and the scheduled drift job shall not fetch, compare or touch
  the authored schema.
  *Verify:* `npm run schemas:check` output names only the two vendored files; `provenance.json` has no
  entry for the authored schema.
- **AC-6.** The file may declare `"$schema"` pointing at the published schema URL. Readers shall ignore
  that key.
  *Verify:* fixture with `$schema` resolves identically to the same fixture without it.
- **AC-7.** Readers shall be lenient where the schema is strict: an unknown key at any level is
  ignored, not an error, and the value of a known key is still used.
  *Verify:* fixture with `review.critical` (a SPEC-05 key) and `sdd.typo` resolves every known key
  correctly.

### 5.2 Failure behaviour

- **AC-8.** If the file is absent, every reader shall use env + defaults, with no warning.
  *Verify:* unit test plus eval runs with no file (all six existing evals stay green).
- **AC-9.** If the file is present but is not valid JSON, has `version` missing or ≠ `1`, or a known
  key has the wrong type, then a **hook** reader shall fall back to env + built-in defaults *for the
  invalid parts only*, write a one-line diagnostic to stderr naming the file and key, and exit 0. It
  shall not block for that reason and shall not disable a gate that env or the defaults enable.
  *Verify:* `pr-gate` test with a malformed file and `PR_SELF_REVIEW_GATE=enforce` → still denies an
  un-reviewed push; with a malformed file and no env → behaves as SPEC-03's default.
- **AC-10.** If the file is invalid as in AC-9, an **LLM** reader (skill or agent) shall report the
  problem to the user, naming the key, and shall not write a spec, plan or insight until the user
  confirms the location it will use.
  *Verify:* eval (AC-33) with an invalid `sdd.specDir` type → no `Write` under any spec directory before
  a question is asked.

### 5.3 One reader, many copies

- **AC-11.** All config resolution shall go through one reader implementation. Each plugin that
  resolves config ships a byte-identical copy of it (at least `engineering-paved-path` and
  `sdd-engineering`), because a hook script can only reach its own `${CLAUDE_PLUGIN_ROOT}`.
  *Verify:* repo test asserts the copies' sha256 values are equal.
- **AC-12.** The reader shall have a CLI mode that prints the fully resolved effective config as JSON
  to stdout, with every key present and its source (`env` | `file` | `default`) recorded.
  *Verify:* `node <plugin>/scripts/engineering-config.mjs resolve` in a fixture project prints the
  expected JSON.
- **AC-13.** Skills shall get the effective values by running the reader's CLI through
  `${CLAUDE_PLUGIN_ROOT}`, as `pr-self-review/SKILL.md:78` already does for `pr-gate.mjs record`, and
  shall pass the resolved values (absolute paths) into every agent brief. Agents shall use the
  brief's values and not re-resolve them.
  *Verify:* review of `write-spec`, `plan-implementation`, `run-plan`, `retro`, `pr-self-review` and
  `engineering-insights` SKILL.md files; eval AC-33.
- **AC-14.** When an agent that writes to a configurable location (`spec-creator`,
  `implementation-planner`) is invoked without resolved values in its brief, it shall read
  `.claude/engineering.json` directly, use `sdd.specDir` / `sdd.planDir` or the defaults, and state in
  its return that env overrides were not applied.
  *Verify:* review of the agent files; eval that calls `spec-creator` directly with a file present.

### 5.4 Spec and plan directories

- **AC-15.** `spec-creator` shall write specs, and the spec index `INDEX.md`, only under the effective
  `sdd.specDir`. `write-spec` shall state that directory in its report.
  *Verify:* eval AC-33. With `specDir: "docs/sdd/specs"`, every `Write` lands under it and none under
  `specs/`.
- **AC-16.** `plan-implementation` and `implementation-planner` shall read specs from the effective
  `sdd.specDir` and write plans only under the effective `sdd.planDir`.
  *Verify:* eval AC-33, second phase.
- **AC-17.** A relative `specDir` / `planDir` shall resolve against the project root. An absolute path,
  or one that resolves outside the project root, shall be allowed. In that case `write-spec` and
  `plan-implementation` shall warn, before writing, that the directory must be listed in the
  consumer's `permissions.additionalDirectories` setting, unless it already is.
  *Verify:* unit test of resolution; review of the warning text; manual run with `../shared-specs`.
- **AC-18.** No `sdd-engineering` file shall use a literal `specs/` or `plans/` path except as the
  stated default value.
  *Verify:* grep `plugins/sdd-engineering/{agents,skills}` for `specs/` and `plans/`. Every hit is
  phrased as a default of the configured key.

### 5.5 Worktrees

- **AC-19.** When the effective `sdd.worktrees.mode` is `isolated` and `sdd.worktrees.setup` is
  non-empty, `run-plan` shall make the setup commands the first step of every implementer brief, run
  in order in the worktree after the step-0 sync and before any edit. If a setup command fails, the
  implementer shall stop and report that command and its exit code without attempting the unit.
  The commands are free-form shell and tool-agnostic (any package manager, `make`, codegen, or none).
  When `setup` is empty, nothing runs: there is no built-in default and no lockfile detection (D-5).
  *Verify:* eval with a setup command that writes a marker file; the implementer's first Bash calls are
  the sync and then the setup command. A failing setup command makes the unit report `blocked`. With
  `setup` empty, the first Bash call after the sync is the unit's own work.
- **AC-20.** When the effective mode is `sequential`, `run-plan` shall dispatch implementers without
  worktree isolation, one at a time in the main working tree. It shall skip the step-0 sync and the
  integration step (`run-plan/SKILL.md:146-160`), run the setup commands at most once before the first
  unit, and keep every other gate (tests + typecheck green, review gates, bounded fix loop).
  *Verify:* eval AC-33 (case 08). No `Agent` call carries `isolation`, and no two implementer calls overlap.
- **AC-21.** `run-plan` shall show the resolved mode and setup commands in its INTAKE report before the
  first wave runs. When the mode is `isolated`, `setup` is empty, and the project root holds a
  dependency lockfile or manifest, the report shall add a one-line hint that worktrees start without
  installed dependencies and that `sdd.worktrees.setup` can fix that. It is a hint only: no command is
  inferred or run (D-5).
  *Verify:* review of `run-plan/SKILL.md`; eval transcript contains them, and a fixture with a lockfile
  and no setup shows the hint.
- **AC-22.** Making sequential mode possible shall not change how an isolated run behaves. Isolation
  shall be applied at the call site (D-4): `implementer.md` no longer declares `isolation: worktree`,
  and `run-plan` passes `isolation: "worktree"` on every implementer call in isolated mode (initial
  build waves and fix-loop rounds alike). `implementer.md` shall state that a direct call without
  `isolation` runs in the caller's working tree.
  *Verify:* the existing evals `01`/`02` stay green with no config file; `implementer.md` frontmatter has
  no `isolation` key; every implementer `Agent` call in an isolated-mode eval transcript carries
  `isolation: "worktree"`.

### 5.6 Review gate and rubric

- **AC-23.** `pr-gate.mjs` shall take its gated-command list from the effective `review.gatedCommands`.
  Each entry is split on whitespace into tokens and matches a Bash command when those tokens appear in
  sequence, separated by whitespace, on word boundaries. This is the same rule as today's regexes
  (`pr-gate.mjs:27`). Setting the key replaces the default list; it does not extend it.
  *Verify:* new `pr-gate.test.mjs`: `["git push","glab mr create"]` gates `glab mr create --fill` and
  `git push -u origin x`, and does not gate `gh pr create`, `git pushx` or `echo glab mrcreate`.
- **AC-24.** `pr-gate.mjs` shall use the effective `review.baseBranch` for `base...HEAD`
  (replacing `pr-gate.mjs:24`) and the effective `review.gate` mode as SPEC-03 defines it.
  *Verify:* `pr-gate.test.mjs` with `baseBranch: "develop"`, and with each gate mode.
- **AC-25.** `pr-self-review` shall add every skill in `review.extraSkills` to every bucket. For each
  `review.routing` row whose `match` glob matches a changed file, it shall either add the row's skills
  to that file's buckets (`mode: "add"`, the default) or use only those skills plus `extraSkills`
  (`mode: "replace"`). `replace` with an empty `skills` list means the file is skipped and is shown as
  "skipped by project routing" in the report.
  *Verify:* skill eval or manual run: a row `{match: "src/app/**/_components/**", skills: ["x:y"]}`
  makes `x:y` load for a matching file. A `replace` row with `[]` lists the file as skipped.
- **AC-26.** If a skill named in `extraSkills` or `routing` is not available in the session,
  `pr-self-review` shall report it as "unavailable project review skill" and continue. It shall neither
  block nor silently drop the name.
  *Verify:* manual run naming a non-existent skill.
- **AC-27.** A diff that changes `.claude/engineering.json` shall always be reviewed (never skipped by
  any routing row). Any change that weakens the gate (lowers `review.gate`, removes an entry from
  `review.gatedCommands`, or adds a `replace` row with an empty skill list) shall be reported as a
  finding of severity `major` (D-7): reported prominently, never blocking, so a team's deliberate
  decision to turn the gate off can still land.
  *Verify:* `severity-rubric.md` and `skill-routing.md` list the rule; manual run.

### 5.7 Insights

- **AC-28.** The Stop hook (`insights-capture.mjs`) shall not nudge when the effective `insights.nudge`
  is false. When it does nudge, its message shall name the effective target, not a fixed
  `LEARNINGS.md` (`:115`).
  *Verify:* `insights-capture.test.mjs` cases for `nudge: false`, `target: "rules"`, and the default.
- **AC-29.** `engineering-insights` shall write according to `insights.target`:
  - `learnings`: today's behaviour, with the per-module file named by `insights.path` (default
    `LEARNINGS.md`).
  - `file`: one project file at `insights.path` (required for this target).
  - `rules`: into `insights.path` (default `.claude/rules`). Append to the existing topic file that
    best matches the insight; create `<topic>.md` only when none fits; never reorder or rewrite
    existing rules.
  - `adr`: only **decision-type** insights (a choice made between alternatives, with its reason) go
    here, as one new numbered file each in `insights.path` (default `docs/adr`). The file follows the
    directory's existing numbering scheme and template when there is one, and otherwise a minimal
    Context / Decision / Consequences layout. Existing records are never edited. Other insights are
    reported in the session summary rather than written (D-6).

  The re-read-before-write and never-duplicate rules apply to every target.
  *Verify:* review of `engineering-insights/SKILL.md`; manual run per target in a fixture project.
- **AC-30.** For backward compatibility, `INSIGHTS_FILE` shall still override `insights.path` when the
  effective target is `learnings`, with the same meaning as today.
  *Verify:* `insights-capture.test.mjs` with `INSIGHTS_FILE=NOTES.md` and no file → message names
  `NOTES.md`.

### 5.8 Telemetry, tests, docs, release

- **AC-31.** `capture-telemetry.mjs` shall use the effective `sdd.telemetryLedger` when it is set (a
  relative path resolves against the project root) and otherwise keep today's opt-in rule (`:64-65`,
  `:200-202`).
  *Verify:* `capture-telemetry.test.mjs` case with the key set and no `retros/` directory → the row is
  written to the configured path.
- **AC-32.** A conformance fixture set under `scripts/` (one directory per case: file, env, expected
  resolved JSON) shall be run against **every** reader copy. CI shall run it, together with the
  `pr-gate`, `insights-capture` and `capture-telemetry` hook tests, on every PR touching `plugins/**`
  or `schemas/engineering-config.schema.json`, by extending the hook-test step SPEC-03 AC-7 adds.
  *Verify:* a PR that edits one reader copy only fails CI. `marketplace-validate.yml` (or a sibling
  job) shows the test step.
- **AC-33.** Two new eval cases shall exist under `plugins/sdd-engineering/evals/`:
  - `07-config-spec-plan-dirs`: `specDir` and `planDir` set to non-defaults; covers AC-15, AC-16 and,
    with a broken variant, AC-10.
  - `08-run-plan-sequential`: `mode: "sequential"` plus a setup command; covers AC-19 to AC-21.
  *Verify:* `run-outside-harness.mjs` runs both green, three runs each.
- **AC-34.** The normative reference for the file shall be one document, `docs/ENGINEERING-CONFIG.md`:
  every key, its default, its env override, precedence, the failure behaviour and the trust note
  (UT-1). It also includes a generic monorepo + GitLab example. The `sdd-engineering` and
  `engineering-paved-path` READMEs shall link to it and shall not restate the key table.
  *Verify:* review. Keys in the doc equal the keys in the schema (a script check).
- **AC-35.** The release shall be `sdd-engineering` **1.4.0** and `engineering-paved-path` **2.1.0**
  (SPEC-03 ships paved-path 2.0.0 and sdd-engineering 1.3.0, because its gate defaults to `enforce`).
  `sdd-engineering`'s dependency range on `engineering-paved-path` shall be raised to `^2.1.0`, the
  first version that reads the file (D-8). The release goes through the SPEC-02 flow (only `plugin.json` is edited
  by hand, the marketplace entries are generated, tags are created on merge).
  *Verify:* `npm run validate:manifests`, `npm run check:marketplace`, and the tags after merge.

---

## 6. Edge cases

- **EC-1.** `specDir` and `planDir` set to the same directory. This is allowed: the file prefixes
  `SPEC-` / `PLAN-` keep them apart. `INDEX.md` lists specs only.
- **EC-2.** `specDir` changed after specs exist. The plugin does not migrate them; `write-spec` reports
  existing `SPEC-*.md` found at the old default when the new directory is empty. Ids stay globally
  unique only within the configured directory.
- **EC-3.** A setup command is not idempotent or needs network access. That is the consumer's
  responsibility; a failure blocks only that unit (AC-19).
- **EC-4.** Sequential mode plus a plan whose waves assumed parallel isolation. Units run in wave
  order. File-disjointness is no longer needed, but a unit can now see an earlier unit's uncommitted
  output, which is intended.
- **EC-5.** `gatedCommands: []` disables gating as completely as `gate: "off"`. AC-27 makes that change
  visible in review.
- **EC-6.** A command wrapped in a shell (`bash -c "glab mr create"`) still matches, because matching is
  on tokens in the whole command string, as today.
- **EC-7.** `.claude/engineering.json` is gitignored by the consumer. The file still works; it just
  becomes per-machine. No warning is given.
- **EC-8.** A worktree session's `$CLAUDE_PROJECT_DIR` is the worktree, and the file is tracked, so it
  is present there. An *uncommitted* edit to the file is not visible inside agent worktrees.
  `run-plan` resolves config on the main thread and passes the values in the brief (AC-13), so that
  edit still takes effect.

## 7. Assumptions and decisions

- **D-1** (maintainer, 2026-12-03). Pack registry: a `<pack>:conventions` skill, overridden by the
  project file. Resolution order is core defaults < packs < project file, and hooks read only the
  project file + env. *Used here only to fix the file's location and leniency (AC-4, AC-7).*
- **D-2** (maintainer, 2026-12-03). Config lives in the committed `.claude/engineering.json`, and env
  vars override it per machine. Precedence: env > file > built-in default.
- **D-3** (maintainer, 2026-12-03). `engineering-paved-path` becomes a deprecated bundle (3.0.0 after
  renumbering, SPEC-05). Not exercised by this spec.
- **D-4** (maintainer, 2026-12-03, NC-1). Isolation is set per call, not in `implementer.md`'s
  frontmatter (AC-22). One agent body; no `implementer-inline` variant.
- **D-5** (maintainer, 2026-12-03, NC-2). Worktree setup = explicit commands in the brief (AC-19). No
  default and no lockfile detection; at most an INTAKE hint (AC-21). The `WorktreeCreate` hook was
  rejected: its contract is unverified and it fires for worktrees `run-plan` does not own.
- **D-6** (maintainer, 2026-12-03, NC-3). The `adr` target stays in v1, for decision-type insights only
  (AC-29).
- **D-7** (maintainer, 2026-12-03, NC-4). A gate-weakening config change is a `major` finding (AC-27).
- **D-8** (maintainer, 2026-12-03, NC-5, recommendation accepted). `sdd-engineering` depends on
  `engineering-paved-path ^2.1.0` (AC-35).
- **A-1.** Skill content may reference `${CLAUDE_PLUGIN_ROOT}`. This is grounded by existing use at
  `pr-self-review/SKILL.md:78`.
- **A-2.** The Agent tool accepts an invocation-time `isolation` parameter (`worktree`). D-4 relies
  only on *adding* isolation at the call site, never on removing a frontmatter value, so the unverified
  question of whether a call can override frontmatter no longer matters.
- **A-3.** SPEC-03 has merged: `pr-gate` is registered as `PreToolUse` and understands
  `PR_SELF_REVIEW_GATE`.

## 8. Untrusted inputs

- **UT-1.** `.claude/engineering.json` is repository content. A PR can change it. `worktrees.setup`
  runs shell commands on a teammate's machine during `run-plan`, and `review.*` can weaken the local
  gate. It is trusted to the same degree as the repo's own scripts (`package.json` scripts run the
  same way), not more. Mitigations: AC-21 (setup commands are shown before they run) and AC-27
  (gate-weakening changes are reviewed). Gate weakening cannot be prevented, because the gate is a
  local guardrail (NG-4).
- **UT-2.** Env values are trusted as the local user's own choice.
- **UT-3.** `match` globs and skill ids are only data, never executed. `routing` cannot run code.

## 9. Open questions

None open. All five were resolved by the maintainer on 2026-12-03, each with the draft's recommendation:

- **NC-1 → D-4.** Sequential mode without a worktree: isolation moves to the call site (option a), not a
  second `implementer-inline` agent.
- **NC-2 → D-5.** Worktree setup: explicit commands in the brief. The maintainer asked whether this
  ties the workflow to pnpm. It doesn't: the commands are free-form, so any package manager or none
  works. Lockfile auto-detection was offered and declined in favour of an INTAKE hint (AC-21).
- **NC-3 → D-6.** `adr` target kept, decision-type insights only.
- **NC-4 → D-7.** Gate-weakening config change = `major`.
- **NC-5 → D-8.** Raise `sdd-engineering`'s dependency on `engineering-paved-path` to
  `^2.1.0`? **Recommended: yes.** `run-plan` documents GitLab gating and project routing, which only
  2.1.0 provides. (Renumbered 2026-12-03 after SPEC-03 took paved-path 2.0.0.)

## 10. Provenance

- Feature request: the reporting consumer's feedback (fit problems 3–6) `[reused]`.
- Grounding: every `path:line` above was re-read on 2026-12-03 `[deterministic: grep/read]`.
- Decisions D-1 to D-3: maintainer answers, 2026-12-03 `[reused]`.
- Key names and defaults: `[new: this spec]`. SPEC-05 depends on them.

## 11. Proposed improvements (non-blocking)

- **PI-1.** `review.baseBranch: "auto"`, resolved from `git symbolic-ref refs/remotes/origin/HEAD`.
- **PI-2.** Submit `engineering-config.schema.json` to SchemaStore with a `fileMatch` on
  `.claude/engineering.json`, so editors validate the file without a `$schema` key.
- **PI-3.** `sdd.retroDir`, for symmetry with spec and plan directories (`retro` writes under
  `retros/` today).
- **PI-4.** An `engineering-config` command (`/engineering-config`) that prints the resolved config
  using the AC-12 CLI, for debugging.
- **PI-5.** Run the root `npm test` (scripts/) in CI too. It is equally uncovered today (§1.6);
  AC-32 only covers the new tests.
