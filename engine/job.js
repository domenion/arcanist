'use strict';

const fs = require('fs');

const TYPES = { DS: 'design', TC: 'technical', RF: 'refactor', PR: 'prototype', D: 'fix', G: 'fix' };

// The reason a command stopped before it changed anything, told to the user as it is.
class Refusal extends Error {}

// The reason a running job cannot go on by itself; what it did so far stays.
class Stop extends Error {}

function typeOf(id) {
  return TYPES[/^[A-Z]+/.exec(id)[0]] ?? '—';
}

function read(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

// Cut at a word.
function clip(text, length) {
  return text.length <= length ? text : `${text.slice(0, length).replace(/\s+\S*$/, '')}…`;
}

// The one yes a job needs: the user checks the result, and that covers the close and the commit.
function closing(job) {
  return `ask the user one question: is it right, and may it be committed? That yes covers the close and the commit, so after it run: done ${job}`;
}

// Runs a command body: a refusal is an answer, any other error is a fault.
function answer(out, label, body) {
  try {
    body();
    return 0;
  } catch (error) {
    if (error instanceof Stop) {
      out(`Stopped: ${error.message}`);
      return 1;
    }
    if (!(error instanceof Refusal)) throw error;
    out(`${label}, nothing changed: ${error.message}`);
    return 1;
  }
}

module.exports = { Refusal, Stop, typeOf, read, clip, closing, answer };
