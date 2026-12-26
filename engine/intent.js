'use strict';

const fs = require('fs');
const path = require('path');
const { docFiles, LINK } = require('./docs');
const { git } = require('./git');

const BASES = ['origin/main', 'main', 'origin/master', 'master'];

function targetName(href) {
  return path.basename(decodeURIComponent(href.split('#')[0]));
}

function upLine(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).find(line => /^Up:/.test(line)) ?? '';
}

function editedInJob(root, file) {
  if (git(root, 'status', '--porcelain', '--', file).out.trim()) return true;
  const base = BASES.map(name => git(root, 'merge-base', name, 'HEAD')).find(result => result.ok);
  return Boolean(base) && git(root, 'diff', '--name-only', base.out.trim(), 'HEAD', '--', file).out.trim() !== '';
}

// The system docs an intent's `Changes:` names, whether they exist yet or not.
function changesDocs(intent) {
  const changes = upLine(intent).split(/\s·\s/).find(part => /^Changes:/.test(part.trim())) ?? '';
  return [...changes.matchAll(LINK)].map(match => path.resolve(path.dirname(intent), decodeURIComponent(match[1].split('#')[0])));
}

// The ones this job edited: its rules went into them.
function foldedDocs(root, intent) {
  return changesDocs(intent).filter(doc => fs.existsSync(doc) && editedInJob(root, doc));
}

function hasNoCode(doc) {
  return /(?:^|·\s*)Code:\s*none\b/i.test(upLine(doc));
}

// Every link to a deleted file keeps its text and loses its target; an index holds links only, so its bullet goes.
function unlink(root, name, changes) {
  const points = href => targetName(href) === name;
  for (const file of docFiles(root)) {
    const index = path.basename(file) === 'README.md';
    changes.edit(file, text => text.split('\n')
      .filter(line => !(index && /^\s*[-*]\s/.test(line) && [...line.matchAll(LINK)].some(match => points(match[1]))))
      .join('\n')
      .replace(LINK, (link, href) => (points(href) ? link.slice(1, link.indexOf('](')) : link)));
  }
}

// Points the item's roadmap row at the system doc that now holds its rules, then deletes the intent.
function foldIntent(root, { id, intent, doc }, roadmap, changes) {
  const name = path.basename(intent);
  const target = path.relative(path.dirname(roadmap), doc).split(path.sep).join('/');
  const row = new RegExp(`^\\|\\s*${id}\\s*\\|`);
  changes.edit(roadmap, text => text.split('\n')
    .map(line => (row.test(line) ? line.replace(LINK, (link, href) => (targetName(href) === name ? link.replace(href, () => target) : link)) : line))
    .join('\n'));
  changes.remove(intent);
  unlink(root, name, changes);
}

module.exports = { changesDocs, foldedDocs, foldIntent, hasNoCode, unlink };
