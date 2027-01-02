'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { test } = require('node:test');
const clients = require('../clients');
const { unreachable } = require('../engine/services');
const { git } = require('./project');
const { workshop: clientWorkshop } = require('./workshop');

const PLAN = 'docs/dev/PL-001_HALL.md';
const DONE = 'Built it.\n\nRESULT: done';
const PASS = 'BLOCKING:\nnone\nNOTES:\n- src/a.js:1 — short name\nVERDICT: pass';
const FAIL = 'BLOCKING:\n- src/a.js:1 — loses | data — keep it\n- src/a.js:2 — no test — add one\nNOTES:\nnone\nVERDICT: fail';

const plan = ({ size = 'M', body = 'What.', phases = '' } = {}) => `# PL-001 Hall\n\n- **Mode:** refactor\n- **Roadmap:** none\n- **Size:** ${size}\n\n## Goal\n\n${body}\n${phases}\n## Progress\n\nNext: go\n\n## Review\n\n| Round | Verdict | Findings |\n| --- | --- | --- |\n`;
const PHASES = '\n## Phases\n\n| Phase | Files | Exit check |\n| --- | --- | --- |\n| 1 | `src/a.js` | a works |\n| 2 | `src/b.js` | b works |\n';

const AGENTS = { builder: ['codex', 'claude'], reviewer: ['claude', 'codex'] };
const workshop = (t, script, files = {}, config = { agents: AGENTS }) => clientWorkshop(t, script, { [PLAN]: plan(), ...files }, config);
const edits = text => ({ files: { 'src/a.js': text }, says: DONE });
// A gate that passes once the file holds the wanted text.
const gate = wanted => ({ 'gates.json': '{}', 'scripts/gates.js': `const ok = require('fs').readFileSync('src/a.js', 'utf8').includes(${JSON.stringify(wanted)}); console.log(ok ? 'fine' : 'a.js lacks ${wanted}'); process.exit(ok ? 0 : 1);` });

test('one client builds, another reviews, and the plan records the pass', t => {
  const space = workshop(t, { codex: [{ files: { 'src/a.js': '2\n', 'src/new.js': '' }, says: DONE }], claude: [{ says: PASS }] });
  const result = space.arc('build');
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /builder: codex \S+, 1 min\n.*\nreviewer: claude \S+, 1 min\nreview 1: pass\nNotes of the reviewer, not blocking:\n.*short name\nBuilt and reviewed: PL-001, 2 files changed\nNext: .*done PL-001$/);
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
  const space = workshop(t, { codex: [edits('2\n'), edits('3\n')], claude: [{ says: FAIL.replace('NOTES:\nnone', 'NOTES:\n- src/a.js:3 — a second return') }, { says: PASS }] });
  const result = space.arc('build');
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /review 1: 2 blocking\nNotes of the reviewer, not blocking:\n- src\/a\.js:3 — a second return\n[^]*review 2: pass\nNotes [^]*short name/, 'notes of a failed review are not lost');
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

test('each client delegates builder and reviewer to itself by default, unless arcanist.json overrides it', t => {
  for (const [client, command] of [['claude', 'claude'], ['codex', 'codex'], ['antigravity', 'agy']]) {
    const space = workshop(t, { [command]: [edits('2\n'), { says: PASS }] }, {}, {});
    const result = space.arcAs(client, 'build');
    assert.equal(result.code, 0, `${client}: ${result.out}`);
    assert.deepEqual(space.calls().map(call => call.name), [command, command], client);
  }

  // Without a client session or arcanist.json agents, delegation is refused instead of guessing.
  const unchosen = workshop(t, { codex: [edits('2\n')], claude: [{ says: PASS }] }, {}, {});
  unchosen.refused('build', 'no client chosen for builder: run from a client session, pass --client <antigravity\\|claude\\|codex>, or set "agents" in arcanist\\.json');
  assert.deepEqual(unchosen.calls(), []);

  // Session env also identifies the current client, while explicit --client and arcanist.json take precedence.
  const viaEnv = workshop(t, { agy: [edits('2\n'), { says: PASS }] }, {}, {});
  process.env.ANTIGRAVITY_AGENT = '1';
  assert.equal(viaEnv.arc('build').code, 0);
  assert.deepEqual(viaEnv.calls().map(call => call.name), ['agy', 'agy']);

  const explicit = workshop(t, { claude: [edits('2\n'), { says: PASS }] }, {}, {});
  process.env.ANTIGRAVITY_AGENT = '1';
  assert.equal(explicit.arcAs('claude', 'build').code, 0);
  assert.deepEqual(explicit.calls().map(call => call.name), ['claude', 'claude']);

  // Ambiguous session env refuses instead of guessing.
  const ambiguous = workshop(t, { codex: [edits('2\n')], claude: [{ says: PASS }] }, {}, {});
  process.env.ANTIGRAVITY_AGENT = '1';
  process.env.CLAUDECODE = '1';
  ambiguous.refused('build', 'no client chosen for builder');
  assert.deepEqual(ambiguous.calls(), []);
  delete process.env.ANTIGRAVITY_AGENT;
  delete process.env.CLAUDECODE;

  const overridden = workshop(t, { codex: [edits('2\n')], claude: [{ says: PASS }] }, {}, { agents: { builder: 'codex', reviewer: 'claude' } });
  assert.equal(overridden.arcAs('antigravity', 'build').code, 0);
  assert.deepEqual(overridden.calls().map(call => call.name), ['codex', 'claude']);

  // Missing own CLI fails clearly instead of switching silently to another client.
  const missing = workshop(t, { claude: [edits('2\n'), { says: PASS }] }, {}, {});
  const fakeDir = path.join(missing.base, 'fake');
  fs.rmSync(path.join(fakeDir, process.platform === 'win32' ? 'agy.cmd' : 'agy'));
  const beforePath = process.env.PATH;
  process.env.PATH = [fakeDir, beforePath.split(path.delimiter)[1]].join(path.delimiter);
  t.after(() => { process.env.PATH = beforePath; });
  const refused = missing.arcAs('antigravity', 'build');
  assert.equal(refused.code, 1);
  assert.match(refused.out, /antigravity \(`agy`\) is not installed; install it or name another client in arcanist\.json/);
  assert.deepEqual(missing.calls(), []);
});

test('the user can change arcanist.json during a job, and a builder cannot', t => {
  const chosen = JSON.stringify({ version: '5.0.0', agents: { builder: 'claude', reviewer: 'claude' } });
  const space = workshop(t, { claude: [edits('2\n'), { says: PASS }] });
  space.put('arcanist.json', chosen);
  const result = space.arc('build');
  assert.match(result.out, /builder: claude[^]*Built and reviewed: PL-001, 1 files changed/);
  assert.ok(!space.calls()[1].input.includes('arcanist.json'), 'the reviewer is not shown it');
  const { out } = space.arc('done');
  assert.match(out, /files changed: 1\b/);
  assert.doesNotMatch(out, /after the review/);
  assert.equal(space.read('arcanist.json'), chosen);

  const meddled = workshop(t, { codex: [{ files: { 'src/a.js': '2\n', 'arcanist.json': chosen }, says: DONE }] });
  assert.match(meddled.arc('build').out, /Stopped: arcanist\.json changed while the builder worked/);
  assert.equal(meddled.calls().length, 1);
});

test('the verdict of a reviewer that changed something does not count', t => {
  const agents = { builder: 'codex', reviewer: 'antigravity' };
  const passed = `| 1 | pass | — |\n`;
  for (const [file, text] of [['src/a.js', '3\n'], ['src/left-over.js', ''], ['arcanist.json', '{ "version": "5.0.0" }'], [PLAN, plan() + passed]]) {
    const space = workshop(t, { codex: [edits('2\n')], agy: [{ files: { [file]: text }, says: PASS }, { says: PASS }] }, {}, { agents });
    const { code, out } = space.arc('build');
    assert.equal(code, 1, out);
    assert.ok(out.includes(`Stopped: ${file} changed while the reviewer (antigravity) worked, so its verdict does not count.`), out);
    if (file !== PLAN) assert.ok(!space.read(PLAN).includes(passed), 'no pass is on record');
  }
  const space = workshop(t, { codex: [edits('2\n')], agy: [{ files: { 'src/a.js': '3\n' }, says: PASS }, { says: PASS }] }, {}, { agents });
  space.arc('build');
  space.put('src/a.js', '2\n');
  assert.equal(space.arc('build').code, 0, 'once it is undone, the next build reviews again');
  assert.deepEqual(space.calls().map(call => call.name), ['codex', 'agy', 'agy']);
});

// Port 47 answers nowhere.
const lacksDatabase = { 'gates.json': '{}', 'scripts/gates.js': "if (require('fs').existsSync('db-up')) process.exit(0); console.log('dial tcp 127.0.0.1:47: connect: connection refused'); process.exit(1);" };

test('a check that lacks its service stops the build instead of troubling the builder', t => {
  const compose = { 'docker-compose.yml': 'services:\n  web:\n    ports:\n      - "8080:80"\n  postgres:\n    image: postgres\n    ports:\n      - "127.0.0.1:47:5432"\nvolumes:\n  data:\n' };
  const space = workshop(t, { codex: [edits('2\n')], claude: [{ says: PASS }] }, { ...lacksDatabase, ...compose });
  assert.match(space.arc('build').out, /Stopped: the checks could not reach 127\.0\.0\.1:47, which is the service "postgres" in docker-compose\.yml\. Offer the user to start it\nNext: /);
  assert.equal(space.calls().length, 1);
  space.put('db-up', '');
  assert.equal(space.arc('build').code, 0);
  assert.deepEqual(space.calls().map(call => call.name), ['codex', 'claude'], 'the work is not built again');
});

test('a service that stays away goes to the builder the second time', t => {
  const space = workshop(t, { codex: [edits('2\n'), { files: { 'db-up': '' }, says: DONE }], claude: [{ says: PASS }] }, lacksDatabase);
  assert.match(space.arc('build').out, /could not reach 127\.0\.0\.1:47\. Offer/);
  assert.equal(space.arc('build').code, 0);
  assert.match(space.calls()[1].input, /These checks fail[^]*connection refused/);
});

test('a phase that was built stays built when its check stops', t => {
  const space = workshop(t, { codex: [edits('2\n')] }, { ...lacksDatabase, [PLAN]: plan({ size: 'L', phases: PHASES }) });
  assert.equal(space.arc('build').code, 1);
  assert.match(space.read(PLAN), /^Built: 1$/m);
});

test('only a service that does not answer now is called missing', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arc-services-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const named = text => [...unreachable(root, text).values()];
  assert.deepEqual(named('Error: connect ECONNREFUSED ::1:47'), ['::1:47']);
  assert.deepEqual(named('connection to server at "localhost" (127.0.0.1), port 47 failed: Connection refused'), ['localhost:47']);
  assert.deepEqual(named('Cannot connect to the Docker daemon at unix:///var/run/docker.sock.'), ['Docker, which is not running or not allowed here']);
  assert.deepEqual(named('expected "connection refused" to be shown\nlistening on 127.0.0.1:47'), []);
  fs.writeFileSync(path.join(root, 'compose.yaml'), 'services:\n  db:\n    ports:\n      - "${DB_PORT:-47}:5432"\n');
  assert.deepEqual(named('ECONNREFUSED 127.0.0.1:47'), ['127.0.0.1:47, which is the service "db" in compose.yaml']);

  // Another process listens: the probe blocks this one.
  const server = spawn(process.execPath, ['-e', 'require("net").createServer().listen(0, "127.0.0.1", function () { console.log(this.address().port); })']);
  t.after(() => server.kill());
  const [port] = await once(server.stdout, 'data');
  assert.deepEqual(named(`ECONNREFUSED 127.0.0.1:${String(port).trim()}`), []);
});

test('a job the session built is only reviewed, and what fails goes back to the session', t => {
  const space = workshop(t, { claude: [{ says: FAIL }, { says: PASS }] }, gate('good'));
  space.put('src/a.js', '2\n');
  const unchecked = space.arc('review');
  assert.equal(unchecked.code, 1);
  assert.match(unchecked.out, /Stopped: the checks fail\n[^]*a\.js lacks good[^]*\nNext: fix only these, then run: review PL-001$/);
  assert.deepEqual(space.calls(), [], 'no reviewer is paid before the checks pass');

  space.put('src/a.js', 'good\n');
  const failed = space.arc('review');
  assert.equal(failed.code, 1);
  assert.match(failed.out, /review 1: 2 blocking\nStopped: the review found what must be fixed\n- src\/a\.js:1 — loses[^]*\nNext: fix only these, then run: review PL-001$/);
  assert.match(space.read(PLAN), /Built: all\nNext: the review found what must be fixed: fix that, then run: review PL-001\n/);

  space.put('src/a.js', 'good again\n');
  const passed = space.arc('review');
  assert.equal(passed.code, 0, passed.out);
  assert.match(passed.out, /review 2: pass\n[^]*Built and reviewed: PL-001, 1 files changed\nNext: .*done PL-001$/);
  const [first, second] = space.calls();
  assert.deepEqual([first.role, second.role], ['reviewer', 'reviewer'], 'no builder is started');
  assert.ok(second.args.includes('--resume') && second.args.includes('c-1'));
  assert.match(second.input, /opening these files again: src\/a\.js\./);
  assert.match(space.read(PLAN), /\| 1 \| fail \| [^\n]*\n\| 2 \| pass \| — \|\n$/);
  space.refused('review', 'the last review of PL-001 passed');
  assert.doesNotMatch(space.arc('done').out, /after the review/);
});

test('a review of the session\'s own work that cannot settle it goes to the user', t => {
  const space = workshop(t, { claude: [{ says: FAIL }, { says: FAIL }, { says: FAIL }] });
  space.put('src/a.js', '2\n');
  space.arc('review');
  space.arc('review');
  assert.match(space.arc('review').out, /Stopped: 3 reviews failed\n- src[^]*\nNext: tell the user why\. [^\n]* review PL-001 goes on from here/);

  const weakened = workshop(t, {}, gate('good'));
  weakened.put('src/a.js', '2\n');
  weakened.put('scripts/gates.js', 'process.exit(0);');
  assert.match(weakened.arc('review').out, /Stopped: scripts\/gates\.js changed, which the plan does not name[^]*Next: tell the user why/);

  const early = workshop(t, { codex: [edits('2\n')], claude: [{ says: PASS }] });
  assert.match(early.arc('review').out, /Stopped: the working tree holds no change to review\nNext: tell the user why/);
  assert.equal(early.arc('build').code, 0, 'a review that came too early does not count the plan as built');
  workshop(t, {}, { [PLAN]: plan({ size: 'L', phases: PHASES }) }).refused('review', 'PL-001 has phases');
});

test('a build takes over where a failed review of the session\'s work left off', t => {
  const space = workshop(t, { codex: [edits('3\n')], claude: [{ says: FAIL }, { says: FAIL }, { says: PASS }] });
  space.put('src/a.js', '2\n');
  space.arc('review');
  assert.equal(space.arc('build').code, 0);
  assert.deepEqual(space.calls().map(call => call.role), ['reviewer', 'reviewer', 'builder', 'reviewer'], 'what the session built is not built again');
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
  space.refused('review', 'PL-001 still has a TODO');
  space.refused('build', 'usage: arc build', '--help');
  space.refused('review', 'usage: arc review', '--help');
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
  for (const command of ['start', 'build', 'review', 'done']) assert.deepEqual(space.arc(command), { code: 1, out: `arc: a builder does not run ${command}` });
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
  for (const role of ['builder', 'reviewer']) assert.match(args('claude', role), /--strict-mcp-config --effort medium /);
  assert.match(args('claude', 'reviewer'), /--tools Read,Glob,Grep$/);
  assert.match(args('claude', 'builder'), /--tools Read,Glob,Grep,Edit,Write,Bash,PowerShell [^]*--disallowedTools Bash\(git commit:\*\) Bash\(git push:\*\) PowerShell\(git commit:\*\) PowerShell\(git push:\*\)$/);
  assert.match(args('codex', 'builder'), /-s workspace-write/);
  assert.match(args('codex', 'reviewer'), /-s read-only/);
});

test('an agent of Claude Code keeps its cache for minutes, not for an hour', t => {
  const space = workshop(t, { claude: [edits('2\n'), { says: PASS }] }, {}, { agents: { builder: 'claude', reviewer: 'claude' } });
  assert.equal(space.arc('build').code, 0);
  assert.deepEqual(space.calls().map(call => [call.role, call.shortCache]), [['builder', '1'], ['reviewer', '1']]);
});

test('a file too large for the brief is named instead of shown', t => {
  const space = workshop(t, { codex: [{ files: { 'src/a.js': '2\n', 'src/big.js': 'x\n'.repeat(200000) }, says: DONE }], claude: [{ says: PASS }] }, { 'src/big.js': 'y\n' });
  assert.equal(space.arc('build').code, 0);
  assert.match(space.calls()[1].input, /too large to show, to open yourself:\n- src\/big\.js\n\nDiff:\n\ndiff --git a\/src\/a\.js/);
});
