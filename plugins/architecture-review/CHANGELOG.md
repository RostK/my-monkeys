# Changelog

All notable changes to **architecture-review** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.0] - 2026-12-05

### Changed
- **Depends on `engineering-paved-path` `^2.0.0`** (was `^1.0.0`). Installing or updating this plugin
  now brings paved-path 2.0.0, and with it the enforced push gate: `git push`, `gh pr create` and
  `gh pr merge` are denied on an un-reviewed, stale or blocked diff. To opt out, set
  `PR_SELF_REVIEW_GATE=off` (or `ask`); see the
  [paved-path 2.0.0 note](../engineering-paved-path/CHANGELOG.md#200---2026-12-05).
- The agent and the `/version-check` command are unchanged.

## [1.1.0] - 2026-07-14

### Added
- `/version-check` command: reports the installed version of each my-monkeys plugin, compares it with
  the version pinned in the marketplace manifest, and flags anything stale. Read-only.

## [1.0.0] - 2026-07-13

### Added
- Initial release: generalized read-only `architecture-reviewer` agent (onion + feature-based frontend
  topology checks; Violation/Smell/Nit tiering with `path:line` citations).
- Declares a dependency on `engineering-paved-path` `^1.0.0` (the reviewer preloads its architecture,
  validation, security, and TypeScript skills).
