'use strict';

const fs = require('fs');
const path = require('path');
const { Changes } = require('./changes');
const { docs, gates } = require('./check');
const { specFiles } = require('./docs');
const { git, jobFiles } = require('./git');
const { foldedDocs, foldIntent, hasNoCode, unlink } = require('./intent');
const { issues, removeIssues } = require('./issues');
const { Refusal, typeOf, read, clip, answer } = require('./job');
const { addRow, costSince, firstSeen, jobsSinceAudit, today } = require('./metrics');
const { readNotes, note, changedSinceReview } = require('./notes');
const { choosePlan, readPlan } = require('./plan');
const { ID, rows, closeRows } = require('./roadmap');

const USAGE = 'usage: arc done [PL-NNN | <roadmap or finding IDs> | --job "<name>"]';
const FINDING_CHARS = 80;
const AUDIT_EVERY = 5;

function plannedJob(id, file) {
  const plan = readPlan(file);
  if (!plan.rounds.at(-1)?.passed) throw new Refusal(`${id} has no passing last row in its ## Review`);
  return { ...plan, id, name: path.basename(file, '.md'), plan: file };
}

// A small job has no plan: it is named by its items, or by --job when it has none.
function findJob(root, args) {
  if (args.length === 0 || (args.length === 1 && /^PL-/.test(args[0]))) return plannedJob(...choosePlan(root, args[0]));
  const small = { size: 'S', rounds: [], plan: null };
  if (args.length === 2 && args[0] === '--job' && args[1].trim() && !args[1].startsWith('--')) return { ...small, name: args[1].trim(), type: '—', items: [] };
  if (!args.every(arg => ID.test(arg))) throw new Refusal(USAGE);
  return { ...small, name: args.join(', '), type: typeOf(args[0]), items: [...new Set(args)] };
}

// `arc start` writes the time down. In a plan without it, the file's time moves when an editor replaces the file; a session's first mention of it does not.
function startOf(root, job, metricsFile) {
  if (!job.plan) {
    const { started } = readNotes(root);
    const noted = job.items.map(id => started[id]).filter(Boolean).sort()[0];
    return noted ?? (fs.existsSync(metricsFile) ? fs.statSync(metricsFile).mtime.toISOString() : null);
  }
  if (!Number.isNaN(Date.parse(job.started))) return new Date(job.started).toISOString();
  const { birthtimeMs, ctimeMs } = fs.statSync(job.plan);
  const written = new Date(birthtimeMs || ctimeMs).toISOString();
  return [written, firstSeen(root, job.name)].filter(Boolean).sort()[0];
}

function clearFeatureRefs(text, ids) {
  return text.split('\n').map(line => {
    if (!/^\|\s*[A-Z]{2}-\d{2}\s*\|/.test(line)) return line;
    const cells = line.split('|');
    const refs = cells.at(-2).split(',').map(ref => ref.trim());
    if (!refs.some(ref => ids.includes(ref))) return line;
    cells[cells.length - 2] = ` ${refs.filter(ref => !ids.includes(ref)).join(', ') || '—'} `;
    return cells.join('|');
  }).join('\n');
}

function foldsOf(root, items) {
  const specs = specFiles(root);
  return items.filter(id => specs.has(id)).map(id => {
    const intent = specs.get(id);
    const [doc] = foldedDocs(root, intent);
    if (!doc) throw new Refusal(`${id} rules are in no system doc its Changes: line names — write them there first`);
    return { id, intent, doc };
  });
}

function stage(root, files) {
  const tracked = new Set(git(root, 'ls-files', '-z').out.split('\0'));
  const relative = files.map(file => path.relative(root, file).split(path.sep).join('/')).filter(file => tracked.has(file) || fs.existsSync(path.join(root, file)));
  return git(root, 'add', '-A', '--', ...relative).ok;
}

function close(root, job, out) {
  const at = (...parts) => path.join(root, 'docs', ...parts);
  const [roadmap, known, metrics] = ['ROADMAP.md', 'KNOWN_ISSUES.md', 'METRICS.md'].map(name => at('dev', name));
  const openRows = new Set(rows(read(roadmap)).filter(row => row.status !== 'Done').map(row => row.id));
  const findings = issues(read(known)).filter(entry => job.items.includes(entry.id));
  const unknown = job.items.filter(id => !openRows.has(id) && !findings.some(entry => entry.id === id));
  if (unknown.length && !job.plan) throw new Refusal(`${unknown.join(', ')}: no open roadmap row or finding has this ID`);

  const folds = foldsOf(root, job.items);
  if (gates(root, false, out) === 'fail') throw new Refusal('the gates did not pass');

  // Read before the edits below, which are the close's own and not the job's.
  const files = jobFiles(root).size;
  const start = startOf(root, job, metrics);
  const cost = start ? costSince(root, start) : '—';
  const failed = job.rounds.filter(round => !round.passed);
  const unreviewed = job.plan ? changedSinceReview(root, job.id) : [];
  const notes = [
    ...failed.map(round => `${clip(round.findings, FINDING_CHARS)} (r${round.round})`),
    ...(unreviewed.length ? [`${unreviewed.length} file(s) changed after the review`] : []),
  ].join('; ') || '—';
  const closed = [...findings.map(entry => `${entry.id} ${entry.title}`), ...job.items.filter(id => openRows.has(id) && !findings.some(entry => entry.id === id))];

  const changes = new Changes();
  try {
    for (const fold of folds) foldIntent(root, fold, roadmap, changes);
    changes.edit(roadmap, text => closeRows(text, job.items));
    changes.edit(known, text => removeIssues(text, job.items));
    changes.edit(at('technical', 'FEATURES.md'), text => clearFeatureRefs(text, job.items));
    if (job.plan) {
      changes.remove(job.plan);
      unlink(root, path.basename(job.plan), changes);
    }
    changes.write(metrics, addRow(read(metrics), [today(), job.name, job.type, job.size, files, failed.length, cost, notes, closed.join('; ') || '—']));
    if (docs(root, out) === 'fail') throw new Refusal('the docs would not pass after the close');
  } catch (error) {
    changes.undo();
    throw error;
  }

  out(`Done: ${job.name}${closed.length ? ` — closed ${closed.join('; ')}` : ''}`);
  for (const { id, doc } of folds) out(`  ${id} now lives in ${path.relative(root, doc).split(path.sep).join('/')}${hasNoCode(doc) ? ', which still says Code: none' : ''}`);
  if (unknown.length) out(`  not open, left alone: ${unknown.join(', ')}`);
  if (unreviewed.length) out(`  changed after the review, so only the gates cover it; tell the user: ${unreviewed.join(', ')}`);
  note(root, notesHere => {
    delete notesHere.reviewed[job.id];
    delete notesHere.looks[job.id];
    delete notesHere.unreachable[job.id];
    for (const id of job.items) delete notesHere.started[id];
  });
  out(`  cost: ${cost}; failed reviews: ${failed.length}; files changed: ${files}`);
  out(stage(root, changes.files) ? '  the close is staged' : '  the close could not be staged: stage docs/ yourself');
  const since = jobsSinceAudit(read(metrics));
  if (since % AUDIT_EVERY === 0) out(`  ${since} jobs since the last audit; mention to the user that \`arc audit\` shows for free where the code has drifted`);
  out('Next: stage the job\'s own files, with the documents of a design that is not committed yet, and commit them if the user\'s yes to the result covered it. Ask only when it did not, or when something above is new to them. Then advise the user to begin the next item in a new session, such as with /clear: everything it needs is in the project, and this session would pay for its whole history again on every turn.');
}

function done({ project: { root }, args, out }) {
  return answer(out, 'Not done', () => close(root, findJob(root, args), out));
}

module.exports = { done };
