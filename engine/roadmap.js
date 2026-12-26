'use strict';

const ID = /^(?:(?:DS|TC|FT|PR|RF)-\d+|[DG]\d+)$/;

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

module.exports = { rows };
