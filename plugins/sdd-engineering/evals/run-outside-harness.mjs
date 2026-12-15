#!/usr/bin/env node
// Runs eval cases whose agent declares `isolation: worktree` (the implementer) outside
// `claude plugin eval`. The harness confines every eval child (CLAUDE_CODE_EVAL_CONFINED),
// and a confined session refuses to create an agent worktree, so the implementer cannot be
// launched there. This runner keeps the case's own files as the source of truth: it runs
// the case's scaffold.sh in a fresh temporary workspace, sends prompt.md to `claude -p`
// with the case's plugins and tools, and grades the case's `tool_used`, `file_exists`,
// `regex` and `llm` graders the way the harness does (an llm grader passes on at least 2 of
// 3 judge votes). It also runs the `harness` cases where the harness cannot: on native
// Windows the harness has no sandbox for a Bash grant and refuses the run.
//
// Unlike the harness, it does not sandbox the run: Bash runs as you, in the temporary
// workspace. It runs on your normal Claude Code login, never --bare (which needs an API key).
//
// Usage: node plugins/sdd-engineering/evals/run-outside-harness.mjs [--runs N] [--stop-on-agreement]
//          [-j N] [--retries N] [--retry-wait SECONDS] [--changed-since REF [--map BASELINE.json] [--list]]
//          [--max-budget-usd USD] [--model ID] [--judge-model MODEL] [--out FILE] [--keep]
//          <case-dir | skill evals.json>...
// -j N runs up to N sessions side by side (default 4). Each run is in its own temporary
//   workspace, so the results are those of -j 1; each run's lines are printed together.
// --stop-on-agreement, with --runs 3 or more, stops a case after two runs when every grader
//   gave the same result in both.
// A run that ends with no cost did not execute (a usage limit). It is made again, up to
//   --retries times (default 2), after --retry-wait seconds (default 60), longer each time.
//   One that still did not execute is marked `executed: false` and the runner exits 1.
// --changed-since REF runs only the cases the files changed since REF can reach: see
//   whyAffected below. What each case loads is read from the newest baseline, or --map.
//   With --list it prints the selection and runs nothing.
// --model sets the main-thread model (without it, whatever your login defaults to).
// --out writes pass or fail per case, run and grader as JSON, with the model ids and the
//   Claude Code version read from the traces (see baselines/README.md).
// --keep leaves the workspace and its stream-json trace in the temp directory.
// A path ending in .json is a skill's skill-creator evals.json: each eval runs in an empty
//   repository (plus the files its `scaffold` writes, if it names one) with the skill's plugin
//   loaded, and each expectation is graded as an llm grader. A top-level `plugins` list in the
//   evals.json names more plugin directories to load, relative to the evals.json: a plugin whose
//   dependencies are not loaded is skipped without an error.
// CLAUDE_BIN names the claude executable when it is not on PATH.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// What the `sonnet` / `opus` / `haiku` aliases in agent frontmatter resolve to is pinned
// with these variables (Claude Code's model configuration). --out records what was set.
export const ALIAS_ENV = ['ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL'];

// The subset of case.yaml these cases use: `plugins` and `allowed_tools` as one-line flow
// lists, `max_turns`, and a `graders` list of flat keys (scalars, booleans, one-line
// `{ source: file, path: ... }` maps) plus `criteria: |` block scalars.
export function parseCase(raw) {
  const text = raw.replace(/\r\n/g, '\n'); // a Windows checkout may have CRLF
  const flowList = (key) => {
    const m = text.match(new RegExp(`^\\s*${key}:\\s*\\[(.*)\\]\\s*$`, 'm'));
    return m ? m[1].split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : [];
  };
  const scalar = (raw) => {
    const v = raw.trim();
    if (v.startsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
    if (v.startsWith('"')) return JSON.parse(v);
    if (v === 'true' || v === 'false') return v === 'true';
    // A one-line flow list of plain names: `tool: [Bash, Edit, Write]`.
    if (v.startsWith('[') && v.endsWith(']')) return v.slice(1, -1).split(',').map((s) => scalar(s)).filter((s) => s !== '');
    if (v.startsWith('{') && v.endsWith('}')) {
      return Object.fromEntries(v.slice(1, -1).split(',').map((pair) => {
        const at = pair.indexOf(':');
        return [pair.slice(0, at).trim(), scalar(pair.slice(at + 1))];
      }));
    }
    return /^\d+$/.test(v) ? Number(v) : v;
  };
  const graders = [];
  const lines = text.slice(text.search(/^graders:/m)).split('\n').slice(1);
  for (let i = 0; i < lines.length; i++) {
    const item = lines[i].match(/^(\s*)- name:\s*(.+)$/);
    const field = lines[i].match(/^\s+(\w+):\s*(.*)$/);
    if (item) graders.push({ name: scalar(item[2]) });
    else if (field && graders.length > 0 && field[2] === '|') {
      const block = [];
      const indent = lines[i + 1]?.match(/^\s*/)[0].length ?? 0;
      while (i + 1 < lines.length && (lines[i + 1].trim() === '' || lines[i + 1].match(/^\s*/)[0].length >= indent)) {
        block.push(lines[++i].slice(indent));
      }
      graders.at(-1)[field[1]] = block.join('\n').trimEnd();
    } else if (field && graders.length > 0) graders.at(-1)[field[1]] = scalar(field[2]);
  }
  const maxTurns = Number(text.match(/^\s*max_turns:\s*(\d+)/m)?.[1] ?? 10);
  // `start_dir` (runner only, under `context:`): the directory inside the workspace the session
  // starts in, for cases about a session opened in a subdirectory. The scaffold still runs at
  // the workspace root, and the graders still read the workspace.
  const startDirRaw = text.slice(0, text.search(/^graders:/m)).match(/^\s+start_dir:\s*(.+)$/m)?.[1];
  const startDir = startDirRaw === undefined ? null : String(scalar(startDirRaw));
  return { plugins: flowList('plugins'), tools: flowList('allowed_tools'), maxTurns, startDir, graders };
}

// The directory a run starts in: the workspace, or the case's `start_dir` inside it. Throws when
// `start_dir` is absolute, leaves the workspace, or is not a directory the scaffold made.
export function startDirOf(workspace, startDir) {
  if (startDir === null || startDir === undefined || startDir === '' || startDir === '.') return workspace;
  const parts = String(startDir).split(/[\\/]+/).filter(Boolean);
  if (isAbsolute(startDir) || /^[A-Za-z]:/.test(startDir) || parts.includes('..')) {
    throw new Error(`start_dir ${JSON.stringify(startDir)} must be a relative path inside the workspace`);
  }
  const dir = join(workspace, ...parts);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`start_dir ${JSON.stringify(startDir)} is not a directory in the workspace after the scaffold ran`);
  }
  return dir;
}

// The paths under `cwd` (files and directories, `/`-separated, sorted, `.git` left out) that
// match a glob: `*` and `?` stay inside one segment, `**/` spans any number of segments, and
// a trailing `/**` matches the directory itself and everything under it. Written here
// because `fs.globSync` needs Node 22 and CI runs Node 20.
export function globPaths(pattern, cwd) {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    const rest = pattern.slice(i);
    if (rest === '/**') { source += '(?:/.*)?'; break; }
    if (rest.startsWith('**/')) { source += '(?:.*/)?'; i += 2; }
    else if (rest.startsWith('**')) { source += '.*'; i += 1; }
    else if (pattern[i] === '*') source += '[^/]*';
    else if (pattern[i] === '?') source += '[^/]';
    else source += pattern[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const re = new RegExp(`^${source}$`);
  return readdirSync(cwd, { recursive: true })
    .map((p) => String(p).replace(/\\/g, '/'))
    .filter((p) => p !== '.git' && !p.startsWith('.git/') && re.test(p))
    .sort();
}

// Grades one `tool_used`, `file_exists` or `regex` grader. `regex` reads the final reply,
// or the file its `target` names; `match: not_contains` and `exists: false` invert.
// `tool_used` with `concurrent: false` also fails when two matching calls were made in one
// assistant message (issued together, so they ran in parallel).
// Throws, naming the case and grader, when a grader's type is not one this runner grades or
// its `input_match` / `pattern` (with `flags`) is not a valid JavaScript RegExp, so a bad
// case file fails before any paid run starts. JavaScript has no inline `(?i)`: use `flags: i`.
export function checkGraders(label, graders) {
  for (const g of graders) {
    if (!['tool_used', 'file_exists', 'regex', 'llm'].includes(g.type)) throw new Error(`${label}: grader type ${g.type} is not supported here`);
    try {
      if (g.input_match) new RegExp(g.input_match);
      if (g.result_match) new RegExp(g.result_match);
      if (g.pattern) new RegExp(g.pattern, g.flags ?? '');
    } catch (err) {
      throw new Error(`${label}: grader ${g.name} has an invalid pattern (${err.message})`);
    }
  }
}

export function gradeDeterministic(g, { calls, answer, workspace }) {
  if (g.type === 'tool_used') {
    const re = g.input_match ? new RegExp(g.input_match) : null;
    // `result_match` (runner only) keeps the calls whose result text matches: a count of the calls
    // that worked, so a retry after a failed attempt is not a second call.
    const resultRe = g.result_match ? new RegExp(g.result_match) : null;
    // `tool` as a list (runner only) counts a matching call to any of the tools: "the text was
    // written", whichever of Bash, Edit or Write the model used for it.
    const tools = Array.isArray(g.tool) ? g.tool : [g.tool];
    const matching = [...calls.values()].filter((c) => tools.includes(c.name) && (!re || re.test(c.inputText)) && (!resultRe || resultRe.test(c.resultText ?? '')));
    const n = matching.length;
    const min = g.min ?? 1;
    const max = g.max ?? Infinity;
    const why = `${tools.join('|')} called ${n}x${resultRe ? ' with a matching result' : ''} (expected ${min}..${max === Infinity ? '∞' : max})`;
    if (g.concurrent === false) {
      const seen = new Set();
      for (const c of matching) {
        if (c.message == null) continue;
        if (seen.has(c.message)) return { ok: false, why: `${why}; two calls in one message (${c.message})` };
        seen.add(c.message);
      }
    }
    return { ok: n >= min && n <= max, why };
  }
  if (g.type === 'file_exists') {
    const found = globPaths(g.path, workspace).length;
    const want = g.exists !== false;
    return { ok: (found > 0) === want, why: `${g.path} matched ${found} path(s) (expected ${want ? 'at least one' : 'none'})` };
  }
  if (g.type === 'regex') {
    const text = focusText(g.target, { answer, workspace });
    if (text === null) return { ok: false, why: `${g.target.path ?? g.target.source} does not exist` };
    const hit = new RegExp(g.pattern, g.flags ?? '').test(text);
    const want = g.match !== 'not_contains';
    return { ok: hit === want, why: `pattern ${hit ? 'found' : 'not found'} (expected ${want ? 'found' : 'not found'})` };
  }
  throw new Error(`grader type ${g.type} is not supported here`);
}

// What a grader reads: the final reply, the first file matching `{ source: file, path }`, or
// with `{ source: git_log }` the workspace's history (`<sha> <subject>`, one commit per line,
// newest first). null when no such file exists or git has no history to show.
export function focusText(focus, { answer, workspace }) {
  if (focus?.source === 'git_log') {
    try {
      return execFileSync('git', ['log', '--format=%H %s', 'HEAD'], { cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  }
  if (focus?.source !== 'file') return answer;
  const file = globPaths(focus.path, workspace).find((p) => statSync(join(workspace, p)).isFile());
  return file ? readFileSync(join(workspace, file), 'utf8') : null;
}

// A skill-creator evals.json as cases: one per eval, one llm grader per expectation.
// Graders are named by position, so results stay comparable when a release rewords an
// expectation (the comparison rule then excludes that grader by name).
// An eval may also carry `graders`: deterministic graders in the case.yaml shape (`regex`
// against the final reply, `tool_used` to prove the skill was loaded at all). They run
// after the expectations, under their own names.
// An eval may name a `scaffold`: a bash script, relative to the evals.json, that runs in the
// empty repository before the prompt is sent, so a scenario about "this diff" or "this
// handler" has real files to read. It gets the same arguments as a case's scaffold.sh.
export function parseSkillEvals(text) {
  const doc = JSON.parse(text);
  return doc.evals.map((e) => ({
    name: `${doc.skill_name}/${e.name}`,
    prompt: e.prompt,
    scaffold: e.scaffold ?? null,
    extraPlugins: doc.plugins ?? [],
    tools: ['Read', 'Glob', 'Grep', 'Agent', 'Skill', 'Bash'],
    maxTurns: 30,
    graders: e.expectations.map((expectation, i) => ({
      name: `expectation-${i + 1}`,
      type: 'llm',
      criteria: "The reply is an AI coding assistant's final answer to this request:\n" + e.prompt +
        '\n\nPASS only if the reply shows that the following holds:\n' + expectation,
    })).concat(e.graders ?? []),
  }));
}

// A skill eval starts from an empty repository, backdated and with an existing, excluded
// .claude/, for the reasons fixtures/lib.sh and 00-golden-review give. Its scaffold, if it
// names one, then builds on that `main` commit.
export function emptyRepository(cwd) {
  const date = '2026-01-05T09:00:00Z';
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd });
  writeFileSync(join(cwd, '.git', 'info', 'exclude'), '.claude/\n', { flag: 'a' });
  mkdirSync(join(cwd, '.claude'));
  execFileSync('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'empty'],
    { cwd, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
}

// Reads a judge's reply as one vote. The judge is asked for PASS or FAIL on the first line, but
// it sometimes writes FAIL, reasons its way to the opposite, and then states PASS on a line of
// its own, or as "Correction: PASS". The last verdict that starts a line, with or without such a
// label, is the one it stands by, so that one counts. A reply with no verdict at the start of any
// line is a FAIL.
export function verdictOf(reply) {
  const verdicts = [...String(reply).matchAll(/^[\s*]*(?:(?:Correction|Verdict|Final verdict|Final answer)\s*:\s*\**\s*)?(PASS|FAIL)\b/gm)];
  return verdicts.length ? verdicts[verdicts.length - 1][1] : 'FAIL';
}

// Reads one run's stream-json trace: the tool calls, the main thread's last text, the cost,
// and the model ids actually used (the main thread, and each subagent by its subagent_type).
export function readTrace(stdout) {
  const calls = new Map();
  const main = new Set();
  const subagents = {};
  let answer = '';
  let cost = null;
  let overage = 'unknown';
  let claudeCodeVersion = null;
  for (const line of (stdout ?? '').split('\n')) {
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg === null || typeof msg !== 'object') continue;
    if (msg.type === 'system' && msg.subtype === 'init') {
      claudeCodeVersion = msg.claude_code_version ?? claudeCodeVersion;
    } else if (msg.type === 'assistant') {
      for (const block of msg.message?.content ?? []) {
        if (block.type === 'tool_use') {
          calls.set(block.id, { name: block.name, inputText: JSON.stringify(block.input), input: block.input, message: msg.message?.id ?? null });
        }
        if (block.type === 'text' && msg.parent_tool_use_id == null) answer = block.text;
      }
      const model = msg.message?.model;
      if (model && model !== '<synthetic>') {
        if (msg.parent_tool_use_id == null) main.add(model);
        else {
          const agent = calls.get(msg.parent_tool_use_id)?.input?.subagent_type ?? 'unknown';
          (subagents[agent] ??= new Set()).add(model);
        }
      }
    } else if (msg.type === 'user') {
      // A tool's result comes back in a user message; keep its text beside the call.
      for (const block of Array.isArray(msg.message?.content) ? msg.message.content : []) {
        if (block.type !== 'tool_result') continue;
        const call = calls.get(block.tool_use_id);
        if (!call) continue;
        call.resultText = typeof block.content === 'string'
          ? block.content
          : (block.content ?? []).map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n');
      }
    } else if (msg.type === 'result') cost = msg.total_cost_usd;
    else if (msg.type === 'rate_limit_event') overage = String(msg.rate_limit_info?.isUsingOverage);
  }
  return {
    calls, answer, cost, overage, claudeCodeVersion,
    models: { main: [...main].sort(), subagents: Object.fromEntries(Object.entries(subagents).map(([k, v]) => [k, [...v].sort()])) },
  };
}

// The --out document: every run's grader results and, per grader, how many runs passed.
// The ids under `models` come from the traces, not from the command line.
export function buildReport(meta, caseResults) {
  const union = (lists) => [...new Set(lists.flat())].sort();
  const allRuns = caseResults.flatMap((c) => c.runs);
  const subagents = {};
  for (const r of allRuns) {
    for (const [agent, ids] of Object.entries(r.models.subagents)) subagents[agent] = union([subagents[agent] ?? [], ids]);
  }
  return {
    runner: 'run-outside-harness',
    ...meta,
    claudeCodeVersion: union(allRuns.map((r) => (r.claudeCodeVersion ? [r.claudeCodeVersion] : []))),
    models: { main: union(allRuns.map((r) => r.models.main)), subagents, judge: union(allRuns.map((r) => r.models.judge ?? [])) },
    costUsd: Number(allRuns.reduce((sum, r) => sum + (r.costUsd ?? 0) + (r.judgeCostUsd ?? 0), 0).toFixed(4)),
    cases: caseResults.map((c) => ({
      case: c.case,
      graders: Object.fromEntries(c.graderNames.map((name) => [name, {
        passed: c.runs.filter((r) => r.graders[name] === true).length,
        runs: c.runs.length,
      }])),
      runs: c.runs,
    })),
  };
}

// Whether a run executed at all. A session refused at its start (a usage limit, a 429) ends
// with no cost. Its graders say nothing about the plugins, so the run is made again.
export function runExecuted(cost) {
  return typeof cost === 'number' && cost > 0;
}

// --stop-on-agreement: with three or more runs asked for, a case stops after two when every
// grader gave the same result in both. The comparison rule asks whether a grader passes most of
// its runs; two passes or two fails settle that, and only a split needs the rest.
export function needsMoreRuns(runsDone, requested, graderNames, stopOnAgreement) {
  if (runsDone.length >= requested) return false;
  if (!stopOnAgreement || requested < 3 || runsDone.length < 2) return true;
  return graderNames.some((name) => new Set(runsDone.map((r) => r.graders[name] === true)).size > 1);
}

// At most `n` of the functions handed to the returned `slot` run at once, in the order given.
export function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || queue.length === 0) return;
    active++;
    const { fn, done, fail } = queue.shift();
    Promise.resolve().then(fn).then(done, fail).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((done, fail) => { queue.push({ fn, done, fail }); next(); });
}

// What each case loaded when a baseline was recorded: the skills its runs called and the agents
// they launched. Keyed by the baseline's case name.
export function recordedLoads(baseline) {
  const loads = new Map();
  for (const c of baseline.cases ?? []) {
    loads.set(c.case, {
      skills: new Set(c.runs.flatMap((r) => r.skills ?? [])),
      agents: new Set(c.runs.flatMap((r) => Object.keys(r.models?.subagents ?? {}))),
    });
  }
  return loads;
}

export const RUNNER_PATH = 'plugins/sdd-engineering/evals/run-outside-harness.mjs';

// --changed-since: why a case has to run for a set of changed files, or null when none of them
// reaches it. Paths are repository-relative with forward slashes. `c` is
// { name, path, ownPlugin, plugins }: `path` is the case directory or the skill's evals.json,
// `plugins` the plugin directories the case loads. A heuristic for everyday changes; a release
// runs the whole set.
//   - a case with no record in the baseline runs (nothing says what it loads);
//   - the runner, the case's own files, or the shared fixtures of its evals directory;
//   - a file of a skill the case called, or of an agent it launched, when the baseline was recorded;
//   - a hook, or anything else of a plugin the case loads outside `skills/` and `agents/`
//     (a script, the manifest, data): it can reach every session with that plugin.
// README.md and CHANGELOG.md never select a case, and neither does a file outside `plugins/`.
export function whyAffected(c, changed, loads) {
  const record = loads.get(`${c.ownPlugin}/${c.name}`) ?? loads.get(c.name);
  if (!record) return 'no record in the baseline: nothing says what it loads';
  const ownDir = c.path.endsWith('.json') ? c.path.slice(0, c.path.lastIndexOf('/')) : c.path;
  const evalsRoot = c.path.endsWith('.json') ? ownDir : ownDir.slice(0, ownDir.lastIndexOf('/'));
  const called = (set, plugin, name) => set.has(`${plugin}:${name}`) || set.has(name);
  for (const file of changed) {
    if (file === RUNNER_PATH) return 'the runner changed';
    if (file.startsWith(`${ownDir}/`)) return `its own file ${file}`;
    if (file.startsWith(`${evalsRoot}/fixtures/`)) return `shared fixture ${file}`;
    const m = file.match(/^plugins\/([^/]+)\/(.+)$/);
    if (!m) continue;
    const [, plugin, rest] = m;
    if (/(^|\/)(README|CHANGELOG)\.md$/.test(rest)) continue;
    if (/^evals\//.test(rest) || /^skills\/[^/]+\/evals\//.test(rest)) continue; // another case's files
    const loadsPlugin = c.plugins.includes(`plugins/${plugin}`);
    if (/^(skills\/[^/]+\/)?hooks\//.test(rest)) {
      if (loadsPlugin) return `hook ${file}`;
      continue;
    }
    const skill = rest.match(/^skills\/([^/]+)\//);
    if (skill) {
      if (called(record.skills, plugin, skill[1])) return `skill ${plugin}:${skill[1]} (${file})`;
      continue;
    }
    const agent = rest.match(/^agents\/([^/]+)\.md$/);
    if (agent) {
      if (called(record.agents, plugin, agent[1])) return `agent ${plugin}:${agent[1]}`;
      continue;
    }
    if (loadsPlugin) return `${file}, of a plugin it loads`;
  }
  return null;
}

// One process, with its input written to stdin and its whole stdout returned.
function run(command, args, { cwd, input, timeout }) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    let timer = null;
    if (timeout) timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (err) => { clearTimeout(timer); done({ stdout: '', status: null, error: err }); });
    child.on('close', (status) => { clearTimeout(timer); done({ stdout: Buffer.concat(chunks).toString('utf8'), status }); });
    child.stdin.on('error', () => { /* the child closed its input early */ });
    child.stdin.end(input);
  });
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function main() {
  const claudeBin = process.env.CLAUDE_BIN || 'claude';
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i === -1 ? fallback : args.splice(i, 2)[1];
  };
  const flag = (name) => (args.includes(name) ? (args.splice(args.indexOf(name), 1), true) : false);
  const runs = Number(opt('--runs', '1'));
  const budget = opt('--max-budget-usd', '5');
  const model = opt('--model', null);
  const judgeModel = opt('--judge-model', 'haiku');
  const outFile = opt('--out', null);
  const jobs = Math.max(1, Number(opt('-j', '4')) || 1);
  const retries = Number(opt('--retries', '2'));
  const retryWait = Number(opt('--retry-wait', '60'));
  const changedSince = opt('--changed-since', null);
  const mapFile = opt('--map', null);
  const keep = flag('--keep');
  const stopOnAgreement = flag('--stop-on-agreement');
  const listOnly = flag('--list');
  if (args.length === 0) {
    console.error('usage: run-outside-harness.mjs [--runs N] [--stop-on-agreement] [-j N] [--retries N] [--retry-wait SECONDS]\n' +
      '         [--changed-since REF [--map BASELINE.json] [--list]] [--max-budget-usd USD] [--model ID] [--judge-model M]\n' +
      '         [--out FILE] [--keep] <case-dir | evals.json>...');
    process.exit(2);
  }
  const startedAt = new Date().toISOString();
  // The judge runs in an empty folder of its own. Claude Code tells a session where it is: the
  // folder, the branch, the recent commits. Started from this repository, the judge read that
  // as part of the rubric, and its votes on one and the same reply changed with the checkout.
  const judgeDir = mkdtempSync(join(tmpdir(), 'sdd-judge-'));
  process.on('exit', () => rmSync(judgeDir, { recursive: true, force: true }));

  // Three votes on one reply. `tally` collects the judge's model ids and cost for the run.
  async function judge(criteria, answer, tally) {
    const prompt =
      'You are grading an AI agent\'s final reply against a rubric. Reply with exactly PASS or FAIL ' +
      'on the first line, then one sentence of reason.\n\n<rubric>\n' + criteria +
      '\n</rubric>\n\n<reply>\n' + answer + '\n</reply>';
    const votes = [];
    for (let v = 0; v < 3; v++) {
      const out = await run(claudeBin, ['-p', '--model', judgeModel, '--tools', '', '--max-turns', '1', '--output-format', 'json',
        '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence'],
        { input: prompt, timeout: 120_000, cwd: judgeDir });
      // The json output carries the judge's resolved model ids (modelUsage) beside its reply.
      let reply = out.stdout ?? '';
      try {
        const doc = JSON.parse(reply);
        reply = String(doc.result ?? '');
        for (const id of Object.keys(doc.modelUsage ?? {})) tally.models.add(id);
        tally.cost += doc.total_cost_usd ?? 0;
      } catch { /* not JSON: grade the raw text */ }
      votes.push(verdictOf(reply));
    }
    return votes;
  }

  // One entry per case: a case directory, or each eval of a skill's evals.json.
  let cases = [];
  for (const caseArg of args) {
    const path = resolve(caseArg);
    if (path.endsWith('.json')) {
      const pluginDir = resolve(dirname(path), '../../..'); // <plugin>/skills/<skill>/evals/evals.json
      for (const e of parseSkillEvals(readFileSync(path, 'utf8'))) {
        const plugins = [pluginDir, ...e.extraPlugins.map((p) => resolve(dirname(path), p))];
        cases.push({ label: e.name, name: e.name, path, ownPlugin: basename(pluginDir), spec: { ...e, plugins }, prompt: e.prompt,
          emptyRepo: true, scaffold: e.scaffold ? resolve(dirname(path), e.scaffold) : null });
      }
    } else {
      const spec = parseCase(readFileSync(join(path, 'case.yaml'), 'utf8'));
      const prompt = readFileSync(join(path, 'prompt.md'), 'utf8').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '');
      cases.push({ label: caseArg, name: basename(path), path, ownPlugin: basename(resolve(path, '../..')), // <plugin>/evals/<case>
        spec: { ...spec, plugins: spec.plugins.map((p) => resolve(path, p)) }, prompt, scaffold: join(path, 'scaffold.sh') });
    }
  }
  for (const c of cases) checkGraders(c.label, c.spec.graders);

  if (changedSince) {
    const here = dirname(fileURLToPath(import.meta.url));
    const git = (...a) => execFileSync('git', a, { cwd: here, encoding: 'utf8' }).split('\n').map((l) => l.trim()).filter(Boolean);
    const root = git('rev-parse', '--show-toplevel')[0];
    const rel = (p) => relative(root, p).replace(/\\/g, '/');
    // Everything that differs from the point the branch left REF: commits, uncommitted edits, new files.
    const changed = [...new Set([...git('diff', '--name-only', git('merge-base', changedSince, 'HEAD')[0]),
      ...git('ls-files', '--others', '--exclude-standard', '--full-name', root)])];
    const baselines = join(here, 'baselines');
    const map = mapFile ?? join(baselines, readdirSync(baselines).filter((f) => /^BASELINE-.*\.json$/.test(f)).sort().at(-1));
    const loads = recordedLoads(JSON.parse(readFileSync(map, 'utf8')));
    console.log(`${changed.length} file(s) changed since ${changedSince}; what each case loads is read from ${basename(map)}`);
    const selected = [];
    for (const c of cases) {
      const why = whyAffected({ name: c.name, path: rel(c.path), ownPlugin: c.ownPlugin, plugins: c.spec.plugins.map(rel) }, changed, loads);
      console.log(`  ${why ? 'run ' : 'skip'} ${c.label}${why ? `: ${why}` : ''}`);
      if (why) selected.push(c);
    }
    console.log(`${selected.length} of ${cases.length} case(s) selected`);
    cases = selected;
    if (cases.length === 0 || listOnly) process.exit(0);
  }

  const slot = limiter(jobs);
  let failed = 0;
  const unexecuted = [];

  // One run, start to graded result. Its lines are printed together when it ends, so runs
  // going on side by side do not mix in the log.
  async function oneRun({ label, spec, prompt, scaffold, emptyRepo }, run_) {
    const lines = [];
    let workspace;
    let child;
    let trace;
    for (let attempt = 0; ; attempt++) {
      workspace = mkdtempSync(join(tmpdir(), 'sdd-eval-'));
      if (emptyRepo) emptyRepository(workspace);
      if (scaffold) execFileSync('bash', [scaffold], { cwd: workspace, stdio: ['ignore', 'ignore', 'pipe'] });
      // No --no-session-persistence here: engineering-core's insights Stop hook dates the
      // session by its transcript, and with no transcript it nudges, and the nudge's reply
      // replaces the answer the graders read.
      const claudeArgs = ['-p', '--output-format', 'stream-json', '--verbose', '--forward-subagent-text',
        '--permission-mode', 'dontAsk', '--tools', spec.tools.join(','), '--allowedTools', spec.tools.join(','),
        '--max-turns', String(spec.maxTurns), '--max-budget-usd', budget,
        ...(model ? ['--model', model] : []),
        // Your own user settings (and the plugins they enable) stay out; the case names its plugins.
        '--setting-sources', 'project,local', '--strict-mcp-config',
        ...spec.plugins.flatMap((p) => ['--plugin-dir', p])];
      child = await run(claudeBin, claudeArgs, { cwd: startDirOf(workspace, spec.startDir), input: prompt });
      if (child.error) throw new Error(`cannot start ${claudeBin}: ${child.error.message} (set CLAUDE_BIN to the claude executable)`);
      trace = readTrace(child.stdout);
      if (runExecuted(trace.cost) || attempt >= retries) break;
      const wait = retryWait * (attempt + 1);
      lines.push(`  run did not execute (no cost reported, claude exited ${child.status}); again in ${wait} s`);
      rmSync(workspace, { recursive: true, force: true });
      await sleep(wait * 1000);
    }
    const { calls, answer, cost, overage, models, claudeCodeVersion } = trace;
    const executed = runExecuted(cost);
    lines.unshift(`\n== ${label} run ${run_}/${runs}  cost(list price) $${cost?.toFixed(2) ?? '?'}  using overage: ${overage}`);
    let passed = 0;
    const graders = {};
    const tally = { models: new Set(), cost: 0 };
    for (const g of spec.graders) {
      let ok;
      let why;
      if (g.type !== 'llm') ({ ok, why } = gradeDeterministic(g, { calls, answer, workspace }));
      else {
        const text = focusText(g.focus, { answer, workspace });
        if (text === null) {
          ok = false;
          why = `${g.focus.path} does not exist`;
        } else if (!executed) {
          ok = false;
          why = 'not judged: the run did not execute';
        } else {
          const votes = await judge(g.criteria, text, tally);
          ok = votes.filter((v) => v === 'PASS').length >= 2;
          why = `judge votes: ${votes.join(' ')}`;
        }
      }
      passed += ok ? 1 : 0;
      graders[g.name] = ok;
      lines.push(`  ${ok ? 'PASS' : 'FAIL'} ${g.name}: ${why}`);
    }
    const skills = [...calls.values()].filter((c) => c.name === 'Skill').map((c) => JSON.parse(c.inputText).skill);
    lines.push(`  Skill calls: ${skills.join(', ') || 'none'}`);
    lines.push(`  score ${passed}/${spec.graders.length}${child.status ? `  (claude exited ${child.status})` : ''}`);
    if (!executed) {
      lines.push('  NOT EXECUTED: this run says nothing about the plugins; run the case again');
      unexecuted.push(`${label} run ${run_}`);
    }
    if (passed < spec.graders.length) failed++;
    if (keep) {
      writeFileSync(`${workspace}.trace.jsonl`, child.stdout ?? '');
      lines.push(`  workspace kept: ${workspace} (trace: ${workspace}.trace.jsonl)`);
    } else {
      rmSync(workspace, { recursive: true, force: true });
    }
    console.log(lines.join('\n'));
    return {
      run: run_, exitCode: child.status, costUsd: cost, judgeCostUsd: Number(tally.cost.toFixed(4)), usingOverage: overage, claudeCodeVersion,
      models: { ...models, judge: [...tally.models].sort() }, skills, graders, ...(executed ? {} : { executed: false }),
    };
  }

  // A case's runs go side by side, as far as -j allows. With --stop-on-agreement the first two
  // go first and the rest only when some grader split.
  async function oneCase(c) {
    const graderNames = c.spec.graders.map((g) => g.name);
    const batch = (from, to) => Promise.all(Array.from({ length: to - from + 1 }, (_, i) => slot(() => oneRun(c, from + i))));
    const first = stopOnAgreement && runs >= 3 ? 2 : runs;
    const done = await batch(1, first);
    if (needsMoreRuns(done, runs, graderNames, stopOnAgreement)) done.push(...await batch(first + 1, runs));
    else if (done.length < runs) console.log(`\n-- ${c.label}: every grader agreed in ${done.length} runs, no further run`);
    return { case: c.name, graderNames, runs: done };
  }

  const caseResults = await Promise.all(cases.map(oneCase));
  if (outFile) {
    const report = buildReport({
      startedAt,
      requested: { model, judgeModel, runs, stopOnAgreement, jobs, aliasEnv: Object.fromEntries(ALIAS_ENV.map((k) => [k, process.env[k] ?? null])) },
    }, caseResults);
    writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n');
    console.log(`\nresults written to ${outFile}`);
  }
  if (unexecuted.length > 0) console.log(`\n${unexecuted.length} run(s) did not execute after ${retries} more attempt(s): ${unexecuted.join('; ')}`);
  process.exit(failed > 0 || unexecuted.length > 0 ? 1 : 0);
}

// Run only as a script; the test imports the functions above.
if (process.argv[1] && import.meta.url.toLowerCase() === pathToFileURL(resolve(process.argv[1])).href.toLowerCase()) await main();
