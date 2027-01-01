'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkDocs } = require('../engine/docs');
const { jobsSinceAudit } = require('../engine/metrics');
const { git } = require('./project');
const { workshop } = require('./workshop');

const TABLE = '| ID | Feature | Depends | Waiting on | Status |\n| --- | --- | --- | --- | --- |\n';
const FILES = {
  'src/shop/total.js': 'const sum = 1;\n',
  'src/shop/tax.js': '// DS-4 asked for this\n',
  'src/shop/form.js': '',
  'src/pay/a.js': 'x\n'.repeat(450),
  'src/pay/b.js': '',
  'src/pay/c.js': '',
  'src/pay/d.js': '',
  'src/pay/legacy/e.js': '',
  'tests/total.test.js': 'total\n',
  'tests/total_test.go': '',
  'docs/README.md': '# Docs\n\n- [Technical](technical/README.md)\n',
  'docs/technical/README.md': '# Technical\n\n- [Code map](CODE_MAP.md)\n- [Shop](shop.md)\n',
  'docs/technical/CODE_MAP.md': '# Code map\n\nUp: [Technical](README.md)\n\n| Module | Path prefixes | Map |\n| --- | --- | --- |\n| Shop | `src/shop` | — |\n',
  'docs/technical/shop.md': '# Shop\n\nUp: [Technical](README.md) · Code: none\n\nLives in `src/shop/`, once in `src/gone/x.js`, behind `/api/shop`.\n',
  'docs/dev/README.md': '# Dev\n\n- [Roadmap](ROADMAP.md)\n',
  'docs/dev/ROADMAP.md': `# Roadmap\n\n## Backlog\n\n${TABLE}| RF-1 | Merge the buttons | — | — | Ready |\n`,
};
const REPLY = [
  'Read it all.', '', 'FINDINGS:',
  '- [high] RF | src/shop/total.js:1 | the tax rule stands here and in src/shop/tax.js | keep it in tax.js; done when one remains',
  '- [medium] G | `src/shop/tax.js:1` | no test proves the rounding | a test for half a satang',
  '- [low] D | src/shop/nowhere.js:3 | made up | nothing',
  '- [low] D | ../outside.js:3 | made up | nothing',
  '- [low] D | src/shop/form.js | an empty name is accepted | the rule in shop.md refuses it',
].join('\n');

test('audit without a folder scans for free and names the areas that changed most', t => {
  const space = workshop(t, {}, FILES);
  for (const text of ['1', '2']) {
    space.put('src/shop/total.js', text);
    git(space.root, 'commit', '-qam', text);
  }
  const before = space.state();
  const { code, out } = space.arc('audit');
  assert.equal(code, 0, out);
  assert.match(out, /document names a missing path: 1\n {2}docs\/technical\/shop\.md:5 — src\/gone\/x\.js\n/);
  assert.match(out, /folder without a code map entry: 2\n {2}src\/pay\n {2}src\/pay\/legacy\n/);
  assert.match(out, /long file: 1\n {2}src\/pay\/a\.js — 451 lines\n/);
  assert.match(out, /item ID in code: 1\n {2}src\/shop\/tax\.js:1 — DS-4\n/);
  assert.match(out, /Code worth an audit, the most changed first:\n {2}src — 9 files, in 3 of the last 3 commits/);
  assert.equal(space.state(), before);
  assert.deepEqual(space.calls(), []);
});

test('audit of a folder asks one reader, and keeps only what the user picks', t => {
  const space = workshop(t, { claude: [{ says: REPLY }] }, FILES);
  const before = space.state();
  const { code, out } = space.arcAs('claude', 'audit', 'src/shop/');
  assert.equal(code, 0, out);
  assert.match(out, /reviewer: claude \S+, 1 min\nAudited: src\/shop, 3 files; cost: —\n1\. \[high\] RF src\/shop\/total\.js:1 — the tax rule[^\n]*\n {3}keep it[^\n]*\n2\. \[medium\] G src\/shop\/tax\.js:1 — [^]*\n3\. \[low\] D src\/shop\/form\.js — an empty/);
  assert.doesNotMatch(out, /nowhere|outside/);
  assert.equal(space.state(), before, 'an audit changes nothing');
  const [{ input, args, role }] = space.calls();
  assert.equal(role, 'reviewer');
  assert.match(args.join(' '), /--tools Read,Glob,Grep$/);
  assert.match(input, /^# Auditor[^]*# Rules for Code[^]*Audit src\/shop in the current folder\./);
  assert.match(input, /Tests that go with it:\n- tests\/total\.test\.js\n\nDocuments that name it:\n- docs\/technical\/CODE_MAP\.md\n- docs\/technical\/shop\.md\n/);
  assert.match(input, /A script found:\n- item ID in code: src\/shop\/tax\.js:1 — DS-4\n\nFiles that no test names, which may be right:\n- src\/shop\/form\.js\n- src\/shop\/tax\.js\n\nAlready known, leave out:\n- RF-1 Merge the buttons$/);

  space.refused('audit', 'has no finding 4, x; it has 3', '--file', '1,4', 'x');
  space.refused('audit', 'usage', '--file');
  const filed = space.arc('audit', '--file', '1', '3');
  assert.equal(filed.code, 0, filed.out);
  assert.match(filed.out, /^RF-2 the tax rule[^\n]*\nD1 an empty name is accepted\nRecorded the audit of src\/shop: 2 of 3 kept\n/);
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| RF-2 \| the tax rule stands here and in src\/shop\/tax\.js \(`src\/shop\/total\.js`\): keep it in tax\.js; done when one remains \| — \| — \| Ready \|/);
  assert.match(space.read('docs/dev/KNOWN_ISSUES.md'), /### D1 — an empty name is accepted\n\n- \*\*Logged:[^\n]*\n- \*\*Severity:\*\* Low\n- \*\*Location:\*\* src\/shop\/form\.js\n- \*\*Expected:\*\* the rule in shop\.md refuses it\n/);
  assert.match(space.read('docs/dev/METRICS.md'), /\| Audit src\/shop \| audit \| — \| 3 \| 0 \| — \| 2 of 3 kept \| — \|/);
  assert.deepEqual(checkDocs(space.root), []);
  space.refused('audit', 'no audit is waiting', '--file', 'all');
});

test('an audit that finds nothing is recorded too', t => {
  const space = workshop(t, { claude: [{ says: 'FINDINGS:\nnone' }] }, FILES);
  assert.match(space.arcAs('claude', 'audit', 'docs/technical').out, /Audited: docs\/technical, 3 files[^]*Nothing worth a job\.\nNext: run: audit --file none/);
  assert.doesNotMatch(space.calls()[0].input, /Tests that go|Files that no test/);
  assert.equal(space.arc('audit', '--file', 'none').code, 0);
  assert.match(space.read('docs/dev/METRICS.md'), /\| 0 of 0 kept \|/);
});

test('audit refuses what it cannot read well', t => {
  const many = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`src/many/f${i}.js`, '']));
  const space = workshop(t, { claude: [{ says: 'All good!' }, { says: 'FINDINGS:\nit looks fine' }] }, { ...FILES, ...many, 'src/empty/note.txt': '' });
  space.refused('audit', 'src is too much for one audit: 70 files, 1k characters[^]*Take a part: src/pay \\(5\\), src/shop \\(3\\)', 'src');
  space.refused('audit', 'none of its folders fits either', 'src/many');
  space.refused('audit', 'src/empty holds no code', 'src/empty');
  for (const arg of ['..', '/', 'src/none', 'src/pay/a.js']) space.refused('audit', 'is not a folder in this project', arg);
  space.refused('audit', 'usage', '--all');
  assert.equal(space.calls().length, 0);
  for (let i = 0; i < 2; i++) assert.match(space.arcAs('claude', 'audit', 'src/shop').out, /Stopped: the auditor gave no list of findings: /);
});

test('done mentions an audit after every fifth job', t => {
  const space = workshop(t, {}, FILES);
  const close = name => space.arc('done', '--job', name).out;
  for (const name of ['a', 'b', 'c', 'd']) assert.doesNotMatch(close(name), /last audit/);
  assert.match(close('e'), /5 jobs since the last audit; .*`arc audit`/);
  assert.doesNotMatch(close('f'), /last audit/);
  const metrics = space.read('docs/dev/METRICS.md');
  assert.equal(jobsSinceAudit(metrics), 6);
  assert.equal(jobsSinceAudit(metrics.replace('| d | — |', '| Audit src | audit |')), 2);
  assert.equal(jobsSinceAudit('# Metrics\n'), 0);
});

test('audit delegates to the current client by default, refuses without one, and voids findings that changed files', t => {
  for (const [client, command] of [['antigravity', 'agy'], ['codex', 'codex'], ['claude', 'claude']]) {
    const space = workshop(t, { [command]: [{ says: REPLY }] }, FILES);
    const result = space.arcAs(client, 'audit', 'src/shop');
    assert.equal(result.code, 0, `${client}: ${result.out}`);
    assert.deepEqual(space.calls().map(call => call.name), [command], client);
  }
  const unchosen = workshop(t, { claude: [{ says: REPLY }] }, FILES);
  unchosen.refused('audit', 'no client chosen for reviewer', 'src/shop');
  assert.deepEqual(unchosen.calls(), []);

  const meddled = workshop(t, { agy: [{ files: { 'src/shop/total.js': 'changed\n' }, says: REPLY }] }, FILES);
  const { code, out } = meddled.arcAs('antigravity', 'audit', 'src/shop');
  assert.equal(code, 1);
  assert.match(out, /Stopped: src\/shop\/total\.js changed while the auditor \(antigravity\) worked, so its findings do not count/);
});
