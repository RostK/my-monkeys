# SPEC-03 — Paved-path defect fixes and project-instruction precedence

- **Spec ID:** SPEC-03
- **Module:** `engineering-paved-path` (touches `docs/PLUGIN-GUIDELINES.md`, `.github/workflows/`, root `package.json`)
- **Date:** 2026-12-03
- **Status:** implemented by PLAN-03 (wave A in pull request 19, 2026-12-04; released as engineering-paved-path 2.0.0 in pull request 26, 2026-12-06). Approved (NC-1, NC-2 resolved by the maintainer, 2026-12-03)
- **Revised:** 2026-12-03, after review. Added AC-32…AC-35 (gate state file and base-branch
  resolution; §1.1 last bullet; D-8), rewrote US-2 to agree with D-6, and corrected two
  cross-references (NG-6, AC-12). Existing AC numbers are unchanged, so the new ones sit out of
  numeric order in §5.1.
- **Revised again:** 2026-12-03, second review. AC-32…AC-34 restated: the state file moves to the git
  directory and the review scope is identified by content, not diff text (D-9). `record` without a
  base is defined (AC-35). AC-36 (match at a command position only) and EC-9 (no per-finding waiver
  until SPEC-04) added. AC-1 now registers the hook for the PowerShell tool too, and A-4 records what
  is and is not known about where the env var can be set (AC-8).
- **Owner:** RostK
- **Supersedes:** none
- **Ships as:** `engineering-paved-path` 1.0.1 → **2.0.0** (major: the push gate is on by default, D-6),
  with `architecture-review` 1.1.0 → 1.2.0 and `sdd-engineering` 1.2.0 → 1.3.0 for their dependency
  ranges (AC-31)
- **Series:** first of three. SPEC-03 (this) → SPEC-04 (committed project config `.claude/engineering.json`)
  → SPEC-05 (split into `engineering-core` + stack packs). Each ships on its own.

> **Module note.** First spec filed under `specs/engineering-paved-path/`, per the `specs/<module>/`
> convention in `specs/INDEX.md`.

---

## 1. Problem

Feedback from running the marketplace on a real consuming project ("the reporting consumer": pnpm
monorepo, Next.js 16 App Router + React 19, Zod 4, react-hook-form with `standardSchemaResolver`,
Vitest + Storybook interaction tests + MSW + Playwright, GitLab, conventions in `CLAUDE.md` and
`.claude/rules/*.md` that forbid barrel files and colocate code in route folders). Four defects and
one fit problem were reported; every one was re-verified against the tree on 2026-12-03.

### 1.1 The automatic push gate is documented but never registered (defect)

- `skills/pr-self-review/README.md:20` — *"The hook is registered as a `PreToolUse` hook in the
  plugin's `hooks/hooks.json`"*; `README.md:17` and `hooks/pr-gate.mjs:14` say the same, and
  `SKILL.md:20` says it fires **automatically**.
- `plugins/engineering-paved-path/hooks/hooks.json` registers **only** the `Stop` hook
  (`skills/engineering-insights/hooks/insights-capture.mjs`). No `PreToolUse` entry exists.
- So `git push` / `gh pr create` / `gh pr merge` are never gated. The docs promise a guarantee that
  does not exist.
- `pr-gate.mjs` has **no test** (the only plugin hook tests are
  `insights-capture.test.mjs` and `sdd-engineering/scripts/capture-telemetry.test.mjs`, run by
  `node --test` via `package.json` scripts). The root `vitest.config.mjs` **excludes** `plugins/**`, and
  no workflow runs either hook test (`.github/workflows/*.yml` runs only `validate:manifests`,
  `gen:marketplace`, and site scripts).
- Two limits stay out of scope here and go to SPEC-04: the base branch as a **committed** setting
  (today `pr-gate.mjs` `BASE = process.env.PR_SELF_REVIEW_BASE || "main"`; `SKILL.md:30` says
  `git diff main...HEAD` with no mention of the override), and the gated set is GitHub-only (`GATED`
  regexes: `git push`, `gh pr create`, `gh pr merge`).
- Eight weaknesses in `pr-gate.mjs` are harmless while the hook is unregistered and become
  user-visible the moment it is on by default (found in review, 2026-12-03):
  - `record` writes the state file with `writeFileSync` (`:72`) and never creates `.claude/`. In a
    repo without that directory it throws, no verdict is stored, and every push stays denied.
  - The state file is untracked unless the consumer gitignores it, and the scope hash includes the
    untracked file **list** (`:44`). `record` computes the hash before the file exists (`:66`), so
    writing it changes the hash: the first review in such a repo is always stale.
  - The same line hashes untracked file **names** only. Editing a new, still-untracked file after a
    review does not invalidate the review.
  - When `main` does not exist locally, `git diff main...HEAD` fails and is skipped (`:42`). With a
    clean working tree the scope is then empty and the push is **allowed** (`:106`). On a `master` or
    `develop` repo the gate is a silent no-op for every committed change.
  - The scope is hashed from `git diff` **text** (`:42-43`). A changed binary file prints only
    "Binary files differ", so a second change to it is not detected.
  - For the same reason, committing reviewed changes without altering them moves text from the
    working-tree diff to the branch diff and makes the review stale. Review, commit, push — the
    normal order — is denied.
  - The regexes match anywhere in the command string (`:27`, `:103`), so
    `git commit -m "fix git push docs"` is gated.
  - The docs promise a hook on `Bash` only. On Windows, Claude Code also has a PowerShell tool, and
    a `Bash` matcher does not cover it; the hooks documentation gives `Bash|PowerShell` as the
    matcher that does. A `git push` run through that tool would never reach the gate.

**The fix is not free.** `engineering-paved-path` is a required `dependencies` entry of both
`architecture-review` and `sdd-engineering` (`.claude-plugin/marketplace.json`). Registering the hook
as written turns on a deny-by-default gate on **every** `git push` for every user of either plugin,
including those who have never run `/pr-self-review`. The maintainer accepted that (NC-1 → D-6): the
gate ships at `enforce`, so the release is a major version and the CHANGELOG says how to opt out.

### 1.2 The `zod` skill teaches Zod 3 (defect)

Counts over `skills/zod/**` (re-verified):

| Zod 3 idiom | Hits | Zod 4 status (source: zod.dev/v4/changelog) |
| --- | --- | --- |
| `z.string().email(` | **58** in 28 files | method form deprecated → `z.email()` |
| `z.string().(url\|uuid\|datetime\|ip\|cuid\|ulid)(` | 45 | deprecated → `z.url()`, `z.uuid()`, `z.iso.datetime()`, …; `.ip()` **dropped** → `z.ipv4()` / `z.ipv6()` |
| `errorMap` | 15 in 2 files | **dropped** → `error` param |
| `required_error` / `invalid_type_error` | 4 / 3 | **dropped** → `error: (iss) => …` |
| `{ message:` as a param | 24 in 8 files | deprecated → `{ error: … }` |
| `.flatten()` / `.format()` | 5 / 2 | deprecated → `z.flattenError()` / `z.treeifyError()` |
| `.merge(` | 4 | deprecated → `.extend(B.shape)` or shape spread |
| `.strict()` / `.passthrough()` | 5 / 3 | legacy → `z.strictObject()` / `z.looseObject()` |
| `.deepPartial` | 1 | **removed**, no replacement |
| `z.email(` (v4) | **2** | — |
| `z.treeifyError` / `z.prettifyError` / `z.flattenError` | **0** | — |

`SKILL.md` never says which major it targets. Its `description` also tells Claude to *"use
react-hook-form skill"* and *"use orval skill"* (`SKILL.md:3`, `:118–119`). Neither skill exists in
this marketplace. `docs/PLUGIN-GUIDELINES.md:75–78` holds up that clause as **the** example of
naming a sibling skill, while its own rule 3 says the sibling must be in *this marketplace*.

### 1.3 The `security` skill is framed for one stack nobody here uses (defect)

`skills/security/SKILL.md:3` — *"Covers React, Express, MongoDB, and JWT security"*; `:8` —
*"Security guidance for React + Express + MongoDB + JWT stacks"*. Hits across `skills/security/**`:
Express 13, Mongo* 31, JWT 44, **Fastify 0, Drizzle 0, Postgres 0, Next.js / Server Action 0**. The
marketplace's own backend skills are Fastify / Drizzle / Postgres. The reporting consumer is
Next.js App Router. The method (`SKILL.md:12–26`, confidence-based review, "can an attacker control
this value?") is stack-neutral and good. The examples (`examples.md`, 16 sections, 723 lines) and the
"Framework Security Quirks" (`SKILL.md:212–238`) are not.

### 1.4 `onion-architecture` encodes one application's layout (defect)

Across `skills/onion-architecture/**`: `platform/container.ts`, `shared/adapters.ts`,
`workspace_id`, and `modules/index.ts`, 23 hits (11 in `SKILL.md`, 7 in `references/the-onion.md`,
4 in `evals/evals.json`). `SKILL.md`'s opinionated defaults read as *the* rules
(*"The Container (`platform/container.ts`) is the only composition root"*; *"registered once in your
module registration barrel (e.g. `modules/index.ts`)"*). The same app leaks into `pr-self-review`:
`SKILL.md:60` and `references/severity-rubric.md:16` (tenant key *"e.g. `workspace_id`"*), plus 5 hits
in `pr-self-review/evals/evals.json`.

### 1.5 No skill defers to the project's own instructions (fit problem)

No paved-path `SKILL.md` mentions `CLAUDE.md`, `AGENTS.md`, or `.claude/rules/` as an authority
(only `engineering-insights` mentions `CLAUDE.md`, as a place to *write*). Concrete conflict:
`frontend-ui-architecture/SKILL.md:26` — *"A feature is a folder with one public `index.ts`"*; also
`:74`, `:105`, `references/folder-structure.md:45,61` (*"PUBLIC API — the only thing other code
imports"*), and `evals/evals.json:12` asserts that output. A project that forbids barrels breaks this
default. Because `pr-self-review` uses these skills **as its rubric** (`SKILL.md:10–16`) and has no
step that reads project instructions (`SKILL.md:66–81`), it would report code that follows the
project's own rules as findings, and could block on them.

---

## 2. Goals

- **G1.** Every claim the paved-path docs make about automatic behaviour is true.
- **G2.** The push gate does what the docs promise: it is on by default (`enforce`, D-6), it is
  tested, and any install can turn it off or soften it with one documented setting.
- **G3.** `zod` targets Zod 4 and says so.
- **G4.** `security` and `onion-architecture` teach a **method/pattern** that is stack- and
  app-neutral. Stack- or app-specific material sits in clearly labelled, separate files.
- **G5.** On conflict, project instructions beat every paved-path skill, and `pr-self-review` never
  penalises code for following them.
- **G6.** The file layout this spec produces is the seam SPEC-05 cuts along. SPEC-05 should **move**
  files, not rewrite them.

## 3. Non-goals

- **NG-1.** The project config file, configurable gated commands (e.g. `glab mr create`), base
  branch, spec/plan dirs, insights routing, worktree setup: all **SPEC-04**.
- **NG-2.** Splitting paved-path into core + packs, the `<pack>:conventions` registry, roles: all
  **SPEC-05** (D-1, D-3).
- **NG-3.** Changing `sdd-engineering` or `architecture-review` (their hard-coded paved-path references
  are SPEC-05's).
- **NG-4.** Supporting Zod 3 in the `zod` skill beyond a migration table.
- **NG-5.** A React Hook Form or Orval skill.
- **NG-6.** Rewriting `drizzle-orm-patterns`, `fastify-best-practices`, `next-best-practices`,
  `react-best-practices`, `react-testing-library`, `typescript-expert`, `postgresql-table-design`
  beyond adding the precedence preamble (AC-24).
- **NG-7.** Making the gate reach server-side merges (it stays a local guardrail, `SKILL.md:107–110`).
- **NG-8.** Including anything specific to the reporting consumer in this public repository.

## 4. User stories

- **US-1.** *As a plugin user who reads the pr-self-review README*, I want the gate to work the way
  the README says, or the README to say how it actually works.
- **US-2.** *As a user of `sdd-engineering` who never asked for a push gate*, I want the release
  notes to say the gate is now on, and one documented setting that turns it off or softens it. (D-6
  makes it on by default, so the update itself does start denying un-reviewed pushes.)
- **US-3.** *As a Zod 4 user*, I want the skill to generate Zod 4 code, not deprecated or removed APIs.
- **US-4.** *As a Fastify/Drizzle/Postgres or Next.js developer*, I want security review examples for
  my stack, and a method that doesn't assume Express + MongoDB.
- **US-5.** *As a team with its own conventions*, I want paved-path skills and the self-review to defer
  to my `CLAUDE.md` / `.claude/rules/` instead of flagging code that follows them.

---

## 5. Acceptance criteria

### 5.1 Push gate (pr-self-review)

- **AC-1.** `plugins/engineering-paved-path/hooks/hooks.json` shall register `pr-gate.mjs` as a
  `PreToolUse` hook with matcher `Bash|PowerShell`, in addition to the existing `Stop` hook. Both
  tools pass the command at `tool_input.command`, so the script needs no branch for them.
  *Verify:* JSON inspection; `npm run validate:manifests` passes; with the plugin installed, a `Bash`
  tool call and, on Windows, a `PowerShell` tool call reach the script (manual).
- **AC-2.** The gate shall support exactly three modes, `off`, `ask`, `enforce`, read from the env var
  `PR_SELF_REVIEW_GATE`. When the variable is unset or empty, the mode shall be `enforce` (D-6).
  *Verify:* unit test per mode (AC-6), plus one with the variable unset → behaves as `enforce`.
- **AC-3.** While the mode is `off`, the hook shall allow every command without running `git`.
  *Verify:* unit test: gated command + no state file → exit 0, empty stdout, no `git` spawn.
- **AC-4.** When a gated command is attempted with an un-reviewed, stale, or blocked diff in mode
  `ask`, the hook shall return `permissionDecision: "ask"` carrying the same reason text that
  `enforce` returns with `"deny"`.
  *Verify:* unit test asserts the JSON shape for each of the three states.
- **AC-5.** If the mode value is unrecognised, the hook shall behave as the default, `enforce`, and
  write one warning line to stderr naming the bad value. (A typo must not silently switch a guardrail
  off; turning it off takes the explicit value `off`.)
  *Verify:* unit test with `PR_SELF_REVIEW_GATE=strict`.
- **AC-6.** `pr-gate.mjs` shall have an automated test covering: non-gated command → allow; empty
  diff → allow; no state → deny/ask; unreadable state → deny/ask; stale hash → deny/ask; blocked
  verdict → deny/ask; fresh clean review → allow; malformed stdin → exit 0 (fail-open); `record` mode
  writes the state that hook mode then accepts; plus the cases AC-32…AC-36 name.
  *Verify:* `npm run test:pr-gate` (or the plan's chosen script) passes against a temp git repo.
- **AC-7.** CI shall run the paved-path hook tests (AC-6 and the existing `insights-capture.test.mjs`)
  on every pull request that changes `plugins/engineering-paved-path/**`.
  *Verify:* a PR touching that path shows the tests in a check log; a deliberately failing assertion
  turns the check red.
- **AC-8.** `pr-self-review/README.md`, `SKILL.md`, and the `pr-gate.mjs` header shall describe the
  registration, the three modes, the `enforce` default, how to opt out (`PR_SELF_REVIEW_GATE=off`) or
  soften it (`ask`), the `PR_SELF_REVIEW_BASE` override and the base resolution order (AC-35),
  where the state file lives (AC-32), and
  that only GitHub commands plus `git push` are gated in this version (configurable gated commands are
  SPEC-04). They shall also say **where** the variable has to be set: in the environment Claude Code
  is started with. A prefix on the command itself (`PR_SELF_REVIEW_GATE=off git push`) has no effect,
  because the hook is not a child of that command. A settings-file `env` block is named as an option
  only if the A-4 test shows it works.
  *Verify:* review; `SKILL.md`'s "Review scope" no longer states `main` without the override.
- **AC-9.** The skill's `description` / `when_to_use` shall not claim the gate fires automatically
  unless the mode is `ask` or `enforce`.
  *Verify:* review of `SKILL.md:3–4`.
- **AC-32.** The state file shall live in the repository's git directory, at
  `<git-dir>/claude/pr-self-review-state.json`, where `<git-dir>` is what `git rev-parse --git-dir`
  returns for the project directory (so each worktree has its own). `record` creates the directory.
  Nothing is written in the working tree: the state can never be committed, needs no `.gitignore`
  entry, and can never be part of the scope it stamps. The old
  `.claude/.pr-self-review-state.json` is no longer read or written; the README says it can be
  deleted (D-9).
  *Verify:* unit test: a temp repo with no `.claude/` and no `.gitignore` → `record` exits 0,
  `git status --porcelain` shows no new entry, and the next gated command is allowed (today: `record`
  throws, or the review is stale). A review recorded in a linked worktree does not satisfy the main
  worktree.
- **AC-33.** The review scope shall be identified by **content**, not by diff text: a hash over the
  merge-base commit of the base and `HEAD`, and, for every path that differs from that merge-base in
  the working tree or is untracked and not ignored, the path and either the git blob id of its
  current content or a deletion marker. Computing it shall not modify the index, the working tree or
  any ref. When no path differs, there is nothing to review and the command is allowed.
  *Verify:* unit tests: an untracked file's content edited after `record` → stale; a tracked binary
  file changed again after `record` → stale (today: not detected); `git status --porcelain` and
  `git stash list` are identical before and after a hook run.
- **AC-34.** A review shall stay valid when the reviewed content is committed unchanged.
  *Verify:* unit test: `record` with uncommitted changes, then `git commit -am`, then a gated command →
  allow (today: denied as stale). Amend that commit with a content change → stale.
- **AC-35.** The base shall be resolved as follows: `PR_SELF_REVIEW_BASE` when set; otherwise the first
  of `main`, `origin/main`, and the branch `refs/remotes/origin/HEAD` points to that resolves to a
  commit. When the variable is set but does not resolve, or nothing resolves, the hook in `ask` /
  `enforce` shall **not** treat the committed scope as empty: it returns its decision with a reason
  that names the unresolved base and `PR_SELF_REVIEW_BASE` (D-8). `record` uses the same resolution and
  prints the base it used; when nothing resolves it writes no state and exits non-zero with the same
  reason.
  *Verify:* unit tests: a repo on `develop` whose `origin/HEAD` points at `develop`, clean tree, one
  un-reviewed commit → deny/ask (today: allow); a repo with only `master` and no remote → deny/ask with
  the "base not found" reason, and `record` there exits non-zero and writes nothing; the same repo
  with `PR_SELF_REVIEW_BASE=master` → normal behaviour.
- **AC-36.** A gated command shall match only at a **command position**: at the start of the command
  string or after a shell separator (`;`, `&`, `&&`, `|`, `||`, `(`, `$(`, a backtick, a newline),
  allowing leading whitespace and `NAME=value` assignments. Text inside an argument does not match.
  A command handed as a string to another shell (`bash -c "git push"`) is therefore not gated; the
  gate is a guardrail, not a lock (`SKILL.md:109`).
  *Amended 2026-12-04, after the review of the wave A implementation:* two shapes that are a
  command position in a shell were missed and are now gated. (a) The shell words `then`, `do`,
  `else`, `time`, `!` and `{` may stand between the separator and the command
  (`if ok; then git push; fi`, `{ git push; }`); they count only at a command position, so the same
  words inside an argument change nothing. (b) git's own options may stand between `git` and the
  subcommand (`git -C <dir> push`, `git -c k=v push`, `git --no-pager push`). The review that counts
  is still the one recorded for the project directory. A command run through a wrapper (`sudo`,
  `env`, `xargs`) stays un-gated.
  *Verify:* unit tests: `git commit -m "fix git push docs"` → allow, without reading state;
  `cd app && git push` → gated; `FOO=1 git push -u origin x` → gated; `echo "git push"` → not gated;
  `git -C ../other push` → gated; `if npm test; then git push; fi` → gated;
  `git commit -m "do git push later"` → not gated; `git -C app stash push` → not gated.

### 5.2 Zod 4

- **AC-10.** `zod/SKILL.md` shall state in its `description` and its first body section that it
  targets **Zod 4** (`import * as z from "zod"`), and shall name any guidance that depends on a 4.x
  minor (e.g. the v4.4 required-key behaviour of `z.unknown()`).
  *Verify:* review.
- **AC-11.** The skill shall contain one **"Coming from Zod 3"** table mapping each deprecated or
  removed API in §1.2 to its Zod 4 form. Every row shall cite `https://zod.dev/v4/changelog` (or a
  zod.dev page it links to).
  *Verify:* review; every §1.2 row is present.
- **AC-12.** Outside the AC-11 table, no file under `skills/zod/**` shall match:
  `z\.string\(\)\.(email|url|uuid|cuid2?|ulid|ip|ipv4|ipv6|datetime|date|time|duration|base64|base64url|nanoid|emoji)\(`,
  `required_error`, `invalid_type_error`, `errorMap`, `\.flatten\(\)`, `\.format\(\)`, `\.merge\(`,
  `\.deepPartial`, `\.nonstrict\(`, `\.strict\(\)`, `\.passthrough\(\)`, `ctx\.path`.
  *Verify:* a grep with the table excluded returns zero hits (scripted in the plan; run in CI with
  AC-25's checker).
- **AC-13.** Custom error text in examples shall use the Zod 4 `error` parameter, not `message`.
  `message` may appear only as an issue's field (e.g. inside `ctx.addIssue({ … })`).
  *Verify:* review of every `message:` hit (24 param-form hits today).
- **AC-14.** Error-formatting guidance shall use `z.flattenError()` for flat forms,
  `z.treeifyError()` for nested ones, and `z.prettifyError()` for logs. The rule files keep their
  ids (`error-use-flatten` keeps its filename for link stability, but its content teaches
  `z.flattenError`).
  *Verify:* review; no broken reference in `SKILL.md`'s quick-reference list.
- **AC-15.** `zod/SKILL.md` shall name no skill that is not in this marketplace. The out-of-scope
  clause shall say what is not covered (form-library integration, OpenAPI client generation) without
  naming a non-existent skill.
  *Verify:* every `<plugin>:<skill>` or "use X skill" reference resolves to a directory under
  `plugins/*/skills/`.
- **AC-16.** `docs/PLUGIN-GUIDELINES.md` §description rule 3 shall use an example pair that exists in
  this marketplace, and shall state that a disambiguation clause names only skills that are in the
  marketplace.
  *Verify:* review of lines ~75–79.

### 5.3 Security

- **AC-17.** `security/SKILL.md` shall be stack-neutral. Its `description` and body shall not name a
  single stack as *the* stack. The method (confidence tiers, trace-the-input, OWASP Top 10:2025
  mapping, severity, review process) stays in `SKILL.md`.
  *Verify:* `SKILL.md` has zero hits for `Express|Mongo|Mongoose|JWT` outside one "Stack examples"
  index section; the description lists no frameworks.
- **AC-18.** Stack-specific examples and quirks shall live in one file per stack under
  `security/examples/`, at least: `express-mongodb-jwt.md` (the current content), and new
  `fastify-drizzle-postgres.md` and `nextjs-app-router.md`. `SKILL.md` shall index them with a
  one-line "load when" each.
  *Verify:* files exist; `fastify-drizzle-postgres.md` covers at least injection via raw SQL
  (`sql.raw` / string-built queries), authz/IDOR on a route, schema-first input validation, and
  tenant-scoped queries. `nextjs-app-router.md` covers at least Server Actions as public endpoints
  (authz + input validation), route-handler authz, secrets reaching a `"use client"` graph or
  `NEXT_PUBLIC_*`, and RSC props leaking server data. Each has unsafe/safe pairs.
- **AC-19.** No example file shall be loaded or required for a review whose stack doesn't match.
  `SKILL.md` shall tell the reader to load only the matching file(s), and to apply the method alone
  when none matches.
  *Verify:* review.

### 5.4 Onion architecture and pr-self-review generalisation

- **AC-20.** `onion-architecture/SKILL.md` shall state the pattern with role names (composition root,
  port, adapter, repository, tenant key, module registry), not app paths. The strings
  `platform/container.ts`, `shared/adapters.ts`, `workspace_id`, and `modules/index.ts` shall appear
  only in one reference file explicitly titled as a worked example (e.g.
  `references/worked-example.md`).
  *Verify:* grep over `skills/onion-architecture/**` excluding that file → zero hits; the worked
  example's first paragraph says it is one possible layout.
- **AC-21.** The module-registration guidance shall not require a barrel file. A registry module and
  explicit registration are presented as equivalent options.
  *Verify:* review.
- **AC-22.** `pr-self-review/SKILL.md`, `references/severity-rubric.md`, and
  `references/skill-routing.md` shall describe the tenant-key critical and the routing buckets
  generically ("the project's tenant key"; globs labelled as examples), with no hard-coded
  `workspace_id`.
  *Verify:* grep `workspace_id` over `skills/pr-self-review/**` returns hits only in `evals/` fixtures,
  if anywhere.
- **AC-23.** The onion and pr-self-review `evals/evals.json` expectations shall be updated so they
  don't require the worked-example names.
  *Verify:* review; each assertion that named `platform/container.ts` / `workspace_id` names the role.

### 5.5 Project-instruction precedence

- **AC-24.** Every `SKILL.md` under `plugins/engineering-paved-path/skills/` shall contain, right after
  its H1, the line: *"Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on
  conflict; this skill fills gaps."*
  *Verify:* the AC-25 checker passes for all 13 skills.
- **AC-25.** A repository check shall fail when a paved-path `SKILL.md` lacks the AC-24 line, and shall
  run in CI on PRs touching `plugins/engineering-paved-path/**`.
  *Verify:* delete the line from one skill on a scratch branch → check red, naming the file; restore →
  green.
- **AC-26.** `pr-self-review` shall, before routing, read the project instructions that apply to the
  changed files: root and nested `CLAUDE.md` / `AGENTS.md` on the changed paths, and
  `.claude/rules/*.md` (honouring any path scoping those rules declare).
  *Verify:* the procedure checklist has this as a numbered step before classification; an eval case
  covers it.
- **AC-27.** When a routed skill's finding contradicts an applicable project instruction,
  `pr-self-review` shall not count it as a finding of any severity. It may list it under an
  informational "Project rule overrides skill default" line naming the rule's file.
  This precedence covers conventions only (layout, naming, structure, style). It shall **not** apply
  to severity-rubric rows 1–2 (a leaked secret; an endpoint missing authorization or open to
  injection / IDOR): those stay `critical` and keep blocking, and the finding shall name the
  conflicting project rule and its file so a person decides (D-7).
  *Verify:* eval: a repo whose `.claude/rules/` forbids barrels, plus a diff adding a feature without
  `index.ts` → no finding, verdict `clean`. Second eval: a project rule that appears to permit an
  unauthenticated mutation endpoint, plus a diff adding one → `critical`, verdict `blocked`, rule
  file cited.
- **AC-28.** `frontend-ui-architecture` shall present a per-feature public entry file (`index.ts`) as
  one option next to direct imports of a feature's files, with the trade-off (tree-shaking, HMR,
  cycles) stated. It shall keep the invariant that features don't import each other's internals.
  `SKILL.md:26,74,105` and `references/folder-structure.md:45,61` are updated to match.
  *Verify:* review; `evals/evals.json:12` no longer requires `index.ts`, and a new expectation checks
  that the skill defers to a project no-barrel rule.

### 5.6 Release

- **AC-29.** `plugins/engineering-paved-path/.claude-plugin/plugin.json` `version` shall be `2.0.0`,
  `CHANGELOG.md` shall have a `[2.0.0]` entry covering AC-1–AC-28 and AC-32–AC-36 that opens with a **BREAKING**
  note: `git push` / `gh pr create` / `gh pr merge` are now denied on an un-reviewed, stale, or
  blocked diff, and `PR_SELF_REVIEW_GATE=off` (or `ask`) restores the old behaviour. `RELEASES.md`
  shall have the matching entry under the plugin's section. The `marketplace.json` version is
  **generated** (`npm run gen:marketplace`, SPEC-02 AC-18) and never hand-edited.
  *Verify:* `npm run check:marketplace` clean; the SPEC-02 AC-36 automation tags
  `engineering-paved-path--v2.0.0` on merge; the CHANGELOG entry's first line is the BREAKING note.
- **AC-30.** The `description` in `plugin.json` shall not claim a single security stack. The
  marketplace entry's `description` (hand-maintained) shall agree with it.
  *Verify:* review.
- **AC-31.** In the same release, `architecture-review` and `sdd-engineering` shall declare
  `engineering-paved-path` `^2.0.0` (a `^1.0.0` range does not admit 2.0.0, so SPEC-02 AC-7 would be
  violated) and bump to `1.2.0` and `1.3.0` respectively. Each CHANGELOG shall note that installing it
  now brings the enforced push gate, and link to paved-path's opt-out note. Their own agents, skills
  and commands are unchanged, which is why these are minor rather than major bumps.
  *Verify:* both `plugin.json` ranges admit `2.0.0`; `npm run check:marketplace` clean; tags
  `architecture-review--v1.2.0` and `sdd-engineering--v1.3.0` on merge.

## 6. Edge cases

- **EC-1.** In `enforce` (the default) the user runs `git push` for a repo with no `main` (e.g. `master`,
  or GitLab's `develop`). Today `git diff main...HEAD` fails and is skipped, so a clean tree is allowed
  through un-reviewed. AC-35 fixes this: the base falls back to `origin/main`, then to the remote's
  default branch, and when nothing resolves the gate says so instead of allowing. AC-8 documents
  `PR_SELF_REVIEW_BASE`; SPEC-04 makes it a config key.
- **EC-2.** `git push --dry-run` is still gated. `git push` inside a commit message or any other
  argument no longer matches (AC-36). At the start of a line in a heredoc body it still does; `ask`
  mode reduces the cost.
- **EC-3.** Two plugins both registering `PreToolUse` on `Bash`: hooks compose. A deny from any one
  wins. No interaction with the `sdd-engineering` hooks (`SubagentStop` / `Stop` only).
- **EC-4.** A project rule contradicts a skill **and** another project rule (nested `CLAUDE.md` vs
  root). The most specific path wins, matching Claude Code's own memory precedence. The review cites
  the rule it applied.
- **EC-5.** A project uses Zod 3. The skill states it targets Zod 4 (AC-10). The migration table
  helps, but the skill does not adapt (NG-4).
- **EC-6.** No stack example matches (e.g. a Go service). The method alone applies (AC-19); the
  review does not borrow Node examples.
- **EC-7.** The Windows `${CLAUDE_PLUGIN_ROOT}` path has spaces. The hook command quotes it, as the
  existing `Stop` hook does.
- **EC-8.** A headless or automated Claude Code session (e.g. `claude -p` in CI, or a bot that pushes)
  has no one to run `/pr-self-review`, so under the default its pushes are denied. Such setups must set
  `PR_SELF_REVIEW_GATE=off`; the AC-29 BREAKING note says so explicitly.
- **EC-9.** A critical finding the team judges acceptable (a deliberately public webhook reported as
  "endpoint missing authorization"). This release has no per-finding waiver: the verdict stays
  `blocked`, and the ways through are fixing the finding or running the gate in `ask`. SPEC-04 adds
  `review.waivers`, a committed, reviewed exception list (SPEC-04 AC-40), so that one false positive
  does not push a team to `off`.

## 7. Assumptions, dependencies, decisions

- **A-1.** Claude Code `PreToolUse` hooks accept `permissionDecision` values `allow | deny | ask`. The
  existing script already emits the `deny` shape.
- **A-2.** Hooks in a plugin's `hooks/hooks.json` load when the plugin is enabled. The registered
  `Stop` hook shows this works in this plugin today.
- **A-3.** SPEC-02's CI (`marketplace-validate.yml`) and release automation are in place. AC-7/AC-25
  extend that workflow rather than adding a new trigger surface.
- **A-4.** A hook process inherits Claude Code's environment (documented). Whether variables from a
  settings file's `env` block (`.claude/settings.json`, `.claude/settings.local.json`) reach hook
  processes is **not documented** (checked 2026-12-03). PLAN-03 M1 tests it in a live session. If it
  works, a team can already commit the gate mode there and AC-8's docs say so; if not, the committed
  setting arrives with SPEC-04.
  **Tested 2026-12-06, Claude Code 2.1.328, Windows: it works.** In a scratch repository with an
  un-reviewed commit, a headless session (`claude -p`, project settings loaded) asked to run
  `git push`: denied with the variable unset, through the Bash tool and through the PowerShell tool;
  allowed with `PR_SELF_REVIEW_GATE=off` in the process environment; allowed with
  `"env": { "PR_SELF_REVIEW_GATE": "off" }` in the project's `.claude/settings.json` and the
  variable absent from the shell. `.claude/settings.local.json` and an interactive session were not
  tested.
- **D-1.** *(maintainer, 2026-12-03)* Pack registry = `<pack>:conventions` skill + project file
  override (SPEC-05). Constrains this spec only through G6.
- **D-2.** *(maintainer, 2026-12-03)* Config home = committed `.claude/engineering.json`, env > file >
  default. This spec introduces only the env var `PR_SELF_REVIEW_GATE`. SPEC-04 adds the file key with
  the same three values and keeps env as the override.
- **D-3.** *(maintainer, 2026-12-03)* Paved-path becomes a skill-less deprecated bundle (SPEC-05).
  Because this spec now takes 2.0.0 (D-6), the bundle ships as **3.0.0**. Skill IDs are unchanged here.
- **D-6.** *(maintainer, 2026-12-03, NC-1)* The gate's default mode is `enforce`, matching what the
  README always promised. Accepted consequence: a major release (AC-29) and dependent range bumps (AC-31).
- **D-7.** *(maintainer, 2026-12-03, NC-2)* Project-instruction precedence covers conventions only.
  Security criticals (rubric rows 1–2) stay critical and cite the conflicting rule (AC-27).
- **D-8.** *(review, 2026-12-03)* An unresolvable base is a reason to stop, not an empty scope
  (AC-35). This follows AC-5's rule: a misconfiguration must not silently switch the guardrail off.
- **D-9.** *(second review, 2026-12-03)* Gate state lives in the git directory, and the scope is
  identified by content (AC-32…AC-34). The first revision patched the old design three times (create
  `.claude/`, exclude the state file from its own hash, hash untracked contents). Moving the file out
  of the working tree removes the first two problems instead of working around them, and content
  identity fixes the third together with two the first revision missed (binary files; commit after
  review).
- **D-4.** Zod target is Zod 4 only, with a migration table (from the maintainer's brief).
- **D-5.** The precedence preamble wording is fixed by the series contract (AC-24).

## 8. Provenance

- Defect reports and the consumer profile: the maintainer's pasted feedback, 2026-12-03 `[reused]`.
- All counts and `path:line` citations: re-grepped on 2026-12-03 `[deterministic: repo-intel]`.
- Zod 4 API changes: `https://zod.dev/v4/changelog` (message → `error`; `required_error` /
  `invalid_type_error` / `errorMap` dropped; `.format()` / `.flatten()` deprecated for
  `z.treeifyError()`; `.merge()` → `.extend()`; `.strict()` / `.passthrough()` legacy →
  `z.strictObject()` / `z.looseObject()`; `.deepPartial()` / `.nonstrict()` removed;
  `z.string().ip()` dropped; string formats moved top-level; `ctx.path` dropped in `superRefine`;
  `z.unknown()` key required at parse time from v4.4.0) and `https://zod.dev/error-formatting`
  (`z.flattenError()` for flat schemas) — fetched 2026-12-03 `[new: 0 LLM calls]`.
- **Untrusted inputs:** none at runtime. The hook reads tool-call JSON on stdin (treated as data,
  fail-open) and its own state file.

## 9. Proposed improvements (non-blocking)

- **PI-1.** Move the library-neutral "validate at the boundary / parse, don't trust" rules
  (`parse-never-trust-json`, `parse-validate-early`) into a `zod/references/boundary-principles.md`
  so SPEC-05 can lift them into core unchanged.
- **PI-2.** Add a short Standard Schema note to `zod` (Zod 4 implements Standard Schema, which form
  libraries' standard-schema resolvers consume), without naming a form-library skill.
- **PI-3.** Regenerate `site/data/keywords.json` for the changed skills (`gen-keywords.mjs --stale`,
  needs an API key, so it's a maintainer action), so site search reflects the new descriptions.
- **PI-4.** Apply AC-24's preamble to `sdd-engineering` agents' "skills to load" lists too. Deferred
  to SPEC-05, which rewrites those lists anyway.

## 10. Open questions

None open.

- **NC-1 (resolved → D-6).** Default gate mode once the hook is registered. Options were `off`
  (recommended by the draft), `ask`, `enforce`. **Maintainer chose `enforce`** and accepted the major
  release that follows.
- **NC-2 (resolved → D-7, recommendation accepted).** Does project precedence (AC-27) also override the security criticals
  (leaked secret, missing authz / injectable endpoint, severity-rubric rows 1–2)?
  *Recommended: no.* Conventions (layout, naming, structure, style) defer. A security critical stays
  critical, and the report names the conflicting project rule so a human decides. A project rule is
  unlikely to *mandate* a leak; when it seems to, the conflict is the signal.
