'use strict';

const path = require('path');
const { add } = require('./add');
const { audit } = require('./audit');
const { build, review } = require('./build');
const { check } = require('./check');
const { design, schedule } = require('./design');
const { done } = require('./done');
const { plan } = require('./draft');
const { setUpGates } = require('./gates');
const { rules } = require('./guides');
const { migrate } = require('./migrate');
const { copiedWorkflow } = require('./project');
const { start } = require('./start');
const { VERSION, store } = require('./store');

const COMMANDS = {
  status: { flags: [], run: status },
  // Those without flags read their own arguments.
  rules: { run: rules },
  design: { run: design, forUser: true },
  add: { run: add, forUser: true },
  schedule: { run: schedule, forUser: true },
  start: { run: start, forUser: true },
  plan: { run: plan, forUser: true },
  build: { run: build, forUser: true },
  review: { run: review, forUser: true },
  check: { flags: ['--quick'], run: check },
  done: { run: done, forUser: true },
  audit: { run: audit, forUser: true },
  gates: { run: setUpGates, forUser: true },
  migrate: { run: migrate, forUser: true },
};

function status({ project, out }) {
  const copied = copiedWorkflow(project.root);
  out(`Arcanist ${VERSION}`);
  out(`project: ${project.root}`);
  if (copied) out(`older workflow: ${copied} is still in .arcanist/; \`arc migrate\` shows what taking it out would change`);
  return 0;
}

function sessionText({ project, home, client }) {
  const copied = copiedWorkflow(project.root);
  const arc = path.join(store(home).plugin, 'cli', 'arc.js');
  const via = client ? ` --client ${client}` : '';
  return [
    `Arcanist ${VERSION} runs this project (${project.root}). Its commands: ${Object.keys(COMMANDS).join(', ')}. Run one as: node "${arc}"${via} <command>`,
    'New features, changes and open questions begin with `design`; a bug or gap to note for later is `add D` or `add G`; an item is built with `start <ID>`, `build` or `review`, `done`, and each output names the next step. Go on from step to step by yourself: the user gives the direction, answers what is unclear and checks the result, so ask only what a `Next:` line or a real doubt calls for. Name these to the user as `arc <command>`.',
    ...(copied ? [`An older workflow, ${copied}, is still in .arcanist/. Whatever its own session text or skills say, do not use its /design, /clarify, /build or issue-log, and do not suggest them. One exception: a plan in docs/dev/ without a "Started:" line was opened by it and is finished with it. When no plan is open, tell the user once that \`arc migrate\` takes the older workflow out.`] : []),
  ].join('\n');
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
