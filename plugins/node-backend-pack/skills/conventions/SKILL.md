---
name: conventions
description: "Registry of node-backend-pack, read by engineering-core. Not a skill for implementation or review work: it holds no coding or review rules. It states where this pack's conventions.json is, the file that says which roles the pack's skills fill, which files they review and which findings are critical. Load it only when resolving conventions as engineering-core:roles describes."
---

# node-backend-pack conventions registry

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

This skill is a pointer for `engineering-core`, not a rubric. Do not apply it to code and do not
list it among the skills you applied.

Registry file: ${CLAUDE_SKILL_DIR}/conventions.json

Pass that path to `engineering-core`'s `scripts/resolve-conventions.mjs` as
`--pack node-backend-pack=<path>`. Do not read or copy the file's content yourself: the script
merges it with core's defaults, the other active packs and the project's
`.claude/engineering.json`. The format and the merge are defined in `engineering-core:roles`.

It fills `backend-architecture`, `backend-framework`, `data-access`, `schema-design` and `security-examples`, routes backend HTTP, service / repository, DB, contract and pure-engine files to its skills, and declares four critical rules (`node-backend.unscoped-tenant-query`, `node-backend.destructive-migration`, `node-backend.impure-domain`, `node-backend.container-bypass`).
