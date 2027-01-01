'use strict';

const fs = require('fs');
const path = require('path');

// Claude Code reads CLAUDE.md, not AGENTS.md, so a project that uses it needs the import.
function docProblems(root) {
  if (!fs.existsSync(path.join(root, 'AGENTS.md')) || !fs.existsSync(path.join(root, '.claude'))) return [];
  const file = path.join(root, 'CLAUDE.md');
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('@AGENTS.md')) return [];
  return [{ file: 'CLAUDE.md', problem: 'CLAUDE.md does not import @AGENTS.md: Claude sessions miss the project facts' }];
}

module.exports = {
  command: 'claude',
  sessionEnv: ['CLAUDECODE'],
  agent: require('./agent/claude'),
  install: pluginDir => [
    ['plugin', 'marketplace', 'add', pluginDir],
    ['plugin', 'marketplace', 'update', 'arcanist'],
    ['plugin', 'install', 'arcanist@arcanist'],
    ['plugin', 'update', 'arcanist@arcanist'],
  ],
  remove: () => [
    ['plugin', 'uninstall', 'arcanist@arcanist'],
    ['plugin', 'marketplace', 'remove', 'arcanist'],
  ],
  context: text => text,
  docProblems,
  ...require('./usage/claude'),
};
