// Drives insights-capture.mjs the way the Stop hook does: a child process, the
// hook's JSON on stdin, a git repo of the test's own as the working folder, a
// transcript whose first timestamp is the session's start, and the temp folder
// (where the per-session marker lives) pointed into the test. Git runs with no
// global or system config, and cannot climb out of the test's folder.
//
//   npm run test:hooks   (node --test plugins/engineering-core/skills/engineering-insights/hooks/insights-capture.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./insights-capture.mjs', import.meta.url));

// The session started a minute ago; everything that predates it is an hour older.
const START = Date.now() - 60_000;
const BEFORE = new Date(START - 3_600_000);
const gitDate = (d) => `${Math.floor(d.getTime() / 1000)} +0000`;

/**
 * A repo whose history predates the session: `app.js` committed on the default branch,
 * and a branch `old` that changes it. Plus a temp folder for the marker and a transcript.
 * Everything is removed when the test ends.
 */
function setup(t, { repo = true, transcript = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'insights-capture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const work = join(root, 'work');
  const temp = join(root, 'temp');
  mkdirSync(work);
  mkdirSync(temp);
  const emptyConfig = join(root, 'gitconfig');
  writeFileSync(emptyConfig, '');
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: emptyConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CEILING_DIRECTORIES: root,
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@t',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@t',
    TMP: temp,
    TEMP: temp,
    TMPDIR: temp,
  };
  // The session running the tests may have these set; the hook must see only the test's.
  for (const name of ['CLAUDE_PROJECT_DIR', 'INSIGHTS_FILE', 'INSIGHTS_NUDGE', 'INSIGHTS_TARGET']) delete env[name];
  const git = (args, extraEnv = {}) =>
    execFileSync('git', args, { cwd: work, env: { ...env, ...extraEnv }, stdio: 'ignore' });
  const old = { GIT_AUTHOR_DATE: gitDate(BEFORE), GIT_COMMITTER_DATE: gitDate(BEFORE) };

  /** Write a file, dated before the session unless `now`. */
  const write = (name, body, { now = false } = {}) => {
    const file = join(work, name);
    writeFileSync(file, body);
    if (!now) utimesSync(file, BEFORE, BEFORE);
  };

  write('app.js', 'export const a = 1;\n');
  if (repo) {
    git(['init', '-q']);
    git(['add', '.']);
    git(['commit', '-q', '-m', 'start'], old);
    git(['switch', '-q', '-c', 'old']);
    // A different size: same size plus a backdated mtime and git trusts its stat cache.
    write('app.js', 'export const a = 10;\n');
    git(['commit', '-q', '-am', 'an older branch'], old);
    git(['switch', '-q', '-']);
    utimesSync(join(work, 'app.js'), BEFORE, BEFORE);
  }

  const transcriptPath = join(root, 'session.jsonl');
  if (transcript) {
    writeFileSync(
      transcriptPath,
      JSON.stringify({ type: 'summary', summary: 'no timestamp here' }) +
        '\n' +
        JSON.stringify({ type: 'user', timestamp: new Date(START).toISOString() }) +
        '\n',
    );
  }

  /** One stop; the nudge text when the hook blocked it, else null. */
  const nudge = (extra = {}, extraEnv = {}) => {
    const run = spawnSync(process.execPath, [SCRIPT], {
      input: JSON.stringify({ session_id: 'session-1', cwd: work, transcript_path: transcriptPath, ...extra }),
      env: { ...env, ...extraEnv },
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, `the hook must exit 0, stderr: ${run.stderr}`);
    if (!run.stdout.includes('"decision":"block"')) return null;
    return JSON.parse(run.stdout).hookSpecificOutput.additionalContext;
  };

  return {
    git,
    write,
    nudge,
    /** Write .claude/engineering.json (dated now, so it also counts as a change). */
    config: (value) => {
      mkdirSync(join(work, '.claude'), { recursive: true });
      writeFileSync(join(work, '.claude', 'engineering.json'), typeof value === 'string' ? value : JSON.stringify(value));
    },
    /** One stop; true when the hook blocked it with the nudge. */
    stop: (extra = {}) => nudge(extra) !== null,
    /** Append entries to the session transcript, one JSON line each. */
    transcript: (...entries) => appendFileSync(transcriptPath, entries.map((e) => JSON.stringify(e) + '\n').join('')),
    /** What each run so far recorded in the session's log, in order. */
    log: () =>
      readFileSync(join(temp, 'engineering-insights-session-1.log'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.split(' ')[1]),
  };
}

test('no code changed: every stop goes through', (t) => {
  const s = setup(t);
  assert.equal(s.stop(), false);
  assert.equal(s.stop(), false);
});

test('work in progress that predates the session is not a change', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2; // WIP\n');
  s.write('scratch.txt', 'notes\n');
  assert.equal(s.stop(), false);
});

test('a tracked file changed in the session: the first stop is nudged, and only the first', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  assert.equal(s.stop(), true);
  assert.equal(s.stop(), false);
});

test('every run records what it did in the session log', (t) => {
  const s = setup(t);
  assert.equal(s.stop(), false);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  assert.equal(s.stop(), true);
  assert.equal(s.stop({ stop_hook_active: true }), false);
  assert.equal(s.stop(), false);
  assert.deepEqual(s.log(), ['unchanged', 'nudged', 'loop', 'already-nudged']);
});

// A background agent launch as the harness writes it, and the notice that ends it.
const launch = (toolUseId, at = Date.now()) => ({
  type: 'user',
  timestamp: new Date(at).toISOString(),
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: 'Async agent launched successfully.' }] },
  toolUseResult: { isAsync: true, status: 'async_launched', agentId: `agent-${toolUseId}` },
});
const notice = (toolUseId) => ({
  type: 'user',
  timestamp: new Date().toISOString(),
  message: {
    role: 'user',
    content: `<task-notification>\n<task-id>agent-${toolUseId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n</task-notification>`,
  },
});

test('while a background agent has no result the hook stays quiet and keeps the nudge', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  s.transcript(launch('toolu_1'), launch('toolu_2'));
  assert.equal(s.stop(), false);
  // One of the two is back: still a wait.
  s.transcript(notice('toolu_1'));
  assert.equal(s.stop(), false);
  // Both are back: this stop is the end of the work, and it gets the one nudge.
  s.transcript(notice('toolu_2'));
  assert.equal(s.stop(), true);
  assert.equal(s.stop(), false);
  assert.deepEqual(s.log(), ['agents-running', 'agents-running', 'nudged', 'already-nudged']);
});

test('an agent that never reported back does not silence the nudge for good, and a request copy is not a launch', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  // Launched four hours ago with no notice since: killed, not running.
  s.transcript(launch('toolu_old', Date.now() - 4 * 3_600_000));
  // An api-request record repeats a launch that the session never made itself.
  s.transcript({ ...launch('toolu_copy'), type: 'api-request-blob' });
  assert.equal(s.stop(), true);
});

test('a foreground agent call is not waited for', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  s.transcript({
    type: 'user',
    timestamp: new Date().toISOString(),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_fg', content: 'the report' }] },
    toolUseResult: { agentId: 'agent-fg', status: 'completed' },
  });
  assert.equal(s.stop(), true);
});

test('a new file is a change, though git does not track it yet', (t) => {
  const s = setup(t);
  s.write('feature.js', 'export const b = 1;\n', { now: true });
  assert.equal(s.stop(), true);
});

test('quiet first, then a change: the nudge waits for the stop after the change', (t) => {
  const s = setup(t);
  assert.equal(s.stop(), false);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  assert.equal(s.stop(), true);
});

test('work committed on another branch, then left, is still a change', (t) => {
  const s = setup(t);
  s.git(['switch', '-q', '-c', 'release']);
  s.write('app.js', 'export const a = 3;\n', { now: true });
  s.git(['commit', '-q', '-am', 'the session\'s work']);
  s.git(['switch', '-q', '-']);
  assert.equal(s.stop(), true);
});

test('checking out an older branch is not a change, though it rewrites files', (t) => {
  const s = setup(t);
  s.git(['switch', '-q', 'old']);
  assert.equal(s.stop(), false);
});

test('outside a git repo it nudges once, as before', (t) => {
  const s = setup(t, { repo: false });
  assert.equal(s.stop(), true);
  assert.equal(s.stop(), false);
});

test('with no readable session start it nudges once, as before', (t) => {
  const s = setup(t, { transcript: false });
  assert.equal(s.stop(), true);
  assert.equal(s.stop(), false);
});

test('within a stop sequence it never fires', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  assert.equal(s.stop({ stop_hook_active: true }), false);
});

// ---- SPEC-04: insights.nudge, insights.target, insights.path ----

test('SPEC-04 AC-28: with no config the nudge names each module\'s LEARNINGS.md, as before', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  const text = s.nudge();
  assert.match(text, /re-read each touched module's LEARNINGS\.md and append/);
});

test('SPEC-04 AC-28: insights.nudge false never nudges, and leaves the nudge unused', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  s.config({ version: 1, insights: { nudge: false } });
  assert.equal(s.nudge(), null);
  assert.equal(s.nudge({}, { INSIGHTS_NUDGE: '1' }) !== null, true); // env wins over the file
});

test('SPEC-04 AC-28: INSIGHTS_NUDGE=0 turns the nudge off without a file', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  assert.equal(s.nudge({}, { INSIGHTS_NUDGE: '0' }), null);
  assert.equal(s.nudge({}, { INSIGHTS_NUDGE: 'false' }), null);
});

test('SPEC-04 AC-28: target "rules" names the rules directory, not LEARNINGS.md', (t) => {
  const s = setup(t);
  s.config({ version: 1, insights: { target: 'rules' } });
  const text = s.nudge({}, { INSIGHTS_FILE: 'NOTES.md' }); // INSIGHTS_FILE is for `learnings` only
  assert.match(text, /rule files in \.claude\/rules\//);
  assert.doesNotMatch(text, /LEARNINGS\.md|NOTES\.md/);
});

test('SPEC-04 AC-28: targets "file" and "adr" name their path', (t) => {
  const s = setup(t);
  s.config({ version: 1, insights: { target: 'file', path: 'docs/KNOWLEDGE.md' } });
  assert.match(s.nudge({ session_id: 'a' }), /re-read docs\/KNOWLEDGE\.md and append/);
  s.config({ version: 1, insights: { target: 'adr' } });
  const adr = s.nudge({ session_id: 'b' });
  assert.match(adr, /new record in docs\/adr\//);
  assert.match(adr, /decision/);
  s.config({ version: 1, insights: { target: 'file' } });
  assert.match(s.nudge({ session_id: 'c' }), /insights\.path is not set/);
});

test('SPEC-04 AC-30: INSIGHTS_FILE=NOTES.md and no file → the nudge names NOTES.md', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  assert.match(s.nudge({}, { INSIGHTS_FILE: 'NOTES.md' }), /module's NOTES\.md and append/);
});

test('SPEC-04 AC-9: a malformed config file still nudges with the defaults', (t) => {
  const s = setup(t);
  s.write('app.js', 'export const a = 2;\n', { now: true });
  s.config('{ "version": 1, "insights": { "nudge": false, } ');
  const text = s.nudge();
  assert.match(text, /LEARNINGS\.md/);
});
