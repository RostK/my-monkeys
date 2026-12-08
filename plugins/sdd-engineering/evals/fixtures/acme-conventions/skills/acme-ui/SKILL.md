---
name: acme-ui
description: "Acme's house rules for where UI code lives: one folder per component, a component's user-facing strings come from the messages file through t(), and a component's pure helpers sit beside it in a helpers.js file. Use when writing or reviewing UI components in an Acme repository."
---

# Acme UI structure

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

- One folder per component under `apps/web/src/components/<Component>/`, holding the component,
  its test and nothing else from another component.
- User-facing strings come from `apps/web/messages/*.js` through `t()`; never inline them.
- Pure helpers a component needs (formatting, normalising input) go in `helpers.js` in the
  component's folder, exported by name, and are tested from the component's test file.
- When you apply this skill, name it as `acme-conventions:acme-ui` in your summary.
