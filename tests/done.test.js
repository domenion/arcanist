'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { antigravity } = require('../clients');
const { git, project: committedProject } = require('./project');

const TABLE = '| ID | Feature | Depends | Waiting on | Status |\n| --- | --- | --- | --- | --- |\n';
const PROJECT = {
  'src/app.js': '1\n',
  'docs/dev/ROADMAP.md': `# Roadmap\n\n## Active\n\n${TABLE}| DS-1 | [Halls](../design/guild/DS-1_HALLS.md) | — | — | In progress |\n| D9 | [Double submit](KNOWN_ISSUES.md#d9--double-submit) | — | — | Scheduled |\n| RF-4 | Merge the $& adapters | DS-1 | — | Scheduled |\n`,
  'docs/dev/KNOWN_ISSUES.md': '# Known Issues\n\n<!-- next-ids: D10 G3 -->\n\n## Defects\n\n### D8 — Keep me\n\n- **Status:** Open\n\n### D9 — Double submit\n\n- **Status:** Open\n\n## Gaps\n\n### G2 — No retry\n\n- **Status:** Open\n',
  'docs/design/README.md': '# Design\n\n- [Guild](guild/README.md)\n',
  'docs/design/guild/README.md': '# Guild\n\n- [Guild rules](guild.md)\n- [DS-1 Halls](DS-1_HALLS.md)\n',
  'docs/design/guild/guild.md': '# Guild\n\nUp: [Guild](README.md) · Code: none\n\nHalls come from [the intent](DS-1_HALLS.md#rules).\n',
  'docs/design/guild/DS-1_HALLS.md': '# DS-1 Halls\n\nUp: [Guild](README.md) · Changes: [Guild](guild.md)\n\n## Rules\n',
  'docs/technical/README.md': '# Technical\n\n- [Features](FEATURES.md)\n',
  'docs/technical/FEATURES.md': '# Features\n\nUp: [Technical](README.md)\n\nIDs: next GU-02.\n\n| ID | Feature | Roadmap |\n| --- | --- | --- |\n| GU-01 | Halls | DS-1, RF-4 |\n',
};
const PLAN = 'docs/dev/PL-007_HALLS.md';

function plan({ items = 'DS-1', resolves = 'G2', rounds = [['fail', 'no test for a full hall'], ['pass', '—']] } = {}) {
  return `# PL-007 Halls\n\n- **Mode:** design\n- **Roadmap:** ${items}\n- **Resolves:** ${resolves}\n- **Size:** M — 9 files\n\n## Review\n\n| Round | Verdict | Findings |\n| --- | --- | --- |\n${rounds.map(([verdict, finding], i) => `| ${i + 1} | ${verdict} | ${finding} |\n`).join('')}`;
}

function project(t, files = {}) {
  const space = committedProject(t, { ...PROJECT, ...files });
  return { ...space, done: (...args) => space.arc('done', ...args) };
}

function build(space) {
  space.put('src/app.js', '2\n');
  space.put('docs/design/guild/guild.md', space.read('docs/design/guild/guild.md').replace('Code: none', 'Code: [app](../../../src/app.js)') + '\n- A hall holds ten.\n');
}

test('done closes the only open plan: intent, row, finding, feature, plan and metrics', t => {
  const space = project(t, { [PLAN]: plan() });
  build(space);
  const result = space.done();
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /DS-1 now lives in docs\/design\/guild\/guild\.md$/m);

  const roadmap = space.read('docs/dev/ROADMAP.md');
  assert.match(roadmap, /## Done\n\n\| ID .*\n\| --- .*\n\| DS-1 \| \[Halls\]\(\.\.\/design\/guild\/guild\.md\) \| — \| — \| Done \|\n$/);
  assert.match(roadmap, /\| RF-4 \| Merge the \$& adapters \| DS-1 \| — \| Scheduled \|/);
  assert.ok(!space.has('docs/design/guild/DS-1_HALLS.md') && !space.has(PLAN));
  assert.equal(space.read('docs/design/guild/README.md'), '# Guild\n\n- [Guild rules](guild.md)\n');
  assert.match(space.read('docs/design/guild/guild.md'), /Halls come from the intent\./);
  assert.match(space.read('docs/technical/FEATURES.md'), /\| GU-01 \| Halls \| RF-4 \|/);
  const known = space.read('docs/dev/KNOWN_ISSUES.md');
  assert.ok(!known.includes('G2') && known.includes('D9 — Double submit') && known.includes('next-ids: D10 G3'));
  assert.match(space.read('docs/dev/METRICS.md'), /\| \d{4}-\d\d-\d\d \| PL-007_HALLS \| design \| M \| 2 \| 1 \| — \| no test for a full hall \(r1\) \| G2 No retry; DS-1 \|\n$/);

  const staged = git(space.root, 'diff', '--cached', '--name-only');
  assert.ok(staged.includes(PLAN) && staged.includes('METRICS.md') && !staged.includes('src/app.js'), 'only the close is staged');
  assert.equal(space.arc('check').code, 0);
});

test('a refused close changes nothing and says why', t => {
  const space = project(t, { [PLAN]: plan() });
  const refused = (why, ...args) => space.refused('done', why, ...args);
  refused('DS-1 rules are in no system doc');
  build(space);
  refused('PL-009 is not open; open plans: PL-007', 'PL-009');
  refused('D99: no open roadmap row', 'D99');
  refused('usage: arc done', '--help');
  refused('usage: arc done', '--job');

  space.put('gates.json', '{}');
  space.put('scripts/gates.js', 'process.exit(1);\n');
  refused('the gates did not pass');
  space.put('scripts/gates.js', '');

  space.put('docs/proposal/idea.md', '[gone](missing.md)\n');
  refused('the docs would not pass after the close');
  fs.rmSync(path.join(space.root, 'docs/proposal'), { recursive: true });

  space.put('docs/dev/PL-008_OTHER.md', plan({ items: 'RF-4', resolves: 'none' }));
  refused('which job\\? open plans: PL-007, PL-008');
  space.put(PLAN, plan({ rounds: [['pass', '—'], ['fail', 'x']] }));
  refused('PL-007 has no passing last row', 'PL-007');
  space.put(PLAN, plan());
  assert.equal(space.done('PL-007').code, 0);
});

test('a small job closes by its items or its name', t => {
  const space = project(t);
  space.put('src/app.js', '2\n');
  assert.equal(space.done('D9').code, 0);
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| D9 \| Double submit \| — \| — \| Done \|/, 'the row keeps the name without the link');
  assert.match(space.read('docs/dev/METRICS.md'), /\| D9 \| fix \| S \| 1 \| 0 \| — \| — \| D9 Double submit \|\n$/);
  assert.equal(space.done('G2').code, 0, 'a finding without a row closes too');
  assert.equal(space.done('--job', 'rename a | b').code, 0);
  const rows = space.read('docs/dev/METRICS.md').split('\n').filter(line => /^\| \d/.test(line));
  assert.equal(rows.length, 3);
  assert.match(rows[2], /\| rename a \/ b \| — \| S \|/);
});

test('version 4 rows stay in their own table', t => {
  const old = '# Metrics\n\n| Date | Type | Target |\n| --- | --- | --- |\n| 2026-01-01 | job | x |\n';
  const space = project(t, { 'docs/dev/METRICS.md': old });
  assert.equal(space.done('RF-4').code, 0);
  assert.equal(space.done('D9').code, 0);
  const text = space.read('docs/dev/METRICS.md');
  assert.ok(text.startsWith(`${old}\n## Jobs\n`));
  assert.equal(text.match(/Failed reviews/g).length, 1);
});

function log(file, ...entries) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, entries.map(entry => JSON.stringify(entry)).join('\n'));
}

test('the cost of Antigravity counts its own sessions and agents of this project only', t => {
  const space = project(t, { [PLAN]: plan({ items: 'RF-4', resolves: 'none' }) });
  const said = (content, created_at = '2002-01-01T00:00:00Z') => ({ type: 'USER_INPUT', created_at, content });
  const answer = (created_at, input_tokens, cache_read_tokens, output_tokens) => ({ type: 'PLANNER_RESPONSE', created_at, input_tokens, cache_read_tokens, output_tokens });
  const conversation = (app, id, ...entries) => log(path.join(space.base, '.gemini', app, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl'), ...entries);
  const prompt = root => antigravity.agent.invoke({ root, role: 'builder', promptFile: 'brief.md', model: 'm', session: null }).args[1];

  conversation('antigravity', 'main', said(space.arc('session').out), said('write PL-007_HALLS.md'), answer('2001-01-01T00:00:00Z', 9e6, 0, 0), answer('2002-01-01T00:00:01Z', 10000, 20000, 1000));
  conversation('antigravity-cli', 'agent', said(prompt(space.root)), answer('2002-01-01T00:00:02Z', 3000, 0, 0));
  conversation('antigravity-cli', 'elsewhere', said(prompt(`${space.root}-2`)), answer('2002-01-01T00:00:03Z', 5e6, 0, 0));
  fs.mkdirSync(path.join(space.base, '.gemini', 'antigravity-cli', 'brain', 'empty'));

  const result = space.done();
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /cost: antigravity ~20k;/);
});

test('cost counts each client from the first mention of the plan, and prices only known models', t => {
  const space = project(t, { [PLAN]: plan({ items: 'RF-4', resolves: 'none' }) });
  const turn = (timestamp, id, model, usage, content = '') => ({ type: 'assistant', timestamp, requestId: id, message: { id, model, content, usage } });
  const claude = path.join(space.base, 'claude', 'projects', space.root.replace(/[^A-Za-z0-9]/g, '-'));
  log(path.join(claude, 'main.jsonl'),
    turn('2001-01-01T00:00:00Z', 'a', 'claude-opus-5-6', { output_tokens: 9e6 }, 'an earlier job'),
    { type: 'call-started', timestamp: '2002-01-01T00:00:02Z', note: 'PL-007_HALLS.md, logged ahead of the turn that made the call' },
    turn('2002-01-01T00:00:00Z', 'b', 'claude-opus-5-6', { output_tokens: 1e5 }, 'write PL-007_HALLS.md'),
    turn('2002-01-01T00:00:00Z', 'b', 'claude-opus-5-6', { output_tokens: 1e5 }, 'the same response again'));
  log(path.join(claude, 'main', 'subagents', 'agent-1.jsonl'), turn('2002-01-01T00:01:00Z', 'c', 'claude-opus-9', { input_tokens: 1000 }));
  const count = (timestamp, input, cached, output) => ({ timestamp, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } } });
  const sessions = path.join(space.base, 'codex', 'sessions', '2002');
  const meta = cwd => ({ timestamp: '2002-01-01T00:00:00Z', type: 'session_meta', payload: { cwd } });
  log(path.join(sessions, 'rollout-a.jsonl'), meta(space.root), count('2001-06-01T00:00:00Z', 50000, 0, 0), count('2002-01-02T00:00:00Z', 80000, 10000, 1000), count('2002-01-02T00:00:01Z', 80000, 10000, 1000));
  log(path.join(sessions, 'rollout-b.jsonl'), meta(space.base), count('2002-01-02T00:00:00Z', 900000, 0, 0));

  const result = space.done();
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /cost: claude \$2\.00 ~501k \(1 unpriced turns\) \+ codex ~26k;/);
});

test('the tokens of Claude weigh what their kind costs on that model', t => {
  const space = project(t, { [PLAN]: plan({ items: 'RF-4', resolves: 'none' }) });
  const spent = { cache_creation_input_tokens: 180000, cache_creation: { ephemeral_1h_input_tokens: 100000 }, cache_read_input_tokens: 1e6 };
  log(path.join(space.base, 'claude', 'projects', space.root.replace(/[^A-Za-z0-9]/g, '-'), 'main.jsonl'),
    { type: 'assistant', timestamp: '2002-01-01T00:00:00Z', requestId: 'a', message: { id: 'a', model: 'claude-sonnet-5-6', content: 'write PL-007_HALLS.md', usage: spent } });
  const { out } = space.done();
  assert.match(out, /cost: claude \$0\.70 ~350k;/, '200k for the hour, 100k for five minutes, 50k read');
});
