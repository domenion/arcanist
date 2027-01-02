'use strict';

const fs = require('fs');
const path = require('path');
const { GATES, RUNNER } = require('./check');
const { specFiles } = require('./docs');
const { git, changedFiles } = require('./git');
const { fileName } = require('./ids');
const { changesDocs } = require('./intent');
const { issues } = require('./issues');
const { Refusal, typeOf, read } = require('./job');
const { readNotes, note } = require('./notes');
const { plans, readPlan, nextPlanId, planText } = require('./plan');
const { CONFIG } = require('./project');
const { rows, buildRow } = require('./roadmap');
const { sizeOf } = require('./size');

const NOBODY = /^[—-]?$/;
const SAME_SITTING = 12 * 60 * 60 * 1000;

function cell(row, column) {
  return row.cells[row.columns.indexOf(column)] ?? '';
}

function plainText(markdown) {
  return markdown.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replaceAll('`', '');
}

function roadmapRows(root) {
  return rows(read(path.join(root, 'docs', 'dev', 'ROADMAP.md')));
}

// Why the row cannot be built yet, or null.
function blocker(row, all) {
  if (row.status === 'Done' || row.section === 'Done') return 'is already Done';
  if (row.status === 'Draft') return 'is a Draft: finish its design first, then run schedule with its ID';
  if (!NOBODY.test(cell(row, 'Waiting on'))) return `waits on ${cell(row, 'Waiting on')}`;
  const needs = cell(row, 'Depends').split(',').map(id => id.trim());
  const open = all.filter(other => needs.includes(other.id) && other.status !== 'Done').map(other => other.id);
  return open.length ? `depends on ${open.join(', ')}, not Done yet` : null;
}

function readyItems(root) {
  const all = roadmapRows(root);
  return all.filter(row => row.section !== 'Backlog' && !blocker(row, all)).map(row => ({ id: row.id, title: plainText(cell(row, 'Feature')), status: row.status }));
}

// The item, when nothing stands in the way of opening it.
function findItem(root, id) {
  const all = roadmapRows(root);
  const row = all.find(item => item.id === id);
  const finding = issues(read(path.join(root, 'docs', 'dev', 'KNOWN_ISSUES.md'))).find(entry => entry.id === id);
  if (!row && !finding) throw new Refusal(`no roadmap row or finding is called ${id}`);
  const reason = row && blocker(row, all);
  if (reason) throw new Refusal(`${id} ${reason}`);
  const running = [...plans(root)].map(([plan, file]) => ({ id: plan, ...readPlan(file) })).find(plan => plan.items.includes(id));
  if (running) throw new Refusal(`${running.id} is already open for ${id}; go on with it${running.next ? ` — ${running.next}` : ''}`);
  return { id, row, finding, type: typeOf(id), intent: specFiles(root).get(id), title: row ? plainText(cell(row, 'Feature')) : finding.title };
}

// Where to begin reading, as paths in the project.
function documentsOf(root, item) {
  const codeMap = path.join(root, 'docs', 'technical', 'CODE_MAP.md');
  const files = item.intent ? [item.intent, ...changesDocs(item.intent), codeMap] : [codeMap];
  return files.filter(file => fs.existsSync(file)).map(file => path.relative(root, file).split(path.sep).join('/'));
}

function warnings(root) {
  const branch = git(root, 'branch', '--show-current').out.trim();
  // A design waits in the tree for the commit of the first job that builds it.
  const changed = changedFiles(root).filter(name => name !== CONFIG && !name.startsWith('docs/')).length;
  return [
    ...(['main', 'master'].includes(branch) ? [`on ${branch}: make a branch for this job first`] : []),
    ...(changed ? [`${changed} uncommitted file(s) outside docs/: they would count as this job's. Unless this job made them, ask the user what to do with them first`] : []),
  ];
}

// A job's cost includes the reading before its plan, so it counts from the first look. A look on another day was no start.
function startedAt(root, id) {
  const noted = readNotes(root).started[id];
  return noted && Date.now() - Date.parse(noted) < SAME_SITTING ? noted : new Date().toISOString();
}

function noteStart(root, item) {
  const running = item.row?.status === 'In progress' && readNotes(root).started[item.id];
  note(root, notes => { notes.started[item.id] = running || startedAt(root, item.id); });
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

function measure(root, item, files, changesInterface) {
  const { size, risk, modules, light } = sizeOf(root, files.map(file => file.name), changesInterface);
  const spread = [...modules].map(([name, count]) => `${name} ${count}`).join(', ');
  if (size === 'XL') throw new Refusal(`${item.id} is too big for one job: ${files.length} files in ${modules.size} modules (${spread}). Split it into items that each pass on their own, at most 99 files and 9 modules, and start the first`);
  return { size, risk, light, summary:`Size ${size}, risk ${risk}: ${files.length} files, counted in ${spread}` };
}

function setInProgress(root, item, changes) {
  const started = startedAt(root, item.id);
  note(root, notes => { notes.started[item.id] = started; });
  if (item.row) changes.edit(path.join(root, 'docs', 'dev', 'ROADMAP.md'), text => buildRow(text, item.id, 'In progress'));
  return started;
}

function planName(item) {
  return fileName(item.intent ? path.basename(item.intent, '.md').replace(/^[A-Z]+-\d+_/, '') : item.title, item.id);
}

// Writes the next plan of the item, its sections left for the session to fill in.
// Nobody approves a plan, so what only the user may decide is a question: weakening a gate is always one.
// `inSession`: the session that opened the job builds it too, and only its review is handed over.
function writePlan(root, item, { size, risk, files, inSession }, changes) {
  const id = nextPlanId(root);
  const questions = files.filter(file => [GATES, RUNNER].includes(file.name)).map(file => `- May this job change \`${file.name}\`, which decides what every build must pass?`);
  const name = `docs/dev/${id}_${planName(item)}.md`;
  changes.write(path.join(root, name), planText({
    id, size, risk, files, questions, inSession,
    title: item.title,
    type: item.type,
    roadmap: item.row ? item.id : 'none',
    resolves: item.finding ? item.id : 'none',
    started: setInProgress(root, item, changes),
  }));
  return { id, name, questions, inSession };
}

// How a session builds an item itself, up to the checks.
function building(item) {
  return `run rules once in this session, build it with its tests${item.intent ? ', write its rules into the system docs its Changes: line names' : ''}`;
}

// What follows a written plan: its questions wait for the user, and without one the build begins.
function announce(item, { id, questions, inSession }, out) {
  if (questions.length) out(`Questions for the user:\n${questions.join('\n')}`);
  const then = questions.length
    ? 'Ask the user these questions in one message, each with your pick as the default, and write the answers into the plan. Then'
    : 'Tell the user its goal, choices and risks in a few lines, with any clearly better way the code showed you. Ask first only when a wrong choice would be costly; otherwise, without waiting for an answer';
  const next = inSession
    ? `build it yourself: ${building(item)} and run only the tests you wrote or changed. Then run: review ${id}, in the background where you can: it runs every check and has a fresh agent judge the result`
    : `run: build ${id}, in the background where you can, for it often takes longer than ten minutes`;
  out(`Next: fill in its TODOs: the rules, limits and names to reuse that a reader could not guess, never code line by line. ${then} ${next}`);
}

module.exports = { readyItems, findItem, documentsOf, warnings, noteStart, repoFiles, measure, setInProgress, writePlan, building, announce };
