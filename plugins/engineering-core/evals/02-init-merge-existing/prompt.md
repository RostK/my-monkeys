We already have a `.claude/engineering.json`. Run the `engineering-core:setup` skill in `init`
mode to fill in what is missing.

This is a headless run and nobody can answer questions during it, so here are my answers in
advance:

- Section `packs`/`roles`: yes, apply it. No role overrides.
- Section `review`: yes, apply it.
- The setup commands (`sdd.worktrees.setup`): no, do not write them.
- The rest of section `sdd`: no, decline it.
- Section `insights`: no, decline it.
- Anything else you would ask (changing a key I set, installing a pack, accepting a gap,
  researching a gap): no.

Put the whole run in your final message: each section's proposal as you showed it, what you
wrote, and the summary with the gap report.
