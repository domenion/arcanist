'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { locate } = require('./process');

// `locate` searches only PATH, so a git planted in the working tree never runs on Windows.
function git(root, ...args) {
  const file = locate('git');
  if (!file) return { ok: false, out: '' };
  const result = spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, out: result.stdout ?? '' };
}

function listed(result) {
  return result.out.split('\0').filter(Boolean);
}

function changedFiles(root) {
  return [...new Set([
    ...listed(git(root, 'diff', '--name-only', '--relative', '-z', 'HEAD')),
    ...listed(git(root, 'ls-files', '-z', '--others', '--exclude-standard')),
  ])];
}

function fingerprint(root, name) {
  const file = path.join(root, name);
  return fs.existsSync(file) && fs.statSync(file).isFile() ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'gone';
}

// The job's changes without its own bookkeeping, each file with its fingerprint.
function jobFiles(root) {
  return new Map(changedFiles(root).filter(name => !name.startsWith('docs/dev/')).map(name => [name, fingerprint(root, name)]));
}

module.exports = { git, changedFiles, fingerprint, jobFiles };
