'use strict';

const fs = require('fs');

function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// Transcripts run to many megabytes, so only the lines that can matter are parsed.
function linesWith(file, ...texts) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(line => texts.some(text => line.includes(text)));
}

function touchedSince(file, since) {
  return fs.statSync(file).mtime.toISOString() >= since;
}

// When a session first named the text, or null. Lines are not always in time order.
function earliest(files, text) {
  const times = files.flatMap(file => linesWith(file, text).map(line => parse(line)?.timestamp));
  return times.filter(Boolean).sort()[0] ?? null;
}

module.exports = { parse, linesWith, touchedSince, earliest };
