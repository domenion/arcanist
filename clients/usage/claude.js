'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parse, linesWith, touchedSince, earliest } = require('./transcripts');

// List prices in $ per million tokens. A model released after this table stays unpriced: an older version's price would look right and be wrong.
const PRICES = [
  [['opus-5-6', 'opus-5-5'], { input: 4, output: 20, cacheRead: 0.2 }],
  [['opus-5', 'opus-4-8', 'opus-4-7', 'opus-4-6', 'opus-4-5'], { input: 5, output: 25, cacheRead: 0.5 }],
  [['sonnet-5-6', 'sonnet-5-5'], { input: 2, output: 10, cacheRead: 0.1 }],
  [['sonnet-5'], { input: 2, output: 10, cacheRead: 0.2 }],
  [['sonnet-4-6', 'sonnet-4-5'], { input: 3, output: 15, cacheRead: 0.3 }],
  [['haiku-5-5'], { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  [['haiku-4-5'], { input: 1, output: 5, cacheRead: 0.1 }],
  [['fable-5-2', 'mythos-5-2'], { input: 8, output: 40, cacheRead: 0.2 }],
  [['fable-5-1', 'mythos-5-1'], { input: 10, output: 50, cacheRead: 0.25 }],
  [['fable-5', 'mythos-5'], { input: 10, output: 50, cacheRead: 1 }],
];

function priceFor(model) {
  const version = /claude-([a-z]+(?:-\d{1,2}(?!\d))+)/.exec(model || '')?.[1];
  return PRICES.find(([versions]) => versions.includes(version))?.[1];
}

function dollars(usage, price) {
  const written = usage.cache_creation_input_tokens || 0;
  const longWrite = usage.cache_creation?.ephemeral_1h_input_tokens || 0;
  return ((usage.input_tokens || 0) * price.input + (written - longWrite) * price.input * 1.25 + longWrite * price.input * 2 +
    (usage.cache_read_input_tokens || 0) * price.cacheRead + (usage.output_tokens || 0) * price.output) / 1e6;
}

function weighted(usage) {
  return (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1 + (usage.output_tokens || 0) * 5;
}

function list(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

// One folder per project, named after its path; each session's agents write beside it.
function transcripts(root) {
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  const slug = path.resolve(root).replace(/[^A-Za-z0-9]/g, '-').toLowerCase();
  const folder = list(projects).find(entry => entry.name.toLowerCase() === slug);
  if (!folder) return [];
  const dir = path.join(projects, folder.name);
  return list(dir).flatMap(entry => {
    if (!entry.isDirectory()) return entry.name.endsWith('.jsonl') ? [path.join(dir, entry.name)] : [];
    const agents = path.join(dir, entry.name, 'subagents');
    return list(agents).filter(agent => /^agent-.+\.jsonl$/.test(agent.name)).map(agent => path.join(agents, agent.name));
  });
}

function usage(root, since) {
  const total = { turns: 0, tokens: 0, usd: 0, unpriced: 0 };
  for (const file of transcripts(root).filter(name => touchedSince(name, since))) {
    // One response is written as one line per content block, each repeating the same usage.
    const counted = new Set();
    for (const entry of linesWith(file, '"usage"').map(parse)) {
      const spent = entry?.type === 'assistant' && entry.timestamp >= since && entry.message?.usage;
      if (!spent) continue;
      const response = entry.message.id && `${entry.message.id}:${entry.requestId || ''}`;
      if (response && counted.has(response)) continue;
      counted.add(response);
      const price = priceFor(entry.message.model);
      total.turns++;
      total.tokens += weighted(spent);
      if (price) total.usd += dollars(spent, price);
      else total.unpriced++;
    }
  }
  return total;
}

module.exports = { usage, firstSeen: (root, name) => earliest(transcripts(root), name) };
