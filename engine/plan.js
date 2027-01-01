'use strict';

const fs = require('fs');
const path = require('path');
const { git, mainRef } = require('./git');
const { Refusal } = require('./job');
const { tableEnd } = require('./roadmap');

const PLAN = /^(PL-\d+[a-z]?)_.+\.md$/;
const ITEMS = /\b(?:(?:DS|TC|FT|PR|RF)-\d+|[DG]\d+)\b/g;

// The open plans of docs/dev by ID.
function plans(root) {
  const dir = path.join(root, 'docs', 'dev');
  if (!fs.existsSync(dir)) return new Map();
  return new Map(fs.readdirSync(dir).filter(name => PLAN.test(name)).map(name => [PLAN.exec(name)[1], path.join(dir, name)]));
}

// The named plan, or the only open one, as [id, file].
function choosePlan(root, id) {
  const open = plans(root);
  const list = open.size ? `open plans: ${[...open.keys()].join(', ')}` : 'docs/dev has no open plan';
  if (id === undefined && open.size !== 1) throw new Refusal(`which job? ${list}`);
  if (id !== undefined && !open.has(id)) throw new Refusal(`${id} is not open; ${list}`);
  return id === undefined ? open.entries().next().value : [id, open.get(id)];
}

function field(text, name) {
  return new RegExp(`^\\s*-?\\s*\\*\\*${name}:\\*\\*[^\\S\\r\\n]*(.*)$`, 'm').exec(text)?.[1].replaceAll('`', '').trim() ?? '';
}

// The table rows of one section that start with a number.
function numberedRows(text, section) {
  const body = text.split(new RegExp(`^##\\s+${section}\\b.*$`, 'm'))[1]?.split(/^##\s/m)[0] ?? '';
  return body.split(/\r?\n/)
    .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()))
    .filter(cells => cells.length >= 3 && /^\d+$/.test(cells[0]));
}

function isUnfinished(text) {
  return /\bTODO(?::|[ \t\r]*(?:\||$))/m.test(text);
}

function phasesOf(text) {
  return numberedRows(text, 'Phases').map(([id, files, exit]) => ({ id, files, exit }));
}

function reviewRounds(text) {
  return numberedRows(text, 'Review').map(([round, verdict, findings]) => ({ round, passed: /pass/i.test(verdict), findings }));
}

function progress(text, name) {
  return new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(text)?.[1].trim() ?? '';
}

function setProgress(text, name, value) {
  const line = `${name}: ${value}`;
  const old = new RegExp(`^${name}:.*$`, 'm');
  return old.test(text) ? text.replace(old, () => line) : text.replace(/^## Progress[^\n]*\n/m, heading => `${heading}\n${line}`);
}

function addRound(text, verdict, findings) {
  const lines = text.split('\n');
  const heading = lines.findIndex(line => /^##\s+Review\b/.test(line));
  const cell = findings.replaceAll('|', '/').replace(/\s+/g, ' ').trim() || '—';
  lines.splice(tableEnd(lines, heading) + 1, 0, `| ${reviewRounds(text).length + 1} | ${verdict} | ${cell} |`);
  return lines.join('\n');
}

function readPlan(file) {
  const text = fs.readFileSync(file, 'utf8');
  return {
    type: field(text, 'Mode').split(/\s*\|\s*/)[0] || '—',
    size: field(text, 'Size').split(/\s*—\s*/)[0].trim() || '—',
    items: [...new Set([...field(text, 'Roadmap').matchAll(ITEMS), ...field(text, 'Resolves').matchAll(ITEMS)].map(match => match[0]))],
    rounds: reviewRounds(text),
    started: field(text, 'Started') || null,
    next: progress(text, 'Next'),
    built: progress(text, 'Built').split(/,\s*/).filter(Boolean),
    phases: phasesOf(text),
    unfinished: isUnfinished(text),
  };
}

// A closed plan leaves only its metrics row, and another branch may hold a newer number, so the main branch as last fetched counts too.
function nextPlanId(root) {
  const metrics = 'docs/dev/METRICS.md';
  const file = path.join(root, metrics);
  const main = mainRef(root);
  const names = [
    ...plans(root).values(),
    fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    main ? git(root, 'ls-tree', '--name-only', main, 'docs/dev/').out : '',
    main ? git(root, 'show', `${main}:${metrics}`).out : '',
  ].join('\n');
  const highest = Math.max(0, ...[...names.matchAll(/\bPL-(\d+)[a-z]?_/g)].map(match => Number(match[1])));
  return `PL-${String(highest + 1).padStart(3, '0')}`;
}

function emptyBody({ type, size, files }) {
  const phases = size === 'L' ? `
## Phases

At most 12 code files each, every phase green on its own.

| Phase | Files | Exit check |
| --- | --- | --- |
| 1 | | |
` : '';
  return `## Goal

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
| 1 | TODO | |`;
}

function planText({ id, title, type, roadmap, resolves, size, risk, started, files, body, questions, inSession }) {
  return `# ${id} ${title}

- **Mode:** ${type}
- **Roadmap:** ${roadmap}
- **Resolves:** ${resolves}
- **Size:** ${size} — ${files.length} files
- **Risk:** ${risk}
- **Started:** ${started}

${body ?? emptyBody({ type, size, files })}

## Progress

Next: ${body ? '' : 'fill in every TODO above, then '}${questions.length ? `ask the user and write the answers into this plan: ${questions.map(line => line.slice(2)).join(' ')} Then ` : ''}${inSession ? `build it in the session, then run: review ${id}` : `run: build ${id}`}

## Review

| Round | Verdict | Findings |
| --- | --- | --- |
`;
}

module.exports = { plans, choosePlan, readPlan, phasesOf, isUnfinished, setProgress, addRound, nextPlanId, planText };
