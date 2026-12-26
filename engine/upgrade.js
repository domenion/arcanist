'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { CONFIG, findProject, isVersion } = require('./project');
const { run } = require('./process');
const { setup, setupCommand, precedes } = require('./setup');
const { VERSION, REPOSITORY, SOURCE, store, installVersion } = require('./store');

// A project on a stable version is offered only stable ones.
function newest(current) {
  const result = run('git', ['ls-remote', '--tags', '--refs', `https://github.com/${REPOSITORY}.git`]);
  if (!result.ok) throw new Error(`could not list the released versions: ${result.output}`);
  const released = [...result.output.matchAll(/refs\/tags\/v(\S+)/g)].map(match => match[1]).filter(isVersion);
  return released
    .filter(version => current.includes('-') || !version.includes('-'))
    .reduce((best, version) => (precedes(best, version) ? version : best), current);
}

function pinConfig(root, version) {
  const file = path.join(root, CONFIG);
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, `${JSON.stringify({ ...config, version }, null, 2)}\n`);
}

function pinSetupCommand(root, version) {
  const file = path.join(root, 'AGENTS.md');
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, 'utf8');
  const next = text.replace(new RegExp(`${SOURCE}#v\\S+ setup`, 'g'), `${SOURCE}#v${version} setup`);
  if (next !== text) fs.writeFileSync(file, next);
  return next.includes(setupCommand(version));
}

// A newer version may add its plugin in another way, so it does its own setup.
function setupAs(version, context) {
  if (!precedes(VERSION, version)) return setup(context);
  const launcher = path.join(store(context.home).engine(version), 'cli', 'arc.js');
  const result = spawnSync(process.execPath, [launcher, 'setup'], { cwd: context.cwd, encoding: 'utf8' });
  context.out(`${result.stdout}${result.stderr}`.trim());
  return result.status === 0 ? 0 : 1;
}

function upgrade({ cwd, home, out, args: [wanted] }) {
  const project = findProject(cwd);
  if (!project) {
    out(`no ${CONFIG} here or above — run \`arc init\` in the project first`);
    return 1;
  }
  if (wanted !== undefined && !isVersion(wanted)) {
    out(`arc: ${wanted} is not a version such as 5.0.0`);
    return 1;
  }
  const version = wanted ?? newest(project.version);
  if (version === project.version) {
    out(`already on Arcanist ${version}${wanted ? '' : ', the newest'}`);
    return 0;
  }
  // The engine comes first: when it cannot be had, the project stays as it was.
  installVersion(home, version);
  pinConfig(project.root, version);
  out(`${CONFIG}: ${project.version} → ${version}`);
  out(pinSetupCommand(project.root, version) ? 'AGENTS.md: setup command updated' : `AGENTS.md: no setup command found — add \`${setupCommand(version)}\``);
  return setupAs(version, { cwd: project.root, home, out });
}

module.exports = { upgrade };
