'use strict';

const { lastJson } = require('./reply');

// `--tools` leaves the user's MCP servers in, and without ToolSearch each of their tools arrives with its whole definition, so they are shut out as well.
// Effort is named because the user's own setting is meant for the session.
const LEAN = ['--strict-mcp-config', '--effort', 'medium'];
// The user's own settings decide which shell commands run: headless, any other is refused. Windows may have PowerShell for a shell. Every other role only reads.
const BUILDER = ['--tools', 'Read,Glob,Grep,Edit,Write,Bash,PowerShell', '--permission-mode', 'acceptEdits', '--disallowedTools', 'Bash(git commit:*)', 'Bash(git push:*)', 'PowerShell(git commit:*)', 'PowerShell(git push:*)'];
const READER = ['--tools', 'Read,Glob,Grep'];

module.exports = {
  models: { builder: 'sonnet', reviewer: 'sonnet' },
  invoke: ({ role, prompt, model, session }) => ({
    args: ['-p', '--output-format', 'json', ...LEAN, '--model', model, ...(session ? ['--resume', session] : []), ...(role === 'builder' ? BUILDER : READER)],
    input: prompt,
    // An agent's turns follow each other within minutes, and a cache kept for an hour costs 2 times the input price to write instead of 1.25.
    env: { FORCE_PROMPT_CACHING_5M: '1' },
  }),
  parse: stdout => {
    const reply = lastJson(stdout);
    const text = String(reply?.result ?? '');
    return { session: reply?.session_id ?? null, text, error: reply && !reply.is_error ? null : text || 'no JSON reply' };
  },
};
