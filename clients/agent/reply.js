'use strict';

function jsonLines(text) {
  return text.split(/\r?\n/).flatMap(line => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

module.exports = { jsonLines, lastJson: text => jsonLines(text).at(-1) ?? null };
