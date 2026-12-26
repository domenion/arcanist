'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parse, linesWith, touchedSince, earliest } = require('./transcripts');

const KEYS = ['input_tokens', 'cached_input_tokens', 'output_tokens'];

function rollouts(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return rollouts(full);
    return /^rollout-.+\.jsonl$/.test(entry.name) ? [full] : [];
  });
}

function sessions() {
  return rollouts(path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions'));
}

function sameFolder(a, b) {
  return path.resolve(a || '').toLowerCase() === path.resolve(b).toLowerCase();
}

// Codex keeps every project's sessions together and repeats its running total, so only that total's growth inside this project counts.
function usage(root, since) {
  const total = { turns: 0, tokens: 0, usd: 0, unpriced: 0 };
  for (const file of sessions().filter(name => touchedSince(name, since))) {
    let previous = {};
    let inProject = false;
    for (const entry of linesWith(file, 'session_meta', 'token_count').map(parse)) {
      if (entry?.type === 'session_meta') inProject = sameFolder(entry.payload?.cwd, root);
      const now = entry?.payload?.type === 'token_count' && entry.payload.info?.total_token_usage;
      if (!inProject || !now) continue;
      const base = now.input_tokens >= (previous.input_tokens || 0) ? previous : {};
      const [input, cached, output] = KEYS.map(key => (now[key] || 0) - (base[key] || 0));
      previous = now;
      if (entry.timestamp < since || input + output <= 0) continue;
      total.turns++;
      total.unpriced++;
      total.tokens += input - cached + cached * 0.1 + output * 5;
    }
  }
  return total;
}

function firstSeen(root, name) {
  const here = sessions().filter(file => linesWith(file, 'session_meta').some(line => sameFolder(parse(line)?.payload?.cwd, root)));
  return earliest(here, name);
}

module.exports = { usage, firstSeen };
