#!/usr/bin/env node
'use strict';

const fs = require('fs');
const clients = require('../clients');
const { findProject } = require('../engine/project');
const { store, hasVersion } = require('../engine/store');
const { init, setup, remove, setupCommand } = require('../engine/setup');
const { upgrade } = require('../engine/upgrade');

const OWN = { init, setup, remove, upgrade };
const USAGE = 'usage: arc [--client <client>] <init | setup | upgrade [version] | remove | migrate [--apply] | status | rules [topic] | design [request] | add <type> "<title>" | schedule <IDs> | start [ID [files]] | plan <ID> | build [PL-NNN] | review [PL-NNN] | check [--quick] | done [job] | audit [folder | --file <numbers>] | gates [name="command"]>';

function engineFor(project, home) {
  return hasVersion(home, project.version) ? require(store(home).engine(project.version) + '/engine') : null;
}

function missing(project) {
  return `This project needs Arcanist ${project.version}, which is not on this machine. Run: ${setupCommand(project.version)}`;
}

function session(project, home, client) {
  const engine = engineFor(project, home);
  if (!engine) return `${missing(project)} (ask the user first).`;
  const lines = [];
  engine.run('session', { project, home, client, out: line => lines.push(line) });
  return lines.join('\n');
}

// A hook answers in the client's own format and never fails the session: outside an Arcanist project it stays silent.
function hook(name, home, input) {
  const client = clients[name];
  let text = '';
  try {
    // Antigravity runs hooks inside the plugin folder, so only the event knows where the session is.
    const project = findProject(JSON.parse(input).cwd);
    // An agent that a build or plan started has its brief; a word about setup would only distract it.
    if (project && !process.env.ARCANIST_ROLE) text = session(project, home, name);
  } catch (error) {
    text = `Arcanist could not start: ${error.message}`;
  }
  process.stdout.write(client.context(text));
  return 0;
}

function main(argv, home = store().home, out = console.log) {
  let client;
  if (argv[0] === '--client') {
    client = argv[1];
    if (!client || !Object.hasOwn(clients, client)) {
      out(USAGE);
      return 1;
    }
    argv = argv.slice(2);
  }
  const [command, ...rest] = argv;
  if (command === 'hook' && !client && Object.hasOwn(clients, rest[0])) return hook(rest[0], home, fs.readFileSync(0, 'utf8'));
  const own = Object.hasOwn(OWN, command ?? '');
  const understood = rest.length === 0 || (command === 'upgrade' && rest.length === 1 && !rest[0].startsWith('-'));
  if (own && understood) return OWN[command]({ cwd: process.cwd(), home, out, args: rest });
  if (own || !command || command.startsWith('-') || command === 'hook') {
    out(USAGE);
    return command === '--help' ? 0 : 1;
  }
  const project = findProject(process.cwd());
  if (!project) {
    out('no arcanist.json here or above — run `arc init` in the project first');
    return 1;
  }
  const engine = engineFor(project, home);
  if (!engine) {
    out(missing(project));
    return 1;
  }
  return engine.run(command, { project, home, out, args: rest, client });
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`arc: ${error.message}`);
  process.exitCode = 1;
}
