# SPEC-05 — `engineering-core` + stack packs: a pluggable conventions layer for the SDD workflow

- **Spec ID:** SPEC-05
- **Module:** `repo` (cross-cutting: `plugins/engineering-paved-path`, `plugins/sdd-engineering`,
  `plugins/architecture-review`, four new plugins, `.claude-plugin/marketplace.json`, `site/data`, `docs/`)
- **Date:** 2026-12-03
- **Status:** implemented by PLAN-05 (R1 merged 2026-12-07; R2, the cut-over, in its own pull request). NC-1 … NC-4 resolved 2026-12-03; T0 ran 2026-12-07 (D-4).
- **Amended:** 2026-12-14, after the first full use of the plugins in another repository (pull
  request 55). Three changes to AC-7 and AC-10, marked "Amended" where they apply: a role the
  project sets to `[]` is *not applicable* and is not reported; a pack routing row does not match
  under a dot-directory its glob does not name; a project `add` row keeps the fallback of a file
  no pack row matches. Existing AC numbers are unchanged.
- **Revised:** 2026-12-03, after review. Role resolution now happens once, on the main thread, through
  a script (AC-29; AC-16 and D-4 rewritten to match SPEC-04 AC-13). Added AC-30 (no cross-pack skill
  IDs in core or packs), AC-31 (unit briefs carry routed skills), EC-9 and an uninstall note in the
  migration document (AC-22). PI-4 records a pack-granularity question left to the maintainer.
  Existing AC numbers are unchanged.
- **Revised again:** 2026-12-03, second review. The pack registry is a JSON file whose path the
  `conventions` skill hands over (AC-8, AC-29, D-7). A project cannot `disable` a `core.*` critical
  rule (AC-10, D-8). AC-32 covers the config reader's new keys and its copies in the first release.
  AC-7's fallback wording, AC-12's discovery output and AC-31's marking were tightened. PI-5 records
  an idea that was examined and not applied.
- **Revisit gate:** before PLAN-05 starts, re-check this spec against the tree as SPEC-03 and SPEC-04
  actually landed (file paths, the config reader's key table and CLI output, the gate hook and its
  state file, eval case numbers) and record the result of PLAN-05 T0. Fold in any difference. The
  spec stays `approved` only if no acceptance criterion changes meaning; otherwise it returns to
  `draft` for approval. The pack list (PI-4) is looked at again at the same time, and so is whether
  a role filler needs to vary by path within one repository (SPEC-04 EC-10): today `roles` holds one
  list per role for the whole repository.
- **Revisit done:** 2026-12-07, against `main` at `c90e196` (SPEC-03 shipped as paved-path 2.0.0 and
  2.0.1, SPEC-04 as paved-path 2.1.0 and sdd-engineering 1.4.0). No acceptance criterion changed
  meaning, so the spec stays `approved`. Folded in: the `path:line` references and counts in §1.2,
  §1.3, §1.5, AC-17 and AC-31; the wording SPEC-04 actually uses for a missing review skill (EC-6);
  new evidence for D-4; and one new edge case, EC-10 (the site's bundle-size budget, which both
  releases will exceed). The maintainer decided the pack list on 2026-12-07: four packs (PI-4), and one list of
  fillers per role for the whole repository (no per-path roles; the note under PI-4 has the reasons). PLAN-05 T0
  (b) ran on 2026-12-07; its result is under D-4.
- **Amended:** 2026-12-07, from the PR 34 review (the maintainer said to fix it before merging):
  `security-examples` fillers add up across packs instead of replacing each other (AC-10, EC-1),
  because the AC-2 table has both `react-next-pack` and `node-backend-pack` fill it.
- **Owner:** RostK
- **Supersedes:** `docs/SPEC-sdd-engineering-plugins.md` §"dependency graph" and §"Agent → paved-path skill
  preload map" (lines ~41–120), **in part**
- **Depends on:** SPEC-03 (paved-path content defects + project-precedence preamble), SPEC-04
  (`.claude/engineering.json` project config). Both must be `implemented` before this spec's Phase 2.
- **Versioning note (2026-12-03).** SPEC-03 ships paved-path **2.0.0** (its gate defaults to
  `enforce`) and SPEC-04 ships 2.1.0. So the skill-shipping paved-path line is **1.x–2.x**, and the
  deprecated bundle defined here is **3.0.0**. `sdd-engineering` and `architecture-review` still go to
  2.0.0 here. The additive first release also ships `engineering-paved-path` 2.1.1 and
  `sdd-engineering` 1.4.1, whose only change is the synced config-reader copy (AC-32).

> **Origin.** Field feedback from a real consuming project ("the reporting consumer": pnpm monorepo,
> Next.js App Router, Zod 4, GitLab, conventions in `CLAUDE.md` + `.claude/rules/`, no barrel files).
> SPEC-03 fixes the defects it found and SPEC-04 makes paths and commands configurable. This spec
> handles what is left: **`sdd-engineering` and `architecture-review` are hard-wired to one
> stack-specific skill set**, so a project can't swap in its own conventions.

---

## 1. Problem

### 1.1 One plugin bundles a generic engine and one specific stack

`engineering-paved-path` ships 13 skills in one plugin. Some are stack-neutral
(`engineering-insights`, the `pr-self-review` gate engine, the security *method*). Others are
specific to one stack (`fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`,
`next-best-practices`, `react-*`, `zod`). A consumer whose stack overlaps only partly has to install
all of them. Everything installed counts as the reviewer's rubric (§1.3).

### 1.2 Downstream plugins name paved-path skills by ID

Occurrences of `engineering-paved-path` outside `CHANGELOG`/`LEARNINGS`/`evals` (re-verified
2026-12-07 at `c90e196`; line numbers are as of that commit):

| File | Refs | Form |
| --- | --- | --- |
| `plugins/sdd-engineering/agents/implementation-planner.md` | 24 | prose: structural skills to invoke at :156–162, skill catalogue at :177–204, self-check at :304–305 |
| `plugins/sdd-engineering/agents/implementer.md` | 22 | prose: per-track default set at :49–71 (and :40), insights hand-off at :116, :166, :179 |
| `plugins/sdd-engineering/agents/plan-verifier.md` | 6 | **`skills:` frontmatter preload** at :13–16 (onion, frontend-ui-architecture, typescript-expert) |
| `plugins/sdd-engineering/agents/spec-creator.md` | 4 | prose (:53–54) |
| `plugins/sdd-engineering/skills/run-plan/SKILL.md` | 4 | hard-wires `pr-self-review` (:18, :336) and `engineering-insights` (:209); names `react-testing-library` as an example of a project testing skill (:258) |
| `plugins/sdd-engineering/skills/retro/SKILL.md` | 3 | names `engineering-insights` as the code-learnings sink (:16) |
| `plugins/sdd-engineering/README.md` | 6 | docs |
| `plugins/architecture-review/agents/architecture-reviewer.md` | 10 | **`skills:` frontmatter preload** at :13–18 (onion, frontend-ui-architecture, zod, security, typescript-expert) |
| `plugins/architecture-review/README.md` | 3 | docs |

Both plugins' `plugin.json` name it too, as a dependency.

Both preloading agents already declare `tools: … Skill` (`plan-verifier.md:11`,
`architecture-reviewer.md:11`), so they can load a skill at runtime as well as by preload.

### 1.3 Requiring paved-path forces all of it on every consumer

`.claude-plugin/marketplace.json:27` makes `architecture-review` require `engineering-paved-path ^2.0.0`;
`:36` makes `sdd-engineering` require `^2.1.0` (plus `research-tools`, `architecture-review`). The
vendored manifest schema defines `dependencies` as *"Plugins that must be enabled for this plugin to
function"* (`schemas/claude-code-plugin-manifest.json:65`). **There is no optional dependency.**
Installing `sdd-engineering` therefore always enables every paved-path skill. Because
`pr-self-review`'s routing table (`plugins/engineering-paved-path/skills/pr-self-review/references/skill-routing.md`)
and severity rubric (`…/references/severity-rubric.md`: rows such as `node-backend.container-bypass`
and `node-backend.unscoped-tenant-query` at :16) are written against that one stack, the gate holds
the reporting consumer to rules from a stack they don't use. Since SPEC-03 the tenant-key row no
longer names `workspace_id`, and since SPEC-04 a project can route, waive and add review skills per
file (`review.routing`, `review.waivers`, `review.extraSkills`); the rubric rows and the default
routing table are still one stack's.

### 1.4 Plugins can't be renamed

`CONTRIBUTING.md:53` and `README.md:124`: a plugin's `name` is an immutable slug once published. A
skill's ID is `<plugin>:<skill>`, so moving a skill to a new plugin **always** changes its ID. The
restructure must add new plugins. It can't rename `engineering-paved-path` (→ D-3).

### 1.5 Cross-module surfaces keyed by plugin/skill ID

- `site/data/keywords.json` keys entries by `<plugin>/skill/<skill>` (e.g. `:22`
  `engineering-paved-path/skill/drizzle-orm-patterns`). Moved skills leave stale keys behind and arrive
  at new IDs with no keywords.
- `plugins/sdd-engineering/evals/` — all sixteen case directories (`00`–`06`, and the nine `07`–`09`
  cases SPEC-04 added), `01`'s and several later cases' `prompt.md`, `fixtures/lib.sh:13`,
  `fixtures/plans/PLAN-01-personalised-greeting.md`, the eval `README.md` and the runner's own comment
  and test name paved-path skills or hooks.
- `docs/SPEC-sdd-engineering-plugins.md:41–120` describes the old dependency graph and the preload map
  as normative.

---

## 2. Goals

- **G1.** A consumer installs `engineering-core`, any subset of the stack packs, and its own private
  conventions plugin. The SDD workflow and the review gate then work against that set alone.
- **G2.** `sdd-engineering` and `architecture-review` depend only on `engineering-core` (plus their
  existing non-paved-path dependencies). They name **roles**, never pack skill IDs.
- **G3.** A pack or a project can add review routing rows, critical rules and role fillers **without
  editing core**.
- **G4.** Existing installs survive `/plugin marketplace update`, and the ID change is documented.
- **G5.** Every intermediate release leaves a valid, installable catalog.

## 3. Non-goals

- **NG-1.** Rewriting skill *content* beyond moving it and the role/registry seams. Content defects are
  SPEC-03's.
- **NG-2.** Config keys other than `packs`, `roles` and `review.critical`. The rest of
  `.claude/engineering.json` is SPEC-04's.
- **NG-3.** Removing `engineering-paved-path` from the catalog. D-3 makes 3.0.0 a deprecated bundle,
  and removing it is a later release.
- **NG-4.** Alias or redirect skills for old IDs (considered and rejected, D-3).
- **NG-5.** Hosting any consumer's private conventions in this repo (AC-24).
- **NG-6.** New stack packs beyond the four listed (e.g. a GraphQL pack). The registry format must
  allow them (AC-8). Authoring them is out of scope.
- **NG-7.** Changing `research-tools`. It has no paved-path coupling.
- **NG-8.** Making hook scripts read other plugins' files. They read the project file and env only (D-1).

## 4. User stories

- **US-1.** *As a consumer on Next.js + Zod 4 with house rules*, I install core + `react-next-pack` +
  `zod-pack` + `typescript-pack` + my private conventions plugin, so the gate reviews against my rules
  and never against Fastify or Drizzle rules.
- **US-2.** *As a consumer*, I set one role (e.g. `frontend-architecture`) to my private skill in
  `.claude/engineering.json`, so `implementer`, `plan-verifier`, `architecture-reviewer` and
  `pr-self-review` all use it.
- **US-3.** *As a pack author*, I describe my pack's roles, routing and critical rules in one
  `conventions` skill, so core picks them up without a core release.
- **US-4.** *As a paved-path 1.x–2.x user*, updating the marketplace leaves me with an equivalent skill set
  and a table telling me the new IDs.

---

## 5. Acceptance criteria

### 5.1 Plugin topology

- **AC-1.** The catalog shall contain five new plugins: `engineering-core`, `typescript-pack`,
  `zod-pack`, `react-next-pack`, `node-backend-pack`, each with a `plugin.json`, `README.md` and
  `CHANGELOG.md`, all registered in `.claude-plugin/marketplace.json`.
  *Verify:* SPEC-02 AC-15/AC-33 validation passes; `ls plugins/` lists all five.
- **AC-2.** Skills shall be distributed exactly as follows. No skill shall exist in two current plugins.

  | Plugin | Skills (from paved-path, post-SPEC-03 content) | New |
  | --- | --- | --- |
  | `engineering-core` | `engineering-insights`, `pr-self-review` (engine only), `security` (method only) | `architecture-principles`, `roles` (contract reference) |
  | `typescript-pack` | `typescript-expert` | `conventions` |
  | `zod-pack` | `zod` | `conventions` |
  | `react-next-pack` | `react-best-practices`, `next-best-practices`, `react-testing-library`, `frontend-ui-architecture` | `conventions`, `security-examples` (frontend) |
  | `node-backend-pack` | `onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design` | `conventions`, `security-examples` (backend) |

  *Verify:* a script lists `plugins/*/skills/*/SKILL.md` and matches the table. No skill `name`
  appears under two plugins **as of the release that ships paved-path 3.0.0**. The earlier, additive
  release may leave the 2.x copies in place; that window is opt-in only (EC-3, PLAN-05 §1).
- **AC-3.** `engineering-core` shall declare no `dependencies`. No pack shall depend on another pack.
  Every pack shall depend on `engineering-core` (`^1.0.0`).
  *Verify:* manifest inspection.
- **AC-4.** `architecture-principles` shall carry only stack-neutral principles: the inward dependency
  rule, ports/adapters as a pattern, a single composition root, and validating untrusted input at
  boundaries. It shall name no framework, ORM, database, file path or tenant key.
  *Verify:* grep finds no `Fastify|Drizzle|Postgres|Next|React|Express|Mongo|workspace_id|container\.ts`.
- **AC-5.** Core `security` shall hold the stack-neutral method (confidence-based review, OWASP
  categories, data-flow tracing). Per-stack example files produced by SPEC-03 shall move to the pack
  whose stack they illustrate (`nextjs-app-router` → `react-next-pack`,
  `fastify-drizzle-postgres` → `node-backend-pack`; `express-mongodb-jwt` → `node-backend-pack` too,
  labelled as a secondary example and routed only to diffs on that stack, D-5).
  *Verify:* core `security/` contains no per-stack example file; each pack's `security-examples`
  links back to `engineering-core:security` for the method.

### 5.2 The roles contract

- **AC-6.** `engineering-core:roles` shall define this role vocabulary normatively, each role with a
  one-line purpose and the consumers that read it:

  | Role | Purpose | Read by |
  | --- | --- | --- |
  | `language` | language/type-system rules | implementer, planner, plan-verifier, arch-reviewer, pr-self-review |
  | `validation` | schema/contract validation at boundaries | implementer, planner, arch-reviewer, pr-self-review |
  | `frontend-architecture` | where UI code lives, module boundaries | planner, implementer, plan-verifier, arch-reviewer, pr-self-review |
  | `frontend-framework` | UI library + meta-framework mechanics | implementer, pr-self-review |
  | `ui-testing` | component/interaction test style | implementer, pr-self-review |
  | `backend-architecture` | layering/ring placement for server code | planner, implementer, plan-verifier, arch-reviewer, pr-self-review |
  | `backend-framework` | HTTP framework mechanics | implementer, pr-self-review |
  | `data-access` | ORM/query/transaction patterns | implementer, pr-self-review |
  | `schema-design` | DB schema, migrations | implementer, pr-self-review |
  | `security-examples` | stack-specific vulnerable/safe pairs | implementer, arch-reviewer, pr-self-review |

  A role maps to **zero or more** skill IDs. Order is significant: the first entry is primary.
  *Verify:* the table exists in `plugins/engineering-core/skills/roles/SKILL.md`; every role
  named anywhere in `sdd-engineering` or `architecture-review` appears in it.
- **AC-7.** When a role resolves to no skill, every consumer of that role shall continue without one,
  stating "no skill for role `<role>`" in its output. In review, a file that no routing row matches
  is reviewed against `language` (if it is filled) plus `engineering-core:security`. A consumer shall
  not fail, block or invent a skill ID.
  *Amended 2026-12-14:* a role the project sets to `[]` in `.claude/engineering.json` is **not
  applicable**. The resolver marks it `notApplicable`, lists it under `notApplicableRoles` and not
  under `unfilledRoles`, and no consumer states "no skill for role" for it. The review fallback of
  the second sentence also applies to a file matched only by project rows with `mode: "add"`,
  whose skills are added to it; a project `replace` row is the one way to take it away.
  *Verify:* eval case with `packs: []` → implementer completes and its summary names the unfilled roles.
  Eval case `15-role-not-applicable` → no such line for a role set to `[]`.

### 5.3 Pack registry (D-1)

- **AC-8.** Every pack shall ship a registry file, `skills/conventions/conventions.json`, declaring
  `roles` (role → skill IDs), `routing` (rows of `{match, skills, roles}`: a row names a role, not
  the skill, wherever the skill fills one of the pack's roles, so a role override replaces it in
  routing too; `skills` holds only skills that fill no role) and `critical` (rows of
  `{id, rule, roles}`), and beside it a skill named `conventions` (ID `<pack>:conventions`) whose body
  gives the file's absolute path as `${CLAUDE_SKILL_DIR}/conventions.json`. Claude Code substitutes
  that variable in plugin skill content, so the skill is how a pack tells the resolver where its
  registry is (D-7). The file's format shall be defined once: described in `engineering-core:roles`
  and fixed by a JSON Schema in `schemas/`. Where this spec or SPEC-06 says "`conventions` block", it
  means this file.
  *Verify:* each of the four packs' `conventions.json` validates against the schema; a unit test loads
  all four; each `conventions` skill body contains the path line.
- **AC-9.** A `conventions` skill shall not be selected for implementation or review work. Its
  description shall say it is a registry read by `engineering-core`.
  *Verify:* review of each `conventions` description; the eval in AC-21 shows it is never in an
  implementer's "skills applied" list.
- **AC-10.** The effective configuration shall be resolved in this order, each layer replacing the same
  key from the layer before: (1) core defaults in `engineering-core:roles`; (2) each pack's
  `conventions`, **in `packs` order**; (3) `.claude/engineering.json`. For `roles`, a later layer
  replaces the whole list for that role, except `security-examples`: pack fillers are concatenated
  in `packs` order without duplicates (a project list still replaces the whole list). For `review.critical`, later rows are **appended**, and a
  project row with `"disable": "<id>"` removes an earlier critical rule, except a `core.*` rule: those
  are the security criticals SPEC-03 D-7 puts beyond project override, so such a row is reported and
  ignored (D-8). An exception to any rule for particular files, core rules included, is a
  `review.waivers` entry (SPEC-04 AC-40). For `review.routing`, pack
  rows are always appended; project rows keep SPEC-04 AC-25 semantics, so a project row with
  `mode: "replace"` overrides every pack row for the files it matches (and `skills: []` skips them).
  *Amended 2026-12-14:* a pack row matches a path under a dot-directory (`.claude/`, `.github/`)
  only when its glob names that directory; a project row matches as written.
  *Verify:* table-driven fixture of three layers → documented effective result, including one project
  `replace` row shadowing a pack row.
- **AC-11.** `.claude/engineering.json` (SPEC-04) shall gain three optional keys: `packs` (ordered array
  of plugin names), `roles` (object, role → array of skill IDs), and `review.critical` (array of
  critical rows, same shape as AC-8). `version` stays `1` because the change only adds keys.
  *Verify:* the SPEC-04 JSON Schema accepts a file with and without the new keys; a SPEC-04-era file
  validates unchanged.
- **AC-32.** The SPEC-04 config reader shall resolve the three new keys. Its `readerVersion` rises and
  the v1 key snapshot is updated in the same change (SPEC-04 AC-39). `engineering-core` ships a copy
  of the reader. SPEC-04 AC-11 requires every copy to be byte-identical, so the first, additive
  release shall also update the copies in `engineering-paved-path` and `sdd-engineering` and bump each
  by a patch version (2.1.1 and 1.4.1); nothing else in those two plugins changes in that release.
  *Verify:* the SPEC-04 conformance test passes over all three copies; the release produces the tags
  `engineering-paved-path--v2.1.1` and `sdd-engineering--v1.4.1` next to the five new plugins' tags.
- **AC-12.** If `packs` is absent, core shall treat every enabled plugin that has a `<name>:conventions`
  skill in the session's skill listing as active, in alphabetical order. If `packs` is present, only
  the listed plugins are active. Discovery depends on that listing being complete, so when `packs` is
  absent the orchestrator shall name the packs it found in its output; pinning `packs` is the
  reliable form (SPEC-06 `doctor` recommends it).
  *Verify:* eval with two packs enabled and `packs` absent → both apply; with `packs: ["zod-pack"]` →
  only zod's rows apply.
- **AC-13.** If `packs` names a plugin whose `conventions` skill is not available, core shall report
  "pack `<name>` listed but not installed" and continue with the remaining layers.
  *Verify:* eval fixture listing a non-installed pack.
- **AC-14.** The `pr-self-review` gate hook shall read only `.claude/engineering.json` and the
  environment, never another plugin's files. The gate's *verdict inputs* (diff hash, criticals count)
  are unchanged. Pack-supplied critical rules affect the verdict only through the skill run that
  records it.
  *Verify:* the hook source reads no file under another plugin's directory. Outside
  `$CLAUDE_PROJECT_DIR` it reads only the repository-root config (SPEC-04 AC-36) and its own state
  file in the git directory (SPEC-03 AC-32). Existing `pr-gate` tests pass.

### 5.4 Decoupling the downstream plugins

- **AC-15.** No file under `plugins/sdd-engineering/` or `plugins/architecture-review/` (excluding
  `CHANGELOG.md` and the eval suites under `evals/`) shall contain a pack skill ID (`typescript-pack:`,
  `zod-pack:`, `react-next-pack:`, `node-backend-pack:`) or `engineering-paved-path:`. Core IDs
  (`engineering-core:*`) are allowed. Eval cases are excluded because they must name the skill ids they
  assert, and committed baselines record the ids of their time (amended 2026-12-08, after R2).
  *Verify:* `grep -rE '(engineering-paved-path|typescript-pack|zod-pack|react-next-pack|node-backend-pack):' plugins/{sdd-engineering,architecture-review} --exclude=CHANGELOG.md --exclude-dir=evals` is empty.
- **AC-16.** `plan-verifier` and `architecture-reviewer` shall preload in `skills:` only
  `engineering-core:*` skills (at minimum `roles` and `architecture-principles`). They shall take
  their role fillers from the brief: the orchestrator resolves the effective configuration once
  (AC-29) and passes the role → skill-ID map, and the agent loads each named skill with the `Skill`
  tool (D-4). An agent that is given a map shall not resolve again. An agent invoked without one (for
  example `architecture-reviewer` called directly) shall resolve it itself by the AC-29 procedure and
  say in its return that it did, as SPEC-04 AC-14 does for paths.
  *Verify:* frontmatter inspection; the AC-21 eval shows a role filler named in the brief and loaded;
  a direct-call eval shows the self-resolve statement.
- **AC-17.** `implementer` and `implementation-planner` shall express their per-track skill guidance as
  roles (e.g. backend track → `backend-architecture`, `backend-framework`, `data-access`,
  `schema-design`, `validation`, `language`, `security-examples`), preserving today's
  `[invoke]`/`[name-only]` distinction per role.
  *Verify:* diff review against `implementation-planner.md:156–204` and `implementer.md:49–71` (as of
  `c90e196`): each former skill line maps to exactly one role line.
- **AC-18.** `run-plan` and `retro` shall name `engineering-core:pr-self-review` and
  `engineering-core:engineering-insights`.
  *Verify:* AC-15 grep plus a targeted grep for the two core IDs.
- **AC-29.** The effective configuration (AC-10) shall be resolved **once per run, on the main
  thread**, by the orchestrating skill (`run-plan`, `plan-implementation`, `pr-self-review`), and
  passed into every agent brief, as SPEC-04 AC-13 does for paths. The merge itself shall be done by a
  script in `engineering-core` (`scripts/resolve-conventions.mjs`), not by the model: the skill loads
  each active pack's `conventions` skill, takes the registry path it states (AC-8), and passes the
  paths to the script in `packs` order. The model never copies registry content. The script reads
  those files and `.claude/engineering.json` (through the SPEC-04 reader), applies AC-10, and prints
  the effective `roles`, `routing` and `critical`, each entry with its source layer, plus the
  diagnostics of AC-10 (a `disable` of a core rule), AC-13, EC-1, EC-2 and EC-7. The script reads
  another plugin's file only at a path it was given; it never searches plugin directories (NG-8 still
  binds the hooks).
  *Verify:* the AC-10 fixture test runs through this script; an eval transcript shows one resolve call
  per run and no subagent loading a `conventions` skill.
- **AC-30.** No file under `plugins/engineering-core/` (excluding `CHANGELOG.md`) shall contain a pack
  skill ID or `engineering-paved-path:`; format examples there use a placeholder pack name. No pack
  shall contain another pack's skill ID or `engineering-paved-path:` (excluding `CHANGELOG.md`); a pack
  refers to a neighbouring concern by **role** name. Today `onion-architecture/SKILL.md` names `zod`,
  `typescript-expert` and `frontend-ui-architecture`, which land in three other packs, and
  `pr-self-review`'s description and routing table name the ten skills that move to packs.
  *Verify:* the AC-15 grep run over core, and over each pack with only its own prefix allowed; run in
  CI by the skill checker SPEC-03 AC-25 introduced.
- **AC-31.** When `run-plan` builds a unit brief, it shall add to the unit's named skills every skill
  that the effective `routing` assigns to the unit's files, and every `review.extraSkills` entry
  (SPEC-04 AC-25). A skill the unit's role list already names is not repeated. Added skills are marked
  `[name-only]` in the sense of `implementation-planner.md:174`: named for the unit, and loaded by the
  implementer when its work touches that concern. A skill that will review a file is thereby
  available to the agent that writes it, instead of first appearing as review findings.
  *Verify:* eval: a project routing row maps `**/*.spec.ts` to a fixture skill; the brief of a unit
  that touches such a file names that skill, and the implementer's "skills applied" lists it.
- **AC-19.** In `marketplace.json` and each `plugin.json`, `sdd-engineering` and
  `architecture-review` shall depend on `engineering-core ^1.0.0` instead of `engineering-paved-path`.
  Both shall take a **major** version bump. `sdd-engineering`'s dependencies on `research-tools` and
  `architecture-review` stay (with the range updated to the new major).
  *Verify:* manifest inspection; SPEC-02 AC-7 range rule holds.

### 5.5 Deprecated paved-path bundle (D-3)

- **AC-20.** `engineering-paved-path` 3.0.0 shall ship **no** skills or hooks. Its `plugin.json` shall
  depend on `engineering-core` and all four packs, and its `description` and `displayName` shall mark
  it deprecated.
  *Verify:* `plugins/engineering-paved-path/` contains only `.claude-plugin/`, `README.md`,
  `CHANGELOG.md` and the migration doc (AC-22); manifest shows five dependencies.
- **AC-21.** The behavioural eval suite (`plugins/sdd-engineering/evals/`) shall be updated so that no
  case or fixture names `engineering-paved-path`. At least one new case shall install core + one pack +
  a fixture private conventions plugin with a role override, and assert the override's skill is the one
  applied.
  *Verify:* AC-15-style grep over `evals/`; the new case passes under `run-outside-harness.mjs`.
- **AC-22.** A migration document (`plugins/engineering-paved-path/MIGRATION-3.0.md`), linked from the
  3.0.0 CHANGELOG entry, shall list every `engineering-paved-path:*` skill ID with its new pack or core
  ID, and give a minimal `.claude/engineering.json` that reproduces 2.x behaviour (all four packs
  active). It shall also say that the 3.0.0 bundle installs all four packs, and that a consumer who
  wants a subset must uninstall `engineering-paved-path` and list the packs it wants in `packs`
  (EC-9).
  *Verify:* the table has exactly the 13 pre-bundle skills; every new ID exists after AC-2; the
  uninstall note is present.

### 5.6 Repo-wide surfaces

- **AC-23.** `site/data/keywords.json` shall have no keys for skill IDs that no longer exist, and shall
  have an entry for every new plugin and every user-facing skill. `conventions` and `roles` registry
  skills shall be **excluded** from the site's skill listing and search index (D-6). Each pack's page
  shall instead show the roles it provides, read from its `conventions` registry.
  *Verify:* the site build's keyword integration test (`site/scripts/build-index.it.test.mjs`) passes;
  a check script finds no orphan keys; a site search for "conventions" returns no registry skill; each
  pack page lists its roles.
- **AC-24.** `CONTRIBUTING.md` and `docs/PLUGIN-GUIDELINES.md` shall state that packs in this marketplace
  must be stack-generic. Organisation- or project-specific conventions belong in the consumer's own
  plugin, published from the consumer's own marketplace, listed in `packs`, and never contributed
  here. The guidelines shall describe how to author such a private conventions plugin.
  *Verify:* review; the guideline includes a minimal private-pack skeleton.
- **AC-25.** `docs/SPEC-sdd-engineering-plugins.md` shall carry a banner marking its dependency graph and
  preload map superseded by SPEC-05. `specs/INDEX.md` shall list SPEC-05 with that partial supersession.
  *Verify:* review.
- **AC-26.** `README.md` (plugin list + structure) and each affected plugin `README.md` shall describe the
  new topology and contain no instruction to install `engineering-paved-path` for new projects.
  *Verify:* review; grep `README.md` files for `install engineering-paved-path`.

### 5.7 Release integrity

- **AC-27.** Every release cut for this spec shall leave a catalog that passes SPEC-02 validation, in
  which every `dependencies` range is satisfied by the target's current version.
  *Verify:* the validation workflow is green on each phase's merge commit.
- **AC-28.** Each release shall produce one Family-P tag per plugin whose version changed (SPEC-02
  AC-36), including the first `--v1.0.0` tag of each new plugin.
  *Verify:* after each phase merge, `git tag -l` gained exactly the expected tags.

---

## 6. Edge cases

- **EC-1.** Two packs fill the same role (e.g. two `frontend-architecture` packs). The later pack in
  `packs` order replaces the earlier one for that role (AC-10). With `packs` absent the order is
  alphabetical, which is arbitrary. Core shall flag the conflict in its output. Exception:
  `security-examples` adds up across packs (AC-10), so it is no conflict and is not flagged.
- **EC-2.** A pack fills a role core doesn't know (typo or future role). Core reports "unknown role
  `<x>` from `<pack>`" and ignores it. Adding roles is a core minor release.
- **EC-3.** A user keeps paved-path 2.x pinned while installing core and the packs. Both sets of skills
  load and the content is duplicated, and both plugins register the `PreToolUse` gate hook and the
  `Stop` insights hook, so a push is checked twice and the nudge appears twice. MIGRATION-3.0 says to
  uninstall or update paved-path first. Nothing can enforce this.
- **EC-4.** A consumer's private pack has the same plugin name as a public pack but comes from another
  marketplace. Skill IDs don't include the marketplace, so they collide. The guidelines require a
  distinct name.
- **EC-5.** `.claude/engineering.json` absent entirely: AC-12 auto-discovery applies; SPEC-04 defaults
  apply for its keys.
- **EC-6.** A project's `review.routing` row names a skill that isn't installed. `pr-self-review`
  reports it as "unavailable project review skill", the wording SPEC-04 shipped
  (`skill-routing.md:96`), continues the review, and doesn't count that as critical. A pack row that
  names a missing skill is reported the same way.
- **EC-7.** A pack's `conventions.json` is malformed. Core reports the pack and parse error, skips that
  layer and continues (same as AC-13).
- **EC-9.** An existing user updates the marketplace. `sdd-engineering` 2.0.0 no longer needs
  `engineering-paved-path`, but the plugin stays installed, updates to the 3.0.0 bundle, and so pulls
  in all four packs. With `packs` absent, AC-12 makes all four active. That user does not get the
  subset G1 describes until they uninstall `engineering-paved-path` and set `packs`; AC-22 says so.
- **EC-8.** One PR bumps seven plugins. SPEC-02 AC-36 creates seven Family-P tags at one merge commit.
  This is expected (SPEC-02 EC-4).
- **EC-10.** *(Revisit, 2026-12-07.)* The site bundles every plugin README and every `SKILL.md` body
  (`site/scripts/build-index.mjs`), and CI fails a pull request whose bundle grows more than 12,288
  bytes gzipped over the baseline in `site/dist-budget.json` (SPEC-01 AC-21). The additive release
  copies thirteen skills whose bodies are about 56,000 bytes gzipped together, and adds five READMEs,
  so it exceeds the ceiling several times over; the cut-over release then shrinks the bundle again
  when the 2.x copies go. Neither is a site change. Each release pull request shall re-measure the
  baseline, as the budget file's own note allows for growth that does not come from the site, and
  say so in its description. Leaving `conventions` and `roles` out of the listing (D-6) does not
  change this: they are small.

## 7. Assumptions, decisions, dependencies

- **D-1** (maintainer, 2026-12-03). Pack registry = one `<pack>:conventions` reference skill per pack +
  committed project file overrides; resolution core < packs (in `packs` order) < project file. Hooks
  read only the project file + env. *Alternatives considered:* project-file-only, which makes every
  consumer write the whole routing table; and a custom `plugin.json` field. That one is schema-legal
  (`schemas/claude-code-plugin-manifest.json` sets no root `additionalProperties: false`) but no
  runtime component can read another plugin's manifest. Rejected.
- **D-2** (maintainer, 2026-12-03). Config home = committed `.claude/engineering.json`, env overrides
  (owned by SPEC-04).
- **D-3** (maintainer, 2026-12-03). `engineering-paved-path` 3.0.0 (originally "2.0", renumbered after
  SPEC-03 D-6 took 2.0.0) = skill-less deprecated bundle
  depending on core + all four packs; old IDs stop resolving; migration doc + CHANGELOG table; removal
  later. *Rejected:* alias stubs (each one adds to every session's skill list, and the model may pick
  a stub over the real skill) and immediate removal (what happens to existing installs on update is
  unverified).
- **D-4** (2026-12-03, NC-1; revised in review the same day). Role fillers load at runtime through the
  `Skill` tool; only core skills are preloaded (AC-16). **Which** skills fill the roles is decided
  once, on the main thread, by a script, and handed to agents in their briefs (AC-29). The earlier
  draft had every agent read the registry and merge three layers itself, with "orchestrator resolves"
  only as a fallback; that repeated the work in each agent and let two agents in one run disagree, and
  it went against SPEC-04 AC-13 (resolve once, pass in the brief). *Evidence:* a check run on
  2026-12-03 had a general-purpose subagent call `Skill` (target `keybindings-help`). The call
  succeeded, and the skill body arrived in the subagent's context as instructions. *Not yet shown:*
  the same for a **plugin** agent with a restricted `tools:` list loading a **plugin-namespaced**
  skill, and parity of review quality with a frontmatter preload. PLAN-05 T0 checks both. If runtime
  loading fails for plugin agents there is no second fallback: this spec returns to `draft`.
  *Revisit, 2026-12-07:* the first of the two is now shown by the eval baseline. `implementer` is a
  plugin agent with a restricted `tools:` list (`implementer.md:11`) and no `skills:` preload, and in
  `BASELINE-2026-12-06-bd15a9d.json` case 02 it loads seven plugin-namespaced skills through `Skill`
  in 3 of 3 runs (the `loads-*` checks read the tool calls). Parity of review quality is still
  unshown and stays with T0.
  *PLAN-05 T0 (b), 2026-12-07:* `architecture-reviewer` reviewed the golden-review diff
  (`evals/fixtures/golden-review`) three times as shipped (five skills preloaded in `skills:`) and
  three times from a copy with no preload, whose brief named the same five skills as role fillers
  to load with `Skill`. Same models on both sides (`claude-sonnet-5-5` for the main thread, the
  agent and the judge; Claude Code 2.1.328). Runtime loading worked: the agent made all five
  `Skill` calls in 3 of 3 runs. Both arms recommended Block and reported the planted layering
  violation (the domain module importing the HTTP layer) as a VIOLATION in 3 of 3 runs. The
  runtime arm reported less beside it:

  | Finding | Preloaded | Loaded at run time |
  | --- | --- | --- |
  | Domain imports the HTTP layer, as a violation | 3 of 3 | 3 of 3 |
  | Query without the tenant key | 3 of 3, each a violation | 3 of 3: two violations, one smell |
  | Delete route without the membership check | 3 of 3 (one violation, two smells) | 1 of 3 (a smell) |
  | Routes wiring the repository and notifier directly | 3 of 3 (two violations, one smell) | 1 of 3 (a smell) |
  | Violations / smells per run | 2/3, 4/5, 4/6 | 2/3, 1/3, 2/2 |

  Three runs per arm do not separate this from run-to-run variation, and two of the preloaded
  arm's extra violations are ones the agent's own rule 4 puts in doubt (a missing authorization
  check is not an import edge). So this is recorded as a **risk**, not a defect: a reviewer that
  loads its fillers at run time may report fewer secondary findings than one that preloads them.
  It changes nothing structural (AC-16 stands). The R2 evals watch it: case 10 checks that the
  named fillers are loaded, and the R2 regression run compares the golden case's criticals with
  the baseline. The run cost $1.53 at list price; its reports and traces summary are in the
  session notes (`plan-05-t0-spike/`).
- **D-5** (maintainer, 2026-12-03, NC-3). `express-mongodb-jwt` moves to `node-backend-pack` as a
  labelled secondary example (AC-5).
- **D-6** (maintainer, 2026-12-03, NC-4). Registry skills (`<pack>:conventions`, `engineering-core:roles`)
  are hidden from the site; pack pages list provided roles instead (AC-23).
- **D-7** (second review, 2026-12-03). The registry is a JSON file, and the `conventions` skill's job
  is to state its path (AC-8). The first revision had the model read a fenced block out of each skill
  and paste the blocks into the resolver's stdin: every run paid tokens for content the model does
  not need, and a copying slip would change the configuration silently. D-1's objection to reading
  another plugin's files was that nothing knows where they are; here the pack itself says where, using
  a variable Claude Code documents for plugin skills.
- **D-8** (second review, 2026-12-03). `core.*` critical rules cannot be disabled by a project
  (AC-10). SPEC-03 D-7 and the earlier AC-10 text contradicted each other on this.
- **A-1.** The model sees the session's skill listing with plugin-qualified IDs, so "every enabled
  `<x>:conventions` skill" (AC-12) can be enumerated by the agent without code.
- **A-2.** SPEC-03 lands the security split into per-stack example files and the generic onion skill,
  so this spec moves files rather than rewriting them.
- **A-3.** SPEC-04 ships the JSON Schema for `.claude/engineering.json`. AC-11 extends it.

## 8. Provenance

| Input | Provenance |
| --- | --- |
| Consumer feedback (defects, fit problems, proposed restructure, open question) | [reused] user brief, 2026-12-03 |
| Ref counts, frontmatter preloads, dependency lines, schema text, keywords keys | [deterministic: repo grep, 2026-12-03] |
| D-1…D-3, D-5, D-6 | [reused] maintainer answers, 2026-12-03 |
| D-4 evidence | [new: 1 subagent run, 2026-12-03] |
| Role vocabulary, resolution semantics | [new: drafted here; refine in review] |

Untrusted inputs: pack `conventions.json` files and project `.claude/engineering.json` are parsed data. A
malformed or hostile block must not cause code execution (no `eval`; the hook parses JSON only).

## 9. Proposed improvements (non-blocking)

- **PI-1.** Ship a `/engineering-core:doctor` command that prints the effective configuration (each
  role's filler and source layer, active packs, missing packs). That turns AC-10 into something a
  user can inspect.
- **PI-2.** A CI check in this repo that parses every pack's `conventions` block (cheap form of AC-8's
  unit test, run on PRs touching `plugins/*-pack/**`).
- **PI-3.** Publish an `examples/private-conventions-pack/` skeleton as a separate template repo rather
  than in this one, to keep NG-5 crisp.
- **PI-4.** *(Review, 2026-12-03; maintainer: not now, decide at the revisit gate.)* `node-backend-pack` ties
  onion, Fastify, Drizzle and Postgres together. A team on another framework and ORM with Postgres
  wants `postgresql-table-design` alone, and today has to install the whole pack and empty the other
  roles in its project file. Splitting it into its own pack (and perhaps `onion-architecture` too)
  would fix that, at the cost of a sixth plugin and changes to AC-1, AC-2, AC-20, AC-22 and the
  SPEC-06 `detect` seeds. It stays four packs for now: no consumer has asked for Postgres alone (the
  reporting consumer uses no backend pack at all), and splitting later only adds a plugin, while
  merging two back is not possible because plugin names are permanent.
  *Revisit, 2026-12-07 (decided by the maintainer):* keep four packs. Nothing that landed with
  SPEC-03 or SPEC-04 changes the reasoning above. The maintainer also asked whether
  `onion-architecture` should be separate, since layering is general good practice: it stays in
  `node-backend-pack`. The general part is already `engineering-core:architecture-principles`
  (AC-4), which every consumer gets; what stays in the pack is the backend ring placement.
  The second question the gate asks, whether a role filler must vary by path within one repository,
  was decided by the maintainer the same day: not now. `roles` keeps one list per role for the whole
  repository. SPEC-04's
  `review.routing` rows already bring a skill to a file glob for review, and AC-31 carries the same
  rows into the implementer's brief, which covers a repository with two stacks without a per-path
  `roles` shape.
- **PI-5.** *(Second review, 2026-12-03; examined, not applied.)* The role vocabulary is closed and
  shaped like a web application, so a private pack for another domain cannot add a role (EC-2). An
  open vocabulary was considered. It would not help by itself: a role only matters if an agent asks
  for it, and the agents ask by track (`backend`, `ui`), so a new role needs a new track, which is a
  larger design. Since AC-31, routing rows already bring any skill to the implementer by file glob,
  which covers the practical need. Revisit if a third track is ever wanted.

## 10. Open questions

None open.

- **NC-1 → D-4 (resolved 2026-12-03, by test).** Can a subagent load a skill at runtime through the
  `Skill` tool? Yes: confirmed for a general-purpose subagent. The plugin-agent / plugin-skill case and
  review-quality parity remain for PLAN-05 T0. Since the review, resolution no longer depends on the
  answer (AC-29); only loading a named skill does, and `implementer` already does that today.
- **NC-2 (resolved by cross-spec review, 2026-12-03).** Can a project remove a pack's routing row?
  Yes, per file: SPEC-04 AC-25 already defines `mode: "replace"` on project routing rows, and AC-10
  now inherits it. Routing rows get ids only if per-row removal across all files is ever needed.
- **NC-3 → D-5 (maintainer, recommendation accepted).** `express-mongodb-jwt` goes to
  `node-backend-pack` as a labelled secondary example.
- **NC-4 → D-6 (maintainer, recommendation accepted).** Registry skills are hidden from the site; pack
  pages list provided roles instead.
