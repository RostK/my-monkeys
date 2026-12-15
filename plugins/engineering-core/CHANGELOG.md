# Changelog

All notable changes to **engineering-core** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.0] - 2026-12-14

### Added
- Config reader: `sdd.designReview` (`"off"` or `"required"`), added to reader version 3 before its first release; `sdd-engineering` 2.2.0 acts on it. `setup init` proposes `"required"` when the repository's own instructions say a plan or design must be reviewed before it is implemented, quoting the sentence and its file; otherwise it only names the key.
- `vendor-skill.mjs record-draft --local-sources <json array of repository paths>`: a drafted skill can name the repository's own files as sources (an ADR, a rules file, existing code). Each is recorded as `{ path, sha256 }` under `localSources`, with the file's hash when the draft was recorded. `--sources` is no longer required when local sources are given; a draft with neither is still refused. `schemas/skill-provenance.schema.json` gains `localSources`. Before, a draft's pointers to the repository were in its text and in no record.

### Changed
- Push gate: when the review on record was made against another base than the gate's (a stacked branch reviewed with `PR_SELF_REVIEW_BASE` on the `record` command alone), the gate no longer calls the review stale. When the record's base contains the gate's base, is not `HEAD` itself, and the review is clean and fresh against it, the gate **asks the user**, in `enforce` mode too, naming that base and the number of commits below it that the review did not cover. In every other case it denies, and its message names both bases and says where to set the variable. The gate never allows on the record's base alone: a record does not choose it.
- `engineering-insights`: the Stop hook stays quiet, without spending its one nudge, while the session has a background agent with no result yet. It reads the launches and their completion notices from the tail of the transcript; a launch older than three hours is not waited for. Before, the nudge was spent at the first wait of a `run-plan` run and the end of the run got none. The hook's log line for such a stop is `agents-running`.
- `pr-self-review`: when the caller hands over an earlier test review (a commit, the test files, the skills applied, the findings), a test file unchanged since that commit is not read against those same skills again. It is still reviewed against every other skill of its bucket, security and the critical rules included. The report lists the reused files.

## [1.2.0] - 2026-12-14

### Added
- `roles`: a role the project sets to `[]` in `.claude/engineering.json` is **not applicable** to the repository (`"backend-architecture": []` where there is no server). The resolver marks it `notApplicable: true`, lists it under the new `notApplicableRoles` and leaves it out of `unfilledRoles`; `pr-self-review` and the agents no longer write "no skill for role" for it. A role that is only absent is still reported. Before, an emptied role was reported on every launch, the same as an unfilled one.
- `setup init` names the new keys with the `sdd` section and writes one only when the user asks; it proposes `[]` for a role only when the user says the concern does not exist in the repository.
- Config reader version 3: four keys, `sdd.specFileName`, `sdd.specIndex`, `sdd.specApproval` and `agents`. This plugin checks and prints them; `sdd-engineering` 2.1.0 acts on them. With none set, nothing changes. Reference: `docs/ENGINEERING-CONFIG.md`.

## [1.1.3] - 2026-12-14

### Fixed
- Review routing: a pack's row no longer matches a path under a dot-directory unless its glob names that directory. `react-next-pack`'s UI row lists `**/hooks/**`, so Claude Code hook scripts in `.claude/hooks/` (plain Node) were reviewed against the React skills; they are now unmatched files and get the `language` skills and `engineering-core:security`. The same holds for the other packs' folder globs (`**/components/**`, `**/routes/**`, `**/core/**`) and for `.github/`, `.storybook/` and the like. A project `review.routing` row matches as written, so a row of your own still routes such files. The resolver exports `rowMatches`.
- Review routing: a project `review.routing` row with `mode: "add"` no longer takes away the fallback of a file no pack row matches. Such a file is reviewed against the `language` skills, `engineering-core:security` and the row's skills; before, it got the row's skills alone, so adding a house-rules row to `scripts/**` silently dropped the security review of those files. A `mode: "replace"` row still leaves only its own skills. The resolver reports such a file with `unmatched: false` and `sources: ["project"]`, and the gap report's `reviewedBy` lists the fallback skills for it. A row that already names the language and security skills gives the same result as before.

### Added
- `engineering-insights`: the Stop hook appends one line per run to `engineering-insights-<session>.log` in the temp directory, with the time and what it did (`off`, `loop`, `already-nudged`, `unchanged`, `nudged`). It is there to tell a second nudge by the hook from a session that repeats the learnings pass on its own.

### Changed
- `pr-self-review`: the skill says that `PR_SELF_REVIEW_BASE` must be set where Claude Code starts (or in a settings file's `env`) for the push gate to see it, and what that means for a stacked branch. Before, only the README did.
- `setup`: `doctor` no longer calls a project's own skill "foreign". The `list` key keeps its name; the report says "not recorded by this tool".

## [1.1.2] - 2026-12-10

### Fixed
- `setup` works from a subdirectory before a config file exists (SPEC-06 D-22). The config reader now also reports `repoRoot`, the nearest directory with a `.git` entry whether or not `.claude/engineering.json` exists, and `repo-facts.mjs`, `gap-report.mjs`, `vendor-skill.mjs` and the skill use it. Before, with no file yet, they took the session directory, so `init` started in `apps/web` would have described and written to `apps/web`. `projectRoot` is unchanged.

## [1.1.1] - 2026-12-10

### Fixed
- `pr-self-review` reports two more gate-weakening changes to `.claude/engineering.json` as `major` (SPEC-06 follow-up). Setting `review.gatedCommands` for the first time to a list without one of the defaults (`git push`, `gh pr create`, `gh pr merge`) ungates that command although the diff removes no line. A `review.routing` row with `mode: "replace"` and skills takes the pack rows' skills off its files; before, only a `replace` row with an empty skill list was reported.

## [1.1.0] - 2026-12-09

### Added
- `setup` skill (SPEC-06) with three modes. `init` reads the repository and proposes `.claude/engineering.json` one section at a time, as a diff you confirm, recommends convention packs and prints their install commands. `doctor` checks the config against the repository without changing it (missing packs or skills, setup commands that no longer fit, `targets` the lockfile has outgrown, unapproved skills, accepted gaps). `research <technology>` finds vendor skills, official guidance and lint rules for one gap and, on your confirmation, stages, approves and attaches a pinned copy. It never installs anything and never runs a command it proposes.
- Scripts: `repo-facts.mjs` (repository facts, with a schema), `gap-report.mjs` (the technologies no installed skill covers), `vendor-skill.mjs` (pinned, hash-checked skill vendoring: stage, approve, list, compare) and `research-source.mjs` (an eval-only seam that replays recorded research results offline).
- Data: `data/known-technologies.json` (the technology catalogue the gap report is scoped by) and the generated `data/known-packs.json` (what each published pack covers; `npm run gen:known-packs`, checked by `npm run check:known-packs`).
- `roles` documents the registry keys `detect`, `covers` and `targets`.
- An eval suite under `evals/` for `setup`, run offline against recorded fixtures.

### Changed
- `pr-self-review` reports a candidate critical rule (one a research run proposed and nobody has approved) as `major`, so it is never silently dropped; a candidate cannot reuse a reserved rule id, or suppress a finding, and each candidate id takes one `major` line.
- README: "Generate the config with `engineering-core:setup`".

## [1.0.1] - 2026-12-07

### Fixed
- `roles`, "Resolving": the resolver runs even when `packs` is `[]` or no pack is found, so
  the project's own `roles`, `review.routing` and `review.critical` still apply; an unfilled
  role is reported as "no skill for role `<role>`".
- `roles`, registry format: a routing row names a role, not the pack's own skill, wherever that
  skill fills one of the pack's roles, so a role override carries through routing. The example
  registry follows it.
- `pr-self-review`: the config table lists `review.critical`, `packs` and `roles`.
- `roles`: loading a `conventions` skill to read its registry path is the one allowed load, and
  an agent resolving for itself runs the resolver too; registries are never merged by hand.

## [1.0.0] - 2026-12-07

### Added
- Initial release (SPEC-05). The stack-neutral half of `engineering-paved-path` 2.1, as a plugin
  with no dependencies:
  - `pr-self-review` and its push gate (`PreToolUse` hook), with the same gate modes, state file
    and `review.*` config keys. Its routing table and critical list are no longer written into
    the skill: they are merged from the installed convention packs and the project file.
  - `security`: the review method (confidence-based review, OWASP Top 10:2025, data-flow
    tracing, checklists). Per-stack example files moved to the packs' `security-examples`
    skills.
  - `engineering-insights` and its `Stop` hook, unchanged.
  - `architecture-principles` (new): the inward dependency rule, ports and adapters, one
    composition root, validation at boundaries. It names no framework.
  - `roles` (new): the role vocabulary, the format of a pack's registry file
    (`skills/conventions/conventions.json`), and how core defaults, pack registries and
    `.claude/engineering.json` merge.
- `scripts/resolve-conventions.mjs`: merges the three layers and prints the effective roles,
  review routing and critical rules, each with its source, plus diagnostics. Node built-ins only.
  A later pack replaces an earlier one for a role, except `security-examples`, whose fillers add
  up across packs (PR 34 review), so a full-stack repository keeps both stacks' examples.
- `scripts/engineering-config.mjs`: the project config reader (reader version 2), which now
  reads `packs`, `roles` and `review.critical`.

### Notes
- Do not enable this plugin next to `engineering-paved-path` 2.x: both ship `pr-self-review`,
  `security` and `engineering-insights`, and both register the push gate and the insights hook,
  so a push is checked twice and the insights reminder appears twice. See the README.
