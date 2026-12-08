# Changelog

All notable changes to **engineering-core** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
