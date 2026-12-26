'use strict';

module.exports = {
  command: 'agy',
  install: pluginDir => [['plugin', 'install', pluginDir]],
  remove: () => [['plugin', 'uninstall', 'arcanist']],
  context: text => JSON.stringify(text ? { injectSteps: [{ userMessage: text }] } : {}),
};
