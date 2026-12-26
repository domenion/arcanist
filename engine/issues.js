'use strict';

const ENTRY = /^###\s+([DG]\d+)\s+[—–-]\s/gm;

// The findings of docs/dev/KNOWN_ISSUES.md, by their entry headings.
function issueIds(text) {
  return [...text.matchAll(ENTRY)].map(match => match[1]);
}

module.exports = { issueIds };
