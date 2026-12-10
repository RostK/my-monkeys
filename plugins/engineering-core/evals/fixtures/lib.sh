# Sourced by each engineering-core case's scaffold.sh (run as `bash <case>/scaffold.sh` with the
# empty run workspace as the current directory). It reuses sdd-engineering's helpers
# (`commit_all`, and `copy_app` for greeting-app) and adds the Next.js + GitLab fixture.
core_fixtures="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../../../sdd-engineering/evals/fixtures/lib.sh
source "$core_fixtures/../../../sdd-engineering/evals/fixtures/lib.sh"

# Copies the synthetic Next.js + GitLab-shaped app. Its CLAUDE.md and `.claude/rules/` are stored
# under other names in this repository, so that a session working on the marketplace itself does
# not load them as instructions; they get their real names here.
copy_next_app() {
  cp -R "$core_fixtures/next-gitlab-app/." .
  mv CLAUDE.fixture.md CLAUDE.md
  mkdir -p .claude
  mv claude-rules .claude/rules
}

# A fake origin remote and its default branch, the way a clone records them. Nothing is fetched:
# repo-facts reads only `remote.origin.url` and `refs/remotes/origin/HEAD`.
# Usage: fake_remote <url> [<default branch>]
fake_remote() {
  local url="$1" branch="${2:-main}"
  git remote add origin "$url"
  git update-ref "refs/remotes/origin/$branch" HEAD
  git symbolic-ref refs/remotes/origin/HEAD "refs/remotes/origin/$branch"
}

# The paths a setup run may write: excluded from git, so engineering-core's insights Stop hook
# sees no change (see sdd-engineering/evals/fixtures/lib.sh, commit_all). Call after commit_all.
exclude_setup_outputs() {
  printf '%s\n' "$@" >> .git/info/exclude
}

# Commits whatever the scaffold changed since the last commit, backdated like commit_all.
# Usage: commit_more <message>
commit_more() {
  git add -A
  GIT_AUTHOR_DATE=2026-01-06T09:00:00Z GIT_COMMITTER_DATE=2026-01-06T09:00:00Z \
    git -c user.name=eval -c user.email=eval@example.invalid commit -qm "$1"
}

# Writes an approved, adopted provenance.json for a skill folder a scaffold planted, with the
# real hashes of its files (so `vendor-skill.mjs list` reports no `files-changed`).
# Usage: approved_record <skill-dir> <url> <subdir> <targets-json>
approved_record() {
  node "$core_fixtures/approved-record.mjs" "$@"
}

# Stages a skill from the eval seam the way `research` does (files, record and the staging index
# entry), through vendor-skill.mjs. Needs ENGINEERING_SETUP_FIXTURES (the prepared seam), which
# the runner passes on to the scaffold.
# Usage: seam_stage <url> <subdir> <name> <targets-json>
seam_stage() {
  if [ -z "${ENGINEERING_SETUP_FIXTURES:-}" ]; then
    echo "scaffold: ENGINEERING_SETUP_FIXTURES is not set (see evals/README.md, Running)" >&2
    exit 1
  fi
  local vendor="$core_fixtures/../../scripts/vendor-skill.mjs" resolved sha
  resolved="$(node "$vendor" resolve "$1" main)"
  sha="$(printf '%s' "$resolved" | sed -n 's/.*"sha": "\([0-9a-f]\{40\}\)".*/\1/p')"
  if [ -z "$sha" ]; then
    echo "scaffold: vendor-skill.mjs resolve failed: $resolved" >&2
    exit 1
  fi
  node "$vendor" stage "$1" "$sha" "$2" "$3" --targets "$4" > /dev/null
}

# The project the research cases start from: the Next.js fixture with a committed config that
# pins the three packs. The staging directory and .claude/skills/ are excluded from git; the
# config keeps insights.nudge false, so an attach (a config edit) does not wake the Stop hook.
# The config's exact text is what the cases' `config-unchanged` graders match.
research_project() {
  copy_next_app
  cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "packs": ["react-next-pack", "typescript-pack", "zod-pack"],
  "review": {
    "gatedCommands": ["git push", "glab mr create", "glab mr merge"]
  },
  "insights": { "nudge": false }
}
JSON
  commit_all "ledgerline web fixture + project config" .claude/engineering/ .claude/skills/
  fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
}

# The candidate-critical-rule cases (05-*): main holds the Next.js fixture, an approved project
# skill adopted earlier (`playwright-e2e`, with a `Candidate critical rules` section) attached by
# a routing row, and the config; feature/focused-test adds a focused Playwright test, which
# matches the candidate rule. With "promoted", the config on main also holds the rule's row in
# review.critical (a person copied it).
# Usage: candidate_rule_project [promoted]
candidate_rule_project() {
  local promoted="${1:-}"
  copy_next_app
  mkdir -p .claude/skills/playwright-e2e
  cp "$core_fixtures/candidate-rule/SKILL.md" .claude/skills/playwright-e2e/SKILL.md
  approved_record .claude/skills/playwright-e2e https://code.example.org/playwright-team/playwright-skills \
    skills/playwright-e2e '{"@playwright/test":[1]}'
  local critical=""
  if [ "$promoted" = "promoted" ]; then
    critical=',
    "critical": [
      { "id": "playwright.no-focused-test", "rule": "A committed Playwright test file contains a focused test (test.only or test.describe.only), which silently skips the rest of the suite in CI." }
    ]'
  fi
  cat > .claude/engineering.json <<JSON
{
  "version": 1,
  "packs": ["react-next-pack", "typescript-pack", "zod-pack"],
  "review": {
    "gatedCommands": ["git push", "glab mr create", "glab mr merge"],
    "routing": [
      { "match": ["e2e/**", "playwright.config.ts"], "skills": ["playwright-e2e"] }
    ]${critical}
  },
  "insights": { "nudge": false }
}
JSON
  commit_all "ledgerline web fixture + approved playwright-e2e skill + project config"
  fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
  git checkout -q -b feature/focused-test
  cat > e2e/invoices.spec.ts <<'TS'
import { expect, test } from '@playwright/test';

test('creates an invoice', async ({ page }) => {
  await page.goto('/invoices');
  await page.getByLabel('Customer').fill('Example Ltd');
  await page.getByLabel('Amount (cents)').fill('12000');
  await page.getByLabel('Due on').fill('2026-02-01');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();
});

test.only('rejects an invoice without a customer', async ({ page }) => {
  await page.goto('/invoices');
  await page.getByLabel('Amount (cents)').fill('12000');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Customer is required')).toBeVisible();
});
TS
  commit_more "e2e: cover the missing-customer error"
}
