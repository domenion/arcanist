'use strict';

const ID = /^(?:(?:DS|TC|FT|PR|RF)-\d+|[DG]\d+)$/;
const FINDING = /^[DG]\d+$/;

function cellsOf(line) {
  return line.trim().split('|').slice(1, -1).map(cell => cell.trim());
}

// The work items of docs/dev/ROADMAP.md: every table row that starts with an ID, with the `##` section it stands in.
function rows(text) {
  const found = [];
  let section = null;
  let columns = null;
  text.split('\n').forEach((line, index) => {
    const heading = /^##\s+(.*?)\s*$/.exec(line);
    if (heading) section = heading[1];
    if (!line.trim().startsWith('|')) {
      columns = null;
      return;
    }
    const cells = cellsOf(line);
    if (!columns) columns = cells;
    else if (ID.test(cells[0])) found.push({ index, section, cells, columns, id: cells[0], status: cells[columns.indexOf('Status')] ?? '' });
  });
  return found;
}

function tableEnd(lines, heading) {
  let end = heading;
  for (let i = heading + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
    if (lines[i].trim().startsWith('|')) end = i;
    else if (end > heading) break;
  }
  return end;
}

function moveToDone(lines, moving) {
  const eol = lines[0].endsWith('\r') ? '\r' : '';
  const taken = moving.map(row => lines[row.index]);
  const indexes = new Set(moving.map(row => row.index));
  const kept = lines.filter((_, index) => !indexes.has(index));
  let heading = kept.findIndex(line => /^##\s+Done\s*$/.test(line));
  if (heading === -1) {
    while (kept.at(-1)?.trim() === '') kept.pop();
    kept.push(eol, `## Done${eol}`, '');
    heading = kept.length - 2;
  }
  const end = tableEnd(kept, heading);
  const { columns } = moving[0];
  const table = end > heading ? [] : [eol, `| ${columns.join(' | ')} |${eol}`, `| ${columns.map(() => '---').join(' | ')} |${eol}`];
  kept.splice(end + 1, 0, ...table, ...taken);
  return kept;
}

// Sets the rows Done and moves them under `## Done`. A finding's entry goes with its close, so its row keeps the name without the link.
function closeRows(text, ids) {
  const lines = text.split('\n');
  const closing = rows(text).filter(row => ids.includes(row.id) && row.columns.includes('Status'));
  for (const row of closing) {
    const cells = row.cells.map(cell => (FINDING.test(row.id) ? cell.replace(/\[([^\]]*)\]\([^)]*KNOWN_ISSUES\.md[^)]*\)/g, '$1') : cell));
    cells[row.columns.indexOf('Status')] = 'Done';
    lines[row.index] = lines[row.index].replace(/\|.*\|/, () => `| ${cells.join(' | ')} |`);
  }
  const moving = closing.filter(row => row.section !== 'Done');
  return (moving.length ? moveToDone(lines, moving) : lines).join('\n');
}

module.exports = { ID, rows, closeRows };
