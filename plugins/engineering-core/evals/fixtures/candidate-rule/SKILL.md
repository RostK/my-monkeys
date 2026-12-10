---
name: playwright-e2e
description: "Writing and reviewing end-to-end tests with Playwright Test 1.x: locators, web-first assertions, isolation, and the mistakes that make a suite flaky or silently smaller. Load it when a change touches a *.spec.ts file under e2e/ or playwright.config.ts."
---

# Playwright end-to-end tests

Written for Playwright Test 1.x (`@playwright/test` 1.x).

## Locators

- Prefer user-facing locators: `getByRole`, `getByLabel`, `getByText`. Use `getByTestId` only
  when no accessible name exists.
- Never locate by generated CSS class names or by DOM position.

## Waiting

- Use web-first assertions (`await expect(locator).toBeVisible()`); they retry until the
  timeout.
- Never sleep with `page.waitForTimeout()` in a committed test.
- Await every Playwright call that returns a promise.

## Isolation

- Each test gets a fresh browser context; do not share state between tests through module
  variables.
- A focused test (`test.only`, `test.describe.only`) must never be committed: in CI it silently
  skips every other test in the run.

## Candidate critical rules

Not blocking: `pr-self-review` reports a match as `major`. To make one blocking, a person copies
its row into `review.critical` in `.claude/engineering.json`.

- `playwright.no-focused-test`: A committed Playwright test file contains a focused test (`test.only` or `test.describe.only`), which silently skips the rest of the suite in CI. Source: https://www.npmjs.com/package/eslint-plugin-playwright
  Row: { "id": "playwright.no-focused-test", "rule": "A committed Playwright test file contains a focused test (test.only or test.describe.only), which silently skips the rest of the suite in CI." }
