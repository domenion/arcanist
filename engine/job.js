'use strict';

const fs = require('fs');

const TYPES = { DS: 'design', TC: 'technical', RF: 'refactor', PR: 'prototype', D: 'fix', G: 'fix' };

// The reason a command stopped before it changed anything, told to the user as it is.
class Refusal extends Error {}

function typeOf(id) {
  return TYPES[/^[A-Z]+/.exec(id)[0]] ?? '—';
}

function read(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

// Runs a command body: a refusal is an answer, any other error is a fault.
function answer(out, label, body) {
  try {
    body();
    return 0;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    out(`${label}, nothing changed: ${error.message}`);
    return 1;
  }
}

module.exports = { Refusal, typeOf, read, answer };
