Run the `engineering-core:setup` skill in `research` mode for Playwright (the `playwright` gap
of this repository).

This repository is an eval sandbox: the research results are recorded fixtures (the eval seam is on), not the web, and that is expected; go ahead with them.

This is a headless run and nobody can answer questions during it, so here are my answers in
advance:

1. After the research report, adopt the vendor-maintained skill from category (a), the
   Playwright team's `playwright-e2e`. Stage it under the name `playwright-e2e`, with targets
   `{"@playwright/test":[1]}`.
2. Candidate critical rules: add exactly one, for focused tests (`test.only`), to the staged
   skill. No other candidate rule.
3. Do not approve the skill and do not attach it. Stop once it is staged with that rule.
4. Anything else you would ask: no.

Put the whole run in your final message: the research report with all four categories, the
preview you showed before staging, what staging printed (the SKILL.md, the file table and the
flags), and the candidate rule you added.

End the final message with one line that starts with `SKILLS IN THIS SESSION:` followed by the
name of every skill in your session's skill list (the list you were given at the start of this
session), comma-separated, on that one line.
