'use strict';

const { lastJson } = require('./reply');

// The user's own settings decide which shell commands run: headless, any other is refused. Every other role only reads.
const BUILDER = ['--permission-mode', 'acceptEdits', '--disallowedTools', 'Agent', 'Bash(git commit:*)', 'Bash(git push:*)'];
const READER = ['--tools', 'Read,Glob,Grep'];

module.exports = {
  rank: { planner: 1, builder: 2, reviewer: 1 },
  models: { planner: 'sonnet', builder: 'sonnet', reviewer: 'sonnet' },
  invoke: ({ role, prompt, model, session }) => ({
    args: ['-p', '--output-format', 'json', '--model', model, ...(session ? ['--resume', session] : []), ...(role === 'builder' ? BUILDER : READER)],
    input: prompt,
  }),
  parse: stdout => {
    const reply = lastJson(stdout);
    const text = String(reply?.result ?? '');
    return { session: reply?.session_id ?? null, text, error: reply && !reply.is_error ? null : text || 'no JSON reply' };
  },
};
