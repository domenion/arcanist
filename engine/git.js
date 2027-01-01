'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { locate } = require('./process');
const { CONFIG } = require('./project');

// The plans and roadmap are the job's bookkeeping, and arcanist.json is the user's choice of how jobs run: neither is work to review.
const NOT_WORK = ['docs/dev', CONFIG];

// `locate` searches only PATH, so a git planted in the working tree never runs on Windows.
function git(root, ...args) {
  const file = locate('git');
  if (!file) return { ok: false, out: '' };
  const result = spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, out: result.stdout ?? '' };
}

// The main branch as last fetched, or null in a project without a remote.
function mainRef(root) {
  return ['origin/main', 'origin/master'].find(ref => git(root, 'rev-parse', '--verify', '-q', ref).ok) ?? null;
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

function isWork(name) {
  return !NOT_WORK.some(entry => name === entry || name.startsWith(`${entry}/`));
}

// The files the job changed, each with its fingerprint.
function jobFiles(root) {
  return new Map(changedFiles(root).filter(isWork).map(name => [name, fingerprint(root, name)]));
}

// Every changed or untracked file in the working tree, with its fingerprint.
function treeState(root) {
  return new Map(changedFiles(root).map(name => [name, fingerprint(root, name)]));
}

function diffState(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].filter(name => before.get(name) !== after.get(name));
}

module.exports = { NOT_WORK, git, mainRef, changedFiles, fingerprint, isWork, jobFiles, treeState, diffState };
