#!/usr/bin/env node
// Stop hook for the engineering-insights skill.
//
// The `Stop` event fires after EVERY turn, and there is no "session ended" event
// that can still make Claude act — so this nudges at most ONCE per session via two
// irreducible guards:
//   1. stop_hook_active — don't re-fire within the same stop sequence (anti-loop);
//   2. a per-session marker file — fire only the first time, not once per turn.
// On that single firing it blocks the stop and asks Claude to run /engineering-insights
// (a hook can't invoke a skill directly — it injects the instruction; Claude acts on it).
//
// It also stays quiet while the session has changed nothing, judged against the
// session's OWN START (the first timestamp in its transcript), not against HEAD or the
// state at some earlier stop. In a git repo the session changed code when a file git
// reports as modified or untracked was written after that start, or a commit on a local
// branch (or HEAD) was made since it. So work counts even once committed, or committed
// on a branch the session then left; a pull, a checkout, or work-in-progress that
// predates the session does not. A quiet stop writes no marker, so the nudge stays
// available for a later stop that does follow a change. Outside a git repo, with no
// readable start time, or if git fails, it nudges once as before. It cannot tell which
// session wrote a file or made a commit, so another session working in the same repo at
// the same time can set it off: a spare nudge, never a missed one.
//
// Config (SPEC-04), through the project config reader (../../../scripts/engineering-config.mjs):
//   insights.nudge  / INSIGHTS_NUDGE   false → never nudge (checked before anything else).
//   insights.target / INSIGHTS_TARGET  learnings | file | rules | adr; the message names it.
//   insights.path   / INSIGHTS_FILE    the file or directory for the target. INSIGHTS_FILE
//                                      applies to the `learnings` target only, as before.
// With no config file and no env vars the nudge names each touched module's LEARNINGS.md.
// If the reader cannot be loaded, INSIGHTS_FILE and the defaults apply.
//
// Every run appends one line to engineering-insights-<session>.log in the temp directory:
// the time and what the hook did (off, loop, already-nudged, unchanged, nudged). When a
// session seems to be nudged more than once, that file says whether the hook did it.
//
// Registered as a Stop hook (via the plugin's hooks/hooks.json). Never breaks the
// session: every path exits 0.

import { appendFileSync, closeSync, existsSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

/** { nudge, target, path, projectRoot }: the effective insights settings. */
async function readSettings(projectDir) {
  try {
    const reader = await import(new URL("../../../scripts/engineering-config.mjs", import.meta.url).href);
    const config = reader.resolveConfig({ projectDir });
    reader.writeDiagnostics(config, { prefix: "engineering-insights", sections: ["insights"] });
    return {
      nudge: config.values["insights.nudge"],
      target: config.values["insights.target"],
      path: config.values["insights.path"],
      projectRoot: config.projectRoot,
    };
  } catch {
    return { nudge: true, target: "learnings", path: process.env.INSIGHTS_FILE || "LEARNINGS.md", projectRoot: projectDir };
  }
}

/** The instruction for the effective target (SPEC-04 AC-28). */
function nudgeText({ target, path, projectRoot }) {
  const shown = (p) => {
    const rel = relative(projectRoot, p);
    return rel && !rel.startsWith("..") ? rel.replace(/\\/g, "/") : p;
  };
  const tail =
    `If no code module was touched this session, just confirm there's nothing to capture, ` +
    `then stop.`;
  if (target === "file") {
    if (!path) {
      return (
        `Before stopping, run the /engineering-insights skill. insights.target is "file" but ` +
        `insights.path is not set in .claude/engineering.json: ask the user where to write ` +
        `before writing anything. ${tail}`
      );
    }
    return (
      `Before stopping, run the /engineering-insights skill: re-read ${shown(path)} and append ` +
      `any durable, non-obvious learnings (or confirm nothing met the bar). ${tail}`
    );
  }
  if (target === "rules") {
    return (
      `Before stopping, run the /engineering-insights skill: re-read the rule files in ` +
      `${shown(path)}/ and append any durable, non-obvious learnings to the topic file that fits ` +
      `(or confirm nothing met the bar). ${tail}`
    );
  }
  if (target === "adr") {
    return (
      `Before stopping, run the /engineering-insights skill: record each decision made this ` +
      `session (a choice between alternatives, with its reason) as a new record in ` +
      `${shown(path)}/, and report other learnings in your summary (or confirm nothing met the ` +
      `bar). ${tail}`
    );
  }
  return (
    `Before stopping, run the /engineering-insights skill: re-read each touched ` +
    `module's ${path} and append any durable, non-obvious learnings (or confirm ` +
    `nothing met the bar). ${tail}`
  );
}

/** When the session started: the first timestamp near the head of its transcript; null if unknown. */
function sessionStart(transcriptPath) {
  if (!transcriptPath) return null;
  let fd;
  try {
    fd = openSync(transcriptPath, "r");
    const buf = Buffer.alloc(256 * 1024);
    const n = readSync(fd, buf, 0, buf.length, 0);
    for (const line of buf.toString("utf8", 0, n).split("\n")) {
      try {
        const ts = Date.parse(JSON.parse(line).timestamp ?? "");
        if (!Number.isNaN(ts)) return ts;
      } catch {
        // a header record without a timestamp, or the torn last line of the chunk
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Did the session change code since `start`? true / false, or null when git cannot say. */
function changedSince(cwd, start) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      maxBuffer: 16 * 1024 * 1024,
    });
  try {
    // -z: NUL-separated and unquoted; a rename or copy is followed by its source path.
    // Porcelain paths are relative to the repository root.
    const fields = git("status", "--porcelain", "-z").split("\0");
    let root = null;
    for (let i = 0; i < fields.length; i++) {
      const entry = fields[i];
      if (entry.length < 4) continue;
      if (entry[0] === "R" || entry[0] === "C") i++;
      root ??= git("rev-parse", "--show-toplevel").trim();
      try {
        if (statSync(join(root, entry.slice(3))).mtimeMs >= start) return true;
      } catch {
        // deleted: there is no mtime to date it by
      }
    }
    // Whole seconds, as git dates are; flooring keeps a commit in the start's own second.
    const since = new Date(Math.floor(start / 1000) * 1000).toISOString().replace(".000Z", "Z");
    return git("log", "--branches", "HEAD", `--since=${since}`, "-1", "--format=%H").trim() !== "";
  } catch {
    return null;
  }
}

try {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const safe = String(input.session_id || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_");
  /** Records what this run did, then leaves quietly. The log is a diagnostic: it never fails the hook. */
  const note = (outcome) => {
    try {
      appendFileSync(join(tmpdir(), `engineering-insights-${safe}.log`), `${new Date().toISOString()} ${outcome}\n`);
    } catch {
      // no log, same behaviour
    }
  };
  const quiet = (outcome) => {
    note(outcome);
    process.exit(0);
  };
  const settings = await readSettings(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  if (!settings.nudge) quiet("off"); // insights.nudge: false
  if (input.stop_hook_active === true) quiet("loop"); // anti-loop

  const marker = join(tmpdir(), `engineering-insights-${safe}.nudged`);
  if (existsSync(marker)) quiet("already-nudged"); // already nudged this session

  const start = sessionStart(input.transcript_path);
  const changed = start === null ? null : changedSince(input.cwd || process.cwd(), start);
  if (changed === false) quiet("unchanged"); // nothing to capture yet; the nudge stays available
  writeFileSync(marker, "1");
  note("nudged");

  process.stdout.write(
    JSON.stringify({
      decision: "block",
      reason: "Capture engineering insights before stopping.",
      hookSpecificOutput: {
        hookEventName: "Stop",
        additionalContext: nudgeText(settings),
      },
    }),
  );
} catch {
  // never block a stop on a hook error
}
process.exit(0);
