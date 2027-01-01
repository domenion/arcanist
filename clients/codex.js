'use strict';

module.exports = {
  command: 'codex',
  sessionEnv: ['CODEX_THREAD_ID'],
  agent: require('./agent/codex'),
  install: pluginDir => [
    ['plugin', 'marketplace', 'add', pluginDir],
    ['plugin', 'add', 'arcanist@arcanist'],
  ],
  remove: () => [
    ['plugin', 'remove', 'arcanist@arcanist'],
    ['plugin', 'marketplace', 'remove', 'arcanist'],
  ],
  after: 'open /hooks once and trust the Arcanist hook',
  context: text => text,
  ...require('./usage/codex'),
};
