'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { list, parse, linesWith, touchedSince, timeOf, earliest } = require('./transcripts');

// The command line and the apps each keep their own conversations.
const APPS = ['antigravity-cli', 'antigravity', 'antigravity-ide'];

function transcripts() {
  return APPS.flatMap(app => {
    const brain = path.join(os.homedir(), '.gemini', app, 'brain');
    return list(brain).map(({ name }) => path.join(brain, name, '.system_generated', 'logs', 'transcript_full.jsonl')).filter(file => fs.existsSync(file));
  });
}

// No transcript says which folder it worked in, but Arcanist's own words do: the session hook's in a main session, the prompt's in an agent's.
function isAbout(file, root) {
  const words = `this project (${path.resolve(root)})`.toLowerCase();
  return linesWith(file, 'USER_INPUT').map(parse).some(entry => entry?.type === 'USER_INPUT' && String(entry.content).toLowerCase().includes(words));
}

// Each response names its own tokens; the cached ones are not part of its input.
function usage(root, since) {
  const total = { turns: 0, tokens: 0, usd: 0, unpriced: 0 };
  for (const file of transcripts().filter(name => touchedSince(name, since) && isAbout(name, root))) {
    for (const entry of linesWith(file, '"input_tokens"').map(parse)) {
      if (!Number.isFinite(entry?.input_tokens) || timeOf(entry) < since) continue;
      total.turns++;
      total.unpriced++;
      total.tokens += entry.input_tokens + (entry.cache_read_tokens || 0) * 0.1 + (entry.output_tokens || 0) * 5;
    }
  }
  return total;
}

module.exports = { usage, firstSeen: (root, name) => earliest(transcripts().filter(file => isAbout(file, root)), name) };
