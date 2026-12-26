'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { run } = require('./process');

const PACKAGE_ROOT = path.join(__dirname, '..');
const { name: NAME, version: VERSION, files: FILES } = require('../package.json');
const REPOSITORY = 'domenion/arcanist';
const SOURCE = `github:${REPOSITORY}`;

// The machine-wide store: every engine version side by side, and the one plugin copy the clients load.
function store(home = process.env.ARCANIST_HOME || path.join(os.homedir(), '.arcanist')) {
  return {
    home,
    engine: version => path.join(home, 'versions', version),
    plugin: path.join(home, 'plugin'),
  };
}

function versionAt(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

function hasVersion(home, version) {
  return versionAt(store(home).engine(version)) === version;
}

// Copied beside the target and renamed, so a hook that fires meanwhile never loads half an engine.
function place(from, to) {
  const next = `${to}.next`;
  fs.rmSync(next, { recursive: true, force: true });
  for (const entry of ['package.json', ...FILES]) fs.cpSync(path.join(from, entry), path.join(next, entry), { recursive: true });
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(next, to);
}

function download(home, version, source) {
  const work = path.join(store(home).home, `download-${process.pid}`);
  fs.mkdirSync(work, { recursive: true });
  try {
    const result = run('npm', ['install', '--prefix', work, '--ignore-scripts', '--no-audit', '--no-fund', `${source}#v${version}`]);
    if (!result.ok) throw new Error(`could not download Arcanist ${version}: ${result.output.split('\n').slice(-3).join(' ')}`);
    const fetched = path.join(work, 'node_modules', ...NAME.split('/'));
    if (versionAt(fetched) !== version) throw new Error(`the download for ${version} holds ${versionAt(fetched) || 'no package'}`);
    place(fetched, store(home).engine(version));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function installVersion(home, version, source = process.env.ARCANIST_SOURCE || SOURCE) {
  if (hasVersion(home, version)) return 'present';
  if (version === VERSION) {
    place(PACKAGE_ROOT, store(home).engine(version));
    return 'installed';
  }
  download(home, version, source);
  return 'downloaded';
}

module.exports = { VERSION, REPOSITORY, SOURCE, store, versionAt, hasVersion, installVersion, place };
