'use strict';

const fs = require('fs');
const path = require('path');
const clients = require('../clients');
const { CONFIG, findProject } = require('./project');
const { locate, run } = require('./process');
const { refreshRunner } = require('./runner');
const { VERSION, SOURCE, store, versionAt, installVersion, place } = require('./store');

const HEADING = '## Arcanist';

function setupCommand(version) {
  return `npx --yes ${SOURCE}#v${version} setup`;
}

function init({ cwd, out }) {
  const existing = findProject(cwd);
  if (existing) {
    out(`${path.join(existing.root, CONFIG)} already asks for Arcanist ${existing.version}; \`arc upgrade\` moves it to a newer one`);
    return 0;
  }
  fs.writeFileSync(path.join(cwd, CONFIG), `${JSON.stringify({ version: VERSION }, null, 2)}\n`);
  out(`created ${CONFIG} (Arcanist ${VERSION})`);

  const doc = path.join(cwd, 'AGENTS.md');
  const text = fs.existsSync(doc) ? fs.readFileSync(doc, 'utf8') : '# Agent Guide\n';
  if (!text.includes(`${HEADING}\n`)) {
    const section = `${HEADING}\n\nThis project uses the Arcanist workflow. Once per machine, run \`${setupCommand(VERSION)}\`.\n`;
    fs.writeFileSync(doc, `${text.trimEnd()}\n\n${section}`);
    out('added the setup command to AGENTS.md');
  }
  return 0;
}

function precedes(a, b) {
  const parts = version => version.split(/[.-]/).map(part => (/^\d+$/.test(part) ? Number(part) : part));
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i] === right[i]) continue;
    if (left[i] === undefined) return i !== 3;
    if (right[i] === undefined) return i === 3;
    if (typeof left[i] !== typeof right[i]) return typeof left[i] === 'number';
    return left[i] < right[i];
  }
  return false;
}

// Clients load one plugin copy for every project, so it only moves forward; it hands each project to its own version.
function refreshPlugin(home, version) {
  const { plugin, engine } = store(home);
  const current = versionAt(plugin);
  if (current && !precedes(current, version)) return current;
  place(engine(version), plugin);
  return version;
}

function setup({ cwd, home, out }) {
  const project = findProject(cwd);
  if (!project) {
    out(`no ${CONFIG} here or above — run \`arc init\` in the project first`);
    return 1;
  }
  out(`engine ${project.version}: ${installVersion(home, project.version)}`);
  out(`plugin: ${refreshPlugin(home, project.version)}`);
  // Not in `upgrade`: the older version still runs that, and hands over to the new one only for this setup.
  refreshRunner(project.root, store(home).engine(project.version), project.version, out);

  let failed = 0;
  for (const [name, client] of Object.entries(clients)) {
    if (!locate(client.command)) {
      out(`${name}: not on this machine`);
      continue;
    }
    const steps = client.install(store(home).plugin).map(args => ({ args, ...run(client.command, args) }));
    const last = steps.at(-1);
    if (last.ok) out(`${name}: plugin installed${client.after ? ` — ${client.after}` : ''}`);
    else {
      failed++;
      out(`${name}: failed at \`${client.command} ${last.args.join(' ')}\`: ${last.output}`);
    }
  }
  return failed ? 1 : 0;
}

function remove({ home, out }) {
  for (const [name, client] of Object.entries(clients)) {
    if (!locate(client.command)) continue;
    const ok = client.remove().map(args => run(client.command, args).ok).every(Boolean);
    out(`${name}: ${ok ? 'plugin removed' : 'plugin was not installed'}`);
  }
  for (const dir of [store(home).plugin, path.dirname(store(home).engine('any'))]) fs.rmSync(dir, { recursive: true, force: true });
  out('engines removed');
  return 0;
}

module.exports = { init, setup, remove, setupCommand, precedes };
