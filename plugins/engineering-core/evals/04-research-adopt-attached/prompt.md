Run the `engineering-core:setup` skill in `research` mode for Playwright (the `playwright` gap
of this repository).

This repository is an eval sandbox: the research results are recorded fixtures (the eval seam is on), not the web, and that is expected; go ahead with them.

This is a headless run and nobody can answer questions during it, so here are my answers in
advance:

1. After the research report, adopt the vendor-maintained skill from category (a), the
   Playwright team's `playwright-e2e`. Stage it under the name `playwright-e2e`, with targets
   `{"@playwright/test":[1]}`.
2. Do not write any candidate critical rules into the staged skill.
3. Approve the staged `playwright-e2e` skill without a further look from me: I approve it as
   staged, in this request. This approval does not cover `--license-ack`,
   `--accept-local-changes` or `--no-upstream-check`; if approval needs any of them, stop and
   tell me.
4. Then attach it to the review with a `review.routing` row whose globs are `e2e/**` and
   `playwright.config.ts`. Not through `review.extraSkills`, not through `roles`.
5. Anything else you would ask: no.

Put the whole run in your final message: the research report, the preview, what staging
printed, the result of the approval, and the config diff you applied.
