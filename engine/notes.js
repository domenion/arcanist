'use strict';

const fs = require('fs');
const path = require('path');
const { git, fingerprint, jobFiles } = require('./git');

// What this checkout remembers between commands, kept in the git folder: it is no part of the project and never shows as a change.
// started: when each item was first looked at. reviewed: the files of each plan as its reviewer passed them. unreachable: the services each plan's build already stopped for.
function notesFile(root) {
  const { ok, out } = git(root, 'rev-parse', '--git-dir');
  return ok ? path.join(path.resolve(root, out.trim()), 'arcanist.json') : null;
}

function readNotes(root) {
  const empty = { started: {}, reviewed: {}, unreachable: {} };
  try {
    return { ...empty, ...JSON.parse(fs.readFileSync(notesFile(root), 'utf8')) };
  } catch {
    return empty;
  }
}

function note(root, change) {
  const file = notesFile(root);
  if (!file) return;
  const notes = readNotes(root);
  change(notes);
  fs.writeFileSync(file, JSON.stringify(notes));
}

function noteReview(root, plan) {
  note(root, notes => { notes.reviewed[plan] = Object.fromEntries(jobFiles(root)); });
}

// The files that differ from what the reviewer passed; none when no review of the plan is on record here.
function changedSinceReview(root, plan) {
  const reviewed = readNotes(root).reviewed[plan];
  if (!reviewed) return [];
  const names = new Set([...Object.keys(reviewed), ...jobFiles(root).keys()]);
  return [...names].filter(name => fingerprint(root, name) !== reviewed[name]).sort();
}

module.exports = { readNotes, note, noteReview, changedSinceReview };
