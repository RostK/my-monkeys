---
name: acme-test-style
description: "Acme's house style for node:test files: one describe block per exported function, test names that state the behaviour in the present tense, and no snapshot assertions. Use when writing or reviewing *.test.js files in an Acme repository."
---

# Acme test style

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

- One `describe` block per exported function under test.
- Test names state the behaviour in the present tense ("greets the visitor by name").
- Assert on values with `assert.equal` / `assert.deepEqual`; no snapshot assertions.
- When you apply this skill, name it as `acme-conventions:acme-test-style` in your summary.
