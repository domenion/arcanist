'use strict';

const clients = require('../clients');

const COLUMNS = ['Date', 'Job', 'Type', 'Size', 'Files', 'Failed reviews', 'Cost', 'Findings', 'Closed'];
const HEADER = `| ${COLUMNS.join(' | ')} |`;
const TABLE = [
  '## Jobs',
  '',
  'One row per job, written by `arc done`. Cost covers the sessions of each client in this project from the plan to the close.',
  '',
  HEADER,
  `| ${COLUMNS.map(() => '---').join(' | ')} |`,
].join('\n');

function tokens(count) {
  return count >= 1e6 ? `~${(count / 1e6).toFixed(1)}M` : `~${Math.round(count / 1000)}k`;
}

// Tokens are weighted to input price; dollars are left out when no turn's model has a known price.
function costSince(root, since) {
  const parts = Object.entries(clients).flatMap(([name, client]) => {
    const spent = client.usage?.(root, since);
    if (!spent?.turns) return [];
    const usd = spent.unpriced < spent.turns ? `$${spent.usd.toFixed(2)} ` : '';
    const partial = usd && spent.unpriced ? ` (${spent.unpriced} unpriced turns)` : '';
    return [`${name} ${usd}${tokens(spent.tokens)}${partial}`];
  });
  return parts.join(' + ') || '—';
}

function firstSeen(root, name) {
  return Object.values(clients).map(client => client.firstSeen?.(root, name)).filter(Boolean).sort()[0] ?? null;
}

// Rows of version 4 have other columns, so this version's rows go into a table of their own.
function addRow(text, cells) {
  const row = `| ${cells.map(cell => String(cell).replaceAll('|', '/')).join(' | ')} |`;
  const body = (text || '# Metrics\n').trimEnd();
  if (!body.includes(HEADER)) return `${body}\n\n${TABLE}\n${row}\n`;
  const lines = body.split('\n');
  let last = lines.findIndex(line => line.trim() === HEADER);
  while (lines[last + 1]?.trim().startsWith('|')) last++;
  lines.splice(last + 1, 0, row);
  return `${lines.join('\n')}\n`;
}

// Counts this version's own rows, down to the last one of type audit.
function jobsSinceAudit(text) {
  const table = (text.split(HEADER)[1] ?? '').split('\n').slice(2);
  const end = table.findIndex(line => !line.trim().startsWith('|'));
  const types = table.slice(0, end === -1 ? undefined : end).map(line => line.split('|')[COLUMNS.indexOf('Type') + 1]?.trim());
  return types.length - 1 - types.lastIndexOf('audit');
}

function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

module.exports = { addRow, costSince, firstSeen, jobsSinceAudit, today };
