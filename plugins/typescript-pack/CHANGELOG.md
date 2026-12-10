# Changelog

All notable changes to **typescript-pack** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-09

### Added
- Registry: `detect` (the dependencies and files that show the repository uses this pack's technologies), `covers` (the technologies the pack's skills cover, so `engineering-core:setup` does not report them as gaps). Routing, roles and critical rules are unchanged. Needs `engineering-core` 1.1.0 for `setup` to read them; older cores ignore the new keys.

## [1.0.0] - 2026-12-07

### Added
- Initial release (SPEC-05): a convention pack for `engineering-core`.
- `typescript-expert`: copied from `engineering-paved-path` 2.1.0. The content is the same; references to skills of other plugins now name a role.
- `conventions`: the registry skill and its `conventions.json`. It fills `language` and adds no routing rows of its own: other packs' rows send their files to the `language` role, and a file no row matches is reviewed against it.

### Notes
- Do not enable this pack next to `engineering-paved-path` 2.x: the skills are duplicated, and
  with `engineering-core` beside paved-path the push gate and the insights hook run twice. See
  the README.
