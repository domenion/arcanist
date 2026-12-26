'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const clients = require('../clients');
const { locate } = require('../engine/process');
const { git, project } = require('./project');

const PLAN = 'docs/dev/PL-001_HALL.md';
const DONE = 'Built it.\n\nRESULT: done';
const PASS = 'BLOCKING:\nnone\nNOTES:\n- src/a.js:1 — short name\nVERDICT: pass';
const FAIL = 'BLOCKING:\n- src/a.js:1 — loses | data — keep it\n- src/a.js:2 — no test — add one\nNOTES:\nnone\nVERDICT: fail';

const plan = ({ size = 'M', body = 'What.', phases = '' } = {}) => `# PL-001 Hall\n\n- **Mode:** refactor\n- **Roadmap:** none\n- **Size:** ${size}\n\n## Goal\n\n${body}\n${phases}\n## Progress\n\nNext: go\n\n## Review\n\n| Round | Verdict | Findings |\n| --- | --- | --- |\n`;
const PHASES = '\n## Phases\n\n| Phase | Files | Exit check |\n| --- | --- | --- |\n| 1 | `src/a.js` | a works |\n| 2 | `src/b.js` | b works |\n';

// Each fake client plays its script one step per call: the files it writes, then its answer in that client's own format.
const FAKE = `
const fs = require('fs'), path = require('path');
const [, , name, folder, ...args] = process.argv;
const input = fs.readFileSync(0, 'utf8');
const steps = JSON.parse(fs.readFileSync(path.join(folder, 'script.json'), 'utf8'));
const step = (steps[name] || []).shift();
fs.writeFileSync(path.join(folder, 'script.json'), JSON.stringify(steps));
fs.appendFileSync(path.join(folder, 'calls.txt'), JSON.stringify({ name, args, input, role: process.env.ARCANIST_ROLE }) + '\\n');
if (!step) { console.error(name + ' has no step'); process.exit(1); }
for (const [file, text] of Object.entries(step.files || {})) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
const line = event => console.log(JSON.stringify(event));
if (name === 'claude') line({ session_id: 'c-1', is_error: Boolean(step.fails), result: step.fails || step.says });
if (name === 'agy') line({ conversation_id: 'g-1', status: 'SUCCESS', response: step.says, denied_actions: step.denied });
if (name === 'codex') {
  line({ type: 'thread.started', thread_id: 'x-1' });
  if (step.fails) line({ type: 'turn.failed', error: { message: step.fails } });
  else { line({ type: 'item.completed', item: { type: 'agent_message', text: step.says } }); line({ type: 'turn.completed' }); }
}
`;

function workshop(t, script, files = {}, config = {}) {
  const space = project(t, { 'src/a.js': '1\n', 'docs/dev/README.md': '# Dev\n', [PLAN]: plan(), 'arcanist.json': JSON.stringify({ version: '5.0.0', ...config }), ...files });
  const folder = path.join(space.base, 'fake');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'fake.js'), FAKE);
  fs.writeFileSync(path.join(folder, 'script.json'), JSON.stringify(script));
  const windows = process.platform === 'win32';
  for (const name of ['claude', 'codex', 'agy']) {
    const command = `"${process.execPath}" "${path.join(folder, 'fake.js')}" ${name} "${folder}"`;
    fs.writeFileSync(path.join(folder, windows ? `${name}.cmd` : name), windows ? `@${command} %*\r\n` : `#!/bin/sh\nexec ${command} "$@"\n`, { mode: 0o755 });
  }
  const before = process.env.PATH;
  process.env.PATH = [folder, path.dirname(locate('git')), before].join(path.delimiter);
  t.after(() => { process.env.PATH = before; });
  const log = path.join(folder, 'calls.txt');
  return { ...space, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []) };
}

const edits = text => ({ files: { 'src/a.js': text }, says: DONE });
// A gate that passes once the file holds the wanted text.
const gate = wanted => ({ 'gates.json': '{}', 'scripts/gates.js': `const ok = require('fs').readFileSync('src/a.js', 'utf8').includes(${JSON.stringify(wanted)}); console.log(ok ? 'fine' : 'a.js lacks ${wanted}'); process.exit(ok ? 0 : 1);` });

test('one client builds, another reviews, and the plan records the pass', t => {
  const space = workshop(t, { codex: [{ files: { 'src/a.js': '2\n', 'src/new.js': '' }, says: DONE }], claude: [{ says: PASS }] });
  const result = space.arc('build');
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /builder: codex \S+, 1 min\n.*\nreviewer: claude \S+, 1 min\nreview 1: pass\nBuilt and reviewed: PL-001, 2 files changed\n[^]*short name\nNext: .*done PL-001$/);
  assert.match(space.read(PLAN), /Built: all\nNext: show the user[^]*\| 1 \| pass \| — \|\n$/);
  const [builder, reviewer] = space.calls();
  assert.match(builder.input, /^# Builder[^]*# Rules for Code[^]*Build the whole plan\.\n\nThe plan is docs\/dev\/PL-001_HALL\.md/);
  assert.match(reviewer.input, /^# Reviewer[^]*New files, to open yourself:\n- src\/new\.js\n\nDiff:\n\ndiff --git a\/src\/a\.js[^]*\+2/);
  assert.ok(!reviewer.input.includes('a/docs/dev/'), 'the plan is not part of the diff');
  assert.deepEqual([builder.role, reviewer.role], ['builder', 'reviewer']);
  space.refused('build', 'the last review of PL-001 passed');
  assert.equal(space.arc('done').code, 0);
});

test('a failing check goes back to the same builder before any review', t => {
  const space = workshop(t, { codex: [edits('2\n'), edits('good\n')], claude: [{ says: PASS }] }, gate('good'));
  const result = space.arc('build');
  assert.equal(result.code, 0, result.out);
  const calls = space.calls();
  assert.deepEqual(calls.map(call => call.name), ['codex', 'codex', 'claude']);
  assert.ok(calls[1].args.includes('resume') && calls[1].args.includes('x-1'));
  assert.match(calls[1].input, /^These checks fail[^]*a\.js lacks good/);
});

test('a gate changes only when the plan names it', t => {
  const weaken = { files: { 'src/a.js': '2\n', 'scripts/gates.js': 'process.exit(0);' }, says: DONE };
  const space = workshop(t, { codex: [weaken], claude: [{ says: PASS }] }, gate('good'));
  assert.match(space.arc('build').out, /Stopped: scripts\/gates\.js changed, which the plan does not name/);
  assert.match(space.arc('build').out, /Stopped: scripts\/gates\.js changed/, 'building again does not get past it');
  assert.equal(space.calls().length, 1);
  space.put(PLAN, space.read(PLAN).replace('What.', 'What.\n\n- [ ] `scripts/gates.js` — change: one gate less'));
  assert.equal(space.arc('build').code, 0);
});

test('findings go to the builder, and the same reviewer looks only at the fix', t => {
  const space = workshop(t, { codex: [edits('2\n'), edits('3\n')], claude: [{ says: FAIL }, { says: PASS }] });
  assert.equal(space.arc('build').code, 0);
  const calls = space.calls();
  assert.match(calls[2].input, /loses \| data — keep it\n- src\/a\.js:2/);
  assert.ok(calls[3].args.includes('--resume') && calls[3].args.includes('c-1'));
  assert.match(calls[3].input, /opening these files again: src\/a\.js\./);
  assert.match(space.read(PLAN), /\| 1 \| fail \| src\/a\.js:1 — loses \/ data — keep it; src\/a\.js:2 — no test — add one \|\n\| 2 \| pass \| — \|\n$/);
});

test('a build that cannot go on stops with the reason and keeps the work', t => {
  const stops = (script, why, files) => {
    const space = workshop(t, script, files);
    const result = space.arc('build');
    assert.equal(result.code, 1);
    assert.match(result.out, new RegExp(`Stopped: .*${why}[^]*Next: tell the user why`));
    assert.match(space.read(PLAN), /^Next: build stopped: /m);
    return space;
  };
  stops({ codex: [{ says: 'RESULT: blocked: no database' }] }, 'the builder is blocked: no database');
  stops({ codex: [{ says: 'I think so' }] }, 'did not say it is done');
  stops({ codex: [{ says: DONE }] }, 'no change to review');
  stops({ codex: [edits('2\n')], claude: [{ says: 'Looks good' }] }, 'gave no verdict');
  stops({ codex: [edits('2\n')], claude: [{ says: 'BLOCKING:\nnone\nVERDICT: fail' }] }, 'without a finding');
  stops({ codex: [edits('2\n'), edits('3\n'), edits('4\n')] }, 'still fail after 2 repairs\n[^]*lacks good', gate('good'));
  const space = stops({ codex: ['2', '3', '4'].map(edits), claude: [{ says: FAIL }, { says: FAIL }, { says: FAIL }] }, '3 reviews failed\n- src');
  assert.equal(space.read('src/a.js'), '4');
});

test('a client that fails gives way to the next one', t => {
  const space = workshop(t, { codex: [{ fails: 'usage limit reached' }], claude: [edits('2\n'), { says: PASS }] });
  const result = space.arc('build');
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /builder: codex failed — usage limit reached\nbuilder: claude/);
  const none = workshop(t, {});
  assert.match(none.arc('build').out, /Stopped: no client could do the builder's work/);
});

test('phases are built by a fresh agent each, and a later build goes on after the last one', t => {
  const files = { [PLAN]: plan({ size: 'L', phases: PHASES }) };
  const space = workshop(t, { codex: [edits('2\n'), { says: 'RESULT: blocked: no key' }, { files: { 'src/b.js': '' }, says: DONE }], claude: [{ says: PASS }] }, files);
  assert.equal(space.arc('build').code, 1);
  assert.match(space.read(PLAN), /^Built: 1$/m);
  assert.equal(space.arc('build', 'PL-001').code, 0);
  const calls = space.calls();
  assert.deepEqual(calls.map(call => /Build only phase (\d)/.exec(call.input)?.[1]), ['1', '2', '2', undefined]);
  assert.ok(calls.every(call => !call.args.includes('resume')));
});

test('arcanist.json chooses the clients and their models', t => {
  const space = workshop(t, { agy: [edits('2\n')], codex: [{ says: PASS }] }, {}, { agents: { builder: ['antigravity'], reviewer: 'codex:gpt-9' } });
  assert.equal(space.arc('build').code, 0);
  const [builder, reviewer] = space.calls();
  assert.match(builder.args.join(' '), /-p Read \S+brief\.md and carry it out/);
  assert.match(reviewer.args.join(' '), /-s read-only --model gpt-9/);
  for (const name of ['nobody', 'codex:a b', 'codex:"&calc', '']) {
    const wrong = workshop(t, {}, {}, { agents: { builder: name } });
    wrong.refused('build', 'names ".*" as builder; it can be antigravity, claude, codex');
  }
});

test('a build waits for what the project says it needs', t => {
  const node = code => `"${process.execPath}" -e "${code}"`;
  const config = { needs: { Files: node('process.exit(0)'), PostgreSQL: node("process.exit(require('fs').existsSync('db-up')?0:1)") } };
  const space = workshop(t, { codex: [edits('2\n')], claude: [{ says: PASS }] }, {}, config);
  space.refused('build', 'not ready: PostgreSQL \\(`.*` failed\\)\\. Start what is missing');
  assert.deepEqual(space.calls(), []);
  space.put('db-up', '');
  assert.equal(space.arc('build').code, 0);
  for (const needs of [{ Database: '' }, { Database: ['x'] }, 'docker']) workshop(t, {}, {}, { needs }).refused('build', '"needs" in arcanist.json must give each name a command');
});

test('done names what changed after the review', t => {
  const reviewed = () => {
    const space = workshop(t, { codex: [{ files: { 'src/a.js': '2\n', 'src/b.js': 'b\n' }, says: DONE }], claude: [{ says: PASS }] });
    assert.equal(space.arc('build').code, 0);
    return space;
  };
  const same = reviewed();
  git(same.root, 'add', 'src');
  git(same.root, 'commit', '-qm', 'the reviewed work');
  assert.doesNotMatch(same.arc('done').out, /after the review/, 'a commit changes no file');

  const space = reviewed();
  space.put('src/a.js', '3\n');
  fs.rmSync(path.join(space.root, 'src/b.js'));
  space.put('src/c.js', '');
  const { out } = space.arc('done');
  assert.match(out, /changed after the review, so only the gates cover it; tell the user: src\/a\.js, src\/b\.js, src\/c\.js\n/);
  assert.match(space.read('docs/dev/METRICS.md'), /\| 3 file\(s\) changed after the review \|/);
});

test('a plan that is not ready starts nobody', t => {
  const space = workshop(t, {}, { [PLAN]: plan({ body: 'TODO: what the user gets' }) });
  space.refused('build', 'PL-001 still has a TODO');
  space.refused('build', 'usage: arc build', '--help');
  space.refused('build', 'PL-009 is not open', 'PL-009');
  const large = workshop(t, {}, { [PLAN]: plan({ size: 'L', body: 'A TODO list for shops.' }) });
  large.refused('build', 'needs its phases');
  assert.deepEqual([...space.calls(), ...large.calls()], []);
});

test('an agent of a build hears of no command and opens no job', t => {
  const space = workshop(t, {});
  process.env.ARCANIST_ROLE = 'builder';
  t.after(() => { delete process.env.ARCANIST_ROLE; });
  assert.equal(space.arc('session').out, '');
  for (const command of ['start', 'build', 'done']) assert.deepEqual(space.arc(command), { code: 1, out: `arc: a builder does not run ${command}` });
  assert.equal(space.arc('check').code, 0);
});

test('no client is given more than its role needs', () => {
  const args = (name, role) => clients[name].agent.invoke({ role, prompt: '', promptFile: 'f', model: 'm', session: null }).args.join(' ');
  for (const [name, client] of Object.entries(clients)) {
    for (const role of ['builder', 'reviewer']) {
      assert.ok(client.agent.models[role], `${name} names a model for the ${role}`);
      assert.doesNotMatch(args(name, role), /dangerously|bypass|full-access|--allowed/);
    }
  }
  assert.match(args('claude', 'reviewer'), /--tools Read,Glob,Grep$/);
  assert.match(args('claude', 'builder'), /--disallowedTools Agent Bash\(git commit:\*\) Bash\(git push:\*\)$/);
  assert.match(args('codex', 'builder'), /-s workspace-write/);
});

test('a file too large for the brief is named instead of shown', t => {
  const space = workshop(t, { codex: [{ files: { 'src/a.js': '2\n', 'src/big.js': 'x\n'.repeat(200000) }, says: DONE }], claude: [{ says: PASS }] }, { 'src/big.js': 'y\n' });
  assert.equal(space.arc('build').code, 0);
  assert.match(space.calls()[1].input, /too large to show, to open yourself:\n- src\/big\.js\n\nDiff:\n\ndiff --git a\/src\/a\.js/);
});
