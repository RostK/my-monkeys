---
name: bundle-helper
description: "Test fixture only (engineering-core setup evals, D-17): a nested skill inside a recorded upstream tree. It has no instructions. Do not load it."
---

# Bundle helper (test fixture)

This file exists so that the recorded upstream contains a `.claude/skills/` directory, which
`vendor-skill.mjs preview` must flag and `stage` must refuse. It has no instructions.
