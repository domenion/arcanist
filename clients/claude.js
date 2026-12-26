'use strict';

module.exports = {
  command: 'claude',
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
};
