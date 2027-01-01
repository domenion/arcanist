'use strict';

const path = require('path');
const { ask } = require('./agents');
const { Changes } = require('./changes');
const { treeState, diffState } = require('./git');
const { findItem, documentsOf, warnings, noteStart, repoFiles, measure, writePlan, announce } = require('./item');
const { Refusal, Stop, clip, answer } = require('./job');
const { phasesOf, isUnfinished } = require('./plan');
const { ID } = require('./roadmap');

const SECTIONS = ['Goal', 'Design', 'Tests'];
const FILE_BULLET = /^\s*-\s+(?:\[[ xX]\]\s+)?`([^`]+)`\s+[—–-]+\s*(new|change|delete)\b/gm;
const QUESTION = /^[-*]\s+\W*ASK:\W*/;
const REPLY_CHARS = 300;

// The plan's own sections and what the planner tells the user, without a fence around the whole.
function split(text) {
  const begin = Math.max(0, text.search(/^##\s+Goal\b/m));
  const fenced = /```\w*\s*$/.test(text.slice(0, begin));
  const whole = text.slice(begin, fenced ? text.lastIndexOf('```') : undefined);
  const [plan, forUser = ''] = whole.split(/^##\s+For the User\s*$/im);
  const body = plan.split(/^##\s+(?:Progress|Review)\b/m)[0].trim();
  const lines = forUser.split(/\r?\n/).map(line => line.trim()).filter(line => /^[-*]\s/.test(line) && !/^[-*]\s+none\.?$/i.test(line));
  const questions = lines.filter(line => QUESTION.test(line)).map(line => line.replace(QUESTION, '- '));
  return { body, questions, choices: lines.filter(line => !QUESTION.test(line)) };
}

// Reads the draft against the project. A planner that names a file wrongly has not opened it, so that is sent back.
function examine(root, item, body) {
  const problems = SECTIONS.filter(name => !new RegExp(`^##\\s+${name}\\s*$`, 'm').test(body)).map(name => `the section ## ${name} is missing`);
  if (isUnfinished(body)) problems.push('a TODO is left');
  const bullets = [...body.matchAll(FILE_BULLET)].map(([, name, kind]) => ({ name, kind }));
  if (bullets.length === 0) problems.push('Design lists no file as a bullet: - [ ] `path` — new | change: what');
  const files = [];
  for (const { name, kind } of bullets) {
    try {
      const [file] = repoFiles(root, [name]);
      if (file.name.startsWith('docs/dev/') || (item.intent && path.resolve(root, file.name) === item.intent)) problems.push(`\`${name}\` is left to the close, which updates it by itself: take it out, with every other step of closing the job`);
      if (file.isNew !== (kind === 'new')) problems.push(`\`${name}\` is called ${kind}, but it ${file.isNew ? 'does not exist' : 'exists'}`);
      files.push(file);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      problems.push(error.message);
    }
  }
  if (problems.length) return { problems };
  const unique = [...new Map(files.map(file => [file.name, file])).values()];
  const contract = /^\s*-\s*Interface:\s*(.*)$/m.exec(body)?.[1].replaceAll('`', '').trim() ?? '';
  const measured = measure(root, item, unique, !/^(?:none\b.*)?$/i.test(contract));
  if (measured.size === 'L' && phasesOf(body).length === 0) problems.push('the job is size L and needs ## Phases, each row starting with its number');
  return { problems, draft: { ...measured, files: unique, body } };
}

function request(root, item) {
  const documents = documentsOf(root, item);
  return [
    `Draft the plan of ${item.id} ${item.title} (${item.type}) in the current folder.`,
    item.finding ? `Its entry in docs/dev/KNOWN_ISSUES.md:\n\n${item.finding.body}` : '',
    item.row && !item.intent ? `Its row in docs/dev/ROADMAP.md: ${item.row.cells.join(' | ')}` : '',
    documents.length ? `Begin with: ${documents.join(', ')}` : '',
  ].filter(Boolean).join('\n\n');
}

function draftPlan(root, item, out, client) {
  const brief = request(root, item);
  let reply = null;
  let followUp;
  for (let attempt = 1; ; attempt++) {
    const before = treeState(root);
    reply = ask(root, 'planner', { brief: followUp ? `${brief}\n\n${followUp}` : brief, followUp, earlier: reply, client }, out);
    const changed = diffState(before, treeState(root));
    if (changed.length) throw new Stop(`${changed.join(', ')} changed while the planner (${reply.name}) worked, so its draft does not count. Show the user the change, and undo it unless they want it`);
    const blocked = /^\W*BLOCKED:\s*(.+)$/m.exec(reply.text);
    if (blocked) throw new Refusal(`the planner needs a decision: ${blocked[1].trim()}`);
    const { body, questions, choices } = split(reply.text);
    const { problems, draft } = examine(root, item, body);
    if (problems.length === 0) return { draft: { ...draft, questions }, choices };
    if (attempt === 2) throw new Refusal(`the draft is still not usable: ${problems.join('; ')}. It began: ${clip(reply.text.trim(), REPLY_CHARS)}`);
    followUp = `An earlier draft had these problems. Correct them and reply with the whole plan again, in the same form:\n\n${problems.map(problem => `- ${problem}`).join('\n')}`;
  }
}

function plan({ project: { root }, args, out, client }) {
  return answer(out, 'Not planned', () => {
    if (args.length !== 1 || !ID.test(args[0])) throw new Refusal('usage: arc plan <ID>');
    const item = findItem(root, args[0]);
    if (item.type === 'prototype') throw new Refusal(`${item.id} is a prototype, which has no plan`);
    noteStart(root, item);
    const { draft, choices } = draftPlan(root, item, out, client);
    const changes = new Changes();
    try {
      const written = writePlan(root, item, draft, changes);
      out(draft.summary);
      out(`Plan: ${written.name}`);
      if (choices.length) out(`For the user to know:\n${choices.join('\n')}`);
      for (const warning of warnings(root).filter(line => line.startsWith('on '))) out(`Note: ${warning}`);
      announce(item, written, 'read the plan, not the code, and correct what you know to be wrong', out);
    } catch (error) {
      changes.undo();
      throw error;
    }
  });
}

module.exports = { plan };
