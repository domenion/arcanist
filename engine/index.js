'use strict';

const path = require('path');
const { check } = require('./check');
const { done } = require('./done');
const { copiedWorkflow } = require('./project');
const { VERSION, store } = require('./store');

const COMMANDS = {
  status: { flags: [], run: status },
  check: { flags: ['--quick'], run: check },
  // Takes a job, not flags, so it reads its own arguments.
  done: { run: done },
};

function status({ project, out }) {
  const copied = copiedWorkflow(project.root);
  out(`Arcanist ${VERSION}`);
  out(`project: ${project.root}`);
  out(`workflow: ${copied ? `${copied}, copied into .arcanist/` : VERSION}`);
  return 0;
}

function sessionText({ project, home }) {
  const copied = copiedWorkflow(project.root);
  const commands = Object.keys(COMMANDS).join(', ');
  const arc = path.join(store(home).plugin, 'cli', 'arc.js');
  const who = copied
    ? `The Arcanist ${copied} workflow in .arcanist/ runs this project (${project.root}): follow it for every job. Arcanist ${VERSION} only adds these commands: ${commands}. \`done\` closes a job in place of close-cycle.js; use it only when the user asks for it.`
    : `Arcanist ${VERSION} runs this project (${project.root}). Its commands: ${commands}.`;
  return `${who} Run one as: node "${arc}" <command>`;
}

// The launcher of any other version calls this, so the signature is a contract: (command, { project, home, out, args }) → exit code.
function run(command, { args = [], ...context }) {
  if (command === 'session') {
    context.out(sessionText(context));
    return 0;
  }
  if (!Object.hasOwn(COMMANDS, command)) {
    context.out(`arc: unknown command ${command}; this version has ${Object.keys(COMMANDS).join(', ')}`);
    return 1;
  }
  const { flags, run: start } = COMMANDS[command];
  const unknown = flags && args.find(arg => !flags.includes(arg));
  if (unknown !== undefined) {
    context.out(`arc: ${command} does not take ${unknown}${flags.length ? `; it takes ${flags.join(', ')}` : ''}`);
    return 1;
  }
  return start({ ...context, args });
}

module.exports = { run };
