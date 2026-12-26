'use strict';

const { jsonLines } = require('./reply');

module.exports = {
  rank: { planner: 2, builder: 1, reviewer: 2 },
  models: { planner: 'gpt-6.2-sol', builder: 'gpt-6.2-sol', reviewer: 'gpt-6.1-terra' },
  // A resumed session drops its sandbox mode, and only `exec` itself takes -s, so it stands before the subcommand.
  invoke: ({ role, prompt, model, session }) => ({
    args: ['exec', '-s', role === 'builder' ? 'workspace-write' : 'read-only',...(session ? ['resume', session] : []), '--model', model, '-c', 'model_reasoning_effort=medium', '--json', '-'],
    input: prompt,
  }),
  parse: stdout => {
    const events = jsonLines(stdout);
    const failure = events.findLast(event => event.type === 'turn.failed' || event.type === 'error');
    const text = events.findLast(event => event.type === 'item.completed' && event.item?.type === 'agent_message')?.item.text ?? '';
    const finished = events.some(event => event.type === 'turn.completed');
    return {
      session: events.find(event => event.type === 'thread.started')?.thread_id ?? null,
      text,
      error: finished && text ? null : failure?.error?.message ?? failure?.message ?? 'no answer',
    };
  },
};
