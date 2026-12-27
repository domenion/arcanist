'use strict';

module.exports = {
  command: 'agy',
  agent: require('./agent/antigravity'),
  install: pluginDir => [['plugin', 'install', pluginDir]],
  remove: () => [['plugin', 'uninstall', 'arcanist']],
  context: text => JSON.stringify(text ? { injectSteps: [{ userMessage: text }] } : {}),
  ...require('./usage/antigravity'),
};
