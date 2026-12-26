'use strict';

const fs = require('fs');
const path = require('path');
const { roleText } = require('./agents');
const { Refusal, answer } = require('./job');

// What `rules` can print. The code rules are the ones every builder and reviewer gets too.
const TOPICS = { code: () => roleText('rules'), docs: () => guide('docs'), gates: () => guide('gates') };

function guide(name) {
  return fs.readFileSync(path.join(__dirname, 'guides', `${name}.md`), 'utf8').trim();
}

function rules({ args, out }) {
  return answer(out, 'Not shown', () => {
    const [topic = 'code', ...rest] = args;
    if (rest.length || !Object.hasOwn(TOPICS, topic)) throw new Refusal(`usage: arc rules [${Object.keys(TOPICS).join(' | ')}]`);
    out(TOPICS[topic]());
  });
}

module.exports = { guide, rules };
