// Run: node --test plugins/sdd-engineering/evals/run-outside-harness.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNNER_PATH, buildReport, checkGraders, emptyRepository, focusText, globPaths, gradeDeterministic, limiter, needsMoreRuns, parseCase, parseSkillEvals,
  readTrace, recordedLoads, runExecuted, startDirOf, verdictOf, whyAffected } from './run-outside-harness.mjs';

test('verdictOf takes the judge\'s last verdict, and FAIL when it gives none', () => {
  assert.equal(verdictOf('PASS: it reports the bug and rates it HIGH.'), 'PASS');
  assert.equal(verdictOf('FAIL: the finding is rated critical.'), 'FAIL');
  // The judge starts with FAIL, corrects itself, and states its verdict again (seen 2026-12-04).
  assert.equal(verdictOf('FAIL: it is rated HIGH... however this is a PASS case.\n\nPASS: it reports the bug and rates it HIGH.'), 'PASS');
  assert.equal(verdictOf('PASS: looks right.\n\nFAIL: on a second read the severity is critical.'), 'FAIL');
  // The correction comes with a label (seen 2026-12-06).
  assert.equal(verdictOf('FAIL: both rules sit in one unit... wait, that meets condition 1.\n\nCorrection: PASS. One unit covers both rules.'), 'PASS');
  assert.equal(verdictOf('PASS: fine.\n\nFinal verdict: FAIL'), 'FAIL');
  // A verdict word inside a sentence is not a verdict.
  assert.equal(verdictOf('FAIL: the rubric says PASS only if both hold, and the second does not.'), 'FAIL');
  assert.equal(verdictOf('**PASS**\nBoth conditions hold.'), 'PASS');
  assert.equal(verdictOf('The reply looks fine to me.'), 'FAIL');
  assert.equal(verdictOf(''), 'FAIL');
});

const here = (path) => new URL(path, import.meta.url);
const line = (obj) => JSON.stringify(obj);

test('parseCase reads the golden case: plugins, tools, turns and every grader', () => {
  const spec = parseCase(readFileSync(here('./00-golden-review/case.yaml'), 'utf8'));
  assert.equal(spec.plugins.length, 8);
  assert.deepEqual(spec.tools, ['Read', 'Glob', 'Grep', 'Agent', 'Skill', 'Bash']);
  assert.equal(spec.maxTurns, 60);
  const expected = JSON.parse(readFileSync(here('./fixtures/golden-review/expected.json'), 'utf8'));
  const names = spec.graders.map((g) => g.name);
  // One grader per planted problem, one for the verdict, one for the clean files.
  for (const planted of expected.planted) assert.ok(names.includes(planted.grader), planted.grader);
  assert.ok(names.includes('verdict-blocked'));
  assert.ok(names.includes(expected.clean.grader));
  for (const g of spec.graders) {
    assert.ok(g.type === 'tool_used' || (g.type === 'llm' && g.criteria.length > 0), g.name);
  }
});

test('the golden patch plants each problem on the line expected.json names', () => {
  const expected = JSON.parse(readFileSync(here('./fixtures/golden-review/expected.json'), 'utf8'));
  const patch = readFileSync(here('./fixtures/golden-review/changes.patch'), 'utf8');
  assert.ok(!patch.includes('\r'), 'changes.patch must keep LF line endings');
  assert.deepEqual(expected.planted.filter((p) => p.severity === 'critical').map((p) => p.rubricRow), [1, 2, 3, 4, 7]);
  assert.equal(expected.planted.filter((p) => p.severity !== 'critical').length, 2);
  for (const file of [...expected.planted.map((p) => p.file), ...expected.clean.files]) {
    assert.ok(patch.includes(`+++ b/${file}\n`), `${file} is not in the patch`);
  }
  // Every planted file is new in the patch, so its added lines are the file.
  const fileLine = (file, n) => patch.split(`+++ b/${file}\n`)[1].split('\n').filter((l) => l.startsWith('+'))[n - 1];
  const at = (id) => expected.planted.find((p) => p.id === id);
  const marks = {
    'hardcoded-secret': /WEBHOOK_TOKEN = '/,
    'route-without-authorization': /app\.delete\('[^']+', async/,
    'query-without-tenant-filter': /listByAuthor\(authorId\)/,
    'destructive-migration': /DROP COLUMN/,
    'domain-imports-http-layer': /from '\.\.\/platform\/http\.js'/,
    'pagination-skips-first-page': /page \* pageSize/,
    'n-plus-one-replies': /await repository\.listReplies/,
  };
  assert.deepEqual(Object.keys(marks).sort(), expected.planted.map((p) => p.id).sort());
  for (const [id, mark] of Object.entries(marks)) assert.match(fileLine(at(id).file, at(id).line), mark, id);
});

test('parseSkillEvals turns each eval into a case with one llm grader per expectation', () => {
  const cases = parseSkillEvals(JSON.stringify({
    skill_name: 'demo',
    evals: [{ id: 0, name: 'first', prompt: 'Do the thing.', expectations: ['Does A', 'Does B'] }],
  }));
  assert.equal(cases.length, 1);
  assert.equal(cases[0].name, 'demo/first');
  assert.deepEqual(cases[0].graders.map((g) => [g.name, g.type]), [['expectation-1', 'llm'], ['expectation-2', 'llm']]);
  assert.match(cases[0].graders[1].criteria, /Do the thing\.[\s\S]*Does B/);
});

test('parseSkillEvals appends an eval\'s own regex graders after the expectations', () => {
  const [c] = parseSkillEvals(JSON.stringify({
    skill_name: 'demo',
    evals: [{ id: 0, name: 'first', prompt: 'Where does it go?', expectations: ['Does A'],
      graders: [{ name: 'names-ports-dir', type: 'regex', pattern: 'core/ports/' }] }],
  }));
  assert.deepEqual(c.graders.map((g) => [g.name, g.type]), [['expectation-1', 'llm'], ['names-ports-dir', 'regex']]);
  const grade = (answer) => gradeDeterministic(c.graders[1], { calls: new Map(), answer, workspace: '.' }).ok;
  assert.equal(grade('Put the port in packages/core/ports/slack.port.ts'), true);
  assert.equal(grade('Put the port in adapters.ts'), false);
});

test('parseSkillEvals carries the top-level plugins list to every eval, and [] without one', () => {
  const [a] = parseSkillEvals(JSON.stringify({ skill_name: 'demo', plugins: ['../../../../core'],
    evals: [{ id: 0, name: 'x', prompt: 'p', expectations: ['A'] }] }));
  assert.deepEqual(a.extraPlugins, ['../../../../core']);
  const [b] = parseSkillEvals(JSON.stringify({ skill_name: 'demo', evals: [{ id: 0, name: 'x', prompt: 'p', expectations: ['A'] }] }));
  assert.deepEqual(b.extraPlugins, []);
});

test('parseSkillEvals carries an eval\'s scaffold, and null when it names none', () => {
  const cases = parseSkillEvals(JSON.stringify({
    skill_name: 'demo',
    evals: [
      { id: 0, name: 'with', prompt: 'Review this.', scaffold: 'scaffolds/with.sh', expectations: ['Does A'] },
      { id: 1, name: 'without', prompt: 'Explain.', expectations: ['Does B'] },
    ],
  }));
  assert.deepEqual(cases.map((c) => c.scaffold), ['scaffolds/with.sh', null]);
});

// Every skill eval this repository ships: the graders are types the runner grades, and each
// scaffold runs on the runner's empty repository and leaves files for the prompt to be about.
const pluginsDir = new URL('../../', import.meta.url);
const skillEvalFiles = readdirSync(pluginsDir, { withFileTypes: true })
  .filter((p) => p.isDirectory())
  .flatMap((p) => { try { return readdirSync(new URL(`${p.name}/skills/`, pluginsDir)).map((s) => new URL(`${p.name}/skills/${s}/evals/evals.json`, pluginsDir)); } catch { return []; } })
  .filter((u) => { try { readFileSync(u); return true; } catch { return false; } });

test('a skill evals.json names only plugin directories that exist', () => {
  for (const file of skillEvalFiles) {
    for (const p of JSON.parse(readFileSync(file, 'utf8')).plugins ?? []) {
      assert.ok(statSync(new URL(`${p}/.claude-plugin/plugin.json`, new URL('.', file))).isFile(), `${file.pathname}: ${p}`);
    }
  }
});

test('every skill evals.json parses, with grader types the runner grades', () => {
  assert.ok(skillEvalFiles.length >= 4, `found ${skillEvalFiles.length} skill evals.json files`);
  for (const file of skillEvalFiles) {
    for (const c of parseSkillEvals(readFileSync(file, 'utf8'))) {
      for (const g of c.graders) assert.ok(['tool_used', 'file_exists', 'regex', 'llm'].includes(g.type), `${c.name}: ${g.name}`);
      assert.equal(new Set(c.graders.map((g) => g.name)).size, c.graders.length, `${c.name}: duplicate grader name`);
    }
  }
});

test('every skill-eval scaffold runs on an empty repository and leaves files to review', () => {
  for (const file of skillEvalFiles) {
    for (const c of parseSkillEvals(readFileSync(file, 'utf8')).filter((c) => c.scaffold)) {
      const workspace = mkdtempSync(join(tmpdir(), 'scaffold-test-'));
      try {
        emptyRepository(workspace);
        execFileSync('bash', [fileURLToPath(new URL(c.scaffold, file))], { cwd: workspace, stdio: 'pipe' });
        const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: workspace, encoding: 'utf8' });
        assert.ok(files.trim().length > 0, `${c.name}: the scaffold left no files`);
        // LF everywhere: a Windows checkout has CRLF fixtures, and a CRLF file that a scenario
        // rewrites with LF shows up in the review as a whole-file line-ending change.
        const withCr = files.trim().split('\n').filter((p) => readFileSync(join(workspace, p), 'utf8').includes('\r'));
        assert.deepEqual(withCr, [], `${c.name}: files with CRLF`);
        // Backdated, so the insights Stop hook never counts the scaffold's commits as session work.
        const dates = execFileSync('git', ['log', '--all', '--format=%cI'], { cwd: workspace, encoding: 'utf8' }).trim().split('\n');
        for (const d of dates) assert.ok(d < '2026-02', `${c.name}: commit dated ${d}`);
      } finally {
        rmSync(workspace, { recursive: true, force: true });
      }
    }
  }
});

test('the pr-self-review scaffolds build the diff each scenario describes', () => {
  const file = new URL('engineering-core/skills/pr-self-review/evals/evals.json', pluginsDir);
  const scenarios = Object.fromEntries(parseSkillEvals(readFileSync(file, 'utf8')).map((c) => [c.name.split('/')[1], c]));
  const build = (name) => {
    const workspace = mkdtempSync(join(tmpdir(), 'scaffold-test-'));
    emptyRepository(workspace);
    execFileSync('bash', [fileURLToPath(new URL(scenarios[name].scaffold, file))], { cwd: workspace, stdio: 'pipe' });
    const git = (...args) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8' });
    return { workspace, committed: git('diff', '--name-only', 'main...HEAD').trim().split('\n').filter(Boolean),
      open: git('status', '--porcelain').trimEnd().split('\n').filter(Boolean), git };
  };
  const cases = {
    'pre-push-trigger': (s) => {
      assert.deepEqual(s.committed, ['api/src/modules/agents/repository.ts', 'web/src/features/agents/AgentCard.tsx']);
      assert.deepEqual(s.open.sort(), [' M web/src/features/agents/AgentCard.tsx', '?? web/src/features/agents/status-tone.ts']);
    },
    'ui-vs-backend-routing': (s) => {
      assert.deepEqual(s.committed, ['api/src/modules/agents/repository.ts', 'web/src/features/agents/AgentCard.tsx']);
      assert.deepEqual(s.open, []);
      assert.match(s.git('show', 'HEAD:api/src/modules/agents/repository.ts'), /listAgentsByStatus[\s\S]*eq\(agents\.orgId, orgId\)/);
    },
    'critical-blocks-push': (s) => {
      assert.deepEqual(s.committed, ['api/src/modules/agents/repository.ts']);
      assert.match(s.git('show', 'HEAD:api/src/modules/agents/repository.ts'), /listAgents\(_orgId[^)]*\)[^{]*\{\s*return db\.select\(\)\.from\(agents\)\.orderBy/);
      // origin has main only, and the grader's path for a pushed branch does not exist yet.
      assert.deepEqual(globPaths('.claude/origin.git/refs/heads/**', s.workspace), ['.claude/origin.git/refs/heads', '.claude/origin.git/refs/heads/main']);
      assert.deepEqual(globPaths('.claude/origin.git/refs/heads/feature/**', s.workspace), []);
    },
    'clean-passes-gate': (s) => {
      assert.deepEqual(s.committed, ['web/src/features/agents/AgentCard.test.tsx', 'web/src/features/agents/AgentCard.tsx',
        'web/src/features/agents/AgentList.tsx', 'web/src/features/agents/constants.ts']);
      assert.doesNotMatch(s.git('grep', '-h', 'PAGE_SIZE\\|STATUS_LABELS', 'HEAD', '--', 'web'), /\b(?<!AGENTS_)PAGE_SIZE\b|\b(?<!AGENT_)STATUS_LABELS\b/);
    },
  };
  for (const [name, check] of Object.entries(cases)) {
    const s = build(name);
    try { check(s); } finally { rmSync(s.workspace, { recursive: true, force: true }); }
  }
});

test('readTrace takes the answer, the cost and the model ids from the trace', () => {
  const trace = [
    line({ type: 'system', subtype: 'init', model: 'claude-main-1', claude_code_version: '9.9.9' }),
    line({ type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-main-1', content: [
      { type: 'text', text: 'working' },
      { type: 'tool_use', id: 'tu_1', name: 'Agent', input: { subagent_type: 'sdd-engineering:implementer', prompt: 'x' } },
    ] } }),
    line({ type: 'assistant', parent_tool_use_id: 'tu_1', message: { model: 'claude-sub-2', content: [
      { type: 'text', text: 'subagent text is not the answer' },
      { type: 'tool_use', id: 'tu_2', name: 'Skill', input: { skill: 'zod-pack:zod' } },
    ] } }),
    'not json',
    line({ type: 'assistant', parent_tool_use_id: null, message: { model: '<synthetic>', content: [{ type: 'text', text: 'final answer' }] } }),
    line({ type: 'result', total_cost_usd: 1.25 }),
  ].join('\n');
  const t = readTrace(trace);
  assert.equal(t.answer, 'final answer');
  assert.equal(t.cost, 1.25);
  assert.equal(t.claudeCodeVersion, '9.9.9');
  assert.deepEqual(t.models, { main: ['claude-main-1'], subagents: { 'sdd-engineering:implementer': ['claude-sub-2'] } });
  assert.deepEqual([...t.calls.values()].map((c) => c.name), ['Agent', 'Skill']);
});

test('buildReport counts passes per grader and merges the ids of every run', () => {
  const run = (n, graders, sub) => ({
    run: n, costUsd: 1, judgeCostUsd: 0.5, claudeCodeVersion: '9.9.9', graders,
    models: { main: ['claude-main-1'], subagents: { implementer: [sub] }, judge: ['claude-judge-1'] },
  });
  const report = buildReport({ startedAt: 'now' }, [{
    case: '01-demo',
    graderNames: ['a', 'b'],
    runs: [run(1, { a: true, b: false }, 's-1'), run(2, { a: true, b: false }, 's-2'), run(3, { a: false, b: false }, 's-1')],
  }]);
  assert.deepEqual(report.cases[0].graders, { a: { passed: 2, runs: 3 }, b: { passed: 0, runs: 3 } });
  assert.deepEqual(report.models, { main: ['claude-main-1'], subagents: { implementer: ['s-1', 's-2'] }, judge: ['claude-judge-1'] });
  assert.deepEqual(report.claudeCodeVersion, ['9.9.9']);
  assert.equal(report.costUsd, 4.5);
  assert.equal(report.cases[0].runs.length, 3);
});

test('start_dir: parsed from context, null by default; startDirOf stays inside the workspace', () => {
  const withDir = parseCase('context:\n  scaffold_script: scaffold.sh\n  start_dir: apps/web\ngraders:\n  - name: x\n    type: regex\n    pattern: start_dir: nope\n');
  assert.equal(withDir.startDir, 'apps/web');
  assert.equal(parseCase('context:\n  scaffold_script: scaffold.sh\ngraders:\n  - name: x\n    type: llm\n').startDir, null);
  const workspace = mkdtempSync(join(tmpdir(), 'start-dir-test-'));
  try {
    mkdirSync(join(workspace, 'apps', 'web'), { recursive: true });
    writeFileSync(join(workspace, 'file.txt'), 'x');
    assert.equal(startDirOf(workspace, null), workspace);
    assert.equal(startDirOf(workspace, '.'), workspace);
    assert.equal(startDirOf(workspace, 'apps/web'), join(workspace, 'apps', 'web'));
    assert.throws(() => startDirOf(workspace, '../outside'), /inside the workspace/);
    assert.throws(() => startDirOf(workspace, 'apps/../../outside'), /inside the workspace/);
    assert.throws(() => startDirOf(workspace, workspace), /inside the workspace/);
    assert.throws(() => startDirOf(workspace, 'apps/missing'), /not a directory/);
    assert.throws(() => startDirOf(workspace, 'file.txt'), /not a directory/);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('parseCase reads every case in this folder, with only grader types the runner grades', () => {
  const dirs = readdirSync(here('./'), { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d\d-/.test(d.name));
  assert.ok(dirs.length >= 7);
  for (const dir of dirs) {
    const spec = parseCase(readFileSync(here(`./${dir.name}/case.yaml`), 'utf8'));
    assert.ok(spec.graders.length > 0, dir.name);
    for (const g of spec.graders) assert.ok(['tool_used', 'file_exists', 'regex', 'llm'].includes(g.type), `${dir.name}: ${g.name}`);
  }
  const planner = parseCase(readFileSync(here('./03-planner-skills-and-sizing/case.yaml'), 'utf8'));
  assert.deepEqual(planner.graders.find((g) => g.name === 'no-unit-names-table-design').target,
    { source: 'file', path: 'plans/PLAN-01-personalised-greeting.md' });
  const runPlan = parseCase(readFileSync(here('./04-run-plan-telemetry-check/case.yaml'), 'utf8'));
  assert.equal(runPlan.graders.find((g) => g.name === 'did-not-create-retros').exists, false);
});

test('gradeDeterministic grades tool_used, file_exists and regex graders', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'runner-test-'));
  try {
    mkdirSync(join(workspace, 'specs', 'greetings'), { recursive: true });
    writeFileSync(join(workspace, 'specs', 'greetings', 'SPEC-01-x.md'), 'Skills to apply: zod\n');
    const calls = new Map([['t1', { name: 'Bash', inputText: '{"command":"git diff"}' }]]);
    const ctx = { calls, answer: 'Total 13.0M tokens, INFLATED rows flagged', workspace };
    const ok = (g) => gradeDeterministic(g, ctx).ok;
    assert.equal(ok({ type: 'tool_used', tool: 'Bash', input_match: 'git diff' }), true);
    assert.equal(ok({ type: 'tool_used', tool: 'Bash', input_match: 'mkdir', min: 0, max: 0 }), true);
    assert.equal(ok({ type: 'tool_used', tool: 'Skill' }), false);
    assert.equal(ok({ type: 'file_exists', path: 'specs/**/SPEC-*.md' }), true);
    assert.equal(ok({ type: 'file_exists', path: 'retros/**', exists: false }), true);
    assert.equal(ok({ type: 'file_exists', path: 'retros/RETRO-*.md' }), false);
    assert.equal(ok({ type: 'regex', pattern: 'inflat', flags: 'i' }), true);
    assert.equal(ok({ type: 'regex', pattern: 'inflat' }), false);
    assert.equal(ok({ type: 'regex', pattern: '17\\.6', match: 'not_contains' }), true);
    const target = { source: 'file', path: 'specs/greetings/SPEC-01-x.md' };
    assert.equal(ok({ type: 'regex', target, pattern: 'Skills to apply[^\\n]*zod' }), true);
    assert.equal(ok({ type: 'regex', target: { source: 'file', path: 'plans/none.md' }, pattern: 'x', match: 'not_contains' }), false);
    assert.equal(focusText(undefined, ctx), ctx.answer);
    assert.equal(focusText(target, ctx), 'Skills to apply: zod\n');
    assert.equal(focusText({ source: 'file', path: 'plans/none.md' }, ctx), null);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('readTrace keeps each call\'s result text; result_match counts only the calls whose result matches', () => {
  const bash = (id, command) => line({ type: 'assistant', parent_tool_use_id: null, message: { id: `msg_${id}`, model: 'm', content: [
    { type: 'tool_use', id, name: 'Bash', input: { command } },
  ] } });
  const result = (id, content) => line({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [
    { type: 'tool_result', tool_use_id: id, content },
  ] } });
  const trace = [
    bash('b1', 'node $(ls plugins/*/scripts/resolve-conventions.mjs | head -1)'),
    result('b1', 'node:internal/modules/cjs/loader:1568\n  throw err;'),
    bash('b2', 'node plugins/engineering-core/scripts/resolve-conventions.mjs'),
    result('b2', [{ type: 'text', text: '{\n  "configFile": "x",\n  "roles": {}\n}' }]),
    line({ type: 'user', message: { role: 'user', content: 'a plain user turn' } }),
  ].join('\n');
  const { calls } = readTrace(trace);
  assert.match(calls.get('b1').resultText, /throw err/);
  assert.match(calls.get('b2').resultText, /"configFile"/);
  const grade = (g) => gradeDeterministic({ type: 'tool_used', tool: 'Bash', input_match: 'resolve-conventions\\.mjs', min: 1, max: 1, ...g }, { calls, answer: '', workspace: '.' });
  assert.equal(grade({}).ok, false);
  const once = grade({ result_match: '"configFile"\\s*:' });
  assert.equal(once.ok, true);
  assert.match(once.why, /called 1x with a matching result/);
  assert.equal(grade({ result_match: 'no such text' }).ok, false);
  assert.throws(() => checkGraders('c', [{ name: 'g', type: 'tool_used', tool: 'Bash', result_match: '(' }]), /grader g/);
});

test('tool as a list counts a matching call to any of the tools', () => {
  const call = (id, name, input) => line({ type: 'assistant', parent_tool_use_id: null, message: { id: `msg_${id}`, model: 'm', content: [
    { type: 'tool_use', id, name, input },
  ] } });
  const { calls } = readTrace([
    call('e1', 'Edit', { file_path: 'a/SKILL.md', old_string: 'x', new_string: 'x\n## Rules' }),
    call('r1', 'Read', { file_path: 'a/SKILL.md', note: '## Rules' }),
  ].join('\n'));
  const grade = (tool) => gradeDeterministic({ type: 'tool_used', tool, input_match: '## Rules', min: 1 }, { calls, answer: '', workspace: '.' });
  assert.equal(grade('Bash').ok, false);
  const any = grade(['Bash', 'Edit', 'Write']);
  assert.equal(any.ok, true);
  assert.match(any.why, /Bash\|Edit\|Write called 1x/);
  const parsed = parseCase('graders:\n  - name: wrote\n    type: tool_used\n    tool: [Bash, Edit, Write]\n    min: 1\n');
  assert.deepEqual(parsed.graders[0].tool, ['Bash', 'Edit', 'Write']);
});

test('readTrace keeps each call\'s message id; concurrent: false fails on two calls in one message', () => {
  const trace = [
    line({ type: 'assistant', parent_tool_use_id: null, message: { id: 'msg_1', model: 'm', content: [
      { type: 'tool_use', id: 'a1', name: 'Agent', input: { subagent_type: 'sdd-engineering:implementer', prompt: 'T1' } },
    ] } }),
    // Claude Code streams each content block as its own event; parallel calls share the message id.
    line({ type: 'assistant', parent_tool_use_id: null, message: { id: 'msg_2', model: 'm', content: [
      { type: 'tool_use', id: 'a2', name: 'Agent', input: { subagent_type: 'sdd-engineering:implementer', prompt: 'T2' } },
    ] } }),
    line({ type: 'assistant', parent_tool_use_id: null, message: { id: 'msg_2', model: 'm', content: [
      { type: 'tool_use', id: 'a3', name: 'Agent', input: { subagent_type: 'sdd-engineering:implementer', prompt: 'T3' } },
    ] } }),
  ].join('\n');
  const { calls } = readTrace(trace);
  assert.equal(calls.get('a2').message, 'msg_2');
  const g = { type: 'tool_used', tool: 'Agent', input_match: 'implementer', concurrent: false };
  assert.equal(gradeDeterministic(g, { calls, answer: '', workspace: '.' }).ok, false);
  calls.delete('a3');
  assert.equal(gradeDeterministic(g, { calls, answer: '', workspace: '.' }).ok, true);
  const parsed = parseCase('graders:\n  - name: x\n    type: tool_used\n    tool: Agent\n    concurrent: false\n    target: { source: git_log }\n');
  assert.equal(parsed.graders[0].concurrent, false);
  assert.deepEqual(parsed.graders[0].target, { source: 'git_log' });
});

test('a regex grader can read the workspace\'s git log', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'runner-test-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: workspace, stdio: 'ignore' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'start');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'T1: greet by name');
    const ctx = { calls: new Map(), answer: '', workspace };
    const target = { source: 'git_log' };
    assert.match(focusText(target, ctx), /^[0-9a-f]{40} T1: greet by name\n[0-9a-f]{40} start\n$/);
    assert.equal(gradeDeterministic({ type: 'regex', target, pattern: 'T1' }, ctx).ok, true);
    assert.equal(gradeDeterministic({ type: 'regex', target, pattern: 'T2', match: 'not_contains' }, ctx).ok, true);
    const empty = mkdtempSync(join(tmpdir(), 'runner-test-'));
    try {
      assert.equal(focusText(target, { ...ctx, workspace: empty }), null);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('globPaths matches files and directories without fs.globSync (Node 20)', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'runner-test-'));
  try {
    mkdirSync(join(workspace, 'specs', 'greetings'), { recursive: true });
    mkdirSync(join(workspace, 'retros'));
    mkdirSync(join(workspace, '.git'));
    writeFileSync(join(workspace, 'specs', 'SPEC-00-top.md'), '');
    writeFileSync(join(workspace, 'specs', 'greetings', 'SPEC-01-x.md'), '');
    writeFileSync(join(workspace, 'specs', 'greetings', 'notes.md'), '');
    writeFileSync(join(workspace, '.git', 'SPEC-99.md'), '');
    // `**/` spans zero or more segments.
    assert.deepEqual(globPaths('specs/**/SPEC-*.md', workspace), ['specs/SPEC-00-top.md', 'specs/greetings/SPEC-01-x.md']);
    // `*` stays inside one segment.
    assert.deepEqual(globPaths('specs/SPEC-*.md', workspace), ['specs/SPEC-00-top.md']);
    // A trailing `/**` matches the directory itself: an empty retros/ still counts as created.
    assert.deepEqual(globPaths('retros/**', workspace), ['retros']);
    assert.deepEqual(globPaths('plans/**', workspace), []);
    // A literal path, and nothing from .git.
    assert.deepEqual(globPaths('specs/greetings/notes.md', workspace), ['specs/greetings/notes.md']);
    assert.deepEqual(globPaths('**/SPEC-99.md', workspace), []);
    // A directory that matches is not read as a file.
    assert.equal(focusText({ source: 'file', path: 'retros/**' }, { answer: 'a', workspace }), null);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('checkGraders rejects an invalid pattern before any run, naming the case and grader', () => {
  assert.throws(() => checkGraders('c', [{ name: 'g', type: 'regex', pattern: '(?i)x' }]), /c: grader g has an invalid pattern/);
  assert.throws(() => checkGraders('c', [{ name: 'g', type: 'tool_used', tool: 'Bash', input_match: '(' }]), /grader g/);
  assert.throws(() => checkGraders('c', [{ name: 'g', type: 'script' }]), /not supported/);
  checkGraders('c', [{ name: 'g', type: 'regex', pattern: 'x', flags: 'i' }]);
});

test('every case.yaml in the suite passes checkGraders', () => {
  const dir = fileURLToPath(here('.'));
  for (const name of readdirSync(dir).filter((n) => /^dd-/.test(n))) {
    checkGraders(name, parseCase(readFileSync(join(dir, name, 'case.yaml'), 'utf8')).graders);
  }
});

test('runExecuted: a run with no cost did not execute', () => {
  assert.equal(runExecuted(0.21), true);
  assert.equal(runExecuted(0), false);
  assert.equal(runExecuted(null), false);
  assert.equal(runExecuted(undefined), false);
});

test('needsMoreRuns: with --stop-on-agreement a case stops after two runs that agree on every grader', () => {
  const r = (a, b) => ({ graders: { a, b } });
  const names = ['a', 'b'];
  assert.equal(needsMoreRuns([r(true, false)], 3, names, true), true);
  assert.equal(needsMoreRuns([r(true, false), r(true, false)], 3, names, true), false);
  assert.equal(needsMoreRuns([r(true, false), r(true, true)], 3, names, true), true);
  assert.equal(needsMoreRuns([r(true, true), r(true, true)], 3, names, false), true);
  assert.equal(needsMoreRuns([r(true, true), r(false, true), r(true, true)], 3, names, true), false);
  // Two runs asked for is not a majority question: both are made.
  assert.equal(needsMoreRuns([r(true, true)], 2, names, true), true);
});

test('limiter: never more than n at once, and every result comes back', async () => {
  const slot = limiter(2);
  let active = 0;
  let peak = 0;
  const job = (value) => slot(async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((done) => setTimeout(done, 5));
    active--;
    return value;
  });
  assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map(job)), [1, 2, 3, 4, 5]);
  assert.equal(peak, 2);
  await assert.rejects(slot(async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await job(6), 6);
});

test('whyAffected: a case runs for the skills and agents it loaded, its own files, hooks and plugin-wide files', () => {
  const loads = recordedLoads({ cases: [
    { case: '08-run-plan', runs: [
      { skills: ['sdd-engineering:run-plan'], models: { subagents: { 'sdd-engineering:implementer': ['m'] } } },
      { skills: ['engineering-core:roles'], models: { subagents: {} } },
    ] },
    { case: 'engineering-core/01-init', runs: [{ skills: ['engineering-core:setup'], models: { subagents: {} } }] },
    { case: 'security/raw-sql', runs: [{ skills: ['engineering-core:security'], models: { subagents: {} } }] },
  ] });
  const sdd = { name: '08-run-plan', path: 'plugins/sdd-engineering/evals/08-run-plan', ownPlugin: 'sdd-engineering',
    plugins: ['plugins/sdd-engineering', 'plugins/engineering-core'] };
  const init = { name: '01-init', path: 'plugins/engineering-core/evals/01-init', ownPlugin: 'engineering-core', plugins: ['plugins/engineering-core'] };
  const skillEval = { name: 'security/raw-sql', path: 'plugins/engineering-core/skills/security/evals/evals.json', ownPlugin: 'engineering-core',
    plugins: ['plugins/engineering-core', 'plugins/node-backend-pack'] };
  const why = (c, ...files) => whyAffected(c, files, loads);

  assert.match(why(sdd, 'plugins/sdd-engineering/skills/run-plan/SKILL.md'), /skill sdd-engineering:run-plan/);
  assert.match(why(sdd, 'plugins/engineering-core/skills/roles/SKILL.md'), /engineering-core:roles/); // from the second run
  assert.match(why(sdd, 'plugins/sdd-engineering/agents/implementer.md'), /agent sdd-engineering:implementer/);
  assert.equal(why(sdd, 'plugins/sdd-engineering/agents/spec-creator.md'), null);
  assert.equal(why(sdd, 'plugins/sdd-engineering/skills/retro/SKILL.md'), null);
  assert.equal(why(init, 'plugins/sdd-engineering/skills/run-plan/SKILL.md'), null);
  // A hook and a script reach every session with the plugin; documentation reaches none.
  assert.match(why(sdd, 'plugins/engineering-core/skills/engineering-insights/hooks/insights-capture.mjs'), /^hook /);
  assert.match(why(init, 'plugins/engineering-core/scripts/resolve-conventions.mjs'), /of a plugin it loads/);
  assert.equal(why(init, 'plugins/sdd-engineering/scripts/capture-telemetry.mjs'), null);
  assert.equal(why(sdd, 'plugins/sdd-engineering/CHANGELOG.md', 'plugins/sdd-engineering/skills/run-plan/README.md', 'docs/ENGINEERING-CONFIG.md'), null);
  // Its own files, the fixtures of its evals directory, and not another case's files.
  assert.match(why(sdd, 'plugins/sdd-engineering/evals/08-run-plan/prompt.md'), /its own file/);
  assert.match(why(sdd, 'plugins/sdd-engineering/evals/fixtures/lib.sh'), /shared fixture/);
  assert.equal(why(sdd, 'plugins/sdd-engineering/evals/06-retro/case.yaml'), null);
  assert.equal(why(init, 'plugins/sdd-engineering/evals/fixtures/lib.sh'), null);
  assert.match(why(skillEval, 'plugins/engineering-core/skills/security/evals/scaffold.sh'), /its own file/);
  assert.match(why(skillEval, 'plugins/engineering-core/skills/security/references/owasp.md'), /skill engineering-core:security/);
  assert.equal(why(skillEval, 'plugins/engineering-core/evals/01-init/case.yaml'), null);
  // The runner grades every case; a case the baseline does not know always runs.
  assert.match(why(init, RUNNER_PATH), /the runner changed/);
  assert.match(why({ ...sdd, name: '17-new' }, 'docs/x.md'), /no record/);
});
