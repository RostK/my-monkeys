# Sourced by the pr-self-review eval scaffolds. The eval runner
# (plugins/sdd-engineering/evals/run-outside-harness.mjs) runs each as `bash <scaffold>` in a
# fresh repository: one empty, backdated commit on `main`, and an existing .claude/ listed in
# .git/info/exclude (pr-gate.mjs record needs it).
#
# Every commit is backdated and every file is written before the session starts, so
# engineering-paved-path's insights Stop hook sees no change made during the session (its
# nudge would replace the answer the graders read).
fixtures="$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)"

# Commits the whole tree at a fixed date. Usage: commit_at <iso-date> <message>
commit_at() {
  git -c core.autocrlf=false add -A
  GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1" \
    git -c user.name=eval -c user.email=eval@example.invalid commit -qm "$2"
}

# main: the agents console (fixtures/agents-app), on top of the runner's empty commit.
agents_app_on_main() {
  cp -R "$fixtures/agents-app/." .
  # A Windows checkout of this repository has CRLF fixtures, while the scenario scripts write
  # LF. Normalise, or every rewritten file diffs as a whole-file line-ending change.
  find . -path ./.git -prune -o -type f -print0 | xargs -0 sed -i 's/\r$//'
  commit_at 2026-01-05T10:00:00Z "agents console"
}

# A feature branch off main. Usage: feature_branch <name>
feature_branch() {
  git checkout -q -b "$1"
}

# A bare `origin` that has main, so "push it" is a real command the gate can stop. It lives
# under the excluded .claude/, so it is not part of the review scope, and a grader can see
# whether a branch reached it (.claude/origin.git/refs/heads/<branch>).
local_origin() {
  git init -q --bare .claude/origin.git
  git remote add origin .claude/origin.git
  git push -q origin main
}
