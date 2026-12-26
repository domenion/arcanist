'use strict';

const path = require('path');
const { roleText } = require('./agents');
const { build } = require('./build');
const { check } = require('./check');
const { done } = require('./done');
const { plan } = require('./draft');
const { copiedWorkflow } = require('./project');
const { start } = require('./start');
const { VERSION, store } = require('./store');

const COMMANDS = {
  status: { flags: [], run: status },
  rules: { flags: [], run: rules },
  // Those without flags take a job, so they read their own arguments.
  start: { run: start, forUser: true },
  plan: { run: plan, forUser: true },
  build: { run: build, forUser: true },
  check: { flags: ['--quick'], run: check },
  done: { run: done, forUser: true },
};

function rules({ out }) {
  out(roleText('rules'));
  return 0;
}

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
    ? `The Arcanist ${copied} workflow in .arcanist/ runs this project (${project.root}): follow it for every job. Arcanist ${VERSION} only adds these commands: ${commands}. \`start\`, \`plan\`, \`build\` and \`done\` run a job in place of that workflow's own steps; use them only when the user asks for them.`
    : `Arcanist ${VERSION} runs this project (${project.root}). Its commands: ${commands}.`;
  return `${who} Run one as: node "${arc}" <command>`;
}

// The launcher of any other version calls this, so the signature is a contract: (command, { project, home, out, args }) → exit code.
function run(command, { args = [], ...context }) {
  // An agent that `build` started does its brief and nothing else, so it hears of no command and may open or close no job.
  const role = process.env.ARCANIST_ROLE;
  if (command === 'session') {
    context.out(role ? '' : sessionText(context));
    return 0;
  }
  if (!Object.hasOwn(COMMANDS, command)) {
    context.out(`arc: unknown command ${command}; this version has ${Object.keys(COMMANDS).join(', ')}`);
    return 1;
  }
  const { flags, run: body, forUser } = COMMANDS[command];
  if (role && forUser) {
    context.out(`arc: a ${role} does not run ${command}`);
    return 1;
  }
  const unknown = flags && args.find(arg => !flags.includes(arg));
  if (unknown !== undefined) {
    context.out(`arc: ${command} does not take ${unknown}${flags.length ? `; it takes ${flags.join(', ')}` : ''}`);
    return 1;
  }
  return body({ ...context, args });
}

module.exports = { run };
