'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkDocs } = require('../engine/docs');
const { git, project } = require('./project');

const TABLE = '| ID | Feature | Depends | Waiting on | Status |\n| --- | --- | --- | --- | --- |\n';
const FILES = {
  'docs/dev/ROADMAP.md': `# Roadmap\n\n<!-- next-ids: DS9 OQ3 -->\n\n## Backlog\n\n${TABLE}| TC-3 | [Host](../technical/ops/TC-3_HOST.md) | — | — | Draft |\n\n## Active\n\n## Done\n\n${TABLE}| DS-1 | [Guild](../design/guild/guild.md) | — | — | Done |\n`,
  'docs/dev/METRICS.md': '# Metrics\n\n| Date | Closed |\n| --- | --- |\n| 2026-01-01 | RF-6 |\n',
  'docs/design/README.md': '# Design\n\n- [Guild](guild/README.md)\n',
  'docs/design/guild/README.md': '# Guild\n\nUp: [Design](../README.md)\n\n- [Halls](guild.md)\n',
  'docs/design/guild/guild.md': '# Halls\n\nUp: [Guild](README.md) · Code: none\n',
  'docs/technical/README.md': '# Technical\n\n- [Ops](ops/README.md)\n',
  'docs/technical/ops/README.md': '# Ops\n\n- [Host](host.md)\n- [TC-3](TC-3_HOST.md)\n',
  'docs/technical/ops/host.md': '# Host\n\nUp: [Ops](README.md) · Code: none\n',
  'docs/technical/ops/TC-3_HOST.md': '# TC-3 Host\n\nUp: [Ops](README.md) · Changes: [Host](host.md)\n\n## Acceptance\n\n- AC1 — it answers\n',
};
const HALL = 'docs/design/guild/DS-9_HALL_SIZE.md';

function finish(space, name) {
  space.put(name, space.read(name).replace(/TODO(: [^\n]*)?/g, 'settled'));
}

test('design prints the guide with the open questions and what is not scheduled', t => {
  const space = project(t, FILES);
  assert.match(space.arc('design').out, /^# Design\n[^]*No question is open\.\nNot scheduled yet:\nTC-3 \[Host\]\S+ — Draft$/);
  space.arc('add', 'OQ', 'Which host?', '--blocks', 'TC-3');
  const { code, out } = space.arc('design', 'move', 'the host');
  assert.equal(code, 0);
  assert.match(out, /Open questions:\n\| OQ-3 \| missing \| Which host\? \| TC-3 \| blocking \|\n[^]*Draft, waits on OQ-3\nAsked for: move the host$/);
});

test('add writes an intent, its row, its links and a new system doc, and the documents stay sound', t => {
  const space = project(t, FILES);
  const { code, out } = space.arc('add', 'DS', 'Hall size', '--changes', 'docs/design/guild/guild.md', 'docs/design/war/sieges.md', '--depends', 'TC-3');
  assert.equal(code, 0, out);
  assert.match(out, new RegExp(`^DS-9 Hall size — ${HALL}\nalso changed: [^\n]*docs/design/war/README\\.md`));
  assert.match(space.read(HALL), /Changes: \[Halls\]\(guild\.md\), \[Sieges\]\(\.\.\/war\/sieges\.md\)\n[^]*Depends on: TC-3\./);
  assert.match(space.read('docs/dev/ROADMAP.md'), /next-ids: DS10 TC1 PR1 RF1 OQ3 -->[^]*\| TC-3 [^\n]*\n\| DS-9 \| \[Hall size\]\(\.\.\/design\/guild\/DS-9_HALL_SIZE\.md\) \| TC-3 \| — \| Draft \|\n\n## Active/);
  assert.match(space.read('docs/design/README.md'), /\n- \[Guild\]\(guild\/README\.md\)\n- \[War\]\(war\/README\.md\)\n$/);
  assert.deepEqual(checkDocs(space.root), []);
});

test('add numbers every kind, also past IDs that only the counter or the main branch remembers', t => {
  const space = project(t, FILES);
  assert.match(space.arc('add', 'RF', 'Merge a | b; done when one remains').out, /^RF-7 /);
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| RF-7 \| Merge a \/ b; done when one remains \| — \| — \| Ready \|/);
  assert.match(space.arc('add', 'OQ', 'ร้านไหนก่อน').out, /^OQ-3 /);
  assert.match(space.arc('add', 'PR', 'ลองดู', '--answers', 'OQ-3').out, /^PR-1 .* docs\/dev\/PR-1_PR_1\.md/);
  git(space.root, 'branch', 'other');
  git(space.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.match(space.arc('add', 'D', 'Save is lost').out, /^D1 /);
  assert.match(space.arc('add', 'G', 'No retry').out, /^G1 /);
  assert.match(space.arc('add', 'D', 'Second').out, /^D2 /);
  assert.match(space.read('docs/dev/KNOWN_ISSUES.md'), /next-ids: D3 G2[^]*## Defects\n\n### D1 — Save is lost\n[^]*### D2 — Second\n[^]*## Gaps\n\n### G1 — No retry\n/);
  assert.match(space.arc('start', 'D1').out, /^D1 Save is lost \(fix\)/);
  assert.deepEqual(checkDocs(space.root), []);
  git(space.root, 'add', '-A');
  git(space.root, 'commit', '-qm', 'items');
  git(space.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(space.root, 'reset', '-q', '--hard', 'HEAD~1');
  assert.match(space.arc('add', 'D', 'Third').out, /^D3 /, 'the main branch took D1 and D2');
});

test('a project without documents gets the ones an item needs', t => {
  const space = project(t, { 'a.js': '' });
  assert.equal(space.arc('add', 'DS', 'First', '--changes', 'docs/design/shop/till.md').code, 0);
  assert.equal(space.arc('add', 'OQ', 'Who pays?', '--blocks', 'DS-1').code, 0);
  assert.equal(space.arc('add', 'DS', 'Second', '--changes', 'docs/design/stock/count.md').code, 0);
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| DS-1 \| \[First\]\S+ \| — \| OQ-1 \| Draft \|/);
  assert.deepEqual(checkDocs(space.root), []);
});

test('add refuses what it cannot place', t => {
  const space = project(t, FILES);
  for (const args of [[], ['XX', 'a'], ['DS'], ['RF', 'two', 'words'], ['RF', 'a', '--changes', 'b']]) space.refused('add', '', ...args);
  space.refused('add', 'needs --changes', 'DS', 'a');
  space.refused('add', 'is not a system doc', 'DS', 'a', '--changes', 'docs/design/guild/README.md');
  space.refused('add', 'is not a file in this project', 'DS', 'a', '--changes', '../x.md');
  space.refused('add', 'the first system doc of a TC is under docs/technical/', 'TC', 'a', '--changes', 'docs/design/guild/guild.md');
  space.refused('add', 'no roadmap row is called DS-77', 'DS', 'a', '--changes', 'docs/design/guild/guild.md', '--depends', 'DS-77');
  space.refused('add', 'an open question', 'PR', 'a', '--answers', 'OQ-8');
});

test('schedule names every gap at once, then queues the items in the given order', t => {
  const space = project(t, FILES);
  space.arc('add', 'DS', 'Hall size', '--changes', 'docs/design/guild/guild.md', '--depends', 'TC-3');
  space.arc('add', 'OQ', 'How big?', '--blocks', 'DS-9');
  space.refused('schedule', 'DS-9 waits on OQ-3; DS-9 depends on TC-3, which is not scheduled[^;]*; DS-9 still has a TODO', 'DS-9');
  space.refused('schedule', 'no roadmap row is called DS-50', 'DS-50');
  space.refused('schedule', 'usage', 'hall');
  finish(space, HALL);
  space.put('docs/dev/ROADMAP.md', space.read('docs/dev/ROADMAP.md').replace('TC-3 | OQ-3', 'TC-3 | —'));
  assert.equal(space.arc('schedule', 'TC-3', 'DS-9').code, 0);
  assert.match(space.read('docs/dev/ROADMAP.md'), /## Active\n\n\| ID [^\n]*\n[^\n]*\n\| TC-3 [^\n]* Scheduled \|\n\| DS-9 [^\n]* Scheduled \|\n\n## Done/);
  assert.match(space.arc('start').out, /TC-3 Host — Scheduled/);
  space.refused('schedule', 'DS-1 is already Done', 'DS-1');
});

test('rules prints the topic that was asked for', t => {
  const space = project(t, { 'a.js': '' });
  assert.match(space.arc('rules').out, /^# Rules for Code/);
  assert.match(space.arc('rules', 'docs').out, /^# Rules for Documents/);
  assert.match(space.arc('rules', 'gates').out, /^# Gates/);
  assert.equal(space.arc('rules', '../roles/rules').code, 1);
});
