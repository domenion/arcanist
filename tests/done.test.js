'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { run } = require('../engine');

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

function git(root, ...args) {
  const result = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

// A committed project with empty client folders, so no transcript of this machine is read.
function project(t, files = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arc-done-')));
  const root = path.join(base, 'project');
  const before = [process.env.CLAUDE_CONFIG_DIR, process.env.CODEX_HOME];
  process.env.CLAUDE_CONFIG_DIR = path.join(base, 'claude');
  process.env.CODEX_HOME = path.join(base, 'codex');
  t.after(() => {
    ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'].forEach((name, i) => (before[i] === undefined ? delete process.env[name] : process.env[name] = before[i]));
    fs.rmSync(base, { recursive: true, force: true });
  });
  const space = {
    base,
    root,
    put: (name, text) => {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), text);
    },
    read: name => fs.readFileSync(path.join(root, name), 'utf8'),
    has: name => fs.existsSync(path.join(root, name)),
    state: () => git(root, 'status', '--porcelain') + git(root, 'diff', 'HEAD'),
    done: (...args) => {
      const lines = [];
      const code = run('done', { project: { root }, home: base, args, out: line => lines.push(line) });
      return { code, out: lines.join('\n') };
    },
  };
  for (const [name, text] of Object.entries({ ...PROJECT, ...files })) space.put(name, text);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'start');
  return space;
}

function build(space) {
  space.put('src/app.js', '2\n');
  space.put('docs/design/guild/guild.md', space.read('docs/design/guild/guild.md').replace('Code: none', 'Code: [app](../../../src/app.js)') + '\n- A hall holds ten.\n');
}

test('done closes the only open plan: intent, row, finding, feature, plan and metrics', t => {
  const space = project(t, { [PLAN]: plan(), 'docs/dev/PL-008_NEXT.txt': '' });
  fs.rmSync(path.join(space.root, 'docs/dev/PL-008_NEXT.txt'));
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
  assert.equal(run('check', { project: space, home: space.base, args: [], out: () => {} }), 0);
});

test('a refused close changes nothing and says why', t => {
  const space = project(t, { [PLAN]: plan() });
  const refused = (why, ...args) => {
    const before = space.state();
    const result = space.done(...args);
    assert.equal(result.code, 1);
    assert.match(result.out, new RegExp(`Not done, nothing changed: .*${why}`));
    assert.equal(space.state(), before);
  };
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

test('cost counts each client from the first mention of the plan, and prices only known models', t => {
  const space = project(t, { [PLAN]: plan({ items: 'RF-4', resolves: 'none' }) });
  const log = (file, ...entries) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entries.map(entry => JSON.stringify(entry)).join('\n'));
  };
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
