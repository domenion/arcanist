'use strict';

const fs = require('fs');
const path = require('path');
const { Changes } = require('./changes');
const { ROADMAP, ISSUES, QUESTIONS, isFinding, takeId, fileName } = require('./ids');
const { repoFiles } = require('./item');
const { Refusal, answer, read } = require('./job');
const { rows, tableEnd, addRow, setCell } = require('./roadmap');

const USAGE = `usage: arc add <type> "<title>" [options]
  DS | TC  a change to the application, or to a technical contract: --changes <system doc> [<system doc>…] [--depends <IDs>]
  RF       a refactor; the title says what moves and when it is done
  PR       a prototype that answers a question: --answers <OQ-N>
  OQ       an open question: [--blocks <IDs>]
  D | G    a defect, or a missing rule or guarantee`;
const HOMES = { DS: 'docs/design', TC: 'docs/technical' };
const OPTIONS = { DS: ['--changes', '--depends'], TC: ['--changes', '--depends'], RF: ['--depends'], PR: ['--answers'], OQ: ['--blocks'], D: [], G: [] };
const EMPTY = {
  [ROADMAP]: '# Roadmap\n\n## Backlog\n\n## Active\n\n## Done\n',
  [ISSUES]: '# Known Issues\n\nOpen findings only; a closed one is removed and git keeps it.\n\n## Defects\n\n## Gaps\n',
  [QUESTIONS]: '# Open Questions\n\nUp: [Design](README.md)\n\n| ID | Kind | Question | Blocks | Severity |\n| --- | --- | --- | --- | --- |\n',
};

function parse([type, title, ...rest]) {
  if (!Object.hasOwn(OPTIONS, type ?? '') || !title?.trim() || title.startsWith('--')) throw new Refusal(USAGE);
  const options = {};
  let current = null;
  for (const arg of rest) {
    if (arg.startsWith('--')) {
      if (!OPTIONS[type].includes(arg)) throw new Refusal(`${type} does not take ${arg}\n${USAGE}`);
      current = options[arg.slice(2)] = [];
    } else if (current) current.push(...arg.split(',').filter(Boolean));
    else throw new Refusal(`put the title in quotes: ${arg} stands alone\n${USAGE}`);
  }
  return { type, title: title.replace(/\s+/g, ' ').trim(), options };
}

function headingOf(file, fallback) {
  return /^#\s+(.*?)\s*$/m.exec(read(file))?.[1] ?? fallback;
}

function words(name) {
  const text = name.replace(/[-_]+/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Creates a folder's index when it has none, each linked from the one above.
function ensureIndex(root, folder, changes) {
  const file = path.join(root, folder, 'README.md');
  if (fs.existsSync(file)) return file;
  const parent = path.posix.dirname(folder);
  const title = words(path.posix.basename(folder));
  if (parent === 'docs') changes.write(file, `# ${title}\n`);
  else {
    const above = ensureIndex(root, parent, changes);
    changes.write(file, `# ${title}\n\nUp: [${headingOf(above, 'Index')}](../README.md)\n`);
    addBullet(above, `- [${title}](${path.posix.basename(folder)}/README.md)`, changes);
  }
  return file;
}

function addBullet(index, bullet, changes) {
  changes.edit(index, text => {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const body = text.trimEnd();
    return `${body}${eol}${/^\s*[-*]\s/.test(body.split('\n').at(-1)) ? '' : eol}${bullet}${eol}`;
  });
}

function ensureHome(root, name, changes) {
  const file = path.join(root, name);
  if (fs.existsSync(file)) return;
  changes.write(file, EMPTY[name]);
  if (name === QUESTIONS) addBullet(ensureIndex(root, 'docs/design', changes), '- [Open questions](open-questions.md)', changes);
}

function addToRoadmap(root, cells, changes) {
  ensureHome(root, ROADMAP, changes);
  changes.edit(path.join(root, ROADMAP), text => addRow(text, cells));
}

function knownItems(root, ids) {
  const known = rows(read(path.join(root, ROADMAP))).map(row => row.id);
  const unknown = ids.filter(id => !known.includes(id));
  if (unknown.length) throw new Refusal(`no roadmap row is called ${unknown.join(', ')}`);
  return ids;
}

function systemDocs(root, type, names) {
  if (!names?.length) throw new Refusal(`${type} needs --changes and the system docs it will change, a new one included\n${USAGE}`);
  const docs = repoFiles(root, names);
  for (const { name } of docs) {
    if (!/^docs\/(design|technical)\/.+\.md$/.test(name) || /(^|\/)(README|(DS|TC)-\d+_[^/]*)\.md$/.test(name)) throw new Refusal(`${name} is not a system doc: it is a .md file under docs/design/ or docs/technical/, neither an index nor an intent`);
  }
  if (!docs[0].name.startsWith(`${HOMES[type]}/`)) throw new Refusal(`the first system doc of a ${type} is under ${HOMES[type]}/`);
  return docs;
}

function link(from, to, label) {
  return `[${label}](${path.posix.relative(path.posix.dirname(from), to)})`;
}

function addIntent(root, { type, title, options }, changes) {
  const docs = systemDocs(root, type, options.changes);
  const depends = knownItems(root, options.depends ?? []);
  ensureHome(root, ROADMAP, changes);
  const id = takeId(root, type, changes);
  const folder = path.posix.dirname(docs[0].name);
  const name = `${folder}/${id}_${fileName(title, id)}.md`;
  for (const doc of docs.filter(({ isNew }) => isNew)) {
    const index = ensureIndex(root, path.posix.dirname(doc.name), changes);
    const system = words(path.posix.basename(doc.name, '.md'));
    changes.write(path.join(root, doc.name), `# ${system}\n\nUp: [${headingOf(index, 'Index')}](README.md) · Code: none\n\n**${system}** has no rules yet; ${link(doc.name, name, id)} brings the first.\n`);
    addBullet(index, `- [${system}](${path.posix.basename(doc.name)})`, changes);
  }
  const index = ensureIndex(root, folder, changes);
  const named = docs.map(doc => link(name, doc.name, headingOf(path.join(root, doc.name), path.posix.basename(doc.name, '.md')))).join(', ');
  changes.write(path.join(root, name), `# ${id} ${title}

Up: [${headingOf(index, 'Index')}](README.md) · Status: ${link(name, ROADMAP, 'roadmap')} · Changes: ${named}

**${id}** = TODO: one line, the outcome someone can observe.

Pillar: TODO: the goal of the product doc it serves. Depends on: ${depends.join(', ') || 'none'}.

## Rules

- TODO: only the rules this adds or changes; link the others

## Acceptance

- AC1 — TODO: a checkable outcome, one of them for a failure

## Out of Scope

TODO: one line
`);
  addBullet(index, `- [${id} ${title}](${path.posix.basename(name)})`, changes);
  addToRoadmap(root, { ID: id, Feature: link(ROADMAP, name, title), Depends: depends.join(', ') || '—', 'Waiting on': '—', Status: 'Draft' }, changes);
  return { id, name, next: `fill in every TODO of ${name}, then show the user the rules and run: schedule ${id}` };
}

function addRefactor(root, { title, options }, changes) {
  const depends = knownItems(root, options.depends ?? []);
  ensureHome(root, ROADMAP, changes);
  const id = takeId(root, 'RF', changes);
  addToRoadmap(root, { ID: id, Feature: title, Depends: depends.join(', ') || '—', Status: 'Ready' }, changes);
  return { id, name: ROADMAP, next: `its row says what moves, what stays the same and when it is done. When the user wants it built: schedule ${id}` };
}

function addPrototype(root, { title, options }, changes) {
  const [question] = options.answers ?? [];
  if (!question || !new RegExp(`^\\|\\s*${question.replace(/\W/g, '\\$&')}\\s*\\|`, 'm').test(read(path.join(root, QUESTIONS)))) throw new Refusal(`a prototype needs --answers and an open question of ${QUESTIONS}`);
  ensureHome(root, ROADMAP, changes);
  const id = takeId(root, 'PR', changes);
  const name = `docs/dev/${id}_${fileName(title, id)}.md`;
  changes.write(path.join(root, name), `# ${id} ${title}\n\n- **Question:** ${question}, TODO: what trying it must answer\n- **Knobs:** TODO: the values to try\n- **Keep if:** TODO\n- **Drop if:** TODO\n`);
  addToRoadmap(root, { ID: id, Feature: link(ROADMAP, name, title), Status: 'Draft' }, changes);
  return { id, name, next: `fill in every TODO of ${name}, then run: schedule ${id}` };
}

function addQuestion(root, { title, options }, changes) {
  const blocked = knownItems(root, options.blocks ?? []);
  ensureHome(root, ROADMAP, changes);
  ensureHome(root, QUESTIONS, changes);
  const id = takeId(root, 'OQ', changes);
  const cells = { ID: id, Kind: 'missing', Question: title, Blocks: blocked.join(', ') || '—', Severity: blocked.length ? 'blocking' : 'later' };
  changes.edit(path.join(root, QUESTIONS), text => {
    const lines = text.trimEnd().split('\n');
    const header = lines.findIndex(line => /^\|\s*ID\s*\|/.test(line));
    if (header === -1) throw new Refusal(`${QUESTIONS} has no table with an ID column`);
    const eol = lines[header].endsWith('\r') ? '\r' : '';
    const columns = lines[header].split('|').slice(1, -1).map(cell => cell.trim());
    lines.splice(tableEnd(lines, header - 1) + 1, 0, `| ${columns.map(column => (cells[column] ?? '—').replaceAll('|', '/')).join(' | ')} |${eol}`);
    return `${lines.join('\n')}\n`;
  });
  changes.edit(path.join(root, ROADMAP), text => blocked.reduce((next, item) => {
    const row = rows(next).find(entry => entry.id === item);
    const waiting = (row.cells[row.columns.indexOf('Waiting on')] ?? '').split(',').map(part => part.trim()).filter(part => part && !/^[—-]$/.test(part));
    return setCell(next, item, 'Waiting on', [...waiting, id].join(', '));
  }, text));
  return { id, name: QUESTIONS, next: `${QUESTIONS}: name a default the user can accept in a word, and set its Kind: missing, vague, conflict, assumption or feel` };
}

function addFinding(root, { type, title, details = {} }, changes) {
  const { severity = 'Medium', location = 'unknown', expected = 'unknown', description = title, impact = 'unknown' } = details;
  ensureHome(root, ISSUES, changes);
  const id = takeId(root, type, changes);
  const section = type === 'D' ? 'Defects' : 'Gaps';
  const entry = `### ${id} — ${title}\n\n- **Logged:** ${new Date().toISOString().slice(0, 10)}\n- **Severity:** ${severity}\n- **Location:** ${location}\n- **Expected:** ${expected}\n- **Description:** ${description}\n- **Impact:** ${impact}\n`;
  changes.edit(path.join(root, ISSUES), text => {
    const crlf = text.includes('\r\n');
    const [before, rest] = text.replaceAll('\r\n', '\n').split(new RegExp(`(?<=^## ${section}[^\\S\\n]*\\n)`, 'm'));
    const next = rest === undefined ? `${before.trimEnd()}\n\n## ${section}\n\n${entry}` : `${before}${insertBeforeSection(rest, entry)}`;
    return crlf ? next.replaceAll('\n', '\r\n') : next;
  });
  return { id, name: ISSUES, next: `fill in what is known in its entry of ${ISSUES}: severity, where, the rule it breaks, what it costs. Leave the rest unknown; do not investigate or fix it now` };
}

function insertBeforeSection(text, entry) {
  const end = text.search(/^## /m);
  const own = (end === -1 ? text : text.slice(0, end)).trim();
  return `\n${own ? `${own}\n\n` : ''}${entry}${end === -1 ? '' : `\n${text.slice(end)}`}`;
}

function fileItem(root, request, changes) {
  const make = HOMES[request.type] ? addIntent : isFinding(request.type) ? addFinding : { RF: addRefactor, PR: addPrototype, OQ: addQuestion }[request.type];
  return make(root, request, changes);
}

function add({ project: { root }, args, out }) {
  return answer(out, 'Not added', () => {
    const request = parse(args);
    const changes = new Changes();
    try {
      const { id, name, next } = fileItem(root, request, changes);
      out(`${id} ${request.title} — ${name}`);
      const others = changes.files.map(file => path.relative(root, file).split(path.sep).join('/')).filter(file => file !== name);
      if (others.length) out(`also changed: ${others.join(', ')}`);
      out(`Next: ${next}`);
    } catch (error) {
      changes.undo();
      throw error;
    }
  });
}

module.exports = { add, fileItem };
