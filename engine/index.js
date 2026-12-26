'use strict';

const path = require('path');
const { VERSION, store } = require('./store');

const COMMANDS = {
  status({ project, out }) {
    out(`Arcanist ${VERSION}`);
    out(`project: ${project.root}`);
    return 0;
  },
};

function sessionText({ project, home }) {
  const arc = path.join(store(home).plugin, 'cli', 'arc.js');
  return `Arcanist ${VERSION} runs this project (${project.root}). Run its commands as: node "${arc}" <command>`;
}

// The launcher of any other version calls this, so the signature is a contract: (command, { project, home, out }) → exit code.
function run(command, context) {
  if (command === 'session') {
    context.out(sessionText(context));
    return 0;
  }
  if (!COMMANDS[command]) {
    context.out(`arc: unknown command ${command}; this version has ${Object.keys(COMMANDS).join(', ')}`);
    return 1;
  }
  return COMMANDS[command](context);
}

module.exports = { run };
