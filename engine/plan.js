'use strict';

const fs = require('fs');
const path = require('path');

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
  };
}

module.exports = { plans, readPlan };
