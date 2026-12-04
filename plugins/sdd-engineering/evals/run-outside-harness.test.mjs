// Run: node --test plugins/sdd-engineering/evals/run-outside-harness.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildReport, focusText, globPaths, gradeDeterministic, parseCase, parseSkillEvals, readTrace } from './run-outside-harness.mjs';

const here = (path) => new URL(path, import.meta.url);
const line = (obj) => JSON.stringify(obj);

test('parseCase reads the golden case: plugins, tools, turns and every grader', () => {
  const spec = parseCase(readFileSync(here('./00-golden-review/case.yaml'), 'utf8'));
  assert.equal(spec.plugins.length, 4);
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

test('readTrace takes the answer, the cost and the model ids from the trace', () => {
  const trace = [
    line({ type: 'system', subtype: 'init', model: 'claude-main-1', claude_code_version: '9.9.9' }),
    line({ type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-main-1', content: [
      { type: 'text', text: 'working' },
      { type: 'tool_use', id: 'tu_1', name: 'Agent', input: { subagent_type: 'sdd-engineering:implementer', prompt: 'x' } },
    ] } }),
    line({ type: 'assistant', parent_tool_use_id: 'tu_1', message: { model: 'claude-sub-2', content: [
      { type: 'text', text: 'subagent text is not the answer' },
      { type: 'tool_use', id: 'tu_2', name: 'Skill', input: { skill: 'engineering-paved-path:zod' } },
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
