'use strict';

const fs = require('fs');
const path = require('path');
const { Changes } = require('./changes');
const { specFiles } = require('./docs');
const { guide } = require('./guides');
const { ROADMAP, QUESTIONS } = require('./ids');
const { changesDocs } = require('./intent');
const { Refusal, answer, read } = require('./job');
const { isUnfinished } = require('./plan');
const { ID, rows, buildRow } = require('./roadmap');

const BUILDING = ['Scheduled', 'In progress'];

function waitingOn(row) {
  const cell = row.cells[row.columns.indexOf('Waiting on')] ?? '';
  return /^[—-]?$/.test(cell) ? '' : cell;
}

function design({ project: { root }, args, out }) {
  return answer(out, 'Not started', () => {
    if (args.some(arg => arg.startsWith('-'))) throw new Refusal('usage: arc design [what the user wants, or OQ-N]');
    out(guide('design'));
    const table = read(path.join(root, QUESTIONS)).split(/\r?\n/).filter(line => /^\|\s*OQ-\d+\s*\|/.test(line));
    out(`\n---\n\n${table.length ? `Open questions:\n${table.join('\n')}` : 'No question is open.'}`);
    const drafts = rows(read(path.join(root, ROADMAP))).filter(row => ['Draft', 'Ready'].includes(row.status));
    if (drafts.length) out(`Not scheduled yet:\n${drafts.map(row => `${row.id} ${row.cells[row.columns.indexOf('Feature')]} — ${row.status}${waitingOn(row) ? `, waits on ${waitingOn(row)}` : ''}`).join('\n')}`);
    if (args.length) out(`Asked for: ${args.join(' ')}`);
  });
}

// What keeps an item from being built, all at once so one round of work settles it.
function gaps(root, row, all, scheduling) {
  const found = [];
  if (row.section === 'Done' || row.status === 'Done') return ['is already Done'];
  if (waitingOn(row)) found.push(`waits on ${waitingOn(row)}`);
  const depends = (row.cells[row.columns.indexOf('Depends')] ?? '').match(/\b(?:(?:DS|TC|FT|PR|RF)-\d+|[DG]\d+)\b/g) ?? [];
  const early = depends.filter(id => !scheduling.includes(id) && !all.some(other => other.id === id && ['Done', ...BUILDING].includes(other.status)));
  if (early.length) found.push(`depends on ${early.join(', ')}, which is not scheduled: schedule it first or with it`);
  const brief = row.id.startsWith('PR-') && fs.existsSync(path.join(root, 'docs', 'dev')) && fs.readdirSync(path.join(root, 'docs', 'dev')).find(name => name.startsWith(`${row.id}_`));
  const file = specFiles(root).get(row.id) ?? (brief ? path.join(root, 'docs', 'dev', brief) : null);
  if (!file) return /^(DS|TC|PR)-/.test(row.id) ? [...found, 'has no file'] : found;
  const text = read(file);
  if (isUnfinished(text)) found.push('still has a TODO');
  if (/\[Proposed\]/.test(text)) found.push('holds a rule marked [Proposed]: settle it with the user');
  if (brief) return found;
  if (changesDocs(file).length === 0) found.push('names no system doc after Changes:');
  if (!/^\s*[-*]\s+\**AC\d+/m.test(text)) found.push('has no acceptance item: - AC1 — …');
  return found;
}

// The user's request is the yes to these, so nothing waits here: what they must decide was asked before.
function schedule({ project: { root }, args, out }) {
  return answer(out, 'Not scheduled', () => {
    if (args.length === 0 || args.some(arg => !ID.test(arg))) throw new Refusal('usage: arc schedule <IDs, in the order to build them>');
    const file = path.join(root, ROADMAP);
    const all = rows(read(file));
    const problems = args.flatMap(id => {
      const row = all.find(item => item.id === id);
      if (!row) return [/^[DG]\d/.test(id) ? `${id} needs no scheduling: run start ${id}` : `no roadmap row is called ${id}`];
      return gaps(root, row, all, args).map(gap => `${id} ${gap}`);
    });
    if (problems.length) throw new Refusal(problems.join('; '));
    const started = all.filter(row => row.status === 'In progress').map(row => row.id);
    const changes = new Changes();
    changes.edit(file, text => args.filter(id => !started.includes(id)).reduce((next, id) => buildRow(next, id, 'Scheduled'), text));
    out(`Scheduled: ${args.join(', ')}`);
    out(`Next: run check and tell the user what is queued. Leave the documents uncommitted: the first job commits them. When the user asked for it to be built, go on with: start ${args[0]}. Otherwise name \`arc ${args[0]}\` as the next step, best in a new session`);
  });
}

module.exports = { design, schedule };
