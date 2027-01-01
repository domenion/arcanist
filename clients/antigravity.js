'use strict';

module.exports = {
  command: 'agy',
  sessionEnv: ['ANTIGRAVITY_AGENT', 'ANTIGRAVITY_CONVERSATION_ID'],
  agent: require('./agent/antigravity'),
  install: pluginDir => [['plugin', 'install', pluginDir]],
  remove: () => [['plugin', 'uninstall', 'arcanist']],
  context: text => JSON.stringify(text ? { injectSteps: [{ userMessage: text }] } : {}),
  ...require('./usage/antigravity'),
};
