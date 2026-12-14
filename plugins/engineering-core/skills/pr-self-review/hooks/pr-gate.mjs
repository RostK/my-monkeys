#!/usr/bin/env node
// PreToolUse gate for the pr-self-review skill.
//
// A hook can't invoke a skill directly. So when an outbound command (git push /
// gh pr create / gh pr merge) is attempted while the diff is UN-REVIEWED, STALE,
// or BLOCKED by a critical finding, this hook stops the command and tells Claude
// to run /pr-self-review first. On a fresh, clean review the command goes through.
//
// Registration: a `PreToolUse` hook with matcher `Bash|PowerShell` in the plugin's
// hooks/hooks.json. Both tools pass the command at `tool_input.command`.
//
// Config (SPEC-04): `review.gate`, `review.baseBranch` and `review.gatedCommands`
// come from the project config reader (../../../scripts/engineering-config.mjs),
// which applies env > .claude/engineering.json > default. Env vars are read from the
// environment Claude Code was started with (a prefix on the gated command itself has
// no effect: the hook is not a child of that command). A broken config file prints
// one stderr line per problem and falls back per key; it never blocks by itself. If
// the reader cannot be loaded at all, the env vars and the defaults below apply.
//
// Mode: `review.gate` / PR_SELF_REVIEW_GATE.
//   enforce  the default (unset or empty): the command is denied.
//   ask      the user is asked to confirm, with the same reason text.
//   off      every command is allowed; the hook exits before reading stdin or
//            running git.
//   An unrecognised value behaves as `enforce` and prints one warning on stderr.
//
// Base: `review.baseBranch` / PR_SELF_REVIEW_BASE when set; otherwise the first of
// `main`, `origin/main` and the branch refs/remotes/origin/HEAD points to that
// resolves to a commit. When nothing resolves the gate says so (deny / ask) instead
// of allowing.
//
// Gated commands: `review.gatedCommands` / PR_GATE_COMMANDS, default `git push`,
// `gh pr create`, `gh pr merge`. Setting it replaces the list; [] gates nothing.
//
// Scope: identified by content, not by diff text. A sha256 over the merge-base of
// the base and HEAD plus, for every path that differs from that merge-base in the
// working tree or is untracked and not ignored, the path and the git blob id of
// its current content (or a deletion marker). Committing reviewed changes
// unchanged therefore keeps the review valid; any content change makes it stale.
// Computing it only reads: no index, working-tree, ref or object-store write.
//
// State: <git-dir>/claude/pr-self-review-state.json, where <git-dir> is what
// `git rev-parse --git-dir` gives for the project directory, so each worktree has
// its own and nothing is written in the working tree. The skill writes it through
// this script's `record` mode, so the hash algorithm lives in ONE place and cannot
// drift between writer and reader. The old .claude/.pr-self-review-state.json is
// neither read nor written.
//
// Matching: a gated command matches only at a command position (see
// COMMAND_POSITION), with git's own options allowed before the subcommand
// (`git -C <dir> push`). `git push` inside an argument, handed as a string to
// another shell (`bash -c "git push"`), or run through a wrapper (`sudo`, `env`,
// `xargs`) is not gated: a guardrail, not a lock.
//
// Fail-open: any unexpected error of the hook's own exits 0, so a hook bug never
// hard-bricks pushing.

import { readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync, readlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();

const MODES = ["off", "ask", "enforce"];
const DEFAULT_MODE = "enforce";

// A command position: the start of the string or a shell separator
// (`;`, `&`, `&&`, `|`, `||`, `(`, `$(`, a backtick, a newline), then optional
// whitespace, then any number of NAME=value assignments.
// Kept as one constant: the configurable gated list (SPEC-04) reuses it.
// After the separator, shell words that are themselves followed by a command may
// stand before it: `then`, `do`, `else`, `time`, `!` and `{` (as in
// `if ok; then git push; fi` or `{ git push; }`). They count only at a command
// position, so the same words inside an argument change nothing.
const COMMAND_POSITION =
  "(?:^|\\$\\(|[;&|(`\\n])\\s*(?:(?:then|do|else|time|!|\\{)\\s+)*" +
  "(?:[A-Za-z_][A-Za-z0-9_]*=(?:\"[^\"]*\"|'[^']*'|[^\\s\"'])*\\s+)*";

// git's own options may sit between `git` and the subcommand: `git -C <dir> push`,
// `git -c key=value push`, `git --no-pager push`. The ones listed by name take
// their value as a separate word; any other word starting with `-` is one option.
const GIT_GLOBAL_OPTIONS =
  "(?:\\s+(?:(?:-C|-c|--git-dir|--work-tree|--namespace|--super-prefix|--config-env)\\s+" +
  "(?:\"[^\"]*\"|'[^']*'|\\S+)|-\\S+))*";

// Outbound commands that must not ship un-reviewed code, used when the config reader
// cannot be loaded. Kept equal to the reader's default.
const DEFAULT_GATED_COMMANDS = ["git push", "gh pr create", "gh pr merge"];

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One matcher per gated command: its tokens in sequence, at a command position. */
function buildGated(commands) {
  return commands
    .map((command) => command.trim().split(/\s+/).filter(Boolean))
    .filter((tokens) => tokens.length > 0)
    .map(([program, ...rest]) => {
      const options = program === "git" ? GIT_GLOBAL_OPTIONS : "";
      const tokens = [escapeRegExp(program) + options, ...rest.map(escapeRegExp)];
      const last = rest.length ? rest[rest.length - 1] : program;
      const end = /\w$/.test(last) ? "\\b" : "(?=\\s|$)";
      return new RegExp(COMMAND_POSITION + tokens.join("\\s+") + end);
    });
}

/**
 * The config reader, loaded lazily. A missing or broken copy does not turn the gate off: the
 * caller falls back to the environment variables and the defaults, so the gate stays on.
 */
async function loadReader() {
  try {
    return await import(new URL("../../../scripts/engineering-config.mjs", import.meta.url).href);
  } catch {
    return null;
  }
}

/**
 * The gate's settings: { mode, base, baseSource, commands }. Prints the config's
 * diagnostics for the review section (and for the file as a whole) on stderr.
 */
async function readSettings() {
  const reader = await loadReader();
  let config = null;
  if (reader) {
    try {
      config = reader.resolveConfig({ projectDir: PROJECT_DIR });
      reader.writeDiagnostics(config, { prefix: "pr-self-review", sections: ["review"] });
    } catch {
      config = null;
    }
  }
  if (config) {
    return {
      mode: config.values["review.gate"],
      base: config.values["review.baseBranch"],
      baseSource: config.source["review.baseBranch"] === "file" ? `review.baseBranch in ${config.configFile}` : "PR_SELF_REVIEW_BASE",
      commands: config.values["review.gatedCommands"],
    };
  }
  // Fallback without the reader: env and built-in defaults only.
  const raw = (process.env.PR_SELF_REVIEW_GATE || "").trim();
  let mode = DEFAULT_MODE;
  if (raw && MODES.includes(raw.toLowerCase())) mode = raw.toLowerCase();
  else if (raw) {
    process.stderr.write(
      `pr-self-review: PR_SELF_REVIEW_GATE=${JSON.stringify(raw)} is not one of off, ask, enforce; using enforce.\n`,
    );
  }
  return {
    mode,
    base: (process.env.PR_SELF_REVIEW_BASE || "").trim() || null,
    baseSource: "PR_SELF_REVIEW_BASE",
    commands: DEFAULT_GATED_COMMANDS,
  };
}

function gitIn(cwd, args, input) {
  return execFileSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
}

/** The repository the project directory is in, or null when it is not in one. */
function locateRepo() {
  try {
    const [gitDir, top] = gitIn(PROJECT_DIR, ["rev-parse", "--absolute-git-dir", "--show-toplevel"])
      .split(/\r?\n/);
    if (!gitDir || !top) return null;
    return {
      top,
      stateFile: join(gitDir, "claude", "pr-self-review-state.json"),
      git: (args, input) => gitIn(top, args, input),
    };
  } catch {
    return null;
  }
}

function isCommit(repo, ref) {
  if (ref.startsWith("-")) return false;
  try {
    repo.git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

const SET_BASE_HINT =
  "Set review.baseBranch in .claude/engineering.json (or PR_SELF_REVIEW_BASE, in the " +
  "environment Claude Code is started with) to the branch this work merges into, then retry.";

/** `{ base }`, or `{ reason }` when no base resolves to a commit. */
function resolveBase(repo, settings) {
  const configured = settings.base;
  if (configured) {
    if (isCommit(repo, configured)) return { base: configured };
    return {
      reason:
        `PR Self-Review: base not found. ${settings.baseSource} is "${configured}", which does not ` +
        `resolve to a commit in this repository. ${SET_BASE_HINT}`,
    };
  }
  for (const ref of ["main", "origin/main"]) {
    if (isCommit(repo, ref)) return { base: ref };
  }
  let originHead = "";
  try {
    originHead = repo.git(["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]).trim();
  } catch { /* no remote default branch recorded */ }
  if (originHead && isCommit(repo, originHead)) return { base: originHead };
  return {
    reason:
      "PR Self-Review: base not found. None of `main`, `origin/main` and the remote's default " +
      `branch (refs/remotes/origin/HEAD) resolves to a commit in this repository. ${SET_BASE_HINT}`,
  };
}

/** The git blob id of `content` (used where `git hash-object` cannot be: links, odd paths). */
function blobId(content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
}

// Identity of the review scope. Returns `{ hash, base }`, with hash "" when there
// is nothing to review, or `{ reason }` when the scope cannot be determined.
function currentScope(repo, settings) {
  const resolved = resolveBase(repo, settings);
  if (resolved.reason) return resolved;
  const { base } = resolved;

  let mergeBase = "";
  try { mergeBase = repo.git(["merge-base", base, "HEAD"]).trim(); } catch { /* none */ }
  if (!mergeBase) {
    return {
      reason:
        `PR Self-Review: base not usable. "${base}" and HEAD have no common commit (or HEAD has ` +
        `no commit yet), so the changes to review cannot be determined. ${SET_BASE_HINT}`,
    };
  }

  // Committed, staged and unstaged changes are one list: the working tree against the merge-base.
  const paths = new Set();
  const changed = repo.git(["diff", "--name-status", "-z", "--no-renames", mergeBase, "--"]).split("\0");
  for (let i = 0; i + 1 < changed.length; i += 2) paths.add(changed[i + 1]);
  for (const path of repo.git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0")) {
    if (path) paths.add(path);
  }
  if (paths.size === 0) return { hash: "", base };

  const ids = new Map();
  const files = [];
  for (const path of paths) {
    const full = join(repo.top, path);
    let stat = null;
    try { stat = lstatSync(full); } catch { /* gone from the working tree */ }
    if (!stat) ids.set(path, "D");
    else if (stat.isSymbolicLink()) ids.set(path, blobId(readlinkSync(full)));
    else if (stat.isDirectory()) {
      // A submodule or a nested repository: its checked-out commit stands for its content.
      let commit = "";
      try { commit = gitIn(full, ["rev-parse", "HEAD"]).trim(); } catch { /* not a repo */ }
      ids.set(path, `S:${commit}`);
    } else if (path.includes("\n")) ids.set(path, blobId(readFileSync(full)));
    else files.push(path);
  }
  if (files.length > 0) {
    // One call, no -w: nothing is written to the object store.
    const out = repo.git(["hash-object", "--stdin-paths"], files.join("\n") + "\n").split(/\r?\n/);
    files.forEach((path, i) => {
      if (!out[i]) throw new Error(`no blob id for ${path}`);
      ids.set(path, out[i]);
    });
  }

  const hash = createHash("sha256").update(mergeBase);
  for (const path of [...ids.keys()].sort()) hash.update(`\0${path}\0${ids.get(path)}`);
  return { hash: hash.digest("hex"), base };
}

/**
 * A review recorded against another base than the gate's: `{ below }` when that base is a
 * commit that contains the gate's base, is not HEAD itself, and the recorded hash is the
 * current scope against it and is not empty; otherwise null. `below` is the number of commits
 * between the gate's base and the record's base, which the review did not cover.
 */
function stackedScope(repo, settings, state, gateBase) {
  try {
    if (!isCommit(repo, state.base)) return null;
    const sha = (ref) => repo.git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim();
    if (sha(state.base) === sha("HEAD")) return null;
    // Throws (exit 1) when the gate's base is not an ancestor of the record's base.
    repo.git(["merge-base", "--is-ancestor", gateBase, state.base]);
    const scope = currentScope(repo, { ...settings, base: state.base, baseSource: "the review record" });
    if (scope.reason || scope.hash === "" || scope.hash !== state.reviewedDiffHash) return null;
    const below = parseInt(repo.git(["rev-list", "--count", `${gateBase}..${state.base}`]).trim(), 10);
    return { below: Number.isFinite(below) ? below : 0 };
  } catch {
    return null;
  }
}

// ---- record mode: the skill persists its verdict here (single source of the hash) ----
function record(argv, settings) {
  const repo = locateRepo();
  if (!repo) {
    process.stderr.write(`pr-self-review: not a git repository: ${PROJECT_DIR}. Nothing recorded.\n`);
    return 1;
  }
  const scope = currentScope(repo, settings);
  if (scope.reason) {
    process.stderr.write(`${scope.reason} Nothing recorded.\n`);
    return 1;
  }
  const flag = (name, def) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
  };
  // A verdict the gate cannot read must never be stored as clean: refuse it instead.
  const rawVerdict = flag("--verdict", "clean");
  const rawCriticals = flag("--criticals", "0");
  if (rawVerdict !== "clean" && rawVerdict !== "blocked") {
    process.stderr.write(
      `pr-self-review: --verdict must be "clean" or "blocked", got ${JSON.stringify(rawVerdict)}. Nothing recorded.\n`,
    );
    return 1;
  }
  if (!/^\d+$/.test(rawCriticals)) {
    process.stderr.write(
      `pr-self-review: --criticals must be a whole number, got ${JSON.stringify(rawCriticals)}. Nothing recorded.\n`,
    );
    return 1;
  }
  const criticals = parseInt(rawCriticals, 10);
  const verdict = rawVerdict === "blocked" || criticals > 0 ? "blocked" : "clean";
  let head = "";
  try { head = repo.git(["rev-parse", "HEAD"]).trim(); } catch { /* no commit */ }
  const state = {
    reviewedDiffHash: scope.hash,
    verdict,
    criticalCount: criticals,
    base: scope.base,
    head,
    reviewedAt: new Date().toISOString(),
  };
  mkdirSync(dirname(repo.stateFile), { recursive: true });
  writeFileSync(repo.stateFile, JSON.stringify(state, null, 2) + "\n");
  process.stdout.write(
    `pr-self-review: recorded verdict=${state.verdict} criticals=${state.criticalCount} ` +
      `base=${state.base} hash=${state.reviewedDiffHash.slice(0, 12) || "(empty)"}\n`,
  );
  return 0;
}

// ---- hash mode: print the current scope hash (debugging) ----
function printHash(settings) {
  const repo = locateRepo();
  if (!repo) {
    process.stderr.write(`pr-self-review: not a git repository: ${PROJECT_DIR}\n`);
    return 1;
  }
  const scope = currentScope(repo, settings);
  if (scope.reason) {
    process.stderr.write(`${scope.reason}\n`);
    return 1;
  }
  process.stdout.write(scope.hash + "\n");
  return 0;
}

// ---- hook mode (default): PreToolUse gate ----
/** Emit the decision for the mode: "deny" in `enforce`, "ask" in `ask`. */
function decide(mode, reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: mode === "ask" ? "ask" : "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
}

function hook(settings) {
  // The mode comes first: `off` returns before stdin is read or git is run.
  const { mode } = settings;
  if (mode === "off") return;

  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const command = String(input?.tool_input?.command || "");
  if (!buildGated(settings.commands).some((re) => re.test(command))) return; // not gated → allow

  const repo = locateRepo();
  if (!repo) return; // not in a git repository: nothing to review

  const scope = currentScope(repo, settings);
  if (scope.reason) return decide(mode, scope.reason);
  if (scope.hash === "") return; // nothing to review → allow

  if (!existsSync(repo.stateFile)) {
    return decide(
      mode,
      "PR Self-Review required before shipping. Run the /pr-self-review skill " +
        "on the current diff, then retry this command.",
    );
  }

  let state = null;
  try { state = JSON.parse(readFileSync(repo.stateFile, "utf8")); } catch { /* unreadable */ }
  if (!state || typeof state !== "object") {
    return decide(mode, "PR Self-Review state is missing or unreadable. Re-run /pr-self-review, then retry.");
  }

  if (state.reviewedDiffHash !== scope.hash) {
    // The review may be fresh and only measured from another base: a stacked branch reviewed
    // with PR_SELF_REVIEW_BASE on the record command alone. A record is not trusted to choose
    // the base (one made against HEAD would hide every commit), so the gate never allows on it.
    // When the record's base sits on top of the gate's base, the review is fresh against it
    // and it covers something, the gate hands the choice to the user: it asks, in every mode.
    if (typeof state.base === "string" && state.base !== "" && state.base !== scope.base) {
      const stacked = stackedScope(repo, settings, state, scope.base);
      if (stacked) {
        if (state.verdict === "blocked") {
          return decide(
            mode,
            `PR Self-Review (against the base "${state.base}") found ${state.criticalCount} critical ` +
              "finding(s). Resolve every critical and re-run /pr-self-review before shipping.",
          );
        }
        return decide(
          "ask",
          `PR Self-Review is clean and fresh, but it was made against the base "${state.base}", ` +
            `not against this gate's base "${scope.base}". It covers the changes since ` +
            `"${state.base}" only: the ${stacked.below} commit(s) between "${scope.base}" and ` +
            `"${state.base}" were not part of it. Approve only if this is a stacked branch and ` +
            `"${state.base}" is the branch it merges into. To stop being asked, set ` +
            "PR_SELF_REVIEW_BASE in the environment Claude Code is started with.",
        );
      }
      return decide(
        mode,
        `PR Self-Review was recorded against the base "${state.base}", and this gate compares ` +
          `against "${scope.base}", so the review does not cover what the gate sees. For a stacked ` +
          "branch, set PR_SELF_REVIEW_BASE in the environment Claude Code is started with (or in a " +
          "settings file's env), not only on the record command; otherwise re-run /pr-self-review " +
          `against "${scope.base}". Then retry this command.`,
      );
    }
    return decide(
      mode,
      "The diff changed since the last PR Self-Review — the review is stale. " +
        "Re-run /pr-self-review on the current diff, then retry this command.",
    );
  }

  if (state.verdict === "blocked") {
    return decide(
      mode,
      `PR Self-Review found ${state.criticalCount} critical finding(s). Resolve every critical ` +
        "and re-run /pr-self-review before shipping. Critical findings block opening/updating " +
        "the PR by design — fix them locally first.",
    );
  }
  // fresh + clean → allow
}

if (process.argv[2] === "record") {
  process.exitCode = record(process.argv.slice(3), await readSettings());
} else if (process.argv[2] === "hash") {
  process.exitCode = printHash(await readSettings());
} else {
  try {
    hook(await readSettings());
  } catch {
    // fail-open: never let a hook bug block the user from pushing
  }
  process.exitCode = 0;
}
