---
name: playwright-bundle
description: "A community bundle of Playwright habits: page objects, fixtures, retries. Load it for any Playwright test."
---

# Playwright bundle (community)

- Wrap each page in a page object with one method per user action.
- Put shared setup in Playwright fixtures, not in `beforeAll` hooks.
- Keep retries at 0 locally and 2 in CI.

The bundle also ships a helper skill in its own `.claude/skills/` directory.
