'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { workshop } = require('./workshop');

const TABLE = '| ID | Feature | Depends | Waiting on | Status |\n| --- | --- | --- | --- | --- |\n';
const FILES = {
  'docs/dev/ROADMAP.md': `# Roadmap\n\n## Active\n\n${TABLE}| DS-2 | [Hall size](../design/guild/DS-2_HALL_SIZE.md) | — | — | Scheduled |\n| DS-3 | [Fees](../design/guild/DS-3_FEES.md) | DS-2 | — | Scheduled |\n| RF-4 | Merge the adapters | — | — | Scheduled |\n`,
  'docs/dev/KNOWN_ISSUES.md': '# Known Issues\n\n### D9 — Double submit\n\n- **Expected:** one save\n',
  'docs/design/README.md': '# Design\n\n- [Rules](guild/guild.md)\n- [DS-2](guild/DS-2_HALL_SIZE.md)\n- [DS-3](guild/DS-3_FEES.md)\n',
  'docs/design/guild/guild.md': '# Guild\n\nUp: [Design](../README.md) · Code: none\n',
  'docs/design/guild/DS-2_HALL_SIZE.md': '# DS-2 Hall size\n\nUp: [Design](../README.md) · Changes: [Guild](guild.md)\n',
  'docs/design/guild/DS-3_FEES.md': '# DS-3 Fees\n\nUp: [Design](../README.md) · Changes: [Guild](guild.md)\n',
};
const PLAN = 'docs/dev/PL-001_HALL_SIZE.md';

const draft = ({ files = ['- [ ] `src/a.js` — change: hold the limit', '- [ ] `src/hall.js` — new: the hall'], contract = 'none', phases = '', user = '- The limit is ten; it could be a setting' } = {}) =>
  `## Goal\n\nA hall has a limit.\n\n## Design\n\n${files.join('\n')}\n- Reuses: none\n- Interface: ${contract}\n${phases}\n## Tests\n\n| # | Scenario | Expected |\n| --- | --- | --- |\n| 1 | eleven enter | refused |\n\n## For the User\n\n${user}\n`;
const AGENTS = { planner: 'claude', builder: 'codex', reviewer: 'claude' };
const plannedBy = (t, ...replies) => workshop(t, { claude: replies.map(says => ({ says })) }, FILES, { agents: AGENTS });

test('a planner drafts, and the engine measures the draft and writes the plan', t => {
  const space = plannedBy(t, `Here is the plan.\n\n\`\`\`text\n${draft({ contract: '`hall(size)`' })}\`\`\`\nThat is all.`);
  const result = space.arc('plan', 'DS-2');
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /^planner: claude sonnet, 1 min\nSize M, risk medium: 2 files, counted in src \(not in the code map\) 2\nPlan: docs\/dev\/PL-001_HALL_SIZE\.md\nFor the user to know:\n- The limit is ten; it could be a setting\nNote: on main[^\n]*\nNext: read the plan[^\n]* without waiting for an answer run: build PL-001/);
  const plan = space.read(PLAN);
  assert.match(plan, /^# PL-001 Hall size\n\n- \*\*Mode:\*\* design\n- \*\*Roadmap:\*\* DS-2\n[^]*- \*\*Size:\*\* M — 2 files\n[^]*Started:\*\* \d{4}[^]*\n## Goal\n\nA hall has a limit\.\n/);
  assert.match(plan, /\| 1 \| eleven enter \| refused \|\n\n## Progress\n\nNext: run: build PL-001\n\n## Review\n/);
  assert.doesNotMatch(plan, /For the User|```|That is all/);
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| DS-2 .*\| In progress \|/);
  assert.equal(space.arc('check').code, 0);

  const [call] = space.calls();
  assert.equal(call.role, 'planner');
  assert.match(call.args.join(' '), /--tools Read,Glob,Grep$/);
  assert.match(call.input, /^# Planner[^]*# Rules for Code[^]*Draft the plan of DS-2 Hall size \(design\)[^]*Begin with: docs\/design\/guild\/DS-2_HALL_SIZE\.md, docs\/design\/guild\/guild\.md$/);
  space.refused('plan', 'PL-001 is already open for DS-2', 'DS-2');
});

test('a question of the planner and a change to a gate wait for the user', t => {
  const files = ['- [ ] `src/a.js` — change: hold the limit', '- [ ] `gates.json` — new: the first gate'];
  const space = plannedBy(t, draft({ files, user: '- The limit is ten\n- **ASK:** Delete the old halls? I would keep them.' }));
  const { code, out } = space.arc('plan', 'DS-2');
  assert.equal(code, 0, out);
  assert.match(out, /For the user to know:\n- The limit is ten\n(?:Note: [^\n]*\n)?Questions for the user:\n- Delete the old halls\? I would keep them\.\n- May this job change `gates\.json`, [^\n]*\nNext: [^\n]*Ask the user these questions[^\n]* Then run: build PL-001/);
  assert.doesNotMatch(out, /without waiting/);
  assert.match(space.read(PLAN), /\nNext: ask the user and write the answers into this plan: Delete the old halls\? I would keep them\. May this job change `gates\.json`, [^\n]* Then run: build PL-001\n/);
});

test('a design that was never committed is planned, built and closed with its job', t => {
  const space = workshop(t, {
    claude: [{ says: draft() }, { says: 'BLOCKING:\nnone\nNOTES:\nnone\nVERDICT: pass' }],
    codex: [{ files: { 'src/hall.js': '', 'docs/design/guild/guild.md': '# Guild\n\nUp: [Design](../README.md) · Code: none\n\nA hall holds ten.\n' }, says: 'RESULT: done' }],
  }, {}, { agents: AGENTS });
  for (const [name, text] of Object.entries(FILES)) space.put(name, text);
  assert.doesNotMatch(space.arc('start', 'DS-2').out, /uncommitted/);
  for (const command of ['plan DS-2', 'build', 'done']) {
    const result = space.arc(...command.split(' '));
    assert.equal(result.code, 0, result.out);
  }
  assert.ok(!space.has('docs/design/guild/DS-2_HALL_SIZE.md'));
  assert.ok(space.has('docs/design/guild/DS-3_FEES.md'), 'the next item of the design stays');
});

test('a drafted plan can be built and closed as it is', t => {
  const space = workshop(t, {
    claude: [{ says: draft() }, { says: 'BLOCKING:\nnone\nNOTES:\nnone\nVERDICT: pass' }],
    codex: [{ files: { 'src/hall.js': '', 'docs/design/guild/guild.md': '# Guild\n\nUp: [Design](../README.md) · Code: none\n\nA hall holds ten.\n' }, says: 'RESULT: done' }],
  }, FILES, { agents: AGENTS });
  for (const command of ['plan DS-2', 'build', 'done']) {
    const result = space.arc(...command.split(' '));
    assert.equal(result.code, 0, result.out);
  }
  assert.match(space.read('docs/dev/METRICS.md'), /\| PL-001_HALL_SIZE \| design \| S \|/);
});

test('a draft that does not fit the project goes back once, with every problem', t => {
  const wrong = draft({ files: ['- [ ] `src/a.js` — new: x', '- [ ] `src/gone.js` — change: x', '- [ ] `../out.js` — new: x', '- [ ] `src` — change: x'] }).replace('## Tests', '## Checks').replace('eleven enter', 'TODO');
  const space = plannedBy(t, wrong, draft());
  assert.equal(space.arc('plan', 'DS-2').code, 0);
  const [, second] = space.calls();
  assert.ok(second.args.includes('--resume'));
  for (const problem of ['## Tests is missing', 'a TODO is left', '`src/a.js` is called new, but it exists', '`src/gone.js` is called change, but it does not exist', '../out.js is not a file in this project', 'src is a folder']) assert.ok(second.input.includes(problem), problem);

  const closing = plannedBy(t, draft({ files: ['- [ ] `src/a.js` — delete: gone', '- [ ] `docs/design/guild/DS-2_HALL_SIZE.md` — delete: closed', '- [ ] `docs/dev/ROADMAP.md` — change: Done'] }), draft());
  assert.equal(closing.arc('plan', 'DS-2').code, 0);
  assert.deepEqual(closing.calls()[1].input.match(/^- `.*?` is left to the close/gm), ['- `docs/design/guild/DS-2_HALL_SIZE.md` is left to the close', '- `docs/dev/ROADMAP.md` is left to the close']);

  const never = plannedBy(t, 'I would start with the hall.', 'Still thinking.');
  never.refused('plan', 'the draft is still not usable: the section ## Goal is missing.*It began: Still thinking', 'DS-2');
});

test('a large draft needs phases, and one that is too large opens nothing', t => {
  const many = count => Array.from({ length: count }, (_, i) => `- [ ] \`src/f${i}.js\` — new: x`);
  const phases = '\n## Phases\n\n| Phase | Files | Exit check |\n| --- | --- | --- |\n| 1 | all | done |\n';
  const space = plannedBy(t, draft({ files: many(40) }), draft({ files: many(40), phases }));
  assert.equal(space.arc('plan', 'DS-2').code, 0);
  assert.match(space.calls()[1].input, /size L and needs ## Phases/);
  assert.match(space.read(PLAN), /\n## Phases\n/);
  plannedBy(t, draft({ files: many(120) })).refused('plan', 'DS-2 is too big for one job', 'DS-2');
});

test('a missing decision stops the plan and reaches the user', t => {
  plannedBy(t, 'BLOCKED: may staff change the limit?').refused('plan', 'the planner needs a decision: may staff change the limit\\?', 'DS-2');
});

test('a finding and a refactor are planned from their own text', t => {
  const finding = plannedBy(t, draft());
  assert.equal(finding.arc('plan', 'D9').code, 0);
  assert.match(finding.calls()[0].input, /Its entry in docs\/dev\/KNOWN_ISSUES\.md:\n\n- \*\*Expected:\*\* one save/);
  const refactor = plannedBy(t, draft({ user: 'none' }));
  const { out } = refactor.arc('plan', 'RF-4');
  assert.match(refactor.calls()[0].input, /Its row in docs\/dev\/ROADMAP\.md: RF-4 \| Merge the adapters/);
  assert.doesNotMatch(out, /For the user to decide/);
});

test('an item that is not ready is not planned', t => {
  const space = plannedBy(t);
  space.refused('plan', 'DS-3 depends on DS-2', 'DS-3');
  for (const args of [[], ['--help'], ['DS-2', 'src/a.js']]) space.refused('plan', 'usage: arc plan <ID>', ...args);
  assert.deepEqual(space.calls(), []);
});

test('the first step points to the chosen planner and starts the clock of its cost', t => {
  const space = plannedBy(t, draft());
  assert.match(space.arc('start', 'DS-2').out, /Next: run: plan DS-2/);
  const { started } = JSON.parse(fs.readFileSync(path.join(space.root, '.git', 'arcanist.json'), 'utf8'));
  space.arc('plan', 'DS-2');
  assert.ok(space.read(PLAN).includes(`**Started:** ${started['DS-2']}`));
});

test('plan delegates to the current client by default, refuses without one, and voids a draft that changed files', t => {
  for (const [client, command] of [['antigravity', 'agy'], ['codex', 'codex'], ['claude', 'claude']]) {
    const space = workshop(t, { [command]: [{ says: draft() }] }, FILES);
    const result = space.arcAs(client, 'plan', 'DS-2');
    assert.equal(result.code, 0, `${client}: ${result.out}`);
    assert.deepEqual(space.calls().map(call => call.name), [command], client);
  }
  const unchosen = workshop(t, { claude: [{ says: draft() }] }, FILES);
  unchosen.refused('plan', 'no client chosen for planner', 'DS-2');
  assert.deepEqual(unchosen.calls(), []);

  const meddled = workshop(t, { agy: [{ files: { 'src/a.js': '2\n' }, says: draft() }] }, FILES);
  const { code, out } = meddled.arcAs('antigravity', 'plan', 'DS-2');
  assert.equal(code, 1);
  assert.match(out, /Stopped: src\/a\.js changed while the planner \(antigravity\) worked, so its draft does not count/);
  assert.ok(!meddled.has(PLAN), 'no plan is written when the planner changed files');
});
