'use strict';

const ENTRY = /^###\s+([DG]\d+)\s+[—–-]\s+(.*?)\s*$/;

// The findings of docs/dev/KNOWN_ISSUES.md: each entry runs from its heading to the next entry or section.
function issues(text) {
  const found = [];
  const lines = text.split('\n');
  let current = null;
  lines.forEach((line, index) => {
    const heading = ENTRY.exec(line);
    if (!heading && !/^#{1,2}\s/.test(line)) return;
    if (current) current.end = index;
    current = heading && { id: heading[1], title: heading[2], start: index, end: lines.length };
    if (current) found.push(current);
  });
  for (const entry of found) entry.body = lines.slice(entry.start + 1, entry.end).join('\n').trim();
  return found;
}

function removeIssues(text, ids) {
  const closing = issues(text).filter(entry => ids.includes(entry.id));
  if (closing.length === 0) return text;
  const lines = text.split('\n').filter((_, index) => !closing.some(entry => index >= entry.start && index < entry.end));
  return lines.join('\n').replace(/(\r?\n){3,}/g, '$1$1');
}

module.exports = { issues, removeIssues };
