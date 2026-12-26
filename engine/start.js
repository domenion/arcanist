'use strict';

const fs = require('fs');
const path = require('path');
const { Changes } = require('./changes');
const { specFiles } = require('./docs');
const { git, changedFiles } = require('./git');
const { changesDocs } = require('./intent');
const { issues } = require('./issues');
const { Refusal, typeOf, read, answer } = require('./job');
const { readNotes, note } = require('./notes');
const { plans, readPlan, nextPlanId, planText } = require('./plan');
const { ID, rows, startRow } = require('./roadmap');
const { sizeOf } = require('./size');

const USAGE = 'usage: arc start [<ID> [<every file the job will touch> [--interface]]]';
const NOBODY = /^[—-]?$/;
const SAME_SITTING = 12 * 60 * 60 * 1000;

function cell(row, column) {
  return row.cells[row.columns.indexOf(column)] ?? '';
}

function plainText(markdown) {
  return markdown.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replaceAll('`', '');
}

// Why the row cannot be built yet, or null.
function blocker(row, all) {
  if (row.status === 'Done' || row.section === 'Done') return 'is already Done';
  if (row.status === 'Draft') return 'is a Draft: finish its design first';
  if (!NOBODY.test(cell(row, 'Waiting on'))) return `waits on ${cell(row, 'Waiting on')}`;
  const needs = cell(row, 'Depends').split(',').map(id => id.trim());
  const open = all.filter(other => needs.includes(other.id) && other.status !== 'Done').map(other => other.id);
  return open.length ? `depends on ${open.join(', ')}, not Done yet` : null;
}

function findItem(root, id) {
  const all = rows(read(path.join(root, 'docs', 'dev', 'ROADMAP.md')));
  const row = all.find(item => item.id === id);
  const finding = issues(read(path.join(root, 'docs', 'dev', 'KNOWN_ISSUES.md'))).find(entry => entry.id === id);
  if (!row && !finding) throw new Refusal(`no roadmap row or finding is called ${id}`);
  const reason = row && blocker(row, all);
  if (reason) throw new Refusal(`${id} ${reason}`);
  return { id, row, finding, type: typeOf(id), intent: specFiles(root).get(id), title: row ? plainText(cell(row, 'Feature')) : finding.title };
}

function listReady(root, out) {
  const all = rows(read(path.join(root, 'docs', 'dev', 'ROADMAP.md')));
  const ready = all.filter(row => row.section !== 'Backlog' && !blocker(row, all));
  if (ready.length === 0) throw new Refusal(`no roadmap row is ready to build\n${USAGE}`);
  out('Ready to build, in roadmap order:');
  for (const row of ready) out(`  ${row.id} ${plainText(cell(row, 'Feature'))} — ${row.status}`);
  out('Next: ask the user which one, then run start with its ID.');
}

function warnings(root) {
  const branch = git(root, 'branch', '--show-current').out.trim();
  const changed = changedFiles(root).length;
  return [
    ...(['main', 'master'].includes(branch) ? [`on ${branch}: make a branch for this job first`] : []),
    ...(changed ? [`${changed} uncommitted file(s) in the tree: they would count as this job's`] : []),
  ];
}

// A job's cost includes the reading before its plan, so it counts from the first look. A look on another day was no start.
function startedAt(root, id) {
  const noted = readNotes(root).started[id];
  return noted && Date.now() - Date.parse(noted) < SAME_SITTING ? noted : new Date().toISOString();
}

// The first step changes nothing: which files a job touches is known only after its documents and code are read.
function introduce(root, item, out) {
  const running = item.row?.status === 'In progress' && readNotes(root).started[item.id];
  note(root, notes => { notes.started[item.id] = running || startedAt(root, item.id); });
  const rel = file => path.relative(root, file).split(path.sep).join('/');
  out(`${item.id} ${item.title} (${item.type})`);
  const documents = item.intent ? [item.intent, ...changesDocs(item.intent).filter(doc => fs.existsSync(doc))] : [];
  if (fs.existsSync(path.join(root, 'docs', 'technical', 'CODE_MAP.md'))) documents.push(path.join(root, 'docs', 'technical', 'CODE_MAP.md'));
  if (item.finding) out(item.finding.body.replace(/^/gm, '  '));
  if (documents.length) out(`Read: ${documents.map(rel).join(', ')}`);
  for (const warning of warnings(root)) out(`Note: ${warning}`);
  if (item.type === 'prototype') out('Next: a prototype has no plan and no close. Build it on a branch of its own, to its brief in docs/dev/, and let the user try it.');
  else out(`Next: read those and the code they lead to, list every file the job will change or add, tests and documents too, then run: start ${item.id} <files>, with --interface when a public signature, message or schema changes. Nothing is changed yet.`);
}

function repoFiles(root, args) {
  const files = args.map(arg => {
    const full = path.resolve(root, arg);
    const name = path.relative(root, full).split(path.sep).join('/');
    if (!name || name === '..' || name.startsWith('../') || path.isAbsolute(name)) throw new Refusal(`${arg} is not a file in this project`);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) throw new Refusal(`${arg} is a folder: name the files`);
    return { name, isNew: !fs.existsSync(full) };
  });
  return [...new Map(files.map(file => [file.name, file])).values()];
}

// The documents layout takes only plain letters, so a title in another script falls back to the ID.
function planName(item) {
  const source = item.intent ? path.basename(item.intent, '.md').replace(/^[A-Z]+-\d+_/, '') : item.title;
  const words = source.normalize('NFKD').toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  return words.slice(0, 5).join('_') || item.id.replace('-', '_');
}

function open(root, item, files, changesInterface, out) {
  const { size, risk, modules } = sizeOf(root, files.map(file => file.name), changesInterface);
  const spread = [...modules].map(([name, count]) => `${name} ${count}`).join(', ');
  if (size === 'XL') throw new Refusal(`${item.id} is too big for one job: ${files.length} files in ${modules.size} modules (${spread}). Split it into items that each pass on their own, at most 99 files and 9 modules, and start the first`);
  out(`Size ${size}, risk ${risk}: ${files.length} files, counted in ${spread}`);

  const roadmap = path.join(root, 'docs', 'dev', 'ROADMAP.md');
  const started = startedAt(root, item.id);
  const changes = new Changes();
  try {
    note(root, notes => { notes.started[item.id] = started; });
    if (item.row) changes.edit(roadmap, text => startRow(text, item.id));
    if (size === 'S') {
      out(`${item.id} is In progress. It needs no plan.`);
      out(`Next: run rules once in this session, build it with its tests${item.intent ? ', write its rules into the system docs its Changes: line names' : ''}, review your own diff once, then run: done ${item.id}`);
      return;
    }
    const id = nextPlanId(root);
    const plan = path.join(root, 'docs', 'dev', `${id}_${planName(item)}.md`);
    changes.write(plan, planText({
      id, size, risk, files, started,
      title: item.title,
      type: item.type,
      roadmap: item.row ? item.id : 'none',
      resolves: item.finding ? item.id : 'none',
    }));
    out(`Plan: docs/dev/${path.basename(plan)}`);
    out(`Next: fill in its TODOs, show the user the plan and wait for their yes. Then run: build ${id}, in the background where you can, for it often takes longer than ten minutes`);
  } catch (error) {
    changes.undo();
    throw error;
  }
}

function begin(root, args, out) {
  const files = args.slice(1).filter(arg => arg !== '--interface');
  const changesInterface = args.includes('--interface');
  if (args.length === 0) return listReady(root, out);
  if (!ID.test(args[0]) || files.some(arg => arg.startsWith('-')) || (changesInterface && files.length === 0)) throw new Refusal(USAGE);

  const item = findItem(root, args[0]);
  const running = [...plans(root)].map(([id, file]) => ({ id, ...readPlan(file) })).find(plan => plan.items.includes(item.id));
  if (running) throw new Refusal(`${running.id} is already open for ${item.id}; go on with it${running.next ? ` — ${running.next}` : ''}`);
  if (files.length === 0) return introduce(root, item, out);
  if (item.type === 'prototype') throw new Refusal(`${item.id} is a prototype, which has no plan`);
  return open(root, item, repoFiles(root, files), changesInterface, out);
}

function start({ project: { root }, args, out }) {
  return answer(out, 'Not started', () => begin(root, args, out));
}

module.exports = { start };
