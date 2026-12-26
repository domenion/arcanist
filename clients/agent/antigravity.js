'use strict';

const { lastJson } = require('./reply');

// No rank: headless, it refuses every shell command its own settings do not allow, so it works only where a project names it.
module.exports = {
  models: { planner: 'gemini-4-hydrogen-high', builder: 'gemini-4-hydrogen-medium', reviewer: 'gemini-4-hydrogen-high' },
  invoke: ({ promptFile, model, session }) => ({
    args: ['-p', `Read ${promptFile} and carry it out. Run every shell command from the project folder.`, '--model', model, '--output-format', 'json', ...(session ? ['--conversation', session] : [])],
    input: '',
  }),
  parse: stdout => {
    const reply = lastJson(stdout);
    const text = String(reply?.response ?? '').trim();
    const denied = (reply?.denied_actions ?? []).map(item => item.action).join(', ');
    const error = denied ? `it may not run: ${denied} — allow that in its settings` : reply?.status === 'SUCCESS' && text ? null : reply?.status ?? 'no JSON reply';
    return { session: reply?.conversation_id ?? null, text, error };
  },
};
