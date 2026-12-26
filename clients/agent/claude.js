'use strict';

const { lastJson } = require('./reply');

// The user's own settings decide which shell commands run: headless, any other is refused. A reviewer only reads.
const LIMITS = {
  builder: ['--permission-mode', 'acceptEdits', '--disallowedTools', 'Agent', 'Bash(git commit:*)', 'Bash(git push:*)'],
  reviewer: ['--tools', 'Read,Glob,Grep'],
};

module.exports = {
  rank: { builder: 2, reviewer: 1 },
  models: { builder: 'sonnet', reviewer: 'sonnet' },
  invoke: ({ role, prompt, model, session }) => ({
    args: ['-p', '--output-format', 'json', '--model', model, ...(session ? ['--resume', session] : []), ...LIMITS[role]],
    input: prompt,
  }),
  parse: stdout => {
    const reply = lastJson(stdout);
    const text = String(reply?.result ?? '');
    return { session: reply?.session_id ?? null, text, error: reply && !reply.is_error ? null : text || 'no JSON reply' };
  },
};
