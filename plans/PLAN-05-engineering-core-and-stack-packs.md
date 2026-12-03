# PLAN-05 — `engineering-core` + stack packs

- **Plan ID:** PLAN-05   **Spec:** [`specs/repo/SPEC-05-2026-12-03-engineering-core-and-stack-packs.md`](../specs/repo/SPEC-05-2026-12-03-engineering-core-and-stack-packs.md) (`approved`, AC-1…AC-28; NC-1…NC-4 → D-4…D-6)
- **Date:** 2026-12-03   **Module:** `repo`   **Owner:** RostK
- **Execution mode:** multi-agent, 11 task units, 1 spike + 2 releases, max concurrency 4
- **Status:** awaiting plan approval. The spec is approved; execution is blocked on SPEC-03 and SPEC-04
  being `implemented`, and T0 runs first.

> **Naming.** `PLAN-05` pairs with `SPEC-05`, per the `PLAN-01`↔`SPEC-01` precedent.

---

## 1. Execution mode and release shape

There are **two releases**, each a single PR to `main`, each leaving a valid catalog (SPEC-05 G5,
AC-27):

| Release | Content | Catalog after merge | Family-P tags (SPEC-02 AC-36) |
| --- | --- | --- | --- |
| **R1 — additive** | five new plugins, content **copied** from paved-path | paved-path 2.x unchanged and still a dependency of sdd/arch-review; new plugins installable side by side (opt-in) | `engineering-core--v1.0.0`, `typescript-pack--v1.0.0`, `zod-pack--v1.0.0`, `react-next-pack--v1.0.0`, `node-backend-pack--v1.0.0` |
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
| T0 done | plugin-agent result recorded in SPEC-05 D-4; runtime path or fallback chosen for T6/T7 |
| NC-1…NC-4 | resolved 2026-12-03; SPEC-05 `approved` ✓ |

## 3. Decisions taken

D-1…D-3 as recorded in SPEC-05 §7. Plan-level decisions:

- **PD-1. Conventions block format.** It's a fenced code block with info string
  `engineering-conventions` and a **JSON** body. Agents read it, and so does one vitest test
  (`plugins/engineering-core/scripts/conventions.test.mjs`), which needs no YAML dependency. The shape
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
- Output: the result recorded under SPEC-05 D-4. If either check fails, adopt AC-16's fallback:
  `run-plan` resolves roles and passes skill IDs in briefs, and T6/T7 change accordingly.
- No repo files change.

### [T1] `engineering-core` plugin · track: plugins · R1 wave A
- `plugins/engineering-core/{.claude-plugin/plugin.json,README.md,CHANGELOG.md}` (no dependencies, AC-3).
- Copy `engineering-insights` (with its hook + test) and `pr-self-review` from paved-path. Strip the
  routing table and stack-specific critical rows from `references/skill-routing.md` and
  `severity-rubric.md`. Replace them with a role-based routing engine: "resolve effective config
  (AC-10), then route each file by the merged `routing` rows; unmatched → `language` +
  `engineering-core:security`".
- Copy `security`, keeping the method only (AC-5).
- New `architecture-principles` (AC-4). New `roles`: the role table (AC-6), the degradation rule
  (AC-7), the conventions format (PD-1), the resolution algorithm (AC-10, AC-12, AC-13, EC-1/2/6/7).
- `hooks/hooks.json`: insights Stop hook + gate PreToolUse hook, paths under `${CLAUDE_PLUGIN_ROOT}`.
- `scripts/conventions.test.mjs`: parse fixture blocks; resolution fixtures for AC-10 (three layers).
- Extend SPEC-04's config JSON Schema with `packs`, `roles`, `review.critical` (AC-11). Coordinate the
  schema path with whatever SPEC-04 chose.
- **ACs:** 1 (core part), 3, 4, 5, 6, 7, 8 (format), 10, 11, 12, 13, 14.

### [T2] `typescript-pack` + `zod-pack` · track: plugins · R1 wave A
- Copy `typescript-expert` → `typescript-pack`; `zod` (SPEC-03's v4 content) → `zod-pack`.
- One `conventions` skill each (PD-1). typescript fills `language`; zod fills `validation`, with a
  routing row for schema/contract files and critical `zod.unvalidated-boundary`.
- Rewrite cross-skill references inside the copied content (`engineering-paved-path:*` → new IDs or roles).
- **ACs:** 1, 2 (R1 part), 3, 8, 9.

### [T3] `react-next-pack` · track: plugins · R1 wave A
- Copy `react-best-practices`, `next-best-practices`, `react-testing-library`, `frontend-ui-architecture`.
  New `security-examples` built from SPEC-03's `nextjs-app-router` example file.
- `conventions`: `frontend-architecture`, `frontend-framework`, `ui-testing`, `security-examples`; routing
  rows mirroring today's UI and UI-tests buckets; critical rule
  `react-next.server-secret-in-client-graph`.
- **ACs:** 1, 2 (R1 part), 3, 5, 8, 9.

### [T4] `node-backend-pack` · track: plugins · R1 wave A
- Copy `onion-architecture` (SPEC-03 generic form + labelled worked example), `fastify-best-practices`,
  `drizzle-orm-patterns`, `postgresql-table-design`. New `security-examples` from
  `fastify-drizzle-postgres` (+ `express-mongodb-jwt` as a labelled secondary example, D-5).
- `conventions`: `backend-architecture`, `backend-framework`, `data-access`, `schema-design`,
  `security-examples`; routing rows mirroring the Backend HTTP / app-data / DB / Pure-engine buckets;
  critical rules `node-backend.unscoped-tenant-query` (PD-2) and
  `node-backend.destructive-migration`.
- **ACs:** 1, 2 (R1 part), 3, 5, 8, 9.

### [T5] R1 catalog + docs · track: repo · R1 wave B (after T1–T4)
- `marketplace.json`: five entries (name/source/description by hand; `version` via SPEC-02 generator).
- `site/data/keywords.json`: entries for the new plugins and skills. Use `site/scripts/gen-keywords.mjs`
  where possible. Leave `conventions`/`roles` out (D-6). The site indexer skips registry skills and
  renders each pack's provided roles on its page instead (`site/scripts/build-index.mjs` + its
  integration test).
- `CONTRIBUTING.md` + `docs/PLUGIN-GUIDELINES.md`: stack-generic rule, private-pack guidance and skeleton
  (AC-24). `README.md` plugin list (AC-26, R1 wording: "new; paved-path remains the default until 2.0").
- Each new README carries the EC-3 warning.
- **ACs:** 23 (R1 part), 24, 26 (R1 part), 27, 28.
- **Gate:** SPEC-02 validation green; site build green → merge R1.

### [T6] Decouple `sdd-engineering` · track: plugins · R2 wave C
- `agents/implementation-planner.md` (:155–187) and `agents/implementer.md` (:43–50, :103, :166):
  skill lists → role lists, keeping `[invoke]`/`[name-only]` (AC-17).
- `agents/plan-verifier.md:13–16`: preload `engineering-core:roles` + `engineering-core:architecture-principles`
  only (AC-16). `agents/spec-creator.md`: role wording.
- `skills/run-plan/SKILL.md` (:18, :164, :260) and `skills/retro/SKILL.md` (:16) → core IDs (AC-18).
  If T0 said no, run-plan's brief step also writes resolved role → skill IDs into each unit brief.
- `plugin.json`: deps `engineering-core ^1.0.0`, `research-tools ^1.0.0`, `architecture-review ^2.0.0`;
  version 2.0.0; CHANGELOG; README.
- **ACs:** 15, 16, 17, 18, 19.

### [T7] Decouple `architecture-review` · track: plugins · R2 wave C
- `agents/architecture-reviewer.md:13–18` → core-only preload. Its 10 refs become roles. `plugin.json`
  dep → `engineering-core ^1.0.0`, version 2.0.0; CHANGELOG; README.
- **ACs:** 15, 16, 19.

### [T8] `engineering-paved-path` 3.0.0 bundle · track: plugins · R2 wave C
- `git rm -r` `skills/` and `hooks/`. Rewrite `plugin.json` (deprecated `displayName`/`description`,
  five deps, 3.0.0).
- `MIGRATION-3.0.md`: 13-row old → new ID table, plus a `.claude/engineering.json` listing all four
  packs. CHANGELOG 3.0.0 entry links to it. README → deprecation notice.
- **ACs:** 20, 22.

### [T9] Eval suite · track: evals · R2 wave C
- Replace every `engineering-paved-path` reference in `evals/0{1..6}-*/case.yaml`, `01/prompt.md`,
  `fixtures/lib.sh:13`, `fixtures/plans/PLAN-01-personalised-greeting.md`.
- New case `07-role-override`: fixture private pack `acme-conventions` with a `conventions` block
  overriding `frontend-architecture`, plus `.claude/engineering.json` with `packs`. Assert the
  implementer's "skills applied" names the override (AC-21) and never a `conventions` skill (AC-9).
- New case `08-no-packs`: `packs: []` → completes, names unfilled roles (AC-7).
- **ACs:** 7, 9, 21.

### [T10] R2 catalog, site, docs · track: repo · R2 wave D (after T6–T9)
- `marketplace.json` deps for sdd/arch-review/paved-path; regenerate versions.
- `site/data/keywords.json`: delete the `engineering-paved-path/skill/*` keys (AC-23); run the orphan check.
- `docs/SPEC-sdd-engineering-plugins.md` banner, `specs/INDEX.md` row, `README.md` final wording (AC-25, AC-26).
- AC-2 script: no skill name in two plugins.
- **ACs:** 2, 23, 25, 26, 27, 28. **Gate:** all checks green, evals 01–08 pass → merge R2.

## 5. Parallelization graph

```
T0 ─► (SPEC-05 approved)
      ├─ R1 wave A:  T1 ∥ T2 ∥ T3 ∥ T4        (PD-1 pins the shared format)
      └─ R1 wave B:  T5 ─► merge R1 ─► 5 tags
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

## 7. Test plan

- **Unit (vitest):** `conventions.test.mjs` parses all four pack blocks and runs the AC-10 resolution
  fixtures. The copied `insights-capture.test.mjs` and the existing pr-gate tests pass from core.
- **Static:** the AC-15 grep, the AC-2 duplicate-skill script, the AC-4 forbidden-term grep, SPEC-02
  manifest validation, and the site build + keyword orphan check.
- **Behavioural:** evals 01–08 under `run-outside-harness.mjs`.
- **Manual smoke (R2):** in a scratch project, install core + `react-next-pack` + `zod-pack`, set
  `review.gatedCommands` to a GitLab command, run `pr-self-review`, and confirm no Fastify/Drizzle
  rule appears.

## 8. Risks & review gates

| Risk | Mitigation |
| --- | --- |
| Runtime skill loading doesn't work for plugin agents (D-4 gap) | T0 spike before any agent edits; orchestrator-resolves fallback |
| Review quality drops when routing becomes data instead of prose | T1 keeps today's bucket prose as *rationale* in each pack's `conventions` rows; eval 07 compares findings with the 2.x baseline fixture |
| Users on paved-path 2.x + new packs between R1 and R2 | EC-3 warning in R1 READMEs; R2 is atomic |
| Seven version bumps in one merge confuse tagging | SPEC-02 AC-36 handles multi-plugin merges (EC-4); T10 checks the tag list |
| Private conventions leak into this repo | AC-24 guideline + CODEOWNERS review; fixture private pack in evals is named `acme-*` and lives under `evals/fixtures/` |

## 9. Handoff

On approval, run R1 with `sdd-engineering:run-plan` (waves A → B), merge, confirm five tags, then R2
(waves C → D). Offer `sdd-engineering:retro` after each release while telemetry is fresh.
