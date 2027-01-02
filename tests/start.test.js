'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { git, project } = require('./project');
const { workshop } = require('./workshop');

const TABLE = '| ID | Feature | Depends | Waiting on | Status |\n| --- | --- | --- | --- | --- |\n';
const intent = (id, title) => `# ${id} ${title}\n\nUp: [Guild](README.md) · Changes: [Guild](guild.md)\n\n## Rules\n\n- One rule of ${id}\n`;
const FILES = {
  'src/server/a.js': '1\n',
  'gates.json': '{ "risk": { "high": ["^db/"], "low": ["\\\\.css$"] } }',
  'scripts/gates.js': '',
  'docs/dev/ROADMAP.md': `# Roadmap

## Backlog

${TABLE}| DS-5 | [Ranks](../design/guild/DS-5_RANKS.md) | DS-1 | — | Ready |
| DS-6 | [Wars](../design/guild/DS-6_WARS.md) | — | — | Draft |

## Active

${TABLE}| DS-2 | [ห้องโถง](../design/guild/DS-2_HALL_SIZE.md) | DS-1 | — | Scheduled |
| DS-3 | [Fees](../design/guild/DS-3_FEES.md) | DS-2 | — | Scheduled |
| RF-4 | Merge \`the two\` $& adapters into one; done when one writer remains | — | OQ-1 | Scheduled |
| PR-1 | [Feel](PR-1_FEEL.md) | — | — | Scheduled |

## Done

${TABLE}| DS-1 | [Guild](../design/guild/guild.md) | — | — | Done |
`,
  'docs/dev/KNOWN_ISSUES.md': '# Known Issues\n\n## Gaps\n\n### G2 — ไม่มี retry\n\n- **Expected:** three tries\n',
  'docs/dev/PR-1_FEEL.md': '# PR-1\n',
  'docs/dev/METRICS.md': '# Metrics\n\n| Date | Job |\n| --- | --- |\n| 2026-01-01 | PL-006_OLD.md |\n',
  'docs/design/README.md': '# Design\n\n- [Guild](guild/README.md)\n- [Questions](open-questions.md)\n',
  'docs/design/open-questions.md': '# Open Questions\n\nUp: [Design](README.md)\n\n| ID | Question |\n| --- | --- |\n| OQ-1 | q |\n',
  'docs/design/guild/README.md': '# Guild\n\n- [Rules](guild.md)\n- [DS-2](DS-2_HALL_SIZE.md)\n- [DS-3](DS-3_FEES.md)\n- [DS-5](DS-5_RANKS.md)\n- [DS-6](DS-6_WARS.md)\n',
  'docs/design/guild/guild.md': '# Guild\n\nUp: [Guild](README.md) · Code: none\n',
  'docs/design/guild/DS-2_HALL_SIZE.md': intent('DS-2', 'Hall size'),
  'docs/design/guild/DS-3_FEES.md': intent('DS-3', 'Fees'),
  'docs/design/guild/DS-5_RANKS.md': intent('DS-5', 'Ranks'),
  'docs/design/guild/DS-6_WARS.md': intent('DS-6', 'Wars'),
  'docs/technical/README.md': '# Technical\n\n- [Code map](CODE_MAP.md)\n',
  'docs/technical/CODE_MAP.md': '# Code map\n\nUp: [Technical](README.md)\n\n| Module | Path prefixes | Map |\n| --- | --- | --- |\n| Server | `src/` | — |\n| Combat | `src/server/combat` | — |\n',
  'src/server/combat/b.js': '',
};
const PLAN = 'docs/dev/PL-007_HALL_SIZE.md';
const many = (folder, count) => Array.from({ length: count }, (_, i) => `${folder}/f${i}.js`);

test('start without an ID lists what can be built now', t => {
  const { code, out } = project(t, FILES).arc('start');
  assert.equal(code, 0);
  assert.deepEqual(out.split('\n').filter(line => line.startsWith('  ')), ['  DS-2 ห้องโถง — Scheduled', '  PR-1 Feel — Scheduled']);
});

test('start with an ID names what to read and changes nothing', t => {
  const space = project(t, FILES);
  const before = space.state();
  const design = space.arc('start', 'DS-2').out;
  assert.match(design, /Read: docs\/design\/guild\/DS-2_HALL_SIZE\.md, docs\/design\/guild\/guild\.md, docs\/technical\/CODE_MAP\.md\nNote: on main: /);
  assert.match(space.arc('start', 'G2').out, /three tries/);
  assert.match(space.arc('start', 'PR-1').out, /a prototype has no plan/);
  assert.equal(space.state(), before);
  git(space.root, 'switch', '-q', '-c', 'job');
  space.put('src/server/a.js', '2\n');
  assert.match(space.arc('start', 'DS-2').out, /Note: 1 uncommitted file\(s\)/);
  assert.doesNotMatch(space.arc('start', 'DS-2').out, /on main/);
});

test('an item that is not ready is refused with the reason', t => {
  const space = project(t, FILES);
  space.refused('start', 'DS-6 is a Draft', 'DS-6');
  space.refused('start', 'RF-4 waits on OQ-1', 'RF-4');
  space.refused('start', 'DS-3 depends on DS-2', 'DS-3', 'src/server/a.js');
  space.refused('start', 'DS-1 is already Done', 'DS-1');
  space.refused('start', 'no roadmap row or finding is called D9', 'D9');
  space.refused('start', 'PR-1 is a prototype', 'PR-1', 'src/server/a.js');
  for (const args of [['--help'], ['DS-2', '--fast'], ['DS-2', '--interface'], ['hall']]) space.refused('start', 'usage: arc start', ...args);
  space.refused('start', 'is not a file in this project', 'DS-2', '../outside.js');
  space.refused('start', 'is a folder', 'DS-2', 'src');
});

test('a small change starts without a plan', t => {
  const space = project(t, FILES);
  const { code, out } = space.arc('start', 'DS-2', 'src/server/a.js', './src/server/new.js', 'src/server/a.js');
  assert.equal(code, 0, out);
  assert.match(out, /^Size S, risk medium: 2 files, counted in Server 2$/m);
  assert.match(out, /run check\. Then show the user [^\n]*may it be committed\?[^\n]* run: done DS-2$/, 'the only yes comes with the result');
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| DS-2 \| \[ห้องโถง\].* \| In progress \|/);
  assert.ok(!space.has(PLAN));
});

test('interface, risk, spread and count decide the size', t => {
  const space = project(t, FILES);
  const size = (...args) => {
    const { out } = space.arc('start', 'DS-2', ...args);
    git(space.root, 'checkout', '-q', '.');
    git(space.root, 'clean', '-qfd');
    return /^Size (\w+), risk (\w+)/m.exec(out)?.slice(1).join(' ') ?? out;
  };
  assert.equal(size('src/server/site.css'), 'S low');
  assert.equal(size('src/server/a.js', ...many('docs/design/guild', 8)), 'S medium', 'documents beside code do not count');
  assert.equal(size(...many('docs/design/guild', 8)), 'M medium');
  assert.equal(size('src/server/a.js', '--interface'), 'M medium');
  assert.equal(size('db/001.sql'), 'M high');
  assert.equal(size('src/server/a.js', 'src/server/combat/b.js'), 'M medium');
  assert.equal(size(...many('src/server', 31)), 'L medium');
  assert.equal(size('src/server/a.js', ...Array.from({ length: 25 }, (_, i) => `src/data/d${i}.json`)), 'S medium', 'data files weigh a fifth');
  space.refused('start', 'too big for one job: 100 files in 1 modules \\(Server 100\\)', 'DS-2', ...many('src/server', 100));
});

test('the session plans, and builds up to ten files itself unless arcanist.json names who does', t => {
  const next = (files, ...args) => project(t, { ...FILES, ...files }).arc('start', 'DS-2', ...args).out;
  const agents = named => ({ 'arcanist.json': JSON.stringify({ version: '5.0.0', agents: named }) });
  assert.match(next({}), /\nNext: read those documents, [^\n]* run: start DS-2 <every file/);

  assert.match(next({}, ...many('src/server', 10)), /without waiting for an answer build it yourself: run rules once[^\n]* its Changes: line names [^\n]* Then run: review PL-007,/);
  assert.match(next({}, ...many('src/server', 11)), /without waiting for an answer run: build PL-007,/);
  assert.match(next(agents({ builder: 'codex' }), ...many('src/server', 10)), /run: build PL-007,/);

  const space = project(t, FILES);
  space.arc('start', 'DS-2', 'db/001.sql');
  assert.match(space.read(PLAN), /\nNext: fill in every TODO above, then build it in the session, then run: review PL-007\n/);
});

test('a change to a gate waits for the user', t => {
  const space = project(t, FILES);
  const { out } = space.arc('start', 'DS-2', 'src/server/a.js', 'gates.json');
  assert.match(out, /\nQuestions for the user:\n- May this job change `gates\.json`, [^\n]*\nNext: [^\n]*Ask the user these questions[^\n]* Then build it yourself/);
  assert.doesNotMatch(out, /without waiting/);
  assert.match(space.read(PLAN), /\nNext: fill in every TODO above, then ask the user and write the answers into this plan: May this job change `gates\.json`, [^\n]* Then build it in the session/);
});

test('a design that was never committed is planned, built, reviewed and closed with its job', t => {
  const space = workshop(t, { claude: [{ says: 'BLOCKING:\nnone\nNOTES:\nnone\nVERDICT: pass' }] }, { 'src/server/combat/b.js': '' }, { agents: { reviewer: 'claude' } });
  for (const [name, text] of Object.entries(FILES)) if (name.startsWith('docs/')) space.put(name, text);
  assert.doesNotMatch(space.arc('start', 'DS-2').out, /uncommitted/);
  const ran = (...args) => {
    const { code, out } = space.arc(...args);
    assert.equal(code, 0, out);
  };
  ran('start', 'DS-2', 'src/a.js', 'src/hall.js', '--interface');
  space.put(PLAN, space.read(PLAN).replaceAll('TODO', 'settled'));
  space.put('src/hall.js', '');
  space.put('docs/design/guild/guild.md', `${space.read('docs/design/guild/guild.md')}\nA hall holds ten.\n`);
  ran('review');
  ran('done');
  assert.ok(!space.has('docs/design/guild/DS-2_HALL_SIZE.md'));
  assert.ok(space.has('docs/design/guild/DS-3_FEES.md'), 'the next item of the design stays');
});

test('a planned job runs from start to done', t => {
  const space = project(t, FILES);
  const started = space.arc('start', 'DS-2', 'src/server/a.js', 'src/server/hall.js', '--interface');
  assert.equal(started.code, 0, started.out);
  assert.match(started.out, /Plan: docs\/dev\/PL-007_HALL_SIZE\.md/, 'the number follows the closed plans in the metrics');
  const plan = space.read(PLAN);
  assert.match(plan, /^# PL-007 ห้องโถง\n\n- \*\*Mode:\*\* design\n- \*\*Roadmap:\*\* DS-2\n- \*\*Resolves:\*\* none\n- \*\*Size:\*\* M — 2 files\n- \*\*Risk:\*\* medium\n- \*\*Started:\*\* \d{4}-/);
  assert.match(plan, /- \[ \] `src\/server\/a\.js` — change: TODO\n- \[ \] `src\/server\/hall\.js` — new: TODO\n/);
  assert.equal(space.arc('check').code, 0, 'the new plan passes the docs check');
  space.refused('start', 'PL-007 is already open for DS-2; go on with it — fill in every TODO', 'DS-2');
  space.refused('done', 'PL-007 has no passing last row');

  space.put('src/server/hall.js', '');
  space.put('docs/design/guild/guild.md', `${space.read('docs/design/guild/guild.md')}\n- A hall holds ten.\n`);
  space.put(PLAN, `${plan}| 1 | pass | — |\n`);
  const closed = space.arc('done');
  assert.equal(closed.code, 0, closed.out);
  assert.match(closed.out, /\nNext: [^\n]* begin the next item in a new session/);
  assert.match(space.read('docs/dev/METRICS.md'), /\| PL-007_HALL_SIZE \| design \| M \| 2 \| 0 \|/);
});

test('a job counts from the first look at it, but not from one on another day', t => {
  const space = project(t, FILES);
  const notes = path.join(space.root, '.git', 'arcanist.json');
  const look = hours => fs.writeFileSync(notes, JSON.stringify({ started: { 'DS-2': new Date(Date.now() - hours * 3600000).toISOString() } }));
  const noted = () => JSON.parse(fs.readFileSync(notes, 'utf8')).started['DS-2'];
  look(1);
  const first = noted();
  space.arc('start', 'DS-2');
  assert.equal(noted(), first, 'looking again keeps the first time');
  space.arc('start', 'DS-2', 'db/001.sql');
  assert.ok(space.read(PLAN).includes(`- **Started:** ${first}\n`));

  const later = project(t, FILES);
  fs.writeFileSync(path.join(later.root, '.git', 'arcanist.json'), JSON.stringify({ started: { 'DS-2': '2001-01-01T00:00:00Z' } }));
  later.arc('start', 'DS-2', 'db/001.sql');
  assert.doesNotMatch(later.read(PLAN), /Started:\*\* 2001/);
});

test('a small job counts from its own start, not from the last close', t => {
  const space = project(t, FILES);
  space.arc('start', 'DS-2', 'src/server/a.js');
  space.put('docs/design/guild/guild.md', `${space.read('docs/design/guild/guild.md')}\n- A hall holds ten.\n`);
  const log = path.join(space.base, 'claude', 'projects', space.root.replace(/[^A-Za-z0-9]/g, '-'), 'main.jsonl');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const turn = (id, time, output) => JSON.stringify({ type: 'assistant', timestamp: time.toISOString(), requestId: id, message: { id, model: 'claude-opus-5-6', usage: { output_tokens: output } } });
  const metrics = path.join(space.root, 'docs/dev/METRICS.md');
  fs.utimesSync(metrics, new Date('2001-01-01'), new Date('2001-01-01'));
  fs.writeFileSync(log, `${turn('a', new Date('2002-01-01'), 1e6)}\n${turn('b', new Date(Date.now() + 1000), 1e5)}\n`);
  assert.match(space.arc('done', 'DS-2').out, /cost: claude \$2\.00 /);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(space.root, '.git', 'arcanist.json'), 'utf8')).started, {}, 'the closed job is forgotten');
});

test('a backlog row moves to the section being built, and a large plan has phases', t => {
  const space = project(t, FILES);
  assert.equal(space.arc('start', 'DS-5', ...many('src/server', 40)).code, 0);
  assert.match(space.read('docs/dev/ROADMAP.md'), /\| PR-1 .*\n\| DS-5 \| \[Ranks\].*\| In progress \|\n\n## Done/);
  assert.match(space.read('docs/dev/PL-007_RANKS.md'), /\n## Phases\n/);

  const empty = project(t, { ...FILES, 'docs/dev/ROADMAP.md': `# Roadmap\n\n## Backlog\n\n${TABLE}| RF-9 | Merge | — | — | Ready |\n\n## Done\n\n${TABLE}| DS-1 | Guild | — | — | Done |\n`, 'docs/dev/PR-1_FEEL.md': '' });
  assert.equal(empty.arc('start', 'RF-9', 'src/server/a.js').code, 0);
  assert.ok(empty.read('docs/dev/ROADMAP.md').includes(`## Active\n\n${TABLE}| RF-9 | Merge | — | — | In progress |\n\n## Done\n`), empty.read('docs/dev/ROADMAP.md'));
});

test('a finding without a roadmap row gets a plan named after its ID when the title has no plain letters', t => {
  const space = project(t, { ...FILES, 'docs/dev/KNOWN_ISSUES.md': '# Known Issues\n\n### G2 — ไม่ลองใหม่\n' });
  assert.equal(space.arc('start', 'G2', 'db/001.sql').code, 0);
  const plan = space.read('docs/dev/PL-007_G2.md');
  assert.match(plan, /\*\*Mode:\*\* fix\n- \*\*Roadmap:\*\* none\n- \*\*Resolves:\*\* G2\n/);
  assert.match(plan, /- Root cause: TODO/);
});

test('a plan number taken on the main branch is not used again', t => {
  const space = project(t, FILES);
  git(space.root, 'switch', '-q', '-c', 'other');
  space.put('docs/dev/PL-011_ELSEWHERE.md', '# PL-011\n');
  git(space.root, 'add', '-A');
  git(space.root, 'commit', '-qm', 'other');
  git(space.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(space.root, 'switch', '-q', 'main');
  assert.match(space.arc('start', 'DS-2', 'db/001.sql').out, /Plan: docs\/dev\/PL-012_/);
});
