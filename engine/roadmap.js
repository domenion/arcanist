'use strict';

const ID = /^(?:(?:DS|TC|FT|PR|RF)-\d+|[DG]\d+)$/;
const FINDING = /^[DG]\d+$/;
const COLUMNS = ['ID', 'Feature', 'Depends', 'Waiting on', 'Status'];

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

function headingOf(lines, section) {
  return lines.findIndex(line => /^##\s+(.*?)\s*$/.exec(line)?.[1] === section);
}

function moveRows(lines, moving, section) {
  const indexes = new Set(moving.map(row => row.index));
  return placeRows(lines.filter((_, index) => !indexes.has(index)), moving.map(row => lines[row.index]), moving[0].columns, section);
}

// Puts the rows at the end of a section's table. A section that is missing goes above `## Done`, or last.
function placeRows(kept, taken, columns, section) {
  const eol = kept[0].endsWith('\r') ? '\r' : '';
  let heading = headingOf(kept, section);
  if (heading === -1) {
    heading = headingOf(kept, 'Done');
    if (heading === -1) {
      while (kept.at(-1)?.trim() === '') kept.pop();
      kept.push(eol, `## ${section}${eol}`, '');
      heading = kept.length - 2;
    } else kept.splice(heading, 0, `## ${section}${eol}`, eol);
  }
  const end = tableEnd(kept, heading);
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
  return (moving.length ? moveRows(lines, moving, 'Done') : lines).join('\n');
}

function setCell(text, id, column, value) {
  const row = rows(text).find(item => item.id === id);
  if (!row || !row.columns.includes(column)) return text;
  const lines = text.split('\n');
  const cells = row.cells.with(row.columns.indexOf(column), value);
  lines[row.index] = lines[row.index].replace(/\|.*\|/, () => `| ${cells.join(' | ')} |`);
  return lines.join('\n');
}

// Sets the row's status for building; one still in the backlog moves to the first section that is being built.
function buildRow(text, id, status) {
  const next = setCell(text, id, 'Status', status);
  const all = rows(next);
  const row = all.find(item => item.id === id);
  if (row?.section !== 'Backlog') return next;
  const building = all.find(item => !['Backlog', 'Done'].includes(item.section))?.section ?? 'Active';
  return moveRows(next.split('\n'), [row], building).join('\n');
}

// Adds a row to the backlog in the columns this roadmap already uses.
function addRow(text, cells) {
  const eol = text.includes('\r\n') ? '\r' : '';
  const columns = rows(text)[0]?.columns ?? COLUMNS;
  const line = `| ${columns.map(name => String(cells[name] ?? '—').replaceAll('|', '/')).join(' | ')} |${eol}`;
  return placeRows(text.split('\n'), [line], columns, 'Backlog').join('\n');
}

module.exports = { ID, rows, tableEnd, closeRows, buildRow, setCell, addRow };
