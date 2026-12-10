# Changelog

All notable changes to **react-next-pack** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-09

### Added
- Registry: `detect` (the dependencies and files that show the repository uses this pack's technologies), `covers` (the technologies the pack's skills cover, so `engineering-core:setup` does not report them as gaps), and `targets` (the majors of React and Next.js the skills are written for, which `setup doctor` compares with the lockfile). Routing, roles and critical rules are unchanged. Needs `engineering-core` 1.1.0 for `setup` to read them; older cores ignore the new keys.

## [1.0.2] - 2026-12-08

### Changed
- Registry `why` texts name the role a check belongs to (for example "The `validation` role: ...") instead of this pack's default skill, so they stay true when a project or another pack fills that role. Wording only: routing, roles and critical rules are unchanged.

## [1.0.1] - 2026-12-07

### Fixed
- The UI routing row now names the roles `frontend-architecture` and `frontend-framework` instead of this pack's own skill ids, and the UI-tests row names `ui-testing`. With no override every file routes to the same skills as in 1.0.0; when a project or a later pack fills one of those roles, its filler now replaces this pack's skill in review routing and in the implementer's brief, instead of both being loaded.

## [1.0.0] - 2026-12-07

### Added
- Initial release (SPEC-05): a convention pack for `engineering-core`.
- `react-best-practices`: copied from `engineering-paved-path` 2.1.0. The content is the same; references to skills of other plugins now name a role.
- `next-best-practices`: copied from `engineering-paved-path` 2.1.0. The content is the same; references to skills of other plugins now name a role.
- `react-testing-library`: copied from `engineering-paved-path` 2.1.0. The content is the same; references to skills of other plugins now name a role.
- `frontend-ui-architecture`: copied from `engineering-paved-path` 2.1.0. The content is the same; references to skills of other plugins now name a role.
- `security-examples` (new): this stack's unsafe/safe code pairs, moved out of paved-path's `security` skill. The method stays in `engineering-core:security`. Installed with `node-backend-pack`, both packs' `security-examples` stay active: core adds this role up across packs instead of letting one replace the other.
- `conventions`: the registry skill and its `conventions.json`. It fills `frontend-architecture`, `frontend-framework`, `ui-testing` and `security-examples`, routes UI files and UI tests to its skills (and UI files to the `language` role), and declares the critical rule `react-next.server-secret-in-client-graph`.

### Notes
- Do not enable this pack next to `engineering-paved-path` 2.x: the skills are duplicated, and
  with `engineering-core` beside paved-path the push gate and the insights hook run twice. See
  the README.
