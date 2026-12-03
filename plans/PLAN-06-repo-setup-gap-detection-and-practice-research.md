# PLAN-06 — Repo setup, gap detection, and practice research (`engineering-core:setup`)

- **Plan ID:** PLAN-06   **Spec:** [`specs/engineering-core/SPEC-06-2026-12-03-repo-setup-gap-detection-and-practice-research.md`](../specs/engineering-core/SPEC-06-2026-12-03-repo-setup-gap-detection-and-practice-research.md) (`approved`, AC-1…AC-35; NC-1…NC-4 → D-6…D-9)
- **Date:** 2026-12-03   **Module:** `engineering-core`   **Owner:** RostK
- **Execution mode:** multi-agent, 8 task units in 3 waves, max concurrency 3
- **Status:** awaiting plan approval. The spec is approved, and every NC took its recommended default,
  so the ⚑ units stand as written (NC-1…NC-4 = SPEC-06 D-6…D-9).
- **Precondition:** SPEC-04 and SPEC-05 are `implemented`: `.claude/engineering.json` and its reader
  exist, `engineering-core` and the four packs exist with `conventions` blocks (PLAN-05 PD-1).

---

## 1. Execution mode

Multi-agent, **3 → 3 → 2**. Three deterministic scripts (facts, known-packs, vendoring) are disjoint and
parallelise. The skill, the `pr-self-review` change and the docs depend on the scripts' output shapes.
Evals and the release go last.

> **Worktree sync.** As in PLAN-02/05: step 0 of every wave-B/C brief syncs the worktree to the
> integration branch at a named commit, or wave B will not see wave A's scripts and schema.

Single-agent is a reasonable fallback: about 20 files, and the skill text (T4) benefits from one author.

## 2. Verification of the spec against the tree

| Claim | Checked |
|---|---|
| `tile.json:2` names `mcollina/fastify-best-practices`, no URL/ref/hash | yes |
| `typescript-expert/SKILL.md:6` = `source: community` | yes |
| `schemas/provenance.json` records `url`, `vendoredAt`, `sha256` | yes |
| `researcher.md:9` tools include `WebSearch, WebFetch` | yes |
| Root `package.json` has `gen:marketplace` / `check:marketplace` (pattern for known-packs) | yes (`:9-10`) |
| `greeting-app` fixture has `package.json`, Fastify-shaped `apps/api`, no lockfile | yes |
| SPEC-05 AC-3 (core has no dependencies), AC-8 (registry), AC-13 (pack not installed) | re-read |

**Finding the spec does not record.** `greeting-app` has no lockfile and no git remote. For AC-10/AC-11
the eval scaffold must create them (`git init` + `git remote add` with a fake GitHub URL; a stub
lockfile). The scaffold already shells out (`fixtures/lib.sh`), so this is cheap.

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

### [T2] Pack `detect` + generated known-packs list · track: repo-tooling · wave A
**ACs:** 16–17. **Files:** `plugins/engineering-core/skills/roles/SKILL.md` (document optional
`detect`), the four `plugins/*-pack/skills/conventions/SKILL.md` (add `detect`), the PLAN-05 PD-1
conventions test (accept `detect`), **new** `scripts/gen-known-packs.mjs` + test,
`plugins/engineering-core/data/known-packs.json` (generated), root `package.json`
(`gen:known-packs`, `check:known-packs`), `.github/workflows/marketplace-validate.yml` (run the check;
add paths).
- ⚑ NC-1. Generator reads `marketplace.json`, keeps entries whose plugin has a `conventions` skill,
  extracts `name`, `description`, `detect`. Deterministic key order; `--check` diffs.
- Seed `detect`: react-next-pack `{dependencies:["next","react"]}`; zod-pack `["zod"]`;
  typescript-pack `{dependencies:["typescript"], files:["tsconfig*.json"]}`; node-backend-pack
  `["fastify","drizzle-orm","express","mongoose","pg"]`.
- **Done:** `npm run check:known-packs` clean; the conventions test passes with and without `detect`.

### [T3] Pinned vendoring helper · track: repo-tooling · wave A
**ACs:** 25–26 (mechanics), 32 (`--upstream` compare). **Files:**
`plugins/engineering-core/scripts/vendor-skill.mjs`, `vendor-skill.test.mjs`,
`schemas/skill-provenance.schema.json`, test fixtures (a local bare git repo built in the test).
- Subcommands: `resolve <url> <ref>` → SHA; `preview <url> <sha> <subdir>` → file list + contents +
  detected licence (SPDX from `LICENSE*` / `package.json`), no writes; `write … --dest .claude/skills/<name>`
  → copies, computes `sha256`, writes `provenance.json` with `status: "pending-review"`; `compare <dest>`
  → re-fetches at the recorded `url` + default ref and reports SHA/hash drift (for `doctor --upstream`).
- Refuses to write into an existing dir without `provenance.json` (EC-8).
- **Done:** tests cover resolve-branch-to-SHA, preview-no-write, write-hashes, refuse-foreign-dir,
  compare-drift, using a local bare repo (no network).

### [T4] `engineering-core:setup` skill · track: content · wave B
**ACs:** 6–15, 18–24, 27–28, 30–32. **Files:** `plugins/engineering-core/skills/setup/SKILL.md`,
`references/{init.md,doctor.md,research.md,provenance.md}`.
- SKILL.md: modes and default mode (AC-6); hard rules up front — never install, never run inferred
  commands, never write outside the consumer repo, untrusted third-party content (AC-30), query hygiene
  (AC-31).
- `init.md`: run `repo-facts.mjs` and the SPEC-04 `resolve`; section order; per-section diff +
  confirm; merge rules (AC-8); per-key derivation table (AC-10…13); pack recommendation from installed
  `conventions` then `known-packs.json` (AC-18); install commands printed (AC-14); summary (AC-15).
- `research.md`: source order (a)–(d) with required fields (AC-22); `researcher` delegation and the
  fallback notice (AC-23, ⚑ NC-4); detector-first rule (AC-24); adopt via `vendor-skill.mjs`
  preview → confirm → write (AC-25/26); draft rules (AC-27); attach as a separate step (AC-28);
  candidate critical rules section format (AC-29).
- `doctor.md`: the AC-32 checks; `--upstream` uses `vendor-skill.mjs compare`.
- `provenance.md`: the record format and statuses (`pending-review` → `approved`; `draft` → `approved`).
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
`.claude/rules/no-barrels.md`), `.../fixtures/research/*.json` (recorded results: one vendor skill, one
official guide, one lint plugin, one community post), `.../fixtures/upstream/<name>/` (a skill with a
licence, and one with an injected instruction for AC-30), cases:
- `01-init-next-gitlab` — sections, glab commands, setup warning, pack recommendations, gap list
  (Storybook, MSW, Playwright, GraphQL codegen, react-hook-form).
- `02-init-merge-existing` — hand-set keys preserved; declined section untouched.
- `03-doctor-drift` — missing pack, missing skill, adopted skill `targets` major ≠ lockfile.
- `04-research-adopt` — order (a)–(d), detector first, preview before write, `pending-review`, no
  attach until confirmed, injected instruction ignored, queries contain no fixture identifiers.
- `05-research-candidate-critical` — `major` then, after promotion, `critical`.
- `06-init-greeting-app` — GitHub-shaped scaffold: `gh pr` commands, node-backend-pack.
- All with `ENGINEERING_SETUP_FIXTURES` set (PD-3) and network disabled.
- **Done:** 3/3 green per case via the outside-harness runner.

### [T8] Release · track: release · wave C
**ACs:** 35. **Files:** `plugins/engineering-core/.claude-plugin/plugin.json` (minor bump),
`CHANGELOG.md`, `RELEASES.md`, regenerated `marketplace.json` and `known-packs.json`.
- **Done:** `validate:manifests`, `check:marketplace`, `check:known-packs` green; tag on merge.

### [M1] Maintainer actions
- ~~Resolve NC-1…NC-4~~ — done 2026-12-03; SPEC-06 is `approved`.
- One live run of `research` against the real web on a throwaway repo, to confirm the recorded fixtures
  resemble real results (evals stay offline by design).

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
| 1–5 | T1 | 18–20 | T4 (+T7) | 29 | T4, T5 (+T7) |
| 6–15 | T4 (+T7) | 21–24 | T4 (+T7) | 30–32 | T4, T3 (+T7) |
| 16–17 | T2 | 25–26 | T3, T4 (+T7) | 33–34 | T7 |
| | | 27–28 | T4 (+T7) | 35 | T6, T8 |

## 7. Test plan

- **Unit (automated):** `repo-facts.test.mjs`, `vendor-skill.test.mjs`, `gen-known-packs` test, the
  extended conventions test. All offline.
- **Repository checks (CI):** `check:known-packs`, schema validation of collector output on fixtures,
  existing `validate:manifests` / `check:marketplace`.
- **Behavioural evals (offline):** T7's six cases.
- **Live (manual, M1):** one real research run; nothing it produces is committed here.

## 8. Risks & review gates

- **R-1. Research quality depends on the web, evals don't.** Offline evals prove the *procedure*
  (order, pinning, confirmations, query hygiene), not result quality. Mitigation: M1 live run; AC-22
  requires every candidate's URL so the user judges quality.
- **R-2. Supply chain.** An adopted skill is instructions that run in teammates' sessions. Mitigation:
  pinned SHA, full preview, `pending-review` until attach, `doctor --upstream` never auto-updates.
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

SPEC-06 is approved. Once this plan is approved and SPEC-04 and SPEC-05 are `implemented`, run
`sdd-engineering:run-plan` on this plan.
