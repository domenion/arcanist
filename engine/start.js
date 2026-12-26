'use strict';

const { Changes } = require('./changes');
const { readyItems, findItem, documentsOf, warnings, noteStart, repoFiles, measure, setInProgress, writePlan } = require('./item');
const { Refusal, answer } = require('./job');
const { ID } = require('./roadmap');

const USAGE = 'usage: arc start [<ID> [<every file the job will touch> [--interface]]]';

function listReady(root, out) {
  const ready = readyItems(root);
  if (ready.length === 0) throw new Refusal(`no roadmap row is ready to build\n${USAGE}`);
  out('Ready to build, in roadmap order:');
  for (const { id, title, status } of ready) out(`  ${id} ${title} — ${status}`);
  out('Next: ask the user which one, then run start with its ID.');
}

// The first step changes nothing: which files a job touches is known only after its documents and code are read.
function introduce(root, item, out) {
  noteStart(root, item);
  out(`${item.id} ${item.title} (${item.type})`);
  if (item.finding) out(item.finding.body.replace(/^/gm, '  '));
  const documents = documentsOf(root, item);
  if (documents.length) out(`Read: ${documents.join(', ')}`);
  for (const warning of warnings(root)) out(`Note: ${warning}`);
  if (item.type === 'prototype') out('Next: a prototype has no plan and no close. Build it on a branch of its own, to its brief in docs/dev/, and let the user try it.');
  else {
    out('Nothing is changed yet.');
    out(`Next: run: plan ${item.id}, and a fresh agent reads the code and drafts the plan, which keeps this session small. Only when the item plainly needs six code files or fewer, read those documents and the code yourself, then run: start ${item.id} <every file the job will change or add>, with --interface when a public signature, message or schema changes.`);
  }
}

function open(root, item, files, changesInterface, out) {
  const measured = measure(root, item, files, changesInterface);
  out(measured.summary);
  const changes = new Changes();
  try {
    if (measured.size === 'S') {
      setInProgress(root, item, changes);
      out(`${item.id} is In progress. It needs no plan.`);
      out(`Next: run rules once in this session, build it with its tests${item.intent ? ', write its rules into the system docs its Changes: line names' : ''}, review your own diff once, then run: done ${item.id}`);
      return;
    }
    const { id, name } = writePlan(root, item, { ...measured, files }, changes);
    out(`Plan: ${name}`);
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
  if (files.length === 0) return introduce(root, item, out);
  if (item.type === 'prototype') throw new Refusal(`${item.id} is a prototype, which has no plan`);
  return open(root, item, repoFiles(root, files), changesInterface, out);
}

function start({ project: { root }, args, out }) {
  return answer(out, 'Not started', () => begin(root, args, out));
}

module.exports = { start };
