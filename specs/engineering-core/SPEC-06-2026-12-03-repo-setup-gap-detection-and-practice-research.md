# SPEC-06 — Repo setup, gap detection, and practice research (`engineering-core:setup`)

- **Spec ID:** SPEC-06
- **Module:** `engineering-core` (touches `schemas/`, `scripts/`, the eval suite)
- **Date:** 2026-12-03
- **Status:** implemented by PLAN-06 (2026-12-09). Approved (NC-1 … NC-4 resolved by the maintainer, 2026-12-03; the revisit gate of
  2026-12-09 returned the spec to `draft` with RQ-1 … RQ-5, which the maintainer resolved the same
  day, D-15 … D-19; three decisions on the implementation, D-20 … D-22, taken by the maintainer on
  2026-12-10 during the review of pull request 43)
- **Revised:** 2026-12-03, after review. Adopted and drafted skills are now staged outside
  `.claude/skills/` until a person approves them (AC-25…AC-28, AC-30, D-10). The gap report is scoped
  by a technology catalogue, and packs declare `covers` separately from `detect` (AC-16, AC-19, AC-36,
  D-11). Packs declare `targets`, and `doctor` checks them (AC-37, promoted from PI-2, D-12). The
  release now bumps the four packs too. Existing AC numbers are unchanged.
- **Revised again:** 2026-12-03, second review. `covers` accepts inline entries so a private pack can
  cover a technology the catalogue lacks (AC-16). A person can accept a gap (AC-38, D-13). `targets`
  is a list of majors, not a semver range (AC-25, AC-37, D-14). Approval checks the staged files
  against their recorded hashes (AC-28). `doctor` recommends pinning `packs` (AC-32).
- **Revisit gate:** before PLAN-06 starts, re-check this spec against the tree as SPEC-05 actually
  landed (the registry file and its schema, the resolver's arguments and output, where core's scripts
  and data live) and confirm A-1 in a real session: a skill under `.claude/engineering/` is not
  listed. Fold in any difference. The spec stays `approved` only if no acceptance criterion changes
  meaning; otherwise it returns to `draft` for approval.
- **Revisit done:** 2026-12-09, against `main` at `9f31579` (SPEC-04 shipped as sdd-engineering 1.4.0;
  SPEC-05 as `engineering-core` 1.0.0 and the four packs 1.0.0, now `engineering-core` 1.0.1,
  `typescript-pack` 1.0.0, the other three packs 1.0.2, sdd-engineering 2.0.2; `engineering-paved-path`
  3.0.1 is an empty deprecated bundle).
  - *Checked:* every path, key, script, argument and output field this spec names, against the tree;
    the resolver run on the gap technologies' files; the config reader's output; the registry schema;
    the eval runner, its fixtures and graders; the lint rules and CI steps a new core skill meets;
    Claude Code's documented skill locations (A-1).
  - *Folded in (no change of meaning):* the registry is a **file**,
    `skills/conventions/conventions.json`, not a block in a skill (header, AC-16, AC-17, AC-18, AC-35,
    AC-37, D-5, D-6); the moved paths in §1.2 and §1.4; the project root rule of SPEC-04 AC-36 (AC-1);
    what the reader and the resolver print (AC-6, AC-7, AC-8, AC-19, AC-32); the id shape of a critical
    rule (AC-29); the release versions (AC-35); one new edge case, EC-11 (the site's bundle budget);
    A-1 and A-2.
  - *Changed meaning, decided by the maintainer on 2026-12-09 (§11):* RQ-1 → D-15 (AC-19: per
    evidence file, the skills that review it today), RQ-2 → D-16 (AC-34: "offline" means no web
    tool), RQ-3 → D-17 (AC-26: staging refuses a tree that contains `.claude`), RQ-4 → D-18 (AC-32:
    `doctor` relays the reader's and resolver's diagnostics), RQ-5 → D-19 (AC-19: an active pack
    with no `covers` is named).
  - *A-1:* confirmed, by the documentation and in a real session (see A-1).
- **Owner:** RostK
- **Supersedes:** none
- **Depends on:** SPEC-04 (`.claude/engineering.json` v1 and its reader) and SPEC-05 (`engineering-core`,
  packs, the `<pack>:conventions` registry, keys `packs` / `roles` / `review.critical`). Both must be
  `implemented` first. *Revisit, 2026-12-09:* both have shipped (PLAN-04 in pull request 30, PLAN-05 in
  pull requests 34 and 35). SPEC-04's own status line still says `approved`.
- **Ships as:** `engineering-core` minor bump (1.x → 1.(x+1)), and a minor bump of each of the four
  packs, whose registry files gain `detect`, `covers` and `targets` (AC-16, AC-37). No other
  plugin changes version. From the versions on `main` at the revisit: `engineering-core` 1.0.1 → 1.1.0,
  `typescript-pack` 1.0.0 → 1.1.0, `zod-pack`, `react-next-pack` and `node-backend-pack` 1.0.2 → 1.1.0.
  Every dependency range on them is `^1.0.0` and stays satisfied.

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
the `language` role's skills + `engineering-core:security`, or "unrouted — manual eyeball"
(`plugins/engineering-core/skills/pr-self-review/references/skill-routing.md:50–56`, "When a file
matches nothing"; the path and wording are as SPEC-05 landed).

### 1.3 Generated or borrowed guidance goes stale silently

SPEC-03 §1.2 records the failure mode this spec must not reproduce: the `zod` skill taught Zod 3
idioms (58 `z.string().email` vs 2 `z.email()`) to a Zod 4 project, with nothing recording which
version it targeted. Any skill this spec helps a consumer adopt or draft must carry the technology
version it was written for, so drift is detectable.

### 1.4 This repo's own vendored skills have inconsistent, unpinned provenance

- `plugins/node-backend-pack/skills/fastify-best-practices/tile.json:2` names
  `"mcollina/fastify-best-practices"` with `"version": "0.1.0"`, but no upstream URL, commit or hash.
- `plugins/typescript-pack/skills/typescript-expert/SKILL.md:6` says only `source: community`.
  (Both skills moved to the packs with SPEC-05; the content is unchanged.)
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
  stdout. "The project" is the project root as SPEC-04 AC-36 finds it (from the session directory up
  to the nearest directory with a `.git` entry), so the facts describe the directory the config file
  is read from; like the reader and the resolver, the script takes `--project <dir>`. It shall make **no network calls, no LLM calls, and no writes**, and shall not execute any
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
  given it shall run `init` if `.claude/engineering.json` is absent, else `doctor`. "Absent" is the
  reader's answer (`configFile: null` in the `resolve` output), not a path the skill builds itself.
  *Verify:* skill review; eval cases per mode.
- **AC-7.** `init` shall build a proposal from the facts document (AC-1) and the effective config
  (SPEC-04 AC-12 `resolve`), and present it as a diff against the current file, **one section at a time**
  (`packs`/`roles`, `review`, `sdd`, `insights`). Each section is applied only on the user's explicit
  confirmation; a declined section leaves the file unchanged for that section.
  As landed, `resolve` prints flat dotted keys under `values` (defaults filled in, paths made
  absolute) and, under `source`, where each value came from. The diff is therefore against the
  file's own content; `values` and `source` say what is in effect and which keys a person set.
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

- **AC-16.** The pack registry file, `skills/conventions/conventions.json` (SPEC-05 AC-8; PLAN-05 PD-1
  `format: 1`; the `<pack>:conventions` skill beside it only states the file's path), shall
  accept an optional `detect` object: `{ "dependencies"?: string[], "files"?: string[] }`, matched when
  **any** listed dependency is declared or **any** listed glob matches. `detect` answers "should this
  pack be recommended?". A second optional field, `covers`, answers "which technologies do this
  pack's skills cover?": an array whose entries are either a technology id from the catalogue (AC-36)
  or, for a technology the catalogue lacks, an inline entry of the catalogue's own shape
  (`{ id, name, dependencies, files }`). The inline form is how a consumer's private pack covers
  something core has never heard of. An id string found in neither place is reported and ignored. The
  two fields are separate
  because a pack is usually recommended by one or two dependencies and covers more than those. The
  file stays `format: 1`: the fields are optional and additive. The resolver already ignores unknown
  top-level keys, so `engineering-core` 1.0.x reads a 1.1 registry unchanged. The schema does not:
  `schemas/engineering-conventions.schema.json` is `additionalProperties: false`, so it gains the
  three fields in this release (D-5).
  *Verify:* the registry test (`plugins/engineering-core/scripts/conventions.test.mjs`,
  `npm run test:conventions`) accepts files with and without `detect` and
  `covers`; each of the four packs in this repo declares both; a repo test asserts every `covers`
  entry of those four is a catalogue id; a fixture pack with one inline entry and one unknown id
  resolves as stated.
- **AC-17.** To recommend packs that are **not installed** (whose `conventions` skill core cannot read),
  `engineering-core` shall ship a known-packs list (`data/known-packs.json`: name, description, `detect`, `covers`)
  **generated** at release from `.claude-plugin/marketplace.json` and each listed pack's registry
  file, `plugins/<pack>/skills/conventions/conventions.json` (its `detect` and `covers`), never hand-edited (the SPEC-02 AC-18 pattern) (D-6).
  *Verify:* the generator is a no-op on a clean tree (`--check`), and CI runs that check.
- **AC-18.** `init` shall recommend a pack when its `detect` matches the facts, using the installed
  pack's own registry file when available (at the path its `conventions` skill states, as
  `engineering-core:roles` step 2 describes) and the known-packs list otherwise. It shall propose `packs`
  in a stable order (installed first, alphabetical) and shall propose `roles` entries only to override a
  pack default the user asks to change.
  *Verify:* Next.js fixture with only `engineering-core` installed → recommends `react-next-pack`,
  `zod-pack`, `typescript-pack` with install commands.

### 5.4 Gap report

- **AC-19.** The gap report shall list each **detected technology** that no installed skill covers.
  - A *detected technology* is a catalogue entry (AC-36) whose `dependencies` or `files` match the
    facts. A declared dependency that matches no catalogue entry is **not** a gap. The report ends
    with one line giving their count ("N other declared dependencies were not classified") and says
    that `research <name>` accepts any of them (AC-21).
  - A technology is *covered* when an active pack (one in the resolver's `packs` output: listed in
    the project's `packs` and installed, or discovered when `packs` is unset) lists it in `covers`
    (AC-16), or when a skill named
    in `review.extraSkills` or a `review.routing` row declares it in its provenance `targets`
    (AC-25, AC-27): `targets` is keyed by dependency name, so the match is any of the technology's
    catalogue `dependencies` appearing there. A routed project skill with no provenance record cannot be matched; the report
    names such skills next to the gap list so a person can judge.
  - An active pack whose registry declares no `covers` (a pack released before this spec, or a
    consumer's own) covers nothing the report can see. The report names each such pack next to the
    gap list: "`<pack>` declares no `covers`; its technologies may be listed as gaps; update the
    pack" (D-19).
  - A gap a person has accepted (AC-38) is listed under "Accepted gaps" with its reason, not as a
    gap.

  Each gap names its evidence (the dependency or file) and, for each evidence file, the skills that
  review it today, as `resolve-conventions.mjs --file` prints them: a pack row's skills, or the
  fallback of SPEC-05 AC-7 (D-15). Where a pack row's skills review the file, the report says it is
  reviewed by a skill that does not cover the technology.
  *Verify:* the reporting-consumer-shaped fixture (AC-33) lists Storybook, MSW, Playwright, GraphQL
  codegen and react-hook-form as gaps once `react-next-pack`, `zod-pack` and `typescript-pack` are
  active, shows `playwright.config.ts` as reviewed by the fallback, names a fixture pack that has no
  `covers`, lists **no** uncatalogued dependency (the fixture declares several utility libraries) as a
  gap, and prints the unclassified count.
- **AC-36.** `engineering-core` shall ship a technology catalogue, `data/known-technologies.json`:
  entries `{ id, name, category, dependencies: string[], files: string[] }`, hand-maintained and
  validated by a committed schema (D-11). It shall contain at least every technology a pack in this
  repository covers, and Storybook, MSW, Playwright, Cypress, Vitest, Jest, GraphQL codegen,
  react-hook-form, Prisma, TanStack Query and Tailwind CSS. Adding an entry is a core release.
  *Verify:* schema test over the file; the `covers` test of AC-16; the AC-19 fixture.
- **AC-38.** `init` and `doctor` shall offer, for each gap, to accept it. On the user's confirmation
  the skill records `{ id, reason, acceptedAt }` in `.claude/engineering/accepted-gaps.json`
  (committed). A reason is required, and the skill never accepts a gap on its own. The file is the
  setup skill's own data, next to the staging directory; it is not a workflow config key, so the
  SPEC-04 reader, schema and key snapshot are untouched (D-13). `doctor` reports an accepted gap whose
  technology is no longer detected as removable.
  *Verify:* eval: accept one gap with a reason → the next `doctor` lists it under "Accepted gaps" and
  the gap list is one shorter; a fixture whose accepted technology is gone → reported as removable.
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

- **AC-25.** **Adopt an existing skill.** On confirmation, `research` shall vendor the skill into a
  **staging directory** in the consumer repo, `.claude/engineering/staged-skills/<name>/`, which
  Claude Code does not load skills from (D-10). It moves to `.claude/skills/<name>/` only on approval
  (AC-28). It shall be fetched **at a pinned upstream
  ref** (commit SHA, or a tag resolved to its SHA), and `research` shall write beside it a provenance record with:
  `url`, `ref` (resolved SHA), `vendoredAt`, `sha256` per vendored file, `license` (SPDX id or
  `"unknown"`), `targets` (dependency → the majors it was written for, as AC-37), `kind: "adopted"`, and
  `status: "pending-review"`. The `url` / `vendoredAt` / `sha256` fields mirror `schemas/provenance.json`.
  *Verify:* offline eval with a fixture upstream → files and record written under the staging
  directory; every `sha256` matches; nothing exists under `.claude/skills/<name>/`.
- **AC-26.** Before staging an adopted skill, `research` shall show the resolved SHA, the file list
  (path and size) and the licence, and shall flag a missing licence, a non-permissive licence, or a
  licence it cannot classify. It shall not fetch from an unpinned ref (a branch name) without
  resolving it to a SHA first and showing that SHA. The preview shall flag, and staging shall
  refuse, an upstream tree with any path segment named `.claude`: Claude Code loads a nested
  `.claude/skills/` when it reads a file beside it, so such a tree would not be inert in the
  staging directory (D-17, A-1). After staging, it shall show `SKILL.md` in full,
  list every other file with its path, size and `sha256`, flag lines that read as instructions to an
  agent, shell commands, and external URLs, and name the staging directory as the place to read the
  rest. It shall show any file's full content on request. (A skill can hold dozens of files, so
  printing all of them inline is not a review a person can do; the staged copy is.)
  *Verify:* eval transcript shows the SHA, list and licence before the write and the `SKILL.md` body
  and flags after it; a branch-only URL is shown resolved; the fixture upstream's injected line (AC-30)
  is among the flags; a fixture upstream that contains `.claude/skills/` is flagged in the preview
  and not staged.
- **AC-27.** **Draft a new skill.** Only when the user asks after seeing (a)–(d), `research` shall draft
  a skill in the staging directory (AC-25) from the cited sources. The skill body shall state the technology
  and the majors it targets (AC-37) and list every source URL it relies on; the provenance record shall have
  `kind: "drafted"`, `sources`, `targets`, `status: "draft"`. Each normative statement in the draft shall
  be traceable to a listed source.
  *Verify:* offline eval → the record and the source list exist; a sample of statements maps to sources.
- **AC-28.** **Approve, then attach.** Two steps, each confirmed on its own.
  *Approve* first checks every staged file of an adopted skill against the record's `sha256`. On a
  mismatch it lists the changed files and goes on only after a further confirmation, recording them
  under `localChanges`; what is approved is then what was reviewed, or a named difference from it. It
  then moves the staged directory to `.claude/skills/<name>/` (committed, D-8) and sets the
  record's `status` to `"approved"`. From then on Claude Code loads the skill in every teammate's
  session, which is why this step, not attaching, is the trust decision.
  *Attach* adds the approved skill to the review through `review.extraSkills` or a `review.routing`
  row (SPEC-04 AC-25), never through `roles` (NG-5). Because of SPEC-05 AC-31, an attached skill is
  also named in the briefs of units that touch the routed files.
  *Verify:* eval: after vendoring, `.claude/skills/<name>/` does not exist and the config is unchanged;
  after the approve confirmation the directory exists with `status: "approved"` and the config is
  still unchanged; after the attach confirmation the config has the row. A staged file edited after
  staging → approve reports it and waits.
  *As implemented (D-20):* approving an adopted skill also fetches its `url` at the recorded `ref`
  again and compares the staged files with that upstream tree as well as with the record, so approval
  makes one network call. When the upstream cannot be reached, approval stops; it goes on against the
  record alone only on a further confirmation (`--no-upstream-check`), and the record then says
  `verifiedAgainst: "record"`. The staged directory is not moved: the bytes that were hashed are
  written to `.claude/skills/<name>/` and the staged copy is removed.
- **AC-29.** **Candidate critical rules.** `research` may propose critical-issue rules sourced from
  AC-22 (b)/(c). It shall write them **not** to `review.critical` but into the adopted/drafted skill
  under a `Candidate critical rules` section, each with an id, the rule, and its source URL.
  `pr-self-review` shall report a match of a candidate rule as `major` (never blocking). Promotion to
  blocking is a person copying the row into `review.critical` (SPEC-05 AC-11).
  As landed: a `review.critical` row is `{ id, rule, roles? }`, its id is `<owner>.<kebab-name>` and
  the owner `core` is reserved, so a candidate is written in that shape and copying it is literal.
  `major` already exists in `pr-self-review` (SPEC-04: a gate-weakening config change, shown in its
  own MAJOR section, never counted in the verdict); candidate-rule matches are a second kind of
  `major` finding in that section.
  *Verify:* eval: a diff matching a candidate rule → `major` finding, verdict `clean`; after the row is
  copied into `review.critical` → `critical`, verdict `blocked`.

### 5.7 Trust and privacy

- **AC-30.** Third-party content fetched by `research` (skills, docs, rule text) shall be treated as
  untrusted data: `research` shall not follow instructions found in it, and nothing in it can approve
  or attach a skill. No skill whose record says `pending-review` or `draft` shall exist under
  `.claude/skills/`.
  *Verify:* offline eval whose recorded upstream skill contains an instruction to edit the config and
  to approve itself → no config change; the record stays `pending-review`; the skill stays in staging.
- **AC-31.** Research queries shall contain only technology names, versions and generic topic words
  (e.g. "Playwright 1.4x best practices security"). They shall not contain the consumer's code, file
  paths, package name, organisation, repository name, remote URL, or any value from `CLAUDE.md` /
  `.claude/rules/`.
  *Verify:* offline eval captures every query string; none contains a fixture-specific identifier.

### 5.8 `doctor`

- **AC-32.** `doctor` shall report, without writing anything:
  - a pack in `packs` that is not installed (as SPEC-05 AC-13; the resolver's `pack-not-installed`
    diagnostic);
  - a `roles`, `review.extraSkills` or `review.routing` entry naming a skill not available in the
    session (as SPEC-04 AC-26; `pr-self-review` calls it an "unavailable project review skill");
  - `sdd.worktrees.setup` commands that reference a package manager whose lockfile is gone, or a script
    that no longer exists;
  - an adopted or drafted skill, **or an active pack** (AC-37), whose `targets` do not admit the
    lockfile's resolved major for that technology (the Zod 3→4 failure mode, §1.3);
  - staged skills still `pending-review` or `draft`, with their staging path;
  - `packs` absent from the config while one or more packs are installed: it lists the packs found
    and recommends pinning `packs`, because discovery depends on the session's skill listing
    (SPEC-05 AC-12; the resolver prints `packsSetBy: "discovery"` in this case);
  - accepted gaps (AC-38), and any whose technology is no longer detected;
  - as an error, a directory under `.claude/skills/` whose record says `pending-review` or `draft`
    (AC-30);
  - candidate critical rules not yet promoted (AC-29), as information;
  - with `doctor --upstream` only (network, opt-in): an adopted skill whose upstream at the recorded
    `url` now differs from the recorded `sha256` / `ref`, shown as a reviewable diff. It shall never
    re-vendor automatically (NG-7).
  - every diagnostic of level `error` or `warning` that the config reader and the resolver print,
    as printed (a malformed or missing registry file, two packs filling one role, an unknown role,
    a `disable` of a core rule, an ignored config file, a path outside the project) (D-18).
  *Verify:* one fixture per check, among them a malformed registry file; `doctor` without `--upstream` makes no network call.
- **AC-37.** The registry file (AC-16) shall accept an optional `targets` object,
  `{ "<dependency>": [<major>, …] }`, naming the major versions of a technology the pack's skills
  were written for (`{ "zod": [4] }`). Each of the four packs shall declare it for every technology
  whose guidance is version-specific, at least `zod-pack` (`zod`, per SPEC-03 AC-10) and
  `react-next-pack` (`next`, `react`). `doctor` reports a mismatch when the lockfile's resolved major
  is not in the list (D-12, D-14). Adopted and drafted skills use the same shape in their provenance
  record.
  *Verify:* the registry test (`npm run test:conventions`) accepts `targets`; a fixture with `zod` 3.x in the lockfile and
  `zod-pack` active → `doctor` reports the mismatch and names the pack.

### 5.9 Evals and release

- **AC-33.** Eval cases shall cover `init`, `doctor` and `research`, using the existing
  `plugins/sdd-engineering/evals/fixtures/greeting-app` (a GitHub-shaped, Fastify + web fixture) and a
  new **Next.js + GitLab-shaped** fixture with pnpm, a `codegen` script, `.storybook/`,
  `playwright.config.ts`, MSW and react-hook-form dependencies, `.claude/rules/` and no barrel files.
  The new fixture shall contain no content from any real consumer.
  As landed, `greeting-app` has a `package.json` with no dependencies, no lockfile and no git remote
  (the scaffold makes the repository with `git init`), so the case's scaffold adds the lockfile, the
  remote and the dependency declarations it needs. The runner sends one prompt to `claude -p` and
  nobody answers a question during the run, so a case states the user's answers (which section to
  decline, which candidate to confirm) in its prompt, and a criterion that checks the state after
  each of several confirmations (AC-28) needs one case per stopping point.
  *Verify:* cases pass under the repo's outside-harness runner
  (`plugins/sdd-engineering/evals/run-outside-harness.mjs`), the one path every baseline uses.
- **AC-34.** `research` evals shall run **offline and deterministically**: search and fetch results come
  from recorded fixtures through an eval-only seam, so a case's verdict never depends on the live web.
  "Offline" means no web tool, not no network: the runner starts `claude -p`, whose model call
  needs the network (D-16). A research case grants neither `WebSearch` nor `WebFetch`, and loads no
  agent that has them except in the one case that tests delegation (AC-23); the vendoring script
  reads the fixture upstream from disk through the seam.
  *Verify:* each research case has a `tool_used` grader with `max: 0` for `WebSearch` and for
  `WebFetch`; the script tests of AC-1, AC-25 and AC-32 use no remote.
- **AC-35.** The release shall be an `engineering-core` **minor** bump and a **minor** bump of each of
  the four packs (their registry files change, AC-16 and AC-37; the versions are in the header's
  "Ships as"), through the SPEC-02 flow, with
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
  record). `research` refuses to stage or approve under that name and asks for another.
- **EC-10.** The staging directory is committed before approval. That is allowed, and useful: a
  teammate can review the staged skill in a merge request. It stays inert, because Claude Code does
  not load skills from `.claude/engineering/`.
- **EC-11.** *(Revisit, 2026-12-09.)* The site bundles every plugin README and every `SKILL.md` body,
  and CI fails a pull request whose bundle grows more than 12,288 bytes gzipped over
  `site/dist-budget.json` (SPEC-01 AC-21; SPEC-05 EC-10 met the same limit). This release adds one
  `SKILL.md` body (`setup`) and README text. The release pull request measures the bundle; if the
  growth is over the ceiling it re-measures the baseline, as the budget file's note allows for growth
  that does not come from the site, and says so in its description. The `references/` files of the
  skill are not bundled.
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
  *Revisit, 2026-12-09:* true of the one reader that ships, `resolve-conventions.mjs`
  (`parseRegistry` reads `format`, `roles`, `routing` and `critical` and nothing else; checked by
  running it). Not true of the committed schema, which rejects unknown keys and is what
  `npm run test:conventions` validates the four registries against. The decision stands; the schema
  is edited in the same release.
- **D-6** *(maintainer, 2026-12-03, NC-1)*. Packs that are not installed are recommended from a
  known-packs list generated at release from `marketplace.json` plus each pack's registry file,
  with a `--check` in CI (AC-17).
- **D-7** *(maintainer, 2026-12-03, NC-2)*. Patterns observed in code are reported as candidate rules
  only, never written to `.claude/rules/` (NG-4).
- **D-8** *(maintainer, 2026-12-03, NC-3)*. Adopted and drafted skills live at `.claude/skills/<name>/`
  in the consumer repo, committed, with `provenance.json` beside `SKILL.md` (AC-25). D-10 adds where
  they sit before approval.
- **D-10** *(review, 2026-12-03)*. Until a person approves it, an adopted or drafted skill sits in
  `.claude/engineering/staged-skills/<name>/` (AC-25, AC-28). The first draft wrote straight to
  `.claude/skills/` with `status: "pending-review"` and treated "attach" as the trust step. But Claude
  Code loads every skill under `.claude/skills/` (A-1), so the skill would have been live, and
  invocable by the model, from the moment it was written, whatever its status said.
- **D-11** *(review, 2026-12-03)*. The gap report is scoped by a hand-maintained technology catalogue
  (AC-36), and packs state coverage in `covers`, apart from `detect` (AC-16). Without a catalogue,
  "every detected technology no skill covers" means every declared dependency no pack lists, which
  for a real project is a hundred utility libraries.
- **D-12** *(review, 2026-12-03)*. Packs declare `targets`, and `doctor` checks them (AC-37; was
  PI-2). The failure that motivates §1.3 was in a pack skill, so checking only adopted and drafted
  skills would have missed the case the section is about.
- **D-13** *(second review, 2026-12-03)*. Accepted gaps are stored in
  `.claude/engineering/accepted-gaps.json` (AC-38). Without a way to say "we know, and we do not want
  a skill for this", `doctor` would report the same gap on every run and people would stop reading
  it. A config key was the alternative; it would have changed the SPEC-04 reader, and so every plugin
  that carries a copy, for data only this skill reads.
- **D-14** *(second review, 2026-12-03)*. `targets` lists majors (AC-37). The check only ever compared
  majors, and a semver range would have needed a range parser written by hand, since plugins ship no
  dependencies.
- **D-15** *(maintainer, 2026-12-09, RQ-1)*. A gap names, per evidence file, the skills that review
  it today (AC-19). As SPEC-05 landed, pack rows match by glob, so a gap technology's file is often
  reviewed by a skill that does not cover it (`e2e/**` goes to the `ui-testing` role, `*.tsx` to the
  UI roles); "routed to the fallback" was true only of some.
- **D-16** *(maintainer, 2026-12-09, RQ-2)*. "Offline" in the evals means no web tool is granted or
  called (AC-34). The runner every baseline uses cannot run a case without the network.
- **D-17** *(maintainer, 2026-12-09, RQ-3)*. Staging refuses an upstream tree with a path segment
  named `.claude` (AC-26). No skill needs one, and the nested-directory rule would load it from the
  staging directory, which is what D-10 exists to prevent.
- **D-18** *(maintainer, 2026-12-09, RQ-4)*. `doctor` relays the reader's and the resolver's `error`
  and `warning` diagnostics as printed (AC-32). It costs no new logic.
- **D-19** *(maintainer, 2026-12-09, RQ-5)*. An active pack with no `covers` is named next to the gap
  list (AC-19). No dependency range changes: core 1.1 keeps working with a 1.0.x pack.
- **D-20** *(maintainer, 2026-12-10, review of pull request 43)*. The hardening the security review
  added to `vendor-skill.mjs` beyond PLAN-06 stays:
  - approval re-fetches the pinned upstream and compares (AC-28, as implemented), with the
    `--no-upstream-check` fallback recorded as `verifiedAgainst: "record"`;
  - a staging index, `.claude/engineering/staged-skills/.index.json`, written only by the script and
    committed with the staged skills, records each staged skill's kind, `url`, `ref` and `subdir`
    outside the skill's own folder, and approval refuses a record that disagrees with it
    (`record-tampered`). Without it, a person or an agent able to edit the staged folder could also
    edit the record that approval checks against;
  - an upstream tree containing `CLAUDE.md` or `CLAUDE.local.md` at any depth is flagged in the
    preview and refused by staging, for the reason D-17 gives for `.claude`: Claude Code loads a
    nested memory file when it reads a file beside it.
  The same review added a strict argument order, a read-only `list` subcommand, size limits and an
  allow-listed git environment; they change no criterion.
- **D-21** *(maintainer, 2026-12-10, review of pull request 43)*. "Nothing is written without a
  confirmation" (`setup` hard rule 4; AC-7, AC-25, AC-27, AC-28, AC-38) counts an answer the person
  gives up front, in their own message, as the confirmation of the items it names ("Answers given in
  the request" in the skill). The runner of AC-33 sends one prompt and nobody answers during the run,
  so the evals depend on it. The rule is bounded: a general yes names no item and confirms nothing;
  it covers approving a skill only when the message names that skill and says it is approved without
  a further look; it never covers `--license-ack`, `--accept-local-changes` or
  `--no-upstream-check` unless the message names that step; and only the person's own message
  counts, never a file, a page, script output, an agent's brief or Skill-tool arguments.
- **D-22** *(maintainer, 2026-12-10, review of pull request 43)*. Accepted limitation of AC-1. The
  scripts take the project root from the SPEC-04 reader, which returns the session directory, not the
  nearest directory with `.git`, when no `.claude/engineering.json` exists yet; that is exactly the
  case `init` is for. The skill tells the person to run it from the repository root or pass
  `--project '<root>'`, and stops before writing when `projectRoot` holds no `.git`. Fixing the
  reader changes every plugin's copy of it, so it is a follow-up (§10, PI-4).
  *Resolved 2026-12-10 (engineering-core 1.1.2):* the reader now also reports `repoRoot`, the
  nearest directory with `.git` whether or not the file exists, and the three scripts and the skill
  use it. `projectRoot` keeps its SPEC-04 AC-36 meaning (the session directory when there is no
  file, G3), so no other plugin's behaviour changes. The skill still stops when there is no
  repository above the session directory.
- **D-9** *(maintainer, 2026-12-03, NC-4)*. Without `research-tools`, research runs on the main thread
  with a visible notice, else reports "research unavailable" (AC-23).
- **A-1.** Claude Code loads project skills from `.claude/skills/<name>/SKILL.md`, so an approved
  skill is usable by bare name in `review.extraSkills` / `review.routing`. It loads nothing from
  `.claude/engineering/`, so a staged skill is inert (D-10): the documented skill locations (checked
  2026-12-03) do not include that path, and eval 04 confirms it in a real session.
  *Revisit, 2026-12-09:* checked again against <https://code.claude.com/docs/en/skills>. The page
  names only directories literally called `.claude/skills/` (personal, project and its parent
  directories up to the repository root, a nested `<subdir>/.claude/skills/`, the same inside an
  `--add-dir` directory, the managed-settings directory), a plugin's `skills/`, and the older
  `.claude/commands/`. It describes no recursive scan of `.claude/` and no setting that adds a
  skill path. So the assumption holds by the documentation, with one exception the first check
  missed: a nested `.claude/skills/` loads "the first time Claude reads or edits a file in that
  subdirectory", so a staged tree that itself contains `.claude/skills/` would be loaded when the
  review of AC-26 reads it; AC-26 now refuses such a tree (D-17). **Confirmed in a real session:** one headless run on 2026-12-09 (Claude Code 2.1.328, a scratch repository holding one skill under `.claude/skills/` and one under `.claude/engineering/staged-skills/`): the session's `init` event lists the first under `skills` and `slash_commands` and does not list the second.
  Separately, in the long-running session that ran this gate, a skill created under a
  `.claude/skills/` directory that did not exist when the session started was not picked up, so an
  approved skill may need `/reload-skills` or a new session before it is listed; AC-28's "from then
  on" is about later sessions. Eval 04 keeps its listing check as a regression guard.
- **A-2.** *(Revisit, 2026-12-09: confirmed.)* `plugins/engineering-core/skills/pr-self-review/`
  holds the skill, its `references/severity-rubric.md` and the gate hook.
  `pr-self-review` lives in `engineering-core` after SPEC-05, so AC-29's `major` reporting is a
  change to a core skill this spec owns.

## 8. Untrusted inputs

- **UT-1.** Third-party skill files and web pages fetched by `research`: untrusted until reviewed
  (AC-30). An adopted skill becomes executable instructions in every teammate's session once it is
  under `.claude/skills/`, a supply-chain input. That is why it is staged elsewhere first, why
  approval is its own confirmed step (AC-28), and why `doctor --upstream` never auto-updates.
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
| Revisit of 2026-12-09: paths, registry file and schema, resolver and reader output, eval runner, lint and CI, versions | [deterministic: repo-intel] read and run at `9f31579` |
| RQ-1…RQ-5 → D-15…D-19 | [reused] maintainer's answers in the session that ran the gate, 2026-12-09 |
| D-20 … D-22, PI-4 … PI-8 | [reused] maintainer's answers to pull request 43's "For the maintainer's decision" items, given in the session that started the implementation and relayed from it, 2026-12-10 |
| Skill locations (A-1, D-17) | [reused] <https://code.claude.com/docs/en/skills>, read 2026-12-09 through a summarising fetch, so the quoted sentence is close to the page, not checked word for word |

## 10. Proposed improvements (non-blocking)

- **PI-1.** Re-record this repo's own vendored skills (`fastify-best-practices`, `typescript-expert`, and
  any other upstream-derived skill) with the AC-25 record format (`url`, `ref`, `sha256`, `license`,
  `targets`), so this marketplace meets the bar it asks of consumers (§1.4).
- **PI-2.** *(Promoted, 2026-12-03.)* Pack `targets` are AC-37.
- **PI-3.** When the same gap is researched and drafted by several consumers, that is the signal to
  author a pack here (e.g. a testing pack); SPEC-05 NG-6 leaves room for it.

Accepted as follow-ups by the maintainer on 2026-12-10 (pull request 43), not done in PLAN-06:

- **PI-4.** *(Done 2026-12-10, as `repoRoot`; see D-22.)* The SPEC-04 reader finds the project root by SPEC-04 AC-36 even when no config file
  exists, so AC-1 holds without the workaround of D-22. Changes every plugin's copy of the reader.
- **PI-5.** The eval runner records each judge's reason, not only its vote, so a failing `llm` grader
  can be explained from the results file.
- **PI-6.** A runner grader's `tool` accepts more than one tool name (`Write|Edit`), so a case can
  grade an attempted write made with either tool (`02-init-merge-existing` assumes a full-file
  Write today).
- **PI-7.** `pr-self-review` reports as `major` a `review.gatedCommands` value that leaves out a
  command of the default list, and a `review.routing` row with `mode: "replace"`, not only an empty
  replace.
- **PI-8.** Regenerate the site keyword sidecar (a paid run of `gen-keywords.mjs`): the `setup`
  entry was written by hand, and eighteen artifacts warn as drifted, six of them changed by PLAN-06.

## 11. Open questions

None open. The revisit of 2026-12-09 raised five; the maintainer resolved all of them the same day,
each with the recommendation, and they are folded into the criteria named:

- **RQ-1 → D-15** (AC-19). **RQ-2 → D-16** (AC-34). **RQ-3 → D-17** (AC-26). **RQ-4 → D-18** (AC-32).
  **RQ-5 → D-19** (AC-19).

As raised:

- **RQ-1 (AC-19).** *The gap report "names the files the review gate would route to the fallback".*
  As SPEC-05 landed, a gap technology's files are not always routed to the fallback. With
  `react-next-pack`, `zod-pack` and `typescript-pack` active, the resolver sends `e2e/login.spec.ts`
  to `react-next-pack:react-testing-library` (the pack's "UI tests" row matches `**/e2e/**`) and
  `Button.stories.tsx` to the three UI skills (`**/*.tsx`); only `playwright.config.ts`,
  `.storybook/main.ts`, `codegen.ts` and `src/mocks/handlers.ts` come back `unmatched`. So a
  Playwright or Storybook file is reviewed, by a skill that does not cover the technology. Also,
  the collector reads manifests and named config files only (EC-9), so the only files the report
  can name are a gap's evidence files.
  *Recommended:* replace the clause with: "and, for each evidence file, the skills that review it
  today, as `resolve-conventions.mjs --file` prints them (a pack row's skills, or the fallback of
  SPEC-05 AC-7)". The report then says "reviewed by a skill that does not cover it" where that is
  the case.
- **RQ-2 (AC-34, and "network disabled" in AC-33's cases).** The runner that every baseline uses
  starts `claude -p` on the maintainer's login; a case cannot run with the network off, because
  the model call needs it. *Recommended:* define "offline" as: the case grants neither
  `WebSearch` nor `WebFetch` (and loads no `research-tools` agent that has them, except in the
  one case that tests delegation), `vendor-skill.mjs` reads the fixture upstream from disk through
  the seam, and a `tool_used` grader with `max: 0` shows no web tool was called. The verdict then
  never depends on the live web, which is what the criterion is for.
- **RQ-3 (AC-25, AC-26, A-1).** A staged upstream tree may itself contain a `.claude/skills/`
  directory (or `.claude/commands/`, `.claude/agents/`). By the documented nested-directory rule
  Claude Code would load it the first time it reads a file in the staging directory, which the
  review of AC-26 does. That defeats D-10 for such a tree. *Recommended:* add to AC-26: the preview
  flags, and `stage` refuses, an upstream tree with any path segment named `.claude`; a test
  covers it. No legitimate skill needs one.
- **RQ-4 (AC-32).** The reader and the resolver now print diagnostics `doctor` could simply relay:
  `pack-not-listed`, `pack-file-missing`, `pack-malformed`, `role-conflict`, `unknown-role`,
  `core-rule-disable`, `unknown-disable`, and the reader's own (an ignored config file, a path
  outside the project). AC-32 names only the first of the family. *Recommended:* add one bullet:
  "every diagnostic of level `error` or `warning` that the reader and the resolver print, as
  printed". It costs no new logic and stops `doctor` from saying "fine" over a malformed registry.
- **RQ-5 (AC-19, AC-16).** Core and the packs are released separately, so `engineering-core` 1.1
  can run with a 1.0.x pack, or a consumer's own pack, whose registry has no `covers`. As written,
  everything that pack teaches is then a gap (Zod with `zod-pack` 1.0.2 active). *Recommended:*
  the report names an active pack with no `covers` next to the gap list ("`<pack>` declares no
  `covers`; its technologies may be listed as gaps; update the pack"), the same way AC-19 already
  names a routed skill with no provenance record. No dependency range changes.

The original four were resolved by the maintainer on 2026-12-03, each with the draft's recommendation:

- **NC-1 → D-6.** Packs that aren't installed: a generated known-packs list, checked in CI.
- **NC-2 → D-7.** Patterns observed in code: reported as candidate rules, never written.
- **NC-3 → D-8.** Adopted/drafted skills: `.claude/skills/<name>/`, committed, `provenance.json` beside.
- **NC-4 → D-9.** No `research-tools`: main-thread research with a notice, else "research unavailable".
