'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { checkDocs } = require('../engine/docs');

const PLAN = 'docs/dev/PL-001_EXAMPLE.md';
const ROADMAP = 'docs/dev/ROADMAP.md';

function write(root, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return root;
}

function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arc-docs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return write(root, files);
}

const found = root => checkDocs(root).map(p => `${p.file}:${p.line}: ${p.problem}`);
// For cases about one rule, where the fixture leaves out the links and intent lines a real project has.
const LAYOUT = /^(node has no Up|orphan node|unknown docs folder|\S+ intent has no Changes)/;
const besidesLayout = root => checkDocs(root).filter(p => !LAYOUT.test(p.problem));
const includesAll = (list, wanted) => wanted.forEach(text => assert.ok(list.some(item => item.includes(text)), `missing "${text}" in:\n${list.join('\n')}`));

const table = rows => `# T\n\n| A | B |\n| --- | --- |\n${'| a | b |\n'.repeat(rows)}`;
const roadmap = (section, ...rows) => `# Roadmap\n\n## ${section}\n\n| ID | Feature | Depends | Waiting on | Status |\n| --- | --- | --- | --- | --- |\n${rows.map(([id, feature, status]) => `| ${id} | ${feature} | — | — | ${status} |\n`).join('')}`;
const intent = id => `# ${id}\n\nUp: [Guild](README.md) · Status: [roadmap](../../dev/ROADMAP.md) · Changes: [Guild](guild.md)\n`;

const PROJECT = {
  [ROADMAP]: [
    roadmap('Backlog', ['DS-9', '[Guild](../design/guild/DS-9_GUILD.md)', 'Draft']),
    roadmap('Sprint 3',
      ['DS-7', '[Teach](../design/guild/guild.md)', 'Done'],
      ['DS-8', '[Arrows](../design/guild/DS-8_ARROWS.md)', 'In progress'],
      ['PR-2', '[Stance feel](PR-2_STANCE_FEEL.md)', 'Scheduled'],
      ['RF-4', 'Merge the two save adapters', 'Scheduled']),
  ].join('\n'),
  'docs/dev/KNOWN_ISSUES.md': '# Known Issues\n\n## Defects\n\n### D3 — x\n\n- **Status:** Open\n',
  'docs/dev/PR-2_STANCE_FEEL.md': '# PR-2\n',
  'docs/design/README.md': '# Design\n\n- [Open questions](open-questions.md)\n- [Guild](guild/README.md)\n',
  'docs/design/open-questions.md': '# Open Questions\n\nUp: [Design](README.md)\n\n| ID | Question |\n| --- | --- |\n| OQ-4 | q |\n',
  'docs/design/guild/README.md': '# Guild\n\n- [Guild](guild.md)\n- [DS-8 Arrows](DS-8_ARROWS.md)\n- [DS-9 Guild](DS-9_GUILD.md)\n',
  'docs/design/guild/guild.md': '# Guild\n\nUp: [Guild](README.md) · Code: none\n\n**Guild** = a group of players, see OQ-4.\n',
  'docs/design/guild/DS-8_ARROWS.md': intent('DS-8'),
  'docs/design/guild/DS-9_GUILD.md': intent('DS-9'),
};

test('a compliant project passes', t => {
  assert.deepEqual(found(fixture(t, PROJECT)), []);
});

test('broken links, broken anchors and long paragraphs carry their line, below frontmatter too', t => {
  const root = fixture(t, {
    ...PROJECT,
    'docs/t.md': '# T\n\n## Weight — future\n',
    'docs/bad.md': '# Bad\n\n[gone](missing.md)\n\n[a](t.md#nope) [ok](t.md#weight--future)\n\none.\ntwo.\nthree.\nfour.\n',
    'docs/meta.md': '---\nkey: a\ntitle: b\nowner: c\nsource: d\n---\n# Meta\n\n[gone](missing.md)\n',
  });
  assert.deepEqual(found(root), [
    'docs/bad.md:3: broken link: missing.md',
    'docs/bad.md:5: broken anchor: t.md#nope',
    'docs/bad.md:7: paragraph too long: 4 lines, 22 chars',
    'docs/meta.md:9: broken link: missing.md',
  ]);
});

test('status words, facts in an index, unknown questions, duplicates and size are reported', t => {
  const sentence = 'The trader accepts only the current revision of the shared plate.';
  const root = fixture(t, {
    ...PROJECT,
    'docs/design/combat.md': '# Combat\n\nDodge is Implemented now.\n',
    'docs/design/stances.md': '# Stances\n\nSee `OQ-99` first.\n',
    'docs/dev/README.md': '# Dev\n\nRoadmap holds status.\n',
    'docs/design/items.md': `# Items\n\n${sentence}\n`,
    'docs/technical/npc.md': `# NPC\n\n- ${sentence}\n`,
    'docs/technical/long.md': table(1300),
  });
  includesAll(found(root), [
    'docs/design/combat.md:3: status word in design',
    'docs/design/stances.md:3: OQ-99 is not an open question',
    'docs/dev/README.md:3: index holds a fact',
    'docs/technical/npc.md:3: duplicate sentence, first in docs/design/items.md:3',
    `docs/technical/long.md:1: ${table(1300).length} chars`,
  ]);
});

test('a design or technical node needs an Up line and a link to it', t => {
  const root = fixture(t, {
    ...PROJECT,
    'docs/design/guild/guild.md': '# Guild\n\nCode: none\n',
    'docs/technical/lonely.md': '# Lonely\n\nUp: [Design](../design/README.md)\n',
    'docs/features/old.md': '# Old\n',
    'docs/proposal/idea.md': '# Idea\n',
  });
  const list = found(root);
  includesAll(list, ['guild.md:1: node has no Up:', 'lonely.md:1: orphan node', 'docs/features:1: unknown docs folder']);
  assert.ok(!list.some(item => item.startsWith('docs/proposal')));
});

test('an intent lives while its row is open and leaves its rules in a system doc with Code', t => {
  const root = fixture(t, {
    ...PROJECT,
    'docs/design/guild/DS-7_TEACH.md': intent('DS-7'),
    'docs/design/guild/DS-9_GUILD.md': intent('DS-9').replace(/ · Changes.*/, ''),
    'docs/design/guild/DS-20_LOST.md': intent('DS-20'),
    'docs/design/guild/guild.md': '# Guild\n\nUp: [Guild](README.md)\n',
  });
  includesAll(found(root), ['DS-7 is Done but intent remains', 'DS-9 intent has no Changes:', 'DS-20 has no roadmap row', 'guild.md:1: system doc has no Code:']);
});

test('specifications have one home, one file and a roadmap row that names them', t => {
  const root = fixture(t, {
    [ROADMAP]: roadmap('Active', ['DS-1', 'Pets', 'Ready'], ['TC-1', 'Storage', 'Ready'], ['PR-1', 'Dash', 'Ready'], ['DS-5', 'Lost', 'Ready']),
    'docs/design/pets/DS-1_PETS.md': '# Pets',
    'docs/technical/pets/DS-1_AGAIN.md': '# Pets',
    'docs/design/pets/TC-1_STORAGE.md': '# Storage',
    'docs/design/PR-1_DASH.md': '# Dash',
  });
  includesAll(found(root), ['duplicate specification DS-1', 'DS-1 belongs in docs/design', 'TC-1 belongs in docs/technical', 'PR-1 belongs in docs/dev', 'DS-5 has no file']);
});

test('a closed prototype needs no brief', t => {
  const root = fixture(t, { [ROADMAP]: roadmap('Done', ['PR-2', 'Stance feel', 'Done']) });
  assert.deepEqual(found(root), []);
});

test('a finding keeps its entry until its row is Done', t => {
  for (const id of ['D17', 'G18']) {
    for (const [section, status] of [['Backlog', 'Ready'], ['Active', 'Ready'], ['Done', 'Done']]) {
      const root = fixture(t, { [ROADMAP]: roadmap(section, [id, 'Storage', status]) });
      const done = section === 'Done';
      assert.deepEqual(checkDocs(root).map(p => p.problem), done ? [] : [`${id} missing finding entry in KNOWN_ISSUES.md`]);
      write(root, { 'docs/dev/KNOWN_ISSUES.md': `# Issues\n\n### ${id} - Storage\n\n- **Status:** Open\n` });
      assert.deepEqual(checkDocs(root).map(p => p.problem), done ? [`${id} finding entry not removed after Done`] : []);
    }
  }
});

test('an issue that names a missing file is reported', t => {
  const root = fixture(t, { 'docs/dev/KNOWN_ISSUES.md': '# Issues\n\n### D3 — x\n\n- **Location:** src/here.ts:4, src/nowhere.ts:12\n', 'src/here.ts': '' });
  assert.deepEqual(found(root), ['docs/dev/KNOWN_ISSUES.md:5: issue location missing: src/nowhere.ts']);
});

test('plan targets and roadmap counters are known ones', t => {
  const root = fixture(t, {
    [ROADMAP]: `${roadmap('Active', ['D17', 'Storage', 'Scheduled'])}\n<!-- next-ids: DS32 TC32 PR1 RF44 OQ46 -->\n`,
    'docs/dev/KNOWN_ISSUES.md': '# Issues\n\n### D17 - Storage\n',
    [PLAN]: '# Work\n\n- **Roadmap:** D17\n',
  });
  assert.deepEqual(found(root), []);
  write(root, {
    [ROADMAP]: `${roadmap('Active', ['D17', 'Storage', 'Scheduled'])}\n<!-- next-ids: FT32 PR1 PR2 -->\n`,
    [PLAN]: '# Work\n\n- **Roadmap:** DS-99\n',
  });
  includesAll(found(root), ['plan target DS-99 has no roadmap row', 'unsupported roadmap counter FT', 'duplicate roadmap counter PR']);
});

test('docs/dev holds only its own files, even when the folder is ignored', t => {
  const root = fixture(t, {
    'docs/.docs-ignore': 'dev',
    'docs/dev/README.md': '# Dev',
    'docs/dev/METRICS.md': '# Metrics',
    [PLAN]: '# Plan',
    'docs/dev/notes.json': '{}',
    'docs/dev/reports/run.md': '# Run',
  });
  const problems = checkDocs(root);
  assert.deepEqual(problems.map(p => p.file), ['docs/dev/notes.json', 'docs/dev/reports']);
  assert.ok(problems.every(p => p.problem.startsWith('dev layout:')));
});

test('.docs-ignore skips a folder, lifts only the length limit, or turns migration findings into warnings', t => {
  const long = `${table(1300)}\n[gone](missing.md)\n`;
  const root = fixture(t, {
    'docs/.docs-ignore': '# kept as found\nreference/legacy\nlong reference/source.md\n',
    'docs/reference/legacy/old.md': '[gone](missing.md)\n',
    'docs/reference/source.md': long,
    'docs/reference/other.md': table(1301),
    [PLAN]: table(1300),
  });
  assert.deepEqual(found(root), [
    `docs/reference/other.md:1: ${table(1301).length} chars: split into sub-files (limit 12000)`,
    'docs/reference/source.md:1306: broken link: missing.md',
  ]);

  const migrating = write(fixture(t, PROJECT), { 'docs/.docs-ignore': 'migrating\n', 'docs/other.md': table(1300), 'docs/design/guild/DS-7_TEACH.md': intent('DS-7') });
  const problems = besidesLayout(migrating);
  assert.equal(problems.length, 2);
  assert.ok(problems.every(p => p.warning), JSON.stringify(problems));
});

test('the feature registry has unique, living IDs with open roadmap refs', t => {
  const root = fixture(t, {
    ...PROJECT,
    'docs/technical/README.md': '# Technical\n\n- [Features](FEATURES.md)\n',
    'docs/technical/FEATURES.md': 'IDs: next GU-03. Retired: GU-02.\n\n| ID | Feature | Roadmap |\n| --- | --- | --- |\n| GU-01 | Guild | DS-8 |\n| GU-01 | Again | DS-7 |\n| GU-02 | Old | — |\n',
  });
  const list = found(root);
  includesAll(list, ['FEATURES.md:6: duplicate feature GU-01', 'FEATURES.md:6: GU-01 roadmap ref DS-7 is not an open', 'FEATURES.md:7: GU-02 is retired']);
  assert.ok(!list.some(item => item.includes('ref DS-8')));
});

test('the code map names only paths that exist', t => {
  const root = fixture(t, {
    'docs/technical/README.md': '# Technical\n\n- [Code map](CODE_MAP.md)\n',
    'docs/technical/CODE_MAP.md': '# Code map\n\nUp: [Technical](README.md)\n\n| Module | Path prefixes | Map |\n| --- | --- | --- |\n| Server | `src/server`, `src/gone` | — |\n',
    'src/server/main.ts': '',
  });
  assert.deepEqual(found(root), ['docs/technical/CODE_MAP.md:7: code map prefix missing: src/gone']);
});

test('a project that uses Claude Code needs CLAUDE.md to import AGENTS.md', t => {
  const root = fixture(t, { 'AGENTS.md': '# Agents\n', '.claude/settings.json': '{}' });
  assert.match(found(root).join(), /^CLAUDE\.md:1: .*does not import @AGENTS\.md/);
  write(root, { 'CLAUDE.md': '@AGENTS.md\n' });
  assert.deepEqual(found(root), []);
  for (const name of ['.claude', 'CLAUDE.md']) fs.rmSync(path.join(root, name), { recursive: true });
  assert.deepEqual(found(root), []);
});
