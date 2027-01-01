'use strict';

const { lastJson } = require('./reply');

// No flag holds it to reading (its plan mode answers nothing once it wants a shell command), so the engine stops if a read-only role writes a file.
module.exports = {
  models: { planner: 'gemini-4-hydrogen-high', builder: 'gemini-4-hydrogen-medium', reviewer: 'gemini-4-hydrogen-high' },
  // The words "this project (<folder>)" are how usage/antigravity.js knows whose transcript it is.
  invoke: ({ root, promptFile, model, session }) => ({
    args: ['-p', `Read ${promptFile} and carry it out. Run every shell command from the folder of this project (${root}).`,'--model', model, '--output-format', 'json', ...(session ? ['--conversation', session] : [])],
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
