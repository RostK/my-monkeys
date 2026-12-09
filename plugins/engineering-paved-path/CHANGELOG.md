# Changelog

All notable changes to **engineering-paved-path** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.1] - 2026-12-09

### Added
- `MIGRATION-3.0.md` has a "How to update" section: the marketplace and per-plugin update commands, and what `claude plugin list` shows while only some plugins are updated. The steps were run from 2.1.1 in an isolated Claude Code config.

## [3.0.0] - 2026-12-07

### Removed (breaking)
- **Deprecated: now a bundle** (SPEC-05 D-3, AC-20). The plugin ships no skills, no hooks and no
  scripts. It depends on `engineering-core` `^1.0.0` and the four convention packs
  (`typescript-pack`, `zod-pack`, `react-next-pack`, `node-backend-pack`, each `^1.0.0`), so
  updating installs them. Every `engineering-paved-path:*` skill id is gone; the new ids, the
  `.claude/engineering.json` that keeps 2.x behaviour, the one critical id that changed, and how
  to keep only some packs are in [MIGRATION-3.0.md](MIGRATION-3.0.md).
- The push gate and the insights nudge now come from `engineering-core`, with the same config
  keys; this plugin registers no hooks, so each fires once.

## [2.1.1] - 2026-12-07

### Changed
- Config reader copy synced (`scripts/engineering-config.mjs`, reader version 2): it now also
  reads `packs`, `roles` and `review.critical`, the keys `engineering-core` uses (SPEC-05).
  This plugin does not act on them. No behaviour change.

## [2.1.0] - 2026-12-06

### Added
- **Project config file `.claude/engineering.json`** (SPEC-04), read by the push gate, the
  self-review and the insights hook through a bundled reader (`scripts/engineering-config.mjs`).
  Env vars still override it. Reference: [`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md).
  With no file nothing changes.
  - `review.gate`, `review.baseBranch`: the gate mode and base, as `PR_SELF_REVIEW_GATE` /
    `PR_SELF_REVIEW_BASE` set them, now committable. The environment wins over the file.
  - `review.gatedCommands` (env `PR_GATE_COMMANDS`): the gated commands, for example
    `["git push", "glab mr create", "glab mr merge"]` on GitLab. Matched at a command position, as
    before. `[]` gates nothing.
  - `review.extraSkills`, `review.routing`: project review skills and routing rows (`add`, or
    `replace`; `replace` with no skills skips the file). An uninstalled skill is reported, not
    fatal.
  - `review.waivers`: an accepted exception to a critical rule, by rule id, file glob and reason. A
    waived finding is listed with its reason and does not block.
  - `insights.nudge`, `insights.target`, `insights.path`: turn the Stop-hook nudge off, or send
    insights to one file, the `.claude/rules/` topic files, or ADRs (decisions only).
    `INSIGHTS_FILE` keeps its meaning for the default target.
- **Stable rule ids** on the eight critical rows of `pr-self-review`'s severity rubric
  (`core.leaked-secret`, `core.missing-authz`, `node-backend.*`, `zod.*`). Findings carry them.

### Changed
- `pr-self-review` always reviews `.claude/engineering.json`, and reports a change that weakens the
  gate (lowers `review.gate`, removes a gated command, adds a skip row or a waiver) as a `major`
  finding: shown prominently, never blocking.
- A malformed config file never opens the gate: its broken keys fall back to the environment and the
  defaults, with one stderr line each.

## [2.0.1] - 2026-12-06

### Fixed
- `security`: three statements corrected against their OWASP sources. Password hashing order is
  Argon2id, then scrypt, then bcrypt for systems that have neither (was Argon2id, bcrypt, scrypt).
  ASVS 5.0 Level 1 asks for passwords of 8 or more characters, 15 recommended, and a
  common-password check; the breached-password check is Level 2 (was "12+ characters, breached list
  check" at Level 1). The note on the 2025 Top 10 said A03 replaced Injection; A03 expands 2021's
  A06, and Injection moved to #5.

### Changed
- `pr-self-review` README: the gate mode can also be set in the `env` block of the project's
  `.claude/settings.json`. This was an open question in 2.0.0 and is now tested.

## [2.0.0] - 2026-12-05

**BREAKING: `git push`, `gh pr create` and `gh pr merge` are now denied on an un-reviewed, stale or
blocked diff.** The push gate was documented in 1.x but never registered, so it never ran. It is now
registered for the `Bash` and `PowerShell` tools and its default mode is `enforce`. To get the old
behaviour back, set `PR_SELF_REVIEW_GATE=off` in the environment Claude Code is started with; set
`PR_SELF_REVIEW_GATE=ask` to be asked instead of denied. A headless or automated session (`claude -p`
in CI, a bot that pushes) has no one to run the review and must set `off`.

### Changed
- **Push gate (`pr-self-review`).**
  - Three modes through `PR_SELF_REVIEW_GATE`: `enforce` (default), `ask`, `off`. An unrecognised
    value behaves as `enforce`. A prefix on the command itself (`PR_SELF_REVIEW_GATE=off git push`)
    has no effect; the variable is read from the environment Claude Code was started with.
  - The reviewed scope is identified by content, not by diff text. Committing reviewed changes
    unchanged keeps the review valid; any content change makes it stale.
  - The base is `PR_SELF_REVIEW_BASE` when set, otherwise the first of `main`, `origin/main` and the
    remote's default branch that exists. When none exists the gate says so instead of allowing.
  - The verdict is stored at `<git-dir>/claude/pr-self-review-state.json`, one per worktree, and
    nothing is written in the working tree. A `.claude/.pr-self-review-state.json` left by 1.x is no
    longer read and can be deleted.
  - A gated command matches only where a shell would run it: at the start, after a separator, after
    `then` / `do` / `else` / `{`, and with git's own options before the subcommand
    (`git -C <dir> push`). `git push` inside a commit message or another argument no longer matches.
  - `record` refuses a verdict or a critical count it cannot read, instead of storing it as clean.
- **Project instructions win.** Every skill now opens with the same line: `CLAUDE.md`, `AGENTS.md`
  and `.claude/rules/` win on conflict, and the skill fills gaps. `pr-self-review` reads them before
  routing, and a finding that contradicts an applicable project rule is not a finding. A leaked
  secret and an endpoint missing authorization stay critical whatever a project rule says.
- **`zod` targets Zod 4.** Every rule and example uses the Zod 4 API. Code written for Zod 3 is
  mapped in `references/migrating-from-zod-3.md`.
- **`security` teaches a stack-neutral method.** Stack-specific code moved to three example files:
  Express with MongoDB and JWT, Fastify with Drizzle and Postgres, and Next.js App Router.
- **`onion-architecture` states the pattern by role** (composition root, port, adapter, repository,
  tenant key). One application's file layout is now a worked example, not the rule. A barrel file is
  no longer required for module registration.
- **`frontend-ui-architecture`** presents the per-feature entry file as an option, and defers to a
  project rule that forbids barrel files.

### Fixed
- `pr-self-review` loads the routed skills for every review. A small diff used to be reviewed
  without them. The report now lists, per bucket, the changed files and the skills loaded for them.
- `security`, Express example: the Helmet setup and the MongoDB and Mongoose notes that 1.x had
  are back (a section on security headers, schema validators, `mongo-sanitize`, deployment).
- `security`, Express example: the stored upload extension comes from the validated file type, not
  from the client's filename; `jwt.verify` pins the accepted algorithm; token claims carry no
  personal data.
- `zod`: two examples that did not type-check, and several statements that were wrong for Zod 4.

### Known limits
- A command run through a wrapper (`sudo git push`, `bash -c "git push"`, `xargs`) is not gated. The
  gate is a guardrail, not a lock.
- Work committed directly on the base branch is not gated: with `main` as the base, a commit on
  `main` is already part of the base. Work on a branch, or set `PR_SELF_REVIEW_BASE=origin/main`.
- There is no per-finding waiver. A critical the team accepts still blocks in `enforce`; use `ask`.
- With `git -C <dir> push`, the review that counts is the one recorded for the project directory.

## [1.0.1] - 2026-10-21

### Fixed
- **The `engineering-insights` Stop hook no longer blocks a session that changed no code.** It used to
  block the first stop of every session — a question answered, a file read — to ask for insights
  there could not be. It now judges "changed" against the session's own start (the first timestamp
  in its transcript): in a git repo, a modified or untracked file written after that start, or a
  commit on a local branch made since it. So work committed, or committed on a branch the session
  then left, still counts; a pull, a checkout, or work-in-progress older than the session does not.
  The one nudge waits for the first stop that follows a change. Outside a git repo, with no readable
  start time, or if git fails, it nudges once as before. Known limit: it cannot tell sessions apart,
  so another session committing in the same repo meanwhile can still cause a (spare) nudge.
- `README.md` — `sdd-engineering`'s `implementer` now *loads* its skills by name (it preloaded them
  until `sdd-engineering` 1.2.0).

### Added
- Tests for the hook: `skills/engineering-insights/hooks/insights-capture.test.mjs`, run with
  `npm run test:insights-hook` from the repo root.

## [1.0.0] - 2026-07-13

### Added
- Initial release: 13 reusable engineering skills.
  - Architecture: `onion-architecture`, `frontend-ui-architecture`
  - Frameworks: `react-best-practices`, `next-best-practices`, `fastify-best-practices`
  - Language & validation: `typescript-expert`, `zod`
  - Data: `drizzle-orm-patterns`, `postgresql-table-design`
  - Testing: `react-testing-library`
  - Quality & security: `security`, `pr-self-review`
  - Feedback: `engineering-insights` (hook-based capture)
- Migrated and generalized from an internal engineering toolkit; all project-specific paths, packages,
  and names removed so the skills are reusable across any project.
