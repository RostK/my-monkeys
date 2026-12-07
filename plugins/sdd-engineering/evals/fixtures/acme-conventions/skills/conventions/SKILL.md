---
name: conventions
description: "Registry of acme-conventions, read by engineering-core. Not a skill for implementation or review work: it holds no coding or review rules. Load it only when resolving conventions as engineering-core:roles describes."
---

# acme-conventions conventions registry

This skill is a pointer for `engineering-core`, not a rubric. Do not apply it to code and do not
list it among the skills you applied.

Registry file: ${CLAUDE_SKILL_DIR}/conventions.json

Pass that path to `engineering-core`'s `scripts/resolve-conventions.mjs` as
`--pack acme-conventions=<path>`. Do not read or copy the file's content yourself.

It fills `frontend-architecture` with `acme-conventions:acme-ui`.
