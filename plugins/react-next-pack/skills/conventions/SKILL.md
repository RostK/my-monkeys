---
name: conventions
description: "Registry of react-next-pack, read by engineering-core. Not a skill for implementation or review work: it holds no coding or review rules. It states where this pack's conventions.json is, the file that says which roles the pack's skills fill, which files they review and which findings are critical. Load it only when resolving conventions as engineering-core:roles describes."
---

# react-next-pack conventions registry

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

This skill is a pointer for `engineering-core`, not a rubric. Do not apply it to code and do not
list it among the skills you applied.

Registry file: ${CLAUDE_SKILL_DIR}/conventions.json

Pass that path to `engineering-core`'s `scripts/resolve-conventions.mjs` as
`--pack react-next-pack=<path>`. Do not read or copy the file's content yourself: the script
merges it with core's defaults, the other active packs and the project's
`.claude/engineering.json`. The format and the merge are defined in `engineering-core:roles`.

It fills `frontend-architecture`, `frontend-framework`, `ui-testing` and `security-examples`, routes UI files and UI tests to its skills (and UI files to the `language` role), and declares the critical rule `react-next.server-secret-in-client-graph`.
