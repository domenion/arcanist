'use strict';

const fs = require('fs');
const path = require('path');
const { git } = require('./git');

const PLAN = /^(PL-\d+[a-z]?)_.+\.md$/;
const ITEMS = /\b(?:(?:DS|TC|FT|PR|RF)-\d+|[DG]\d+)\b/g;

// The open plans of docs/dev by ID.
function plans(root) {
  const dir = path.join(root, 'docs', 'dev');
  if (!fs.existsSync(dir)) return new Map();
  return new Map(fs.readdirSync(dir).filter(name => PLAN.test(name)).map(name => [PLAN.exec(name)[1], path.join(dir, name)]));
}

function field(text, name) {
  return new RegExp(`^\\s*-?\\s*\\*\\*${name}:\\*\\*[^\\S\\r\\n]*(.*)$`, 'm').exec(text)?.[1].replaceAll('`', '').trim() ?? '';
}

function reviewRounds(text) {
  const section = text.split(/^##\s+Review\b.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
  return section.split(/\r?\n/)
    .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()))
    .filter(cells => cells.length >= 3 && /^\d+$/.test(cells[0]))
    .map(([round, verdict, findings]) => ({ round, passed: /pass/i.test(verdict), findings }));
}

function readPlan(file) {
  const text = fs.readFileSync(file, 'utf8');
  return {
    type: field(text, 'Mode').split(/\s*\|\s*/)[0] || '—',
    size: field(text, 'Size').split(/\s*—\s*/)[0].trim() || '—',
    items: [...new Set([...field(text, 'Roadmap').matchAll(ITEMS), ...field(text, 'Resolves').matchAll(ITEMS)].map(match => match[0]))],
    rounds: reviewRounds(text),
    started: field(text, 'Started') || null,
    next: /^Next:\s*(.*)$/m.exec(text)?.[1].trim() ?? '',
  };
}

// A closed plan leaves only its metrics row, and another branch may hold a newer number, so the main branch as last fetched counts too.
function nextPlanId(root) {
  const metrics = 'docs/dev/METRICS.md';
  const file = path.join(root, metrics);
  const main = ['origin/main', 'origin/master'].find(ref => git(root, 'rev-parse', '--verify', '-q', ref).ok);
  const names = [
    ...plans(root).values(),
    fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    main ? git(root, 'ls-tree', '--name-only', main, 'docs/dev/').out : '',
    main ? git(root, 'show', `${main}:${metrics}`).out : '',
  ].join('\n');
  const highest = Math.max(0, ...[...names.matchAll(/\bPL-(\d+)[a-z]?_/g)].map(match => Number(match[1])));
  return `PL-${String(highest + 1).padStart(3, '0')}`;
}

function planText({ id, title, type, roadmap, resolves, size, risk, started, files }) {
  const phases = size === 'L' ? `
## Phases

At most 12 code files each, every phase green on its own.

| Phase | Files | Exit check |
| --- | --- | --- |
| 1 | | |
` : '';
  return `# ${id} ${title}

- **Mode:** ${type}
- **Roadmap:** ${roadmap}
- **Resolves:** ${resolves}
- **Size:** ${size} — ${files.length} files
- **Risk:** ${risk}
- **Started:** ${started}

## Goal

TODO: what the user gets, in one or two sentences, and how to tell it works.

## Design

${files.map(({ name, isNew }) => `- [ ] \`${name}\` — ${isNew ? 'new' : 'change'}: TODO`).join('\n')}
- Reuses: TODO: existing functions or modules by name, or \`none\`
- Platform / Deps: TODO: platform features or installed packages used instead of new code, or \`none\`
- Interface: TODO: new or changed signature, message or schema, or \`none\`
${type === 'fix' ? '- Root cause: TODO: one sentence with `file:line`\n' : ''}${phases}
## Tests

| # | Scenario | Expected |
| --- | --- | --- |
| 1 | TODO | |

## Progress

Next: fill in every TODO above, then ask the user to approve this plan

## Review

| Round | Verdict | Findings |
| --- | --- | --- |
`;
}

module.exports = { plans, readPlan, nextPlanId, planText };
