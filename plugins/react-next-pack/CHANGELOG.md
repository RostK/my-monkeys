# Changelog

All notable changes to **react-next-pack** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
