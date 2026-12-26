'use strict';

const fs = require('fs');
const path = require('path');
const { git, mainRef } = require('./git');
const { read } = require('./job');

const COUNTER = /<!--\s*next-ids:([^>]*)-->/;
const ROADMAP = 'docs/dev/ROADMAP.md';
const ISSUES = 'docs/dev/KNOWN_ISSUES.md';
const QUESTIONS = 'docs/design/open-questions.md';
const METRICS = 'docs/dev/METRICS.md';
// Each counter line keeps this order. FT stays readable in older roadmaps but is given out no more.
const SERIES = { [ROADMAP]: ['DS', 'TC', 'PR', 'RF', 'OQ'], [ISSUES]: ['D', 'G'] };

function isFinding(type) {
  return SERIES[ISSUES].includes(type);
}

function counters(text) {
  return Object.fromEntries([...(COUNTER.exec(text)?.[1] ?? '').matchAll(/([A-Z]+)(\d+)/g)].map(([, type, next]) => [type, Number(next)]));
}

function usedNumbers(type, texts) {
  const used = isFinding(type) ? `^(?:###\\s+|\\|\\s*)${type}(\\d+)\\b` : `\\b${type}-(\\d+)(?=\\b|_)`;
  return texts.flatMap(text => [...text.matchAll(new RegExp(used, 'gm'))].map(match => Number(match[1])));
}

// A dropped item or an answered question leaves no trace, so the counter keeps its ID retired. The main branch as last fetched counts too, for another branch may have taken IDs.
function takeId(root, type, changes) {
  const home = isFinding(type) ? ISSUES : ROADMAP;
  const sources = [ROADMAP, ISSUES, QUESTIONS, METRICS];
  const docs = path.join(root, 'docs');
  const main = mainRef(root);
  const mainText = main ? sources.map(name => git(root, 'show', `${main}:${name}`).out) : [];
  const names = [
    fs.existsSync(docs) ? fs.readdirSync(docs, { recursive: true }).join('\n') : '',
    main ? git(root, 'ls-tree', '-r', '--name-only', main, 'docs/').out : '',
  ];
  const here = counters(read(path.join(root, home)));
  const there = counters(mainText[sources.indexOf(home)] ?? '');
  const next = Object.fromEntries([...new Set([...SERIES[home], ...Object.keys(here)])].map(key => [key, Math.max(here[key] ?? 1, there[key] ?? 1)]));
  const number = Math.max(next[type], ...usedNumbers(type, [...sources.map(name => read(path.join(root, name))), ...mainText, ...names]).map(used => used + 1));
  next[type] = number + 1;
  const line = `<!-- next-ids: ${Object.entries(next).map(([key, value]) => `${key}${value}`).join(' ')} -->`;
  changes.edit(path.join(root, home), text => (COUNTER.test(text) ? text.replace(COUNTER, line) : text.replace(/^(# .*?)(\r?\n)/, `$1$2$2${line}$2`)));
  return `${type}${isFinding(type) ? '' : '-'}${number}`;
}

// The documents layout takes only plain letters, so a title in another script falls back to the ID.
function fileName(title, id) {
  const words = title.normalize('NFKD').toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  return words.slice(0, 5).join('_') || id.replace('-', '_');
}

module.exports = { ROADMAP, ISSUES, QUESTIONS, isFinding, takeId, fileName };
