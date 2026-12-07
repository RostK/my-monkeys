# PLAN-05 — `engineering-core` + stack packs

- **Plan ID:** PLAN-05   **Spec:** [`specs/repo/SPEC-05-2026-12-03-engineering-core-and-stack-packs.md`](../specs/repo/SPEC-05-2026-12-03-engineering-core-and-stack-packs.md) (`approved`, AC-1…AC-32; NC-1…NC-4 → D-4…D-6; revised twice 2026-12-03: AC-29…AC-32 added, AC-8, AC-16 and D-4 rewritten, D-7, D-8)
- **Date:** 2026-12-03   **Module:** `repo`   **Owner:** RostK
- **Execution mode:** multi-agent, 11 task units, 1 spike + 2 releases, max concurrency 4
- **Status:** approved by the maintainer, 2026-12-07. The spec is approved, SPEC-03 and SPEC-04 are implemented, and
  the revisit gate ran on 2026-12-07 (§2a). T0 runs first.

> **Naming.** `PLAN-05` pairs with `SPEC-05`, per the `PLAN-01`↔`SPEC-01` precedent.

---

## 1. Execution mode and release shape

There are **two releases**, each a single PR to `main`, each leaving a valid catalog (SPEC-05 G5,
AC-27):

| Release | Content | Catalog after merge | Family-P tags (SPEC-02 AC-36) |
| --- | --- | --- | --- |
| **R1 — additive** | five new plugins, content **copied** from paved-path; the config reader gains three keys, so its copies in paved-path and sdd-engineering are re-synced (AC-32) | paved-path 2.x behaviour unchanged and still a dependency of sdd/arch-review; new plugins installable side by side (opt-in) | `engineering-core--v1.0.0`, `typescript-pack--v1.0.0`, `zod-pack--v1.0.0`, `react-next-pack--v1.0.0`, `node-backend-pack--v1.0.0`, `engineering-paved-path--v2.1.1`, `sdd-engineering--v1.4.1` |
| **R2 — cut-over** | sdd + arch-review decoupled (major), paved-path 3.0.0 bundle, evals, docs, site | no duplicated skills (AC-2); old IDs gone | `sdd-engineering--v2.0.0`, `architecture-review--v2.0.0`, `engineering-paved-path--v3.0.0` |

> **Renumbered 2026-12-03.** SPEC-03 took paved-path 2.0.0 (gate defaults to `enforce`) and SPEC-04
> takes 2.1.0, so the bundle is **3.0.0** and "the skill-shipping paved-path" below means 2.x.

**Why R2 must be one release.** If sdd-engineering moved to `engineering-core` while paved-path still
shipped its skills and its (SPEC-03-registered) gate hook, anyone with both installed would get two
`pr-self-review` skills and two PreToolUse gate hooks. Shipping the cut-over and the paved-path 3.0
bundle in one merge removes that window. R1's duplication only affects users who install a new plugin
next to paved-path 2.x, and the R1 READMEs warn against doing that (SPEC-05 EC-3).

> **Worktree staleness (as PLAN-02).** Implementer worktrees are cut from an old base. **Step 0 of every
> wave-B/C/D brief: `git merge --ff-only <integration-sha>`** (or `reset --hard` on divergence) and
> confirm that `plugins/engineering-core/skills/roles/SKILL.md` exists before starting.

## 2. Preconditions (verify, don't assume)

| Gate | Check |
| --- | --- |
| SPEC-03 implemented | `security/` has per-stack example files; `onion-architecture` generic; precedence preamble on every paved-path skill; `pr-gate.mjs` registered in `hooks.json` |
| SPEC-04 implemented | `.claude/engineering.json` JSON Schema committed; `pr-gate.mjs` reads `review.*`; sdd reads `sdd.*` |
| T0 done | plugin-agent result recorded in SPEC-05 D-4; runtime loading of a named skill confirmed for T6/T7 |
| NC-1…NC-4 | resolved 2026-12-03; SPEC-05 `approved` ✓ |
| Revisit gate (SPEC-05 header) | SPEC-05 re-checked against SPEC-03/04 as landed; differences folded into the spec and into this plan's `path:line` references; PI-4 (pack list) decided |

## 2a. Revisit, 2026-12-07: what differs from this plan as written

Checked against `main` at `c90e196` (paved-path 2.1.0, sdd-engineering 1.4.0, architecture-review
1.2.0). The task units below were written on 2026-12-03; where a row here disagrees with a unit, the
row wins. Find passages by content: the line numbers in the units are from 2026-12-03.

| Where | What is true now |
| --- | --- |
| §2 preconditions | SPEC-03 and SPEC-04 rows hold: three per-stack security example files, the generic onion skill, the preamble rule in `lint-skills.mjs`, `pr-gate.mjs` registered in `hooks.json` and reading `review.*`, the config schema at `schemas/engineering-config.schema.json`. The revisit row is done: PI-4 was decided on 2026-12-07 (four packs; `onion-architecture` stays in `node-backend-pack`). Per-path role fillers were decided the same day: not now, `roles` keeps one list per role for the whole repository. |
| PD-2 | Already partly done. The tenant-key row is `node-backend.unscoped-tenant-query` and names "the project's tenant key", not `workspace_id`. All eight rubric rows carry their final ids (PD-6). What is left for this plan is moving the rows, and the one new id. |
| T0 (a) | Shown by the eval baseline: `implementer`, a plugin agent with a restricted `tools:` list and no preload, loads seven plugin-namespaced skills in 3 of 3 runs (`BASELINE-2026-12-06-bd15a9d.json`, case 02). No throwaway plugin pair is needed. T0 is (b) only, the parity check, and it still decides nothing structural. |
| T1 reader | The canonical reader is `scripts/lib/engineering-config.mjs`; `scripts/sync-config-reader.mjs:15–16` lists the two plugin copies, so core is a third entry there. The snapshot is `scripts/fixtures/engineering-config/v1-keys.snapshot.json`. CI already runs `check:config-reader` and `test:config`. |
| T5 lint | `marketplace-validate.yml` already filters on `plugins/**`, so no path-filter change is needed. Two rules in `lint-skills.mjs` are bound to paved-path paths and both need the new plugins: `preamble`, and `zod` (it checks `plugins/engineering-paved-path/skills/zod/**` only, so the copy in `zod-pack` would be unchecked). |
| T5 and T10, site | New: the site bundle budget (SPEC-05 EC-10). R1 adds about 56,000 bytes gzipped of copied skill bodies against a 12,288-byte ceiling, so `site-build` fails unless the R1 pull request re-measures `site/dist-budget.json`; R2 shrinks the bundle and re-measures again. Each pull request says so in its description. |
| T6 line references | `implementation-planner.md`: :156–162, :177–204, :304–305. `implementer.md`: :40, :49–71, :116, :166, :179. `plan-verifier.md:13–16` is unchanged. `run-plan/SKILL.md`: :18 and :336 (`pr-self-review`), :209 (`engineering-insights`), and :258, which names `engineering-paved-path:react-testing-library` as an example and becomes the role `ui-testing`. `retro/SKILL.md:16` is unchanged. |
| T6 isolation | Since SPEC-04 D-4, `implementer.md` no longer declares `isolation: worktree`; `run-plan` passes it at the call. The "worktree staleness" step 0 in §1 applies only in the default, isolated mode. |
| T6 dependency ranges | Today `sdd-engineering` requires paved-path `^2.1.0` and `architecture-review` requires `^2.0.0`. |
| T9 scope | Sixteen case directories name paved-path, not nine `case.yaml` files: also the `prompt.md` of cases 00, 01 and the three 09 cases, the eval `README.md`, and a comment and a test in the runner. Cases 10, 11 and 12 are still free numbers. |
| §7 baseline | "The baseline PLAN-04 committed" is `BASELINE-2026-12-06-bd15a9d.json`: 34 cases, 102 runs, about $27 at list price for one full run. R1 and R2 each need one. |
| §7 upgrade rehearsal | PLAN-04 replaced the manual rehearsal with a headless live test in scratch repositories (the maintainer is the only user). The same form fits R1 and R2: load the plugins from the branch with `--plugin-dir`, all of a plugin's dependencies included, or the plugin is skipped without an error. |

## 3. Decisions taken

D-1…D-3 as recorded in SPEC-05 §7. Plan-level decisions:

- **PD-1. Conventions registry format.** A JSON file at
  `plugins/<pack>/skills/conventions/conventions.json`, validated by
  `schemas/engineering-conventions.schema.json` (authored). The `conventions` skill beside it is a few
  lines: what the file is, that it is not a work skill (AC-9), and the line
  `Registry file: ${CLAUDE_SKILL_DIR}/conventions.json`. The resolver reads the file; one vitest test
  (`plugins/engineering-core/scripts/conventions.test.mjs`) validates all four. The shape
  is pinned here so the pack units (T2–T4) can run in parallel with T1:

  ```json
  {
    "format": 1,
    "roles": { "validation": ["zod-pack:zod"] },
    "routing": [{ "match": ["**/*.schema.ts", "**/contracts/**"], "skills": ["zod-pack:zod"] }],
    "critical": [{ "id": "zod.unvalidated-boundary", "roles": ["validation"],
                   "rule": "Untrusted input reaches domain code without a schema parse" }]
  }
  ```
- **PD-2. Critical rule ids** are `<pack-short>.<kebab>`. The current generic critical rules in
  `severity-rubric.md` (secrets, authz/IDOR) stay in core as `core.*`. The tenant-key rule (`:16`)
  becomes `node-backend.unscoped-tenant-query`, and its wording names "the project's tenant key" (from
  the project file's `review.critical` override if set) instead of `workspace_id`.
- **PD-3. Skill moves are `git mv` in R2** (history follows the R2 copy). In R1 they are plain copies,
  because paved-path 2.x must keep its files.
- **PD-4. Resolver script (AC-29).** `plugins/engineering-core/scripts/resolve-conventions.mjs`, Node
  built-ins only. Input: one `--pack <name>=<absolute path to conventions.json>` argument per active
  pack, in the order the skill chose (the project's `packs` order, or alphabetical when absent). A
  path that is missing or unreadable is the AC-13 diagnostic, not a failure. It imports the
  SPEC-04 reader copy in core for the project file. Output:
  `{ "roles": { "<role>": { "skills": [...], "source": "core|<pack>|project" } }, "routing": [...],
  "critical": [...], "diagnostics": [...] }`. Exit code always 0; skills read `diagnostics`. The
  parser and the merge are pure functions, shared with `conventions.test.mjs`.
- **PD-5. Cross-plugin ID check (AC-30)** is a new rule in `scripts/lint-skills.mjs` (PLAN-03 P-2):
  under `plugins/engineering-core/**` no `(*-pack|engineering-paved-path):` ID; under
  `plugins/<x>-pack/**` no `engineering-paved-path:` ID and no `<other>-pack:` ID. `CHANGELOG.md` and
  the paved-path migration document are excluded.
- **PD-6. Critical rule ids are already assigned.** SPEC-04 AC-40 gave the eight rubric rows their
  ids in the final `<owner>.<kebab>` form (PLAN-04 T5), and consumers may have `review.waivers`
  entries that name them. The rows move to core and the packs with those ids unchanged; PD-2 only
  adds new ones (`react-next.server-secret-in-client-graph`). The resolver ignores a project `disable`
  of a `core.*` id and emits a diagnostic (AC-10, D-8). One finding does change id: a secret reaching
  a client bundle is `core.leaked-secret` until this release and
  `react-next.server-secret-in-client-graph` after it, so a waiver written for that case stops
  matching. MIGRATION-3.0 (T8) lists that one change.

## 4. Task units

### [T0] Spike — runtime skill loading in plugin subagents (D-4) · track: research · pre-R1
- Already shown (2026-12-03): a general-purpose subagent loads a skill via `Skill`, and its body
  arrives as instructions. T0 covers the two remaining gaps only.
- (a) Plugin case: build a throwaway plugin pair in the scratch dir: an agent with a restricted
  `tools: …, Skill` list and no `skills:` preload, plus a **plugin-namespaced** skill containing a
  canary instruction. Run the agent through the eval harness
  (`plugins/sdd-engineering/evals/run-outside-harness.mjs` pattern) and check the canary is honoured.
- (b) Parity: run `architecture-reviewer` on one fixture diff twice, once with a role filler preloaded
  and once loaded at runtime, and compare the findings.
- Output: the result recorded under SPEC-05 D-4. Resolution no longer depends on T0 (AC-29: the main
  thread resolves and passes skill IDs in briefs). T0 (a) now only has to show that a plugin agent
  loads a **named** plugin skill; if it cannot, stop and return SPEC-05 to `draft`. T0 (b) decides
  nothing structural: a parity gap is recorded as a risk for eval 10 to watch.
- No repo files change.

### [T1] `engineering-core` plugin · track: plugins · R1 wave A
- `plugins/engineering-core/{.claude-plugin/plugin.json,README.md,CHANGELOG.md}` (no dependencies, AC-3).
- Copy `engineering-insights` (with its hook + test) and `pr-self-review` from paved-path. Strip the
  routing table and stack-specific critical rows from `references/skill-routing.md` and
  `severity-rubric.md`, and the ten pack-bound skill IDs from the `SKILL.md` description (AC-30).
  Replace them with a role-based routing engine: "resolve effective config once with
  `resolve-conventions.mjs` (AC-29), then route each file by the merged `routing` rows; unmatched →
  `language` + `engineering-core:security`".
- Copy `security`, keeping the method only (AC-5).
- New `architecture-principles` (AC-4). New `roles`: the role table (AC-6), the degradation rule
  (AC-7), the conventions format (PD-1), the resolution algorithm (AC-10, AC-12, AC-13, EC-1/2/6/7).
- `hooks/hooks.json`: insights Stop hook + gate PreToolUse hook, paths under `${CLAUDE_PLUGIN_ROOT}`.
- Reader (AC-32): add `packs`, `roles` and `review.critical` to the key table in
  `scripts/lib/engineering-config.mjs`, raise `readerVersion`, update the v1 key snapshot, and add
  `plugins/engineering-core/scripts/engineering-config.mjs` as a third target of PLAN-04's
  `sync-config-reader.mjs`. Run the sync: the paved-path and sdd-engineering copies change too, which
  is why T5 bumps those two plugins by a patch version. The hash check then covers three copies
  (SPEC-04 AC-11).
- `scripts/resolve-conventions.mjs` (PD-4, AC-29), `schemas/engineering-conventions.schema.json` and
  `scripts/conventions.test.mjs`: validate fixture registry files; resolution fixtures for AC-10
  (three layers) run through the script's exported merge, plus one CLI test with `--pack` arguments.
  Diagnostics covered: pack listed but its file missing (AC-13), two packs filling one role (EC-1),
  unknown role (EC-2), malformed file (EC-7), a project `disable` of a `core.*` rule (AC-10).
- `roles/SKILL.md` describes the procedure for an orchestrating skill: list active packs (AC-12) and
  say which were found when `packs` is absent, load each `conventions` skill, pass the registry paths
  to the script, put the result in every brief. Its format example uses a placeholder pack name
  (AC-30).
- Extend SPEC-04's config JSON Schema with `packs`, `roles`, `review.critical` (AC-11). Coordinate the
  schema path with whatever SPEC-04 chose.
- **ACs:** 1 (core part), 3, 4, 5, 6, 7, 8 (format), 10, 11, 12, 13, 14, 29, 30 (core part), 32.

### [T2] `typescript-pack` + `zod-pack` · track: plugins · R1 wave A
- Copy `typescript-expert` → `typescript-pack`; `zod` (SPEC-03's v4 content) → `zod-pack`.
- One `conventions.json` and one `conventions` skill each (PD-1). typescript fills `language`; zod fills `validation`, with a
  routing row for schema/contract files and critical `zod.unvalidated-boundary`.
- Rewrite cross-skill references inside the copied content: `engineering-paved-path:*` → the pack's
  own new ID when the skill stays in the same pack, otherwise a role name (AC-30).
- **ACs:** 1, 2 (R1 part), 3, 8, 9, 30.

### [T3] `react-next-pack` · track: plugins · R1 wave A
- Copy `react-best-practices`, `next-best-practices`, `react-testing-library`, `frontend-ui-architecture`.
  New `security-examples` built from SPEC-03's `nextjs-app-router` example file.
- `conventions`: `frontend-architecture`, `frontend-framework`, `ui-testing`, `security-examples`; routing
  rows mirroring today's UI and UI-tests buckets; critical rule
  `react-next.server-secret-in-client-graph`.
- Cross-skill references as in T2 (AC-30).
- **ACs:** 1, 2 (R1 part), 3, 5, 8, 9, 30.

### [T4] `node-backend-pack` · track: plugins · R1 wave A
- Copy `onion-architecture` (SPEC-03 generic form + labelled worked example), `fastify-best-practices`,
  `drizzle-orm-patterns`, `postgresql-table-design`. New `security-examples` from
  `fastify-drizzle-postgres` (+ `express-mongodb-jwt` as a labelled secondary example, D-5).
- `conventions`: `backend-architecture`, `backend-framework`, `data-access`, `schema-design`,
  `security-examples`; routing rows mirroring the Backend HTTP / app-data / DB / Pure-engine buckets;
  critical rules `node-backend.unscoped-tenant-query` (PD-2) and
  `node-backend.destructive-migration`.
- Cross-skill references as in T2. `onion-architecture/SKILL.md` and its `README.md` name `zod`,
  `typescript-expert` and `frontend-ui-architecture`: these become the roles `validation`, `language`
  and `frontend-architecture` (AC-30).
- **ACs:** 1, 2 (R1 part), 3, 5, 8, 9, 30.

### [T5] R1 catalog + docs · track: repo · R1 wave B (after T1–T4)
- `marketplace.json`: five entries (name/source/description by hand; `version` via SPEC-02 generator).
- `engineering-paved-path` 2.1.1 and `sdd-engineering` 1.4.1: `plugin.json` version and a one-line
  CHANGELOG entry each ("config reader copy synced; no behaviour change"), `RELEASES.md` (AC-32).
- `site/data/keywords.json`: entries for the new plugins and skills. Use `site/scripts/gen-keywords.mjs`
  where possible. Leave `conventions`/`roles` out (D-6). The site indexer skips registry skills and
  renders each pack's provided roles on its page instead (`site/scripts/build-index.mjs` + its
  integration test).
- `CONTRIBUTING.md` + `docs/PLUGIN-GUIDELINES.md`: stack-generic rule, private-pack guidance and skeleton
  (AC-24). `README.md` plugin list (AC-26, R1 wording: "new; paved-path remains the default until 2.0").
- Each new README carries the EC-3 warning (duplicated skills **and** duplicated gate and insights
  hooks).
- `scripts/lint-skills.mjs` + its test: add the PD-5 rule and extend the preamble rule to the new
  plugins; `marketplace-validate.yml` path filter covers `plugins/engineering-core/**` and
  `plugins/*-pack/**` (AC-30).
- **ACs:** 23 (R1 part), 24, 26 (R1 part), 27, 28, 30 (check), 32 (release half).
- **Gate:** SPEC-02 validation green; site build green; regression run and upgrade rehearsal for R1
  done (§7) → merge R1.

### [T6] Decouple `sdd-engineering` · track: plugins · R2 wave C
- `agents/implementation-planner.md` (:155–187) and `agents/implementer.md` (:43–50, :103, :166):
  skill lists → role lists, keeping `[invoke]`/`[name-only]` (AC-17).
- `agents/plan-verifier.md:13–16`: preload `engineering-core:roles` + `engineering-core:architecture-principles`
  only (AC-16). `agents/spec-creator.md`: role wording.
- `skills/run-plan/SKILL.md` (:18, :164, :260) and `skills/retro/SKILL.md` (:16) → core IDs (AC-18).
- `run-plan` INTAKE and `plan-implementation` resolve the effective configuration once with
  `engineering-core`'s `resolve-conventions.mjs` (AC-29) and write the role → skill-ID map into every
  agent brief (implementer, plan-verifier, architecture-reviewer). Agents load the named skills and
  do not resolve again; called without a map, they resolve themselves and say so (AC-16).
- `run-plan`'s brief step also adds, per unit, the skills the effective `routing` assigns to the
  unit's files and every `review.extraSkills` entry (AC-31).
- `plugin.json`: deps `engineering-core ^1.0.0`, `research-tools ^1.0.0`, `architecture-review ^2.0.0`;
  version 2.0.0; CHANGELOG; README.
- **ACs:** 15, 16, 17, 18, 19, 29 (orchestrator half), 31.

### [T7] Decouple `architecture-review` · track: plugins · R2 wave C
- `agents/architecture-reviewer.md:13–18` → core-only preload. Its 10 refs become roles. It takes the
  role → skill-ID map from its brief, and resolves itself (stating so) when called directly (AC-16).
  `plugin.json` dep → `engineering-core ^1.0.0`, version 2.0.0; CHANGELOG; README.
- **ACs:** 15, 16, 19.

### [T8] `engineering-paved-path` 3.0.0 bundle · track: plugins · R2 wave C
- `git rm -r` `skills/`, `hooks/` and `scripts/` (the SPEC-04 reader copy; AC-20 leaves only the
  manifest and three documents), and drop paved-path from `sync-config-reader.mjs`'s targets so the
  hash check covers the two remaining copies. Rewrite `plugin.json` (deprecated `displayName`/`description`,
  five deps, 3.0.0).
- `MIGRATION-3.0.md`: 13-row old → new ID table, plus a `.claude/engineering.json` listing all four
  packs, plus the subset note: the bundle installs every pack, so to keep only some, uninstall
  `engineering-paved-path` and list the wanted packs in `packs` (AC-22, EC-9). CHANGELOG 3.0.0 entry
  links to it. README → deprecation notice with the same note.
- **ACs:** 20, 22.

### [T9] Eval suite · track: evals · R2 wave C
- Replace every `engineering-paved-path` reference in `evals/0{1..9}-*/case.yaml` (01–06 today, 07–09 from PLAN-04), `01/prompt.md`,
  `fixtures/lib.sh:13`, `fixtures/plans/PLAN-01-personalised-greeting.md`.
- New case `10-role-override`: fixture private pack `acme-conventions` with a `conventions.json`
  overriding `frontend-architecture`, plus `.claude/engineering.json` with `packs`. Assert the
  implementer's "skills applied" names the override (AC-21) and never a `conventions` skill (AC-9).
- New case `11-no-packs`: `packs: []` → completes, names unfilled roles (AC-7).
- Case 10 also asserts the resolve-once shape (AC-29): one `resolve-conventions.mjs` call in the run,
  the role map present in each agent brief, and no subagent `Skill` call for a `conventions` skill. It
  adds a project routing row for `**/*.spec.ts` → a fixture skill and asserts that skill is named in
  the brief of the unit touching such a file (AC-31).
- New case `12-reviewer-direct-call`: `architecture-reviewer` invoked with no map → its return says it
  resolved the roles itself (AC-16).
- **ACs:** 7, 9, 16, 21, 29, 31.

### [T10] R2 catalog, site, docs · track: repo · R2 wave D (after T6–T9)
- `marketplace.json` deps for sdd/arch-review/paved-path; regenerate versions.
- `site/data/keywords.json`: delete the `engineering-paved-path/skill/*` keys (AC-23); run the orphan check.
- `docs/SPEC-sdd-engineering-plugins.md` banner, `specs/INDEX.md` row, `README.md` final wording (AC-25, AC-26).
- AC-2 script: no skill name in two plugins.
- **ACs:** 2, 23, 25, 26, 27, 28. **Gate:** all checks green (including `lint:skills` with PD-5),
  evals 01–12 pass; regression run and upgrade rehearsal for R2 done (§7) → merge R2.

## 5. Parallelization graph

```
T0 ─► (SPEC-05 approved)
      ├─ R1 wave A:  T1 ∥ T2 ∥ T3 ∥ T4        (PD-1 pins the shared format)
      └─ R1 wave B:  T5 ─► merge R1 ─► 7 tags
                     ├─ R2 wave C:  T6 ∥ T7 ∥ T8 ∥ T9
                     └─ R2 wave D:  T10 ─► merge R2 ─► 3 tags
```

File sets are disjoint within each wave (T6 = `plugins/sdd-engineering/{agents,skills,.claude-plugin,README.md,CHANGELOG.md}`,
T9 = `plugins/sdd-engineering/evals/**`; no overlap).

## 6. AC → unit coverage

| AC | Unit(s) | AC | Unit(s) |
| --- | --- | --- | --- |
| 1 | T1–T4 | 15 | T6, T7 |
| 2 | T2–T4 (R1), T10 (final) | 16 | T6, T7 (T0 informs) |
| 3 | T1–T4 | 17 | T6 |
| 4 | T1 | 18 | T6 |
| 5 | T1, T3, T4 | 19 | T6, T7 |
| 6 | T1 | 20 | T8 |
| 7 | T1, T9 | 21 | T9 |
| 8 | T1 (format), T2–T4 | 22 | T8 |
| 9 | T2–T4, T9 | 23 | T5, T10 |
| 10–13 | T1 | 24 | T5 |
| 14 | T1 | 25, 26 | T5, T10 |
| | | 27, 28 | T5, T10 (release gates) |
| 29 | T1 (script), T6 (orchestrators), T9 | 30 | T1–T4 (content), T5 (check) |
| 31 | T6, T9 | 32 | T1 (reader), T5 (patch releases) |

## 7. Test plan

- **Unit (vitest):** `conventions.test.mjs` validates all four pack registry files and runs the AC-10 resolution
  fixtures. The copied `insights-capture.test.mjs` and the existing pr-gate tests pass from core.
- **Static:** the AC-15 grep, the AC-2 duplicate-skill script, the AC-4 forbidden-term grep, SPEC-02
  manifest validation, and the site build + keyword orphan check.
- **Behavioural:** evals 01–12 under `run-outside-harness.mjs`.
- **Regression run, R1:** cases 00–09 and the skill evals against the baseline PLAN-04 committed, by
  PLAN-03 T0's rule. R1 only adds plugins and re-syncs a reader copy, so nothing may change for a
  paved-path 2.x install: any drop is a regression.
- **Regression run, R2:** the same set after the cut-over. T9 rewrites the cases' plugin lists and
  every grader that names a skill ID, so those graders are excluded from the comparison and
  re-baselined. What must hold unchanged is behaviour: each case's pass count, and in the golden case
  every planted critical found at the same severity, with core and the four packs active. That is the
  check that turning routing from prose into data did not weaken the review.
- **Upgrade rehearsal, R1** (PLAN-03 T0's procedure): from the SPEC-04 release to R1 with nothing new
  installed → no change in behaviour; then install core and one pack next to paved-path 2.x and
  confirm the duplication EC-3 describes is what actually happens.
- **Upgrade rehearsal, R2:** from R1 to R2 with `sdd-engineering` installed. Confirm it now depends on
  core, that paved-path updates to the 3.0.0 bundle and brings the four packs, that the old
  `engineering-paved-path:*` IDs are gone and the MIGRATION-3.0 table matches the skill listing, that
  the gate and the nudge each fire once, and that uninstalling paved-path and setting `packs` leaves
  only the chosen packs active (EC-9). This is also the first real answer to SPEC-05 D-3's open
  point about what an update does to existing installs.
- **Manual smoke (R2):** in a scratch project, install core + `react-next-pack` + `zod-pack`, set
  `review.gatedCommands` to a GitLab command, run `pr-self-review`, and confirm no Fastify/Drizzle
  rule appears.

## 8. Risks & review gates

| Risk | Mitigation |
| --- | --- |
| Runtime skill loading doesn't work for plugin agents (D-4 gap) | T0 spike before any agent edits. Resolution is already on the main thread (AC-29), so only loading a named skill is at risk, and `implementer` does that today; if it fails, SPEC-05 returns to `draft` |
| An orchestrating skill skips the resolve step and agents fall back to self-resolving | Eval 10 asserts exactly one resolve call and a map in every brief |
| Existing users end up with all four packs after the update (EC-9) | MIGRATION-3.0 and the 3.0.0 README carry the uninstall note (T8) |
| Review quality drops when routing becomes data instead of prose | T1 keeps today's bucket prose as *rationale* in each pack's `conventions` rows; the golden case `00-golden-review` (PLAN-03 T0) must find the same planted criticals with core and the four packs active as it did in the baseline PLAN-04 committed |
| Users on paved-path 2.x + new packs between R1 and R2 | EC-3 warning in R1 READMEs; R2 is atomic |
| Seven version bumps in one merge confuse tagging | SPEC-02 AC-36 handles multi-plugin merges (EC-4); T10 checks the tag list |
| Private conventions leak into this repo | AC-24 guideline + CODEOWNERS review; fixture private pack in evals is named `acme-*` and lives under `evals/fixtures/` |

## 9. Handoff

On approval, run R1 with `sdd-engineering:run-plan` (waves A → B), merge, confirm seven tags, then R2
(waves C → D). Offer `sdd-engineering:retro` after each release while telemetry is fresh.
