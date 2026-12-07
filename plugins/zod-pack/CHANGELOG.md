# Changelog

All notable changes to **zod-pack** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-07

### Added
- Initial release (SPEC-05): a convention pack for `engineering-core`.
- `zod`: copied from `engineering-paved-path` 2.1.0. The content is the same; references to skills of other plugins now name a role.
- `conventions`: the registry skill and its `conventions.json`. It fills `validation`, routes contract and schema files to `zod`, and declares the critical rules `zod.forked-contract` and `zod.unvalidated-boundary`.

### Notes
- Do not enable this pack next to `engineering-paved-path` 2.x: the skills are duplicated, and
  with `engineering-core` beside paved-path the push gate and the insights hook run twice. See
  the README.
