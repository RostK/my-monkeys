// Drives pr-gate.mjs the way the PreToolUse hook does: a child process, the tool
// call's JSON on stdin, and CLAUDE_PROJECT_DIR pointing at a git repo of the
// test's own. Git runs with no global or system config, and cannot climb out of
// the test's folder. The child's working directory is NOT the repo, so every
// case also shows that the project directory comes from CLAUDE_PROJECT_DIR.
//
//   node --test plugins/engineering-core/skills/pr-self-review/hooks/pr-gate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./pr-gate.mjs', import.meta.url));
const HOOKS_JSON = fileURLToPath(new URL('../../../hooks/hooks.json', import.meta.url));

// A preload for the child: logs every child-process start and every read of stdin.
const SPY = `
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const note = (line) => fs.appendFileSync(process.env.PR_GATE_SPY_LOG, line + '\\n');
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const original = cp[name];
  cp[name] = function (...args) {
    note('spawn ' + String(args[0]));
    return original.apply(this, args);
  };
}
const read = fs.readFileSync;
fs.readFileSync = function (path, ...rest) {
  if (path === 0) note('stdin');
  return read.call(this, path, ...rest);
};
syncBuiltinESMExports();
`;

/**
 * A repo with `app.js` and `logo.bin` committed on `branch`, a temp root that is
 * removed when the test ends, and helpers that run git, the hook and `record`.
 */
function setup(t, { branch = 'main' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pr-gate-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const work = join(root, 'work');
  mkdirSync(work);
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
    CLAUDE_PROJECT_DIR: work,
  };
  // The session running the tests may have these set.
  delete env.PR_SELF_REVIEW_GATE;
  delete env.PR_SELF_REVIEW_BASE;
  delete env.PR_GATE_COMMANDS;

  const git = (args, cwd = work) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const write = (name, body, dir = work) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  };

  git(['init', '-q', '-b', branch]);
  git(['config', 'commit.gpgsign', 'false']);
  write('app.js', 'export const a = 1;\n');
  write('logo.bin', Buffer.from([0, 1, 2, 3, 0, 255]));
  git(['add', '.']);
  git(['commit', '-q', '-m', 'start']);

  const childEnv = ({ mode, base, dir, extra } = {}) => ({
    ...env,
    ...(mode === undefined ? {} : { PR_SELF_REVIEW_GATE: mode }),
    ...(base === undefined ? {} : { PR_SELF_REVIEW_BASE: base }),
    ...(dir === undefined ? {} : { CLAUDE_PROJECT_DIR: dir }),
    ...extra,
  });

  /** One PreToolUse call. `decision` is "allow" when the hook printed nothing. */
  const hook = (command, { stdin, tool = 'Bash', nodeArgs = [], ...opts } = {}) => {
    const run = spawnSync(process.execPath, [...nodeArgs, SCRIPT], {
      input: stdin ?? JSON.stringify({ tool_name: tool, tool_input: { command } }),
      cwd: root,
      env: childEnv(opts),
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, `the hook must exit 0, stderr: ${run.stderr}`);
    const out = run.stdout.trim() ? JSON.parse(run.stdout).hookSpecificOutput : null;
    if (out) assert.equal(out.hookEventName, 'PreToolUse');
    return {
      decision: out ? out.permissionDecision : 'allow',
      reason: out ? out.permissionDecisionReason : '',
      stdout: run.stdout,
      stderr: run.stderr,
    };
  };

  /** `pr-gate.mjs record …`, as the skill runs it. */
  const record = (args = [], opts = {}) =>
    spawnSync(process.execPath, [SCRIPT, 'record', ...args], {
      cwd: root,
      env: childEnv(opts),
      encoding: 'utf8',
    });

  const statePath = (dir = work) =>
    join(git(['rev-parse', '--absolute-git-dir'], dir).trim(), 'claude', 'pr-self-review-state.json');

  /** Switch to a new branch and leave one uncommitted change to a tracked file. */
  const feature = (name = 'feature') => {
    git(['switch', '-q', '-c', name]);
    write('app.js', 'export const a = 2; // changed\n');
  };

  return { root, work, env, git, write, hook, record, statePath, feature };
}

const DECISION = { ask: 'ask', enforce: 'deny' };

// ---- AC-1, EC-7: registration ----

test('hooks.json registers the gate on PreToolUse for Bash and PowerShell, and keeps the Stop hook', () => {
  const { hooks } = JSON.parse(readFileSync(HOOKS_JSON, 'utf8'));
  assert.equal(hooks.PreToolUse.length, 1);
  assert.equal(hooks.PreToolUse[0].matcher, 'Bash|PowerShell');
  assert.deepEqual(hooks.PreToolUse[0].hooks, [
    { type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/pr-self-review/hooks/pr-gate.mjs"' },
  ]);
  assert.match(hooks.Stop[0].hooks[0].command, /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/.*insights-capture\.mjs"$/);
});

// ---- AC-6 matrix, in both deciding modes (AC-2, AC-4) ----

for (const mode of ['ask', 'enforce']) {
  const decision = DECISION[mode];

  test(`${mode}: a non-gated command is allowed`, (t) => {
    const s = setup(t);
    s.feature();
    assert.equal(s.hook('git status', { mode }).decision, 'allow');
    assert.equal(s.hook('npm test', { mode }).decision, 'allow');
  });

  test(`${mode}: an empty diff is allowed`, (t) => {
    const s = setup(t);
    s.git(['switch', '-q', '-c', 'feature']);
    const run = s.hook('git push', { mode });
    assert.equal(run.decision, 'allow');
    assert.equal(run.stdout, '');
  });

  test(`${mode}: no state → ${decision}`, (t) => {
    const s = setup(t);
    s.feature();
    const run = s.hook('git push', { mode });
    assert.equal(run.decision, decision);
    assert.match(run.reason, /PR Self-Review required/);
  });

  test(`${mode}: unreadable state → ${decision}`, (t) => {
    const s = setup(t);
    s.feature();
    mkdirSync(dirname(s.statePath()), { recursive: true });
    writeFileSync(s.statePath(), '{ not json');
    const run = s.hook('git push', { mode });
    assert.equal(run.decision, decision);
    assert.match(run.reason, /missing or unreadable/);
  });

  test(`${mode}: stale hash → ${decision}`, (t) => {
    const s = setup(t);
    s.feature();
    assert.equal(s.record().status, 0);
    s.write('app.js', 'export const a = 3; // changed after the review\n');
    const run = s.hook('git push', { mode });
    assert.equal(run.decision, decision);
    assert.match(run.reason, /stale/);
  });

  test(`${mode}: blocked verdict → ${decision}`, (t) => {
    const s = setup(t);
    s.feature();
    assert.equal(s.record(['--criticals', '2']).status, 0);
    const run = s.hook('git push', { mode });
    assert.equal(run.decision, decision);
    assert.match(run.reason, /2 critical finding\(s\)/);
  });

  test(`${mode}: record writes the state that the hook then accepts (fresh clean review → allow)`, (t) => {
    const s = setup(t);
    s.feature();
    const rec = s.record(['--verdict', 'clean', '--criticals', '0']);
    assert.equal(rec.status, 0, rec.stderr);
    assert.match(rec.stdout, /recorded verdict=clean criticals=0 base=main hash=[0-9a-f]{12}/);
    const state = JSON.parse(readFileSync(s.statePath(), 'utf8'));
    assert.equal(state.verdict, 'clean');
    assert.match(state.reviewedDiffHash, /^[0-9a-f]{64}$/);
    for (const command of ['git push', 'gh pr create --fill', 'gh pr merge 12 --squash']) {
      const run = s.hook(command, { mode });
      assert.equal(run.decision, 'allow', command);
      assert.equal(run.stdout, '');
    }
  });

  test(`${mode}: malformed stdin → exit 0, nothing printed (fail-open)`, (t) => {
    const s = setup(t);
    s.feature();
    for (const stdin of ['not json {', '', '[]', '{"tool_input":null}', '"git push"']) {
      const run = s.hook(null, { mode, stdin });
      assert.equal(run.stdout, '', JSON.stringify(stdin));
    }
  });

  test(`${mode}: every gated command is decided, also from the PowerShell tool`, (t) => {
    const s = setup(t);
    s.feature();
    for (const command of ['git push', 'gh pr create --fill', 'gh pr merge 12', 'git push --dry-run']) {
      assert.equal(s.hook(command, { mode }).decision, decision, command);
    }
    assert.equal(s.hook('git push origin feature', { mode, tool: 'PowerShell' }).decision, decision);
  });
}

// ---- AC-2, AC-3, AC-4, AC-5: modes ----

test('ask carries the same reason text as enforce, for un-reviewed, stale and blocked', (t) => {
  const s = setup(t);
  s.feature();
  const both = (label) => {
    const ask = s.hook('git push', { mode: 'ask' });
    const enforce = s.hook('git push', { mode: 'enforce' });
    assert.equal(ask.decision, 'ask', label);
    assert.equal(enforce.decision, 'deny', label);
    assert.ok(ask.reason.length > 0, label);
    assert.equal(ask.reason, enforce.reason, label);
    assert.deepEqual(Object.keys(JSON.parse(ask.stdout).hookSpecificOutput).sort(), [
      'hookEventName',
      'permissionDecision',
      'permissionDecisionReason',
    ]);
    return ask.reason;
  };
  const unreviewed = both('un-reviewed');
  assert.equal(s.record().status, 0);
  s.write('app.js', 'export const a = 4;\n');
  const stale = both('stale');
  assert.equal(s.record(['--verdict', 'blocked', '--criticals', '1']).status, 0);
  const blocked = both('blocked');
  assert.equal(new Set([unreviewed, stale, blocked]).size, 3);
});

test('mode unset → behaves as enforce', (t) => {
  const s = setup(t);
  s.feature();
  const run = s.hook('git push');
  assert.equal(run.decision, 'deny');
  assert.equal(run.reason, s.hook('git push', { mode: 'enforce' }).reason);
  assert.equal(run.stderr, '');
  assert.equal(s.record().status, 0);
  assert.equal(s.hook('git push').decision, 'allow');
});

test('mode empty → behaves as enforce', (t) => {
  const s = setup(t);
  s.feature();
  const run = s.hook('git push', { mode: '' });
  assert.equal(run.decision, 'deny');
  assert.equal(run.stderr, '');
});

test('an unrecognised mode behaves as enforce and warns once on stderr, naming the value', (t) => {
  const s = setup(t);
  s.feature();
  const run = s.hook('git push', { mode: 'strict' });
  assert.equal(run.decision, 'deny');
  assert.equal(run.reason, s.hook('git push', { mode: 'enforce' }).reason);
  const lines = run.stderr.split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, run.stderr);
  assert.match(lines[0], /PR_SELF_REVIEW_GATE="strict"/);
  assert.match(lines[0], /enforce/);
  // It is still a working gate, not a permanent deny.
  assert.equal(s.record().status, 0);
  assert.equal(s.hook('git push', { mode: 'strict' }).decision, 'allow');
});

test('off: a gated command with no state is allowed, with no git spawn and stdin unread', (t) => {
  const s = setup(t);
  s.feature();
  const spy = join(s.root, 'spy.mjs');
  writeFileSync(spy, SPY);
  const nodeArgs = ['--import', pathToFileURL(spy).href];
  const logOf = (mode) => {
    const log = join(s.root, `spy-${mode}.log`);
    const run = s.hook('git push', { mode, nodeArgs, extra: { PR_GATE_SPY_LOG: log } });
    return { run, lines: existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [] };
  };

  // Control: the spy does see the hook's git calls and its stdin read.
  const enforce = logOf('enforce');
  assert.equal(enforce.run.decision, 'deny');
  assert.ok(enforce.lines.includes('stdin'), enforce.lines.join(','));
  assert.ok(enforce.lines.includes('spawn git'), enforce.lines.join(','));

  const off = logOf('off');
  assert.equal(off.run.decision, 'allow');
  assert.equal(off.run.stdout, '');
  assert.equal(off.run.stderr, '');
  assert.deepEqual(off.lines, []);
  assert.equal(existsSync(s.statePath()), false);
});

test('off: allowed even where the hook would otherwise stop (blocked review, no base)', (t) => {
  const s = setup(t, { branch: 'master' });
  s.feature();
  assert.equal(s.hook('git push', { mode: 'off' }).decision, 'allow');
  assert.equal(s.hook('gh pr merge 3', { mode: 'off', base: 'master' }).decision, 'allow');
});

// ---- AC-32: state lives in the git directory ----

test('no .claude/ and no .gitignore: record works, leaves the working tree alone, and the first review is not stale', (t) => {
  const s = setup(t);
  s.feature();
  s.write('new.js', 'export const b = 1;\n');
  assert.equal(existsSync(join(s.work, '.claude')), false);
  assert.equal(existsSync(join(s.work, '.gitignore')), false);
  const before = s.git(['status', '--porcelain']);

  const rec = s.record();
  assert.equal(rec.status, 0, rec.stderr);
  assert.equal(s.git(['status', '--porcelain']), before);
  assert.equal(existsSync(join(s.work, '.claude')), false);
  assert.equal(existsSync(join(s.work, '.git', 'claude', 'pr-self-review-state.json')), true);
  assert.equal(s.hook('git push').decision, 'allow');
});

test('the old .claude/.pr-self-review-state.json is neither read nor written', (t) => {
  const s = setup(t);
  s.feature();
  assert.equal(s.record().status, 0);
  const fresh = readFileSync(s.statePath(), 'utf8');
  rmSync(s.statePath());
  // A valid, clean state at the old location (ignored, so it is not part of the scope).
  s.write('.git/info/exclude', '.claude/\n');
  s.write('.claude/.pr-self-review-state.json', fresh);
  assert.equal(s.hook('git push').decision, 'deny');

  assert.equal(s.record(['--criticals', '1']).status, 0);
  assert.equal(readFileSync(join(s.work, '.claude', '.pr-self-review-state.json'), 'utf8'), fresh);
});

test('a review recorded in a linked worktree does not satisfy the main worktree', (t) => {
  const s = setup(t);
  s.feature();
  const linked = join(s.root, 'linked');
  s.git(['worktree', 'add', '-q', '-b', 'other', linked, 'main']);
  // The same change in both, so both have the same scope hash.
  s.write('app.js', 'export const a = 2; // changed\n', linked);

  const rec = s.record([], { dir: linked });
  assert.equal(rec.status, 0, rec.stderr);
  assert.notEqual(s.statePath(linked), s.statePath());
  assert.equal(existsSync(s.statePath(linked)), true);
  assert.equal(existsSync(s.statePath()), false);
  assert.equal(s.hook('git push', { dir: linked }).decision, 'allow');
  assert.equal(s.hook('git push').decision, 'deny');

  // And the other way round: the main worktree's own review is its own.
  assert.equal(s.record().status, 0);
  assert.equal(s.hook('git push').decision, 'allow');
  assert.equal(
    JSON.parse(readFileSync(s.statePath(), 'utf8')).reviewedDiffHash,
    JSON.parse(readFileSync(s.statePath(linked), 'utf8')).reviewedDiffHash,
  );
});

// ---- AC-33: the scope is identified by content ----

test('an untracked file edited after record → stale', (t) => {
  const s = setup(t);
  s.git(['switch', '-q', '-c', 'feature']);
  s.write('new.js', 'export const b = 1;\n');
  assert.equal(s.record().status, 0);
  assert.equal(s.hook('git push').decision, 'allow');
  s.write('new.js', 'export const b = 2;\n');
  const run = s.hook('git push');
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /stale/);
});

test('a tracked binary file changed again after record → stale', (t) => {
  const s = setup(t);
  s.git(['switch', '-q', '-c', 'feature']);
  s.write('logo.bin', Buffer.from([0, 9, 9, 9, 0, 255, 7]));
  assert.equal(s.record().status, 0);
  assert.equal(s.hook('git push').decision, 'allow');
  s.write('logo.bin', Buffer.from([0, 8, 8, 8, 0, 255, 7, 7]));
  const run = s.hook('git push');
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /stale/);
});

test('a deleted file, and a file restored to the base content, change the scope', (t) => {
  const s = setup(t);
  s.feature();
  assert.equal(s.record().status, 0);
  rmSync(join(s.work, 'logo.bin'));
  assert.equal(s.hook('git push').decision, 'deny');
  assert.equal(s.record().status, 0);
  assert.equal(s.hook('git push').decision, 'allow');
  // Everything back to the base: nothing left to review.
  s.git(['checkout', '-q', '--', '.']);
  assert.equal(s.hook('git push').decision, 'allow');
});

test('a hook run and a record leave the index, the refs, the stash and the object store as they were', (t) => {
  const s = setup(t);
  s.feature();
  s.write('staged.js', 'export const c = 1;\n');
  s.git(['add', 'staged.js']);
  s.write('untracked.txt', 'notes\n');
  s.write('app.js', 'export const a = 5; // stashed\n');
  s.git(['stash', 'push', '-q', '-m', 'kept']);
  s.write('staged.js', 'export const c = 2;\n');
  s.git(['add', 'staged.js']);
  s.write('app.js', 'export const a = 6;\n');

  // The index is read on its own, right around each run: `git status` may refresh it.
  const index = () => readFileSync(join(s.work, '.git', 'index')).toString('hex');
  const snapshot = () => ({
    refs: s.git(['for-each-ref']),
    head: s.git(['rev-parse', 'HEAD']),
    objects: s.git(['count-objects', '-v']),
    stash: s.git(['stash', 'list']),
    status: s.git(['status', '--porcelain']),
  });
  const before = snapshot();
  assert.notEqual(before.stash, '');
  assert.match(before.status, /^A  staged\.js$/m);
  assert.match(before.status, /^ M app\.js$/m);
  assert.match(before.status, /^\?\? untracked\.txt$/m);

  let indexBefore = index();
  assert.equal(s.hook('git push').decision, 'deny');
  assert.equal(index(), indexBefore);
  assert.deepEqual(snapshot(), before);

  indexBefore = index();
  assert.equal(s.record().status, 0);
  assert.equal(index(), indexBefore);
  indexBefore = index();
  assert.equal(s.hook('git push').decision, 'allow');
  assert.equal(index(), indexBefore);
  assert.deepEqual(snapshot(), before);
});

// ---- AC-34: committing reviewed content keeps the review ----

test('record → git commit -am → allowed; an amended content change → stale', (t) => {
  const s = setup(t);
  s.feature();
  s.write('new.js', 'export const b = 1;\n');
  assert.equal(s.record().status, 0);
  s.git(['add', 'new.js']);
  s.git(['commit', '-q', '-am', 'reviewed work']);
  assert.equal(s.git(['status', '--porcelain']), '');
  assert.equal(s.hook('git push').decision, 'allow');

  s.write('app.js', 'export const a = 7; // slipped in after the review\n');
  s.git(['commit', '-q', '-a', '--amend', '--no-edit']);
  const run = s.hook('git push');
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /stale/);
});

// ---- AC-35: base resolution ----

test('a develop repo whose origin/HEAD points at develop: one un-reviewed commit on a clean tree is decided', (t) => {
  const s = setup(t, { branch: 'develop' });
  const origin = join(s.root, 'origin.git');
  s.git(['init', '-q', '--bare', '-b', 'develop', origin], s.root);
  s.git(['remote', 'add', 'origin', origin]);
  s.git(['push', '-q', 'origin', 'develop']);
  s.git(['remote', 'set-head', 'origin', 'develop']);
  assert.equal(s.git(['symbolic-ref', 'refs/remotes/origin/HEAD']).trim(), 'refs/remotes/origin/develop');

  // Nothing ahead of the remote's default branch: nothing to review.
  assert.equal(s.hook('git push').decision, 'allow');

  s.write('app.js', 'export const a = 2;\n');
  s.git(['commit', '-q', '-am', 'un-reviewed']);
  assert.equal(s.git(['status', '--porcelain']), '');
  assert.equal(s.hook('git push').decision, 'deny');
  assert.equal(s.hook('git push', { mode: 'ask' }).decision, 'ask');
  assert.match(s.hook('git push').reason, /PR Self-Review required/);

  const rec = s.record();
  assert.equal(rec.status, 0, rec.stderr);
  assert.match(rec.stdout, /base=refs\/remotes\/origin\/develop /);
  assert.equal(s.hook('git push').decision, 'allow');
});

test('origin/main is the base when there is no local main', (t) => {
  const s = setup(t);
  const origin = join(s.root, 'origin.git');
  s.git(['init', '-q', '--bare', '-b', 'main', origin], s.root);
  s.git(['remote', 'add', 'origin', origin]);
  s.git(['push', '-q', 'origin', 'main']);
  s.git(['switch', '-q', '-c', 'feature']);
  s.git(['branch', '-q', '-D', 'main']);
  s.write('app.js', 'export const a = 2;\n');
  s.git(['commit', '-q', '-am', 'un-reviewed']);
  assert.equal(s.hook('git push').decision, 'deny');
  const rec = s.record();
  assert.match(rec.stdout, /base=origin\/main /);
  assert.equal(s.hook('git push').decision, 'allow');
});

test('a master-only repo with no remote: "base not found" in both modes, and record exits 1 writing nothing', (t) => {
  const s = setup(t, { branch: 'master' });
  s.git(['switch', '-q', '-c', 'feature']);
  s.write('app.js', 'export const a = 2;\n');
  s.git(['commit', '-q', '-am', 'un-reviewed']);
  assert.equal(s.git(['status', '--porcelain']), '');

  const deny = s.hook('git push');
  assert.equal(deny.decision, 'deny');
  assert.match(deny.reason, /base not found/);
  assert.match(deny.reason, /PR_SELF_REVIEW_BASE/);
  const ask = s.hook('git push', { mode: 'ask' });
  assert.equal(ask.decision, 'ask');
  assert.equal(ask.reason, deny.reason);

  const rec = s.record();
  assert.equal(rec.status, 1);
  assert.equal(rec.stdout, '');
  assert.ok(rec.stderr.includes(deny.reason), rec.stderr);
  assert.equal(existsSync(s.statePath()), false);
  assert.equal(existsSync(dirname(s.statePath())), false);
});

test('record refuses a verdict or a critical count it cannot read, and writes nothing', (t) => {
  const s = setup(t);
  s.feature();
  for (const args of [
    ['--verdict', 'BLOCKED'],
    ['--verdict', 'critical', '--criticals', '0'],
    ['--verdict', 'clean', '--criticals', 'two'],
    ['--verdict', 'blocked', '--criticals', '-1'],
  ]) {
    const rec = s.record(args);
    assert.equal(rec.status, 1, args.join(' '));
    assert.equal(rec.stdout, '', args.join(' '));
    assert.match(rec.stderr, /Nothing recorded/, args.join(' '));
    assert.equal(existsSync(s.statePath()), false, args.join(' '));
  }
  // The gate still treats the diff as un-reviewed.
  assert.equal(s.hook('git push').decision, 'deny');
  // A count above zero still wins over --verdict clean.
  assert.equal(s.record(['--verdict', 'clean', '--criticals', '1']).status, 0);
  assert.equal(JSON.parse(readFileSync(s.statePath(), 'utf8')).verdict, 'blocked');
});

test('the same master-only repo with PR_SELF_REVIEW_BASE=master behaves normally', (t) => {
  const s = setup(t, { branch: 'master' });
  const base = 'master';
  // On the base itself with a clean tree there is nothing to review.
  assert.equal(s.hook('git push', { base }).decision, 'allow');

  s.git(['switch', '-q', '-c', 'feature']);
  s.write('app.js', 'export const a = 2;\n');
  s.git(['commit', '-q', '-am', 'un-reviewed']);
  const run = s.hook('git push', { base });
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /PR Self-Review required/);
  assert.equal(s.hook('git push', { base, mode: 'ask' }).decision, 'ask');

  const rec = s.record([], { base });
  assert.equal(rec.status, 0, rec.stderr);
  assert.match(rec.stdout, /base=master /);
  assert.equal(s.hook('git push', { base }).decision, 'allow');
  // Without the variable the base is unresolved again.
  assert.match(s.hook('git push').reason, /base not found/);
});

test('a review recorded against another base is not accepted, and the reason names both bases', (t) => {
  const s = setup(t);
  // A stacked branch: `child` sits on `parent`, which sits on main.
  s.git(['switch', '-q', '-c', 'parent']);
  s.write('app.js', 'export const a = 2;\n');
  s.git(['commit', '-q', '-am', 'parent work']);
  s.git(['switch', '-q', '-c', 'child']);
  s.write('app.js', 'export const a = 3;\n');
  s.git(['commit', '-q', '-am', 'child work']);
  // The base is passed to the record command only.
  const rec = s.record([], { base: 'parent' });
  assert.equal(rec.status, 0, rec.stderr);
  assert.match(rec.stdout, /base=parent /);
  // The record's base sits on the gate's base and the review is fresh against it: the gate
  // never allows on the record's word, it asks the user, in enforce mode too.
  for (const mode of ['enforce', 'ask']) {
    const run = s.hook('git push', { mode });
    assert.equal(run.decision, 'ask', mode);
    assert.match(run.reason, /made against the base "parent"/);
    assert.match(run.reason, /this gate's base "main"/);
    assert.match(run.reason, /the 1 commit\(s\) between "main" and "parent"/);
    assert.match(run.reason, /PR_SELF_REVIEW_BASE/);
  }
  // With the variable where the gate can see it, the same record is fresh.
  assert.equal(s.hook('git push', { base: 'parent' }).decision, 'allow');
  // A blocked review against the stacked base is still denied.
  assert.equal(s.record(['--verdict', 'blocked', '--criticals', '2'], { base: 'parent' }).status, 0);
  const blocked = s.hook('git push');
  assert.equal(blocked.decision, 'deny');
  assert.match(blocked.reason, /2 critical/);
  // A change after the review is not fresh against either base: denied, naming both.
  assert.equal(s.record([], { base: 'parent' }).status, 0);
  s.write('app.js', 'export const a = 4;\n');
  const changed = s.hook('git push');
  assert.equal(changed.decision, 'deny');
  assert.match(changed.reason, /recorded against the base "parent"/);
  assert.match(changed.reason, /compares against "main"/);
  assert.match(s.hook('git push', { base: 'parent' }).reason, /stale/);
});

test('a record whose base hides the work is never asked about: HEAD itself, or a base beside the gate\'s', (t) => {
  const s = setup(t);
  s.git(['switch', '-q', '-c', 'feature']);
  s.write('app.js', 'export const a = 2;\n');
  s.git(['commit', '-q', '-am', 'work']);
  // Recorded against a branch that points at HEAD: nothing was reviewed.
  s.git(['branch', 'here']);
  assert.equal(s.record([], { base: 'here' }).status, 0);
  assert.equal(s.hook('git push').decision, 'deny');
  // Recorded against a base that does not contain the gate's base.
  s.git(['switch', '-q', 'main']);
  s.write('other.js', 'export const b = 1;\n');
  s.git(['add', '.']);
  s.git(['commit', '-q', '-m', 'main moves on']);
  s.git(['switch', '-q', 'feature']);
  // `mid` is the feature's first commit: main has moved on, so `mid` does not contain it.
  s.git(['branch', 'mid']);
  s.write('app.js', 'export const a = 5;\n');
  s.git(['commit', '-q', '-am', 'more work']);
  assert.equal(s.record([], { base: 'mid' }).status, 0);
  const run = s.hook('git push');
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /recorded against the base "mid"/);
});

test('PR_SELF_REVIEW_BASE set to something that does not resolve is named in the reason, even where main exists', (t) => {
  const s = setup(t);
  s.feature();
  const run = s.hook('git push', { base: 'release/9' });
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /base not found/);
  assert.match(run.reason, /PR_SELF_REVIEW_BASE is "release\/9"/);
  assert.equal(s.hook('git push', { base: 'release/9', mode: 'ask' }).decision, 'ask');
  const rec = s.record([], { base: 'release/9' });
  assert.equal(rec.status, 1);
  assert.equal(existsSync(s.statePath()), false);
});

// ---- AC-36, EC-2: command position ----

test('a gated command matches only at a command position', (t) => {
  const s = setup(t);
  s.feature(); // un-reviewed diff, no state: anything gated is denied
  const gated = [
    'cd app && git push',
    'FOO=1 git push -u origin x',
    'git push',
    '  git   push --force-with-lease',
    'npm test; git push',
    'npm test || git push',
    'npm test | gh pr create --fill',
    '(git push)',
    'echo $(git push)',
    'echo `git push`',
    'npm test\ngit push',
    'npm test\r\n  git push',
    'A=1 B="two words" gh pr merge 5 --squash',
    'git push --dry-run',
    'npm run build & git push',
    // git's own options before the subcommand
    'git -C ../other push',
    'git -C "my repo" push origin main',
    "git -C 'my repo' push",
    'git -c http.sslVerify=false push',
    'git --no-pager push',
    'git --git-dir=.git --work-tree=. push',
    'git --git-dir .git push',
    'cd app && git -C . --no-pager push -u origin x',
    // shell words that stand before a command
    'if npm test; then git push; fi',
    'if npm test; then :; else git push; fi',
    'for r in a b; do git push $r; done',
    'while true; do gh pr merge 5; done',
    '{ git push; }',
    '! git push',
    'time git push',
    'npm test && time git -C app push',
  ];
  const notGated = [
    // the same words and options inside an argument change nothing
    'git commit -m "do git push later"',
    'git commit -m "then git -C app push"',
    'echo "{ git push; }"',
    'git -C app stash push',
    'git -C app commit -m "push"',
    'git --no-pager log --grep push',
    'git config alias.p push',
    'git commit -m "fix git push docs"',
    'echo "git push"',
    "git commit -m 'gh pr create is gated'",
    'bash -c "git push"',
    'git pushall',
    'git log --grep "gh pr merge"',
    'gh pr view 5',
    'gh pr list',
    'git stash push',
  ];
  for (const command of gated) assert.equal(s.hook(command).decision, 'deny', JSON.stringify(command));
  for (const command of notGated) {
    const run = s.hook(command);
    assert.equal(run.decision, 'allow', JSON.stringify(command));
    assert.equal(run.stdout, '');
  }
});

test('a non-gated command is allowed without reading state or running git', (t) => {
  const s = setup(t);
  s.feature();
  assert.equal(s.record(['--criticals', '3']).status, 0); // a blocked review is on file
  const spy = join(s.root, 'spy.mjs');
  writeFileSync(spy, SPY);
  const log = join(s.root, 'spy.log');
  const run = s.hook('git commit -m "fix git push docs"', {
    nodeArgs: ['--import', pathToFileURL(spy).href],
    extra: { PR_GATE_SPY_LOG: log },
  });
  assert.equal(run.decision, 'allow');
  assert.deepEqual(readFileSync(log, 'utf8').split('\n').filter(Boolean), ['stdin']);
});

// ---- fail-open ----

test('outside a git repository a gated command is allowed', (t) => {
  const s = setup(t);
  const plain = join(s.root, 'plain');
  mkdirSync(plain);
  const run = s.hook('git push', { dir: plain });
  assert.equal(run.decision, 'allow');
  assert.equal(run.stdout, '');
  const rec = s.record([], { dir: plain });
  assert.equal(rec.status, 1);
});

// ---- SPEC-04: the project config file (.claude/engineering.json) ----

const writeConfig = (s, config, dir = s.work) =>
  s.write('.claude/engineering.json', typeof config === 'string' ? config : JSON.stringify(config), dir);

test('SPEC-04 AC-23: review.gatedCommands replaces the list and matches at a command position', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { gatedCommands: ['git push', 'glab mr create'] } });
  for (const command of ['glab mr create --fill', 'git push -u origin x', 'cd app && glab mr create', 'git -C app push']) {
    assert.equal(s.hook(command).decision, 'deny', command);
  }
  for (const command of ['gh pr create', 'gh pr merge 5', 'git pushx', 'echo glab mr create', 'git commit -m "glab mr create later"', 'glab mr createx']) {
    assert.equal(s.hook(command).decision, 'allow', command);
  }
});

test('SPEC-04 AC-23: PR_GATE_COMMANDS wins over the file; a plain value is one command', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { gatedCommands: ['glab mr create'] } });
  const extra = { PR_GATE_COMMANDS: 'gh pr create' };
  assert.equal(s.hook('gh pr create --fill', { extra }).decision, 'deny');
  assert.equal(s.hook('glab mr create', { extra }).decision, 'allow');
  assert.equal(s.hook('git push', { extra: { PR_GATE_COMMANDS: '["git push","glab mr merge"]' } }).decision, 'deny');
});

test('SPEC-04 EC-5: gatedCommands [] gates nothing', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { gatedCommands: [] } });
  for (const command of ['git push', 'gh pr create', 'gh pr merge 5']) assert.equal(s.hook(command).decision, 'allow', command);
});

test('SPEC-04 AC-24: review.gate sets the mode; the env var wins over it', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { gate: 'ask' } });
  assert.equal(s.hook('git push').decision, 'ask');
  writeConfig(s, { version: 1, review: { gate: 'off' } });
  assert.equal(s.hook('git push').decision, 'allow');
  assert.equal(s.hook('git push', { mode: 'enforce' }).decision, 'deny');
  writeConfig(s, { version: 1, review: { gate: 'enforce' } });
  assert.equal(s.hook('git push').decision, 'deny');
  assert.equal(s.hook('git push', { mode: 'off' }).decision, 'allow');
});

test('SPEC-04 AC-24: review.baseBranch "develop" is the base where nothing else resolves', (t) => {
  const s = setup(t, { branch: 'develop' });
  s.feature();
  // Without the key: no main, no origin → "base not found".
  assert.match(s.hook('git push').reason, /base not found/);
  writeConfig(s, { version: 1, review: { baseBranch: 'develop' } });
  assert.match(s.hook('git push').reason, /PR Self-Review required/);
  const rec = s.record();
  assert.equal(rec.status, 0, rec.stderr);
  assert.match(rec.stdout, /base=develop/);
  assert.equal(s.hook('git push').decision, 'allow');
});

test('SPEC-04 AC-24: an unresolvable review.baseBranch is named in the reason, even where main exists', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { baseBranch: 'release/9' } });
  const run = s.hook('git push');
  assert.equal(run.decision, 'deny');
  assert.match(run.reason, /base not found/);
  assert.match(run.reason, /review\.baseBranch in .*engineering\.json is "release\/9"/);
  assert.equal(s.record().status, 1);
  assert.equal(existsSync(s.statePath()), false);
  // The env var wins over the file.
  assert.match(s.hook('git push', { base: 'main' }).reason, /PR Self-Review required/);
});

test('SPEC-04 AC-9: a malformed file still honours env, never opens the gate, and says so on stderr', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, '{ "version": 1, "review": { "gate": "off", } ');
  const withEnv = s.hook('git push', { mode: 'enforce' });
  assert.equal(withEnv.decision, 'deny');
  const lines = withEnv.stderr.split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, withEnv.stderr);
  assert.match(lines[0], /engineering\.json/);
  assert.match(lines[0], /not valid JSON/);
  // No env: SPEC-03's default, enforce.
  assert.equal(s.hook('git push').decision, 'deny');
  assert.equal(s.hook('git push', { mode: 'ask' }).decision, 'ask');
});

test('SPEC-04 AC-9: a wrong-typed review key falls back alone and is named; other sections stay quiet', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, sdd: { specDir: 7 }, review: { gate: 5, gatedCommands: ['glab mr create'] } });
  const run = s.hook('glab mr create');
  assert.equal(run.decision, 'deny'); // gate 5 → enforce; the valid gatedCommands still applies
  const lines = run.stderr.split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, run.stderr);
  assert.match(lines[0], /review\.gate/);
  assert.equal(s.hook('git push').decision, 'allow');
  // A bad version ignores the whole file.
  writeConfig(s, { version: 2, review: { gate: 'off' } });
  assert.equal(s.hook('git push').decision, 'deny');
});

test('SPEC-04 AC-36: a session in a subpackage reads the root file; a package file is ignored with a warning', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { gate: 'ask' } });
  const pkg = join(s.work, 'packages', 'web');
  writeConfig(s, { version: 1, review: { gate: 'off' } }, pkg);
  const run = s.hook('git push', { dir: pkg });
  assert.equal(run.decision, 'ask');
  assert.match(run.stderr, /packages[\\/]web[\\/]\.claude[\\/]engineering\.json is ignored/);
});

test('SPEC-04 R-3: a reader that throws fails open to env and the built-in defaults', (t) => {
  const s = setup(t);
  s.feature();
  writeConfig(s, { version: 1, review: { gate: 'off' } });
  // A copy of the plugin layout whose reader throws on import.
  const plugin = join(s.root, 'plugin');
  const hooksDir = join(plugin, 'skills', 'pr-self-review', 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  writeFileSync(join(hooksDir, 'pr-gate.mjs'), readFileSync(SCRIPT));
  mkdirSync(join(plugin, 'scripts'));
  writeFileSync(join(plugin, 'scripts', 'engineering-config.mjs'), 'throw new Error("reader exploded");\n');
  const run = (env) =>
    spawnSync(process.execPath, [join(hooksDir, 'pr-gate.mjs')], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' } }),
      cwd: s.root,
      env: { ...s.env, ...env },
      encoding: 'utf8',
    });
  const denied = run({});
  assert.equal(denied.status, 0);
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const off = run({ PR_SELF_REVIEW_GATE: 'off' });
  assert.equal(off.status, 0);
  assert.equal(off.stdout, '');
});
