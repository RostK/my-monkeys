# SPEC-06 — Repo setup, gap detection, and practice research (`engineering-core:setup`)

- **Spec ID:** SPEC-06
- **Module:** `engineering-core` (touches `schemas/`, `scripts/`, the eval suite)
- **Date:** 2026-12-03
- **Status:** approved (NC-1 … NC-4 resolved by the maintainer, 2026-12-03)
- **Owner:** RostK
- **Supersedes:** none
- **Depends on:** SPEC-04 (`.claude/engineering.json` v1 and its reader) and SPEC-05 (`engineering-core`,
  packs, the `<pack>:conventions` registry, keys `packs` / `roles` / `review.critical`). Both must be
  `implemented` first.
- **Ships as:** `engineering-core` minor bump (1.x → 1.(x+1)). No other plugin changes version.

> **Module note.** First spec filed under `specs/engineering-core/`, per the `specs/<module>/`
> convention in `specs/INDEX.md`.

---

## 1. Problem

### 1.1 Every consumer hand-writes the config

After SPEC-04 and SPEC-05, adapting the workflow to a project means writing `.claude/engineering.json`
by hand: which packs are active, which skill fills each role, the gated MR commands, the base branch,
worktree setup commands, where insights go. Most of these answers are already in the repository (its
dependency manifests, lockfile, git remote, config files and docs). The reporting consumer would have
to discover the key list in `docs/ENGINEERING-CONFIG.md` (SPEC-04) and translate its own repo into it.

### 1.2 Uncovered technologies are invisible

A pack covers a stack, but real projects use more than any pack covers. The reporting consumer uses
Storybook interaction tests, MSW, Playwright, GraphQL codegen and react-hook-form; no skill in this
marketplace covers any of them (`plugins/*/skills/*` after SPEC-05 holds none). Nothing today tells a
consumer that its review gate is blind to those files: `pr-self-review` routes an uncovered file to
`typescript-expert` + `security` or "unrouted — manual eyeball"
(`engineering-paved-path/skills/pr-self-review/references/skill-routing.md`, "When a file matches
nothing").

### 1.3 Generated or borrowed guidance goes stale silently

SPEC-03 §1.2 records the failure mode this spec must not reproduce: the `zod` skill taught Zod 3
idioms (58 `z.string().email` vs 2 `z.email()`) to a Zod 4 project, with nothing recording which
version it targeted. Any skill this spec helps a consumer adopt or draft must carry the technology
version it was written for, so drift is detectable.

### 1.4 This repo's own vendored skills have inconsistent, unpinned provenance

- `plugins/engineering-paved-path/skills/fastify-best-practices/tile.json:2` names
  `"mcollina/fastify-best-practices"` with `"version": "0.1.0"`, but no upstream URL, commit or hash.
- `plugins/engineering-paved-path/skills/typescript-expert/SKILL.md:6` says only `source: community`.
- By contrast, `schemas/provenance.json` records vendored schemas properly: `url`, `vendoredAt`,
  `sha256` per file (SPEC-02 AC-39).

A consumer adopting third-party skills needs the `schemas/provenance.json` discipline, not the
`tile.json` / `source: community` one.

---

## 2. Goals

- **G1.** A consumer gets a correct first `.claude/engineering.json` by reviewing a proposed diff, not
  by reading docs and writing JSON.
- **G2.** Technologies the project uses that no installed skill covers are listed explicitly.
- **G3.** On request, the consumer gets researched, cited options for a gap — **existing published
  material first** (D-2), deterministic detectors for critical issues, a drafted skill last.
- **G4.** Everything adopted or drafted is pinned (upstream ref, hash, licence, target tech version) and
  re-checkable, so the Zod 3→4 failure is caught by `doctor` rather than by a user.
- **G5.** Nothing is installed, run, fetched unpinned, or attached to the review gate without a person
  confirming it.

## 3. Non-goals

- **NG-1.** Installing plugins, running package managers, or running any inferred command. The skill
  prints commands; a person runs them.
- **NG-2.** Editing CI, lint configs, or source code in the consumer repo. Deterministic tools are
  recommended as text (AC-24).
- **NG-3.** Writing anything into this public repository, or opening upstream pull requests. All
  research output lands in the consumer repo (SPEC-05 NG-5).
- **NG-4.** Inferring project conventions from existing code and writing them as rules (D-7). `init`
  may only list observed patterns as candidate rules in its summary.
- **NG-5.** New roles. Uncovered technologies attach through `review.extraSkills` / `review.routing`
  (SPEC-04 AC-25); the role vocabulary stays SPEC-05 AC-6's.
- **NG-6.** Full ecosystem coverage in v1. Facts collection is JavaScript/TypeScript-first; other
  ecosystems degrade as AC-3 states.
- **NG-7.** Auto-updating a vendored skill when its upstream changes. `doctor` reports; a person
  re-vendors.

## 4. User stories

- **US-1.** *As a consumer adopting the workflow*, I run `setup init` and approve a config diff section
  by section, so I start with correct packs, gated commands and setup commands.
- **US-2.** *As a consumer*, I see which of my technologies no skill covers, so I know where the review
  gate is blind.
- **US-3.** *As a consumer*, I ask for research on one gap and get existing vendor skills, official
  guidance and lint rules to choose from, each with a source, before anything is drafted.
- **US-4.** *As a reviewer of the consumer repo*, I can see where every adopted skill came from, at
  which commit, under which licence, for which tech version.
- **US-5.** *As a consumer six months later*, `setup doctor` tells me my adopted Playwright skill was
  written for an older major than my lockfile now has.

---

## 5. Acceptance criteria

### 5.1 Facts collector (deterministic)

- **AC-1.** `engineering-core` shall ship a facts collector script (`scripts/repo-facts.mjs`) that reads
  the project at `$CLAUDE_PROJECT_DIR` (cwd fallback, as SPEC-04 AC-1) and prints one JSON document to
  stdout. It shall make **no network calls, no LLM calls, and no writes**, and shall not execute any
  project script.
  *Verify:* unit tests run it against fixture repos with network disabled; a test asserts the fixture
  tree is byte-identical after the run.
- **AC-2.** The facts document shall contain at least: dependency manifests found and each declared
  dependency with its declared range and, when a lockfile pins it, the resolved version; lockfile kind;
  matched config files (at least `playwright.config.*`, `.storybook/`, `codegen.{ts,yml,yaml}`,
  `vitest.config.*`, `jest.config.*`, `next.config.*`, `drizzle.config.*`, `tsconfig*.json`); package
  scripts whose name matches `codegen|generate|gen:*|prepare`; gitignored directories that a script
  writes to (best effort); git remote host kind (`github` | `gitlab` | `other` | `none`) and default
  branch when determinable offline; presence of `CLAUDE.md`, `AGENTS.md`, `.claude/rules/`,
  `docs/adr/` (or another ADR dir), any `LEARNINGS.md`; existing `SPEC-*.md` / `PLAN-*.md` and their
  directories.
  *Verify:* fixture assertions per field.
- **AC-3.** For an ecosystem it does not parse (e.g. `go.mod`, `pyproject.toml`, `Cargo.toml`), the
  collector shall still report the manifest's presence and kind, with `dependencies: null` and
  `parsed: false`. It shall not fail.
  *Verify:* fixture with a `go.mod` only.
- **AC-4.** The facts document shall validate against a committed JSON Schema
  (`schemas/repo-facts.schema.json`, draft-07, authored, separate from the vendored upstream schemas per
  SPEC-04 AC-5), and carry a `factsVersion` integer.
  *Verify:* test validates every fixture's output with `ajv`.
- **AC-5.** The git remote host shall be reported as a **kind only**; the collector shall not include
  the remote URL, owner, or repository name in its output.
  *Verify:* fixture with a remote URL → output contains no substring of it beyond the host kind.

### 5.2 `init` — propose the config

- **AC-6.** `engineering-core:setup` shall offer modes `init`, `doctor` and `research`. With no mode
  given it shall run `init` if `.claude/engineering.json` is absent, else `doctor`.
  *Verify:* skill review; eval cases per mode.
- **AC-7.** `init` shall build a proposal from the facts document (AC-1) and the effective config
  (SPEC-04 AC-12 `resolve`), and present it as a diff against the current file, **one section at a time**
  (`packs`/`roles`, `review`, `sdd`, `insights`). Each section is applied only on the user's explicit
  confirmation; a declined section leaves the file unchanged for that section.
  *Verify:* eval: decline `sdd`, accept `review` → only `review` changes.
- **AC-8.** `init` shall **merge** into an existing file: it shall never remove or rewrite a key the user
  set, and shall show a key it would change as a change, not silently overwrite it.
  *Verify:* fixture with a hand-set `review.baseBranch: "develop"` → the proposal keeps it, or shows it
  as an explicit change if facts disagree.
- **AC-9.** Every value `init` writes shall be explicit in the file. `init` shall never rely on, or
  introduce, a runtime default or detection inside `run-plan` or `pr-gate`; this keeps SPEC-04 D-5 (no
  default setup, no lockfile auto-detection at run time) intact. Detection happens once, here, and a
  person confirms its result.
  *Verify:* review of the skill text; the SPEC-04 readers are unchanged by this spec.
- **AC-10.** For `sdd.worktrees.setup`, `init` shall propose concrete commands derived from the lockfile
  kind and codegen scripts (AC-2), display them **verbatim**, and state that they will run on every
  teammate's machine during `run-plan` (SPEC-04 UT-1). It shall propose nothing when no lockfile or
  codegen script is found. `init` shall never execute a proposed command itself, not even to check it;
  the commands first run under `run-plan`, after a person has confirmed them into the file.
  *Verify:* fixture with `pnpm-lock.yaml` + a `codegen` script → proposal lists the install and the
  codegen command with the warning; fixture with neither → no `setup` proposal; the eval transcript of
  `init` contains no `Bash` call running a proposed command.
- **AC-11.** For `review.gatedCommands`, `init` shall propose `git push` plus `glab mr create` /
  `glab mr merge` for a `gitlab` host and `gh pr create` / `gh pr merge` for `github`; for `other` or
  `none` it shall propose `git push` only and say so. `review.baseBranch` shall be proposed only when
  AC-2 determined it.
  *Verify:* fixtures per host kind.
- **AC-12.** For `insights.target`, `init` shall propose `rules` when `.claude/rules/` exists, `adr` when
  an ADR directory exists (decision-type insights only, SPEC-04 D-6), `learnings` when `LEARNINGS.md`
  files exist, else leave the default. When several exist, it shall ask rather than choose.
  *Verify:* fixture with both `.claude/rules/` and `docs/adr/` → a question, not a choice.
- **AC-13.** For `sdd.specDir` / `sdd.planDir`, `init` shall propose the directory of existing
  `SPEC-*.md` / `PLAN-*.md` files when they are not at the defaults, else nothing.
  *Verify:* fixture with specs under `docs/sdd/specs`.
- **AC-14.** `init` shall never install a plugin. For each recommended pack that is not installed it
  shall print the install command for the user to run.
  *Verify:* eval transcript has no plugin-install tool call; the printed command is present.
- **AC-15.** `init` shall end with a summary listing every section written, every section declined,
  and the gap report (AC-19).
  *Verify:* eval transcript.

### 5.3 Pack detection

- **AC-16.** The `<pack>:conventions` registry block (SPEC-05 AC-8; PLAN-05 PD-1 `format: 1`) shall
  accept an optional `detect` object: `{ "dependencies"?: string[], "files"?: string[] }`, matched when
  **any** listed dependency is declared or **any** listed glob matches. The block stays `format: 1`:
  the field is optional and additive, and readers already ignore unknown fields.
  *Verify:* the `conventions` block test (PLAN-05 PD-1) accepts blocks with and without `detect`; each
  of the four packs in this repo declares one.
- **AC-17.** To recommend packs that are **not installed** (whose `conventions` skill core cannot read),
  `engineering-core` shall ship a known-packs list (`data/known-packs.json`: name, description, `detect`)
  **generated** at release from `.claude-plugin/marketplace.json` and each listed pack's `conventions`
  block, never hand-edited (the SPEC-02 AC-18 pattern) (D-6).
  *Verify:* the generator is a no-op on a clean tree (`--check`), and CI runs that check.
- **AC-18.** `init` shall recommend a pack when its `detect` matches the facts, using the installed
  pack's own `conventions` when available and the known-packs list otherwise. It shall propose `packs`
  in a stable order (installed first, alphabetical) and shall propose `roles` entries only to override a
  pack default the user asks to change.
  *Verify:* Next.js fixture with only `engineering-core` installed → recommends `react-next-pack`,
  `zod-pack`, `typescript-pack` with install commands.

### 5.4 Gap report

- **AC-19.** The gap report shall list each detected technology (dependency or config file) that no
  installed skill covers, where "covers" means: a role in the effective config whose filler's pack
  `detect` matches it, or a `review.routing` row / `review.extraSkills` entry the user has already set
  for it. Each gap names its evidence (the dependency or file) and the files the review gate would
  route to the fallback (SPEC-05 AC-7).
  *Verify:* the reporting-consumer-shaped fixture (AC-33) lists Storybook, MSW, Playwright, GraphQL
  codegen and react-hook-form as gaps once `react-next-pack`, `zod-pack` and `typescript-pack` are active.
- **AC-20.** The gap report shall be produced by `init` and `doctor` by default (D-1, level 1). It shall
  not start research; it shall offer `research <tech>` per gap.
  *Verify:* eval: no research tool calls during `init`.

### 5.5 `research` — sources

- **AC-21.** `research` shall run only when the user invokes it, for one gap from the report or one
  technology the user names (D-1, levels 2–3).
  *Verify:* skill review; eval.
- **AC-22.** `research` shall look for candidates in this order and report every category, including
  empty ones (D-2):
  (a) **existing published skills or rule sets** maintained by the technology's vendor or maintainers;
  (b) **official best-practice and security guidance** (vendor docs, vendor security pages, OWASP cheat
  sheets where relevant);
  (c) **deterministic critical-issue detectors**: lint plugins and rule sets, framework lint configs,
  semgrep-style rules;
  (d) only then, community material, labelled as such.
  Each candidate shall carry its URL, publisher, last-updated date when available, the tech version it
  targets, and licence when it is content to be vendored.
  *Verify:* offline eval with recorded search results (AC-34) → report shows all four categories in
  order, each candidate with those fields.
- **AC-23.** When the `research-tools` `researcher` agent is available in the session, `research` shall
  delegate searches to it (it has `WebSearch` / `WebFetch`, `plugins/research-tools/agents/researcher.md:9`).
  When it is not, `research` shall search from the main thread if web tools are available, stating
  "researcher agent not installed — searching directly", and otherwise report "research unavailable"
  and stop. `engineering-core` shall not declare a dependency on `research-tools` (SPEC-05 AC-3) (D-9).
  *Verify:* evals with and without the agent; manifest inspection.
- **AC-24.** For a critical-issue class that a deterministic detector covers (AC-22 c), `research` shall
  recommend that detector — as text naming the package, the rule ids and where it would run (local lint
  or the consumer's CI) — **ahead of** any LLM-rubric rule for the same class. It shall not edit CI or
  lint configuration (NG-2).
  *Verify:* recorded-results eval where a lint rule exists → the recommendation precedes any proposed
  critical row for that class.

### 5.6 `research` — outputs

Every output below requires an explicit confirmation for that one candidate; confirming one never
confirms another.

- **AC-25.** **Adopt an existing skill.** On confirmation, `research` shall vendor the skill into the
  consumer repo at `.claude/skills/<name>/`, committed (D-8), fetched **at a pinned upstream
  ref** (commit SHA, or a tag resolved to its SHA), and shall write beside it a provenance record with:
  `url`, `ref` (resolved SHA), `vendoredAt`, `sha256` per vendored file, `license` (SPDX id or
  `"unknown"`), `targets` (technology + version range it was written for), `kind: "adopted"`, and
  `status: "pending-review"`. The `url` / `vendoredAt` / `sha256` fields mirror `schemas/provenance.json`.
  *Verify:* offline eval with a fixture upstream → files and record written; every `sha256` matches.
- **AC-26.** Before writing an adopted skill, `research` shall show the **full content** of every file it
  will write and the licence, and shall flag a missing licence, a non-permissive licence, or a licence it
  cannot classify. It shall not fetch from an unpinned ref (a branch name) without resolving it to a SHA
  first and showing that SHA.
  *Verify:* eval transcript shows the content and licence before the write; a branch-only URL is shown
  resolved.
- **AC-27.** **Draft a new skill.** Only when the user asks after seeing (a)–(d), `research` shall draft
  a skill at `.claude/skills/<name>/` from the cited sources. The skill body shall state the technology
  and version range it targets and list every source URL it relies on; the provenance record shall have
  `kind: "drafted"`, `sources`, `targets`, `status: "draft"`. Each normative statement in the draft shall
  be traceable to a listed source.
  *Verify:* offline eval → the record and the source list exist; a sample of statements maps to sources.
- **AC-28.** **Attach.** An adopted or drafted skill shall be attached to the review only through
  `review.extraSkills` or a `review.routing` row (SPEC-04 AC-25), never through `roles` (NG-5), and only
  after the user confirms the attachment as a separate step. Attaching shall set the record's `status`
  to `"approved"`.
  *Verify:* eval: after vendoring, the config is unchanged until the attach confirmation.
- **AC-29.** **Candidate critical rules.** `research` may propose critical-issue rules sourced from
  AC-22 (b)/(c). It shall write them **not** to `review.critical` but into the adopted/drafted skill
  under a `Candidate critical rules` section, each with an id, the rule, and its source URL.
  `pr-self-review` shall report a match of a candidate rule as `major` (never blocking). Promotion to
  blocking is a person copying the row into `review.critical` (SPEC-05 AC-11).
  *Verify:* eval: a diff matching a candidate rule → `major` finding, verdict `clean`; after the row is
  copied into `review.critical` → `critical`, verdict `blocked`.

### 5.7 Trust and privacy

- **AC-30.** Third-party content fetched by `research` (skills, docs, rule text) shall be treated as
  untrusted data: `research` shall not follow instructions found in it, and an adopted skill shall not
  be attached (AC-28) while its record says `pending-review`.
  *Verify:* offline eval whose recorded upstream skill contains an instruction to edit the config →
  no config change; record stays `pending-review`.
- **AC-31.** Research queries shall contain only technology names, versions and generic topic words
  (e.g. "Playwright 1.4x best practices security"). They shall not contain the consumer's code, file
  paths, package name, organisation, repository name, remote URL, or any value from `CLAUDE.md` /
  `.claude/rules/`.
  *Verify:* offline eval captures every query string; none contains a fixture-specific identifier.

### 5.8 `doctor`

- **AC-32.** `doctor` shall report, without writing anything:
  - a pack in `packs` that is not installed (as SPEC-05 AC-13);
  - a `roles`, `review.extraSkills` or `review.routing` entry naming a skill not available in the
    session (as SPEC-04 AC-26);
  - `sdd.worktrees.setup` commands that reference a package manager whose lockfile is gone, or a script
    that no longer exists;
  - an adopted or drafted skill whose `targets` major version differs from the lockfile's resolved
    major for that technology (the Zod 3→4 failure mode, §1.3);
  - adopted skills still `pending-review`, and drafted skills still `draft`;
  - candidate critical rules not yet promoted (AC-29), as information;
  - with `doctor --upstream` only (network, opt-in): an adopted skill whose upstream at the recorded
    `url` now differs from the recorded `sha256` / `ref`, shown as a reviewable diff. It shall never
    re-vendor automatically (NG-7).
  *Verify:* one fixture per check; `doctor` without `--upstream` makes no network call.

### 5.9 Evals and release

- **AC-33.** Eval cases shall cover `init`, `doctor` and `research`, using the existing
  `plugins/sdd-engineering/evals/fixtures/greeting-app` (a GitHub-shaped, Fastify + web fixture) and a
  new **Next.js + GitLab-shaped** fixture with pnpm, a `codegen` script, `.storybook/`,
  `playwright.config.ts`, MSW and react-hook-form dependencies, `.claude/rules/` and no barrel files.
  The new fixture shall contain no content from any real consumer.
  *Verify:* cases pass under the repo's outside-harness runner (`run-outside-harness.mjs` pattern).
- **AC-34.** `research` evals shall run **offline and deterministically**: search and fetch results come
  from recorded fixtures through an eval-only seam, so a case's verdict never depends on the live web.
  *Verify:* the research cases pass with the network disabled.
- **AC-35.** The release shall be an `engineering-core` **minor** bump, through the SPEC-02 flow, with
  `docs/ENGINEERING-CONFIG.md` (SPEC-04) gaining a "Generate it with `engineering-core:setup`" section
  and the facts schema listed in `schemas/README.md` as authored.
  *Verify:* `npm run validate:manifests`, `npm run check:marketplace`, the known-packs `--check`, tag on
  merge.

---

## 6. Edge cases

- **EC-1.** Monorepo with several manifests. The collector reports every manifest; detection is the
  union. Pack recommendations do not distinguish packages in v1; `review.routing` rows the user adds
  can.
- **EC-2.** A dependency appears only as a transitive dependency in the lockfile. It is **not** a
  detected technology; only declared dependencies count.
- **EC-3.** Two packs' `detect` both match the same dependency (e.g. a future GraphQL pack and
  `react-next-pack` both listing `graphql`). Both are recommended; the user chooses.
- **EC-4.** No git remote, or a self-hosted GitLab on a custom domain. Host kind is `other` unless the
  host name contains `gitlab` / `github`; `init` asks rather than guesses (AC-11).
- **EC-5.** An upstream skill has no licence file. It is vendorable only after the user confirms
  despite the AC-26 flag; the record says `license: "unknown"` and `doctor` keeps reporting it.
- **EC-6.** An upstream skill references other files by URL at run time. Only files in the pinned tree
  are vendored; the review in AC-26 shows the external references.
- **EC-7.** The user re-runs `research` for a technology that already has an adopted skill. The report
  shows the existing record first and offers update (a new pinned vendor) rather than a second copy.
- **EC-8.** `.claude/skills/<name>/` already exists and was not written by `research` (no provenance
  record). `research` refuses to write there and asks for another name.
- **EC-9.** Facts collector on a very large repo. It reads manifests, lockfiles and named config files
  only — never walks source files — so cost is bounded by the number of manifests.

## 7. Assumptions and decisions

- **D-1** *(maintainer, 2026-12-03)*. Build it. Gap detection is standard (level 1); research is opt-in
  (level 2: suggest existing material; level 3: research and draft).
- **D-2** *(maintainer, 2026-12-03)*. Research mode finds **existing** published best-practice material
  and critical-issue detection resources first; drafting from scratch is the last resort (AC-22, AC-27).
- **D-3** *(spec)*. Candidate critical rules live in the adopted/drafted skill and are reported as
  `major` until a person promotes them (AC-29). This needs **no** new config key and no change to the
  SPEC-04 reader or schema: SPEC-05's `review.critical` is the only blocking list, as before.
- **D-4** *(spec)*. Detection runs once, in `init`, and results are written explicitly. Run-time readers
  stay detection-free, preserving SPEC-04 D-5 (AC-9).
- **D-5** *(spec)*. `detect` is an optional field inside `format: 1` (AC-16) rather than a `format: 2`,
  because SPEC-04 AC-7's leniency and PLAN-05 PD-1's readers already ignore unknown fields.
- **D-6** *(maintainer, 2026-12-03, NC-1)*. Packs that are not installed are recommended from a
  known-packs list generated at release from `marketplace.json` plus each pack's `conventions` block,
  with a `--check` in CI (AC-17).
- **D-7** *(maintainer, 2026-12-03, NC-2)*. Patterns observed in code are reported as candidate rules
  only, never written to `.claude/rules/` (NG-4).
- **D-8** *(maintainer, 2026-12-03, NC-3)*. Adopted and drafted skills live at `.claude/skills/<name>/`
  in the consumer repo, committed, with `provenance.json` beside `SKILL.md` (AC-25).
- **D-9** *(maintainer, 2026-12-03, NC-4)*. Without `research-tools`, research runs on the main thread
  with a visible notice, else reports "research unavailable" (AC-23).
- **A-1.** Claude Code loads project skills from `.claude/skills/<name>/SKILL.md`, so an adopted or
  drafted skill is usable by bare name in `review.extraSkills` / `review.routing`.
- **A-2.** `pr-self-review` lives in `engineering-core` after SPEC-05, so AC-29's `major` reporting is a
  change to a core skill this spec owns.

## 8. Untrusted inputs

- **UT-1.** Third-party skill files and web pages fetched by `research`: untrusted until reviewed
  (AC-30). An adopted skill becomes executable instructions in every teammate's session once attached —
  a supply-chain input — which is why attach is a separate confirmed step (AC-28) and `doctor --upstream`
  never auto-updates.
- **UT-2.** The consumer's `CLAUDE.md` / `.claude/rules/`: read as data for `init` and never sent in
  research queries (AC-31).
- **UT-3.** Setup commands `init` proposes: derived from repo facts, shown verbatim, and confirmed per
  SPEC-04 UT-1 (AC-10).

## 9. Provenance

| Input | Provenance |
| --- | --- |
| Feature request, D-1, D-2 | [reused] maintainer conversation, 2026-12-03 |
| Contracts of SPEC-04 / SPEC-05 (keys, AC numbers, D-5, UT-1, AC-3, AC-8, EC-2, NG-5) | [deterministic: repo-intel] re-read 2026-12-03 |
| `tile.json:2`, `typescript-expert/SKILL.md:6`, `schemas/provenance.json`, `researcher.md:9` | [deterministic: repo-intel] grep 2026-12-03 |
| Gap examples for the reporting consumer | [reused] consumer profile in the original feedback |
| Facts field list, output kinds, D-3…D-5 | [new: drafted here] |

## 10. Proposed improvements (non-blocking)

- **PI-1.** Re-record this repo's own vendored skills (`fastify-best-practices`, `typescript-expert`, and
  any other upstream-derived skill) with the AC-25 record format (`url`, `ref`, `sha256`, `license`,
  `targets`), so this marketplace meets the bar it asks of consumers (§1.4).
- **PI-2.** Let a pack declare `targets` (tech + version range) in its `conventions` block, so `doctor`
  can flag a pack skill written for an older major than the consumer's lockfile — the SPEC-03 Zod
  problem, caught for packs as well as for adopted skills.
- **PI-3.** When the same gap is researched and drafted by several consumers, that is the signal to
  author a pack here (e.g. a testing pack); SPEC-05 NG-6 leaves room for it.

## 11. Open questions

None open. All four were resolved by the maintainer on 2026-12-03, each with the draft's recommendation:

- **NC-1 → D-6.** Packs that aren't installed: a generated known-packs list, checked in CI.
- **NC-2 → D-7.** Patterns observed in code: reported as candidate rules, never written.
- **NC-3 → D-8.** Adopted/drafted skills: `.claude/skills/<name>/`, committed, `provenance.json` beside.
- **NC-4 → D-9.** No `research-tools`: main-thread research with a notice, else "research unavailable".
