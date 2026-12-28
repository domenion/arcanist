'use strict';

const fs = require('fs');
const path = require('path');
const { ask, candidates } = require('./agents');
const { check, GATES, RUNNER } = require('./check');
const { NOT_WORK, git, changedFiles, fingerprint, isWork, jobFiles } = require('./git');
const { Refusal, Stop, clip, closing, answer } = require('./job');
const { readNotes, note, noteReview } = require('./notes');
const { choosePlan, readPlan, setProgress, addRound } = require('./plan');
const { CONFIG } = require('./project');
const { unreachable } = require('./services');

const REPAIRS = 2;
const REVIEWS = 3;
const DIFF_CHARS = 300000;
const FINDINGS_CHARS = 300;

function edit(file, change) {
  fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
}

// A reviewer has no shell, so it gets the diff; whatever does not fit is named for it to open.
function describeChanges(root) {
  const parts = git(root, 'diff', 'HEAD', '-U5', '--relative', '--', '.', ...NOT_WORK.map(name => `:(exclude)${name}`)).out.split(/^(?=diff --git )/m).filter(Boolean);
  let room = DIFF_CHARS;
  const shown = parts.filter(part => part.length <= room && (room -= part.length) >= 0);
  const left = parts.filter(part => !shown.includes(part)).map(part => /^diff --git a\/.* b\/(.*)$/m.exec(part)?.[1] ?? part.split('\n')[0]);
  const added = git(root, 'ls-files', '-z', '--others', '--exclude-standard').out.split('\0').filter(name => name && isWork(name));
  return [
    added.length ? `New files, to open yourself:\n${added.map(name => `- ${name}`).join('\n')}` : '',
    left.length ? `Changed files too large to show, to open yourself:\n${left.map(name => `- ${name}`).join('\n')}` : '',
    shown.length ? `Diff:\n\n${shown.join('')}` : '',
  ].filter(Boolean).join('\n\n');
}

function readReview(text) {
  const verdict = [...text.matchAll(/^\W*VERDICT:\W*(pass|fail)\b/gim)].at(-1)?.[1].toLowerCase();
  if (!verdict) throw new Stop(`the reviewer gave no verdict: ${clip(text.trim(), FINDINGS_CHARS)}`);
  const section = name => (text.split(new RegExp(`^\\W*${name}:\\W*$`, 'im'))[1]?.split(/^\W*(?:BLOCKING|NOTES|VERDICT):/im)[0] ?? '')
    .split(/\r?\n/).map(line => line.trim()).filter(line => /^[-*]\s/.test(line) && !/^[-*]\s+none\.?$/i.test(line)).map(line => line.replace(/^[-*]\s+/, '- '));
  const blocking = section('BLOCKING');
  if (verdict === 'fail' && blocking.length === 0) throw new Stop(`the reviewer failed the job without a finding: ${clip(text.trim(), FINDINGS_CHARS)}`);
  return { passed: blocking.length === 0, blocking, notes: section('NOTES') };
}

class Build {
  constructor(root, id, file, out) {
    Object.assign(this, { root, id, file, out, name: path.relative(root, file).split(path.sep).join('/'), builder: null });
  }

  work(task, followUp) {
    const brief = `${task}\n\nThe plan is ${this.name} in the current folder.${followUp ? `\n\nThe job is already built in the working tree. ${followUp}` : ''}`;
    const settings = fingerprint(this.root, CONFIG);
    this.builder = ask(this.root, 'builder', { brief, followUp, earlier: this.builder }, this.out);
    // No reviewer sees this file, so a builder that changed it must not go unnoticed.
    if (fingerprint(this.root, CONFIG) !== settings) throw new Stop(`${CONFIG} changed while the builder worked, and only the user decides what it says. Show the user the change, and undo it unless they want it`);
    const blocked = /^\W*RESULT:\s*blocked:?\s*(.*)$/im.exec(this.builder.text);
    if (blocked) throw new Stop(`the builder is blocked: ${blocked[1].trim() || 'no reason given'}`);
    if (!/^\W*RESULT:\s*done\b/im.test(this.builder.text)) throw new Stop(`the builder did not say it is done: ${clip(this.builder.text.trim(), FINDINGS_CHARS)}`);
  }

  // Not every client can hold a reviewer to reading, and `done` takes the tree it leaves for the reviewed one.
  inspect(brief, followUp, earlier) {
    const state = () => new Map([...jobFiles(this.root), ...[CONFIG, this.name].map(name => [name, fingerprint(this.root, name)])]);
    const before = state();
    const reviewer = ask(this.root, 'reviewer', { brief, followUp, earlier }, this.out);
    const after = state();
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(name => before.get(name) !== after.get(name));
    if (changed.length) throw new Stop(`${changed.join(', ')} changed while the reviewer (${reviewer.name}) worked, so its verdict does not count. Show the user the change, and undo it unless they want it`);
    return reviewer;
  }

  // An agent whose work fails a gate can make it pass by weakening the gate, so only a plan that names it may change one, and the user is asked before that.
  guardGates() {
    const plan = fs.readFileSync(this.file, 'utf8');
    const changed = changedFiles(this.root).filter(name => [GATES, RUNNER].includes(name) && !plan.includes(`\`${name}\``));
    if (changed.length) throw new Stop(`${changed.join(' and ')} changed, which the plan does not name. Undo it, or when the user agrees to it, name it in the plan's Design`);
  }

  // No builder can start a service, so a check that lacks one stops the build. It stops once for each: the next time, the code may be what is wrong.
  requireServices(report) {
    const told = readNotes(this.root).unreachable[this.id] ?? [];
    const missing = [...unreachable(this.root, report)].filter(([key]) => !told.includes(key));
    if (missing.length === 0) return;
    note(this.root, notes => { notes.unreachable[this.id] = [...told, ...missing.map(([key]) => key)]; });
    throw new Stop(`the checks could not reach ${missing.map(([, what]) => what).join('; ')}. Offer the user to start it`);
  }

  // Cheap checks come before a costly review: a failing one goes straight back to the builder.
  verify(quick) {
    for (let attempt = 0; ; attempt++) {
      this.guardGates();
      const lines = [];
      const code = check({ project: { root: this.root }, args: quick ? ['--quick'] : [], out: line => lines.push(line), captured: true });
      this.out(lines.at(-1));
      if (code === 0) return lines.at(-1);
      const report = lines.slice(0, -1).join('\n');
      this.requireServices(report);
      if (attempt === REPAIRS) throw new Stop(`the checks still fail after ${REPAIRS} repairs\n${report}`);
      this.work('Repair a job.', `These checks fail. Fix only what causes them:\n\n${report}`);
    }
  }

  construct(plan) {
    const steps = plan.phases.length
      ? plan.phases.map(({ id, files, exit }) => ({ id, task: `Build only phase ${id} of the plan: ${files}. It is complete when: ${exit || 'its tests pass'}. Earlier phases are in the working tree; later ones are not yours.` }))
      : [{ id: 'all', task: 'Build the whole plan.' }];
    const built = [...plan.built];
    for (const { id, task } of steps.filter(step => !built.includes(step.id))) {
      if (steps.length > 1) this.out(`phase ${id} of ${steps.length}`);
      this.builder = null;
      this.work(task);
      built.push(id);
      edit(this.file, text => setProgress(text, 'Built', built.join(', ')));
      if (steps.length > 1) this.verify(true);
    }
  }

  review() {
    let reviewer = null;
    let seen = null;
    let findings = '';
    for (let turn = 1; ; turn++) {
      const checked = this.verify(false);
      const now = jobFiles(this.root);
      if (now.size === 0) throw new Stop('the working tree holds no change to review');
      const touched = [...now].filter(([name, hash]) => seen?.get(name) !== hash).map(([name]) => name);
      const brief = `Review the job of ${this.name} in the current folder.\n\n${checked}\n\n${findings ? `An earlier review found these, and the builder has worked on them since:\n${findings}\n\n` : ''}${describeChanges(this.root)}`;
      const followUp = findings && `The builder worked on your blocking findings, and the checks ran again on the result: ${checked}\n\nCheck only those and what the fix touched, by opening these files again: ${touched.join(', ') || 'none changed'}. Report in the same form.`;
      reviewer = this.inspect(brief, followUp, reviewer);
      seen = now;
      const result = readReview(reviewer.text);
      findings = result.blocking.join('\n');
      edit(this.file, text => addRound(text, result.passed ? 'pass' : 'fail', clip(result.blocking.map(line => line.slice(2)).join('; '), FINDINGS_CHARS)));
      this.out(`review ${turn}: ${result.passed ? 'pass' : `${result.blocking.length} blocking`}`);
      if (result.notes.length) this.out(`Notes of the reviewer, not blocking:\n${result.notes.join('\n')}`);
      if (result.passed) return noteReview(this.root, this.id);
      if (turn === REVIEWS) throw new Stop(`${REVIEWS} reviews failed\n${findings}`);
      this.work('Repair a job.', `An independent review found these. Fix only them:\n\n${findings}`);
    }
  }

  run(plan) {
    try {
      edit(this.file, text => setProgress(text, 'Next', `being built; if no build is running, go on with: build ${this.id}`));
      this.construct(plan);
      this.review();
      edit(this.file, text => setProgress(text, 'Next', `show the user the result, and after their yes run: done ${this.id}`));
      this.out(`Built and reviewed: ${this.id}, ${jobFiles(this.root).size} files changed`);
      this.out(`Next: show the user what changed, how to try it and any note above, from every review, that is worth a decision. Then ${closing(this.id)}`);
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      edit(this.file, text => setProgress(text, 'Next', `build stopped: ${clip(error.message.split('\n')[0], FINDINGS_CHARS)}`));
      throw new Stop(`${error.message}\nNext: tell the user why. The work so far is in the tree; after the cause is gone, build ${this.id} goes on from here.`);
    }
  }
}

function build({ project: { root }, args, out }) {
  return answer(out, 'Not built', () => {
    if (args.length > 1 || (args[0] && !/^PL-/.test(args[0]))) throw new Refusal('usage: arc build [PL-NNN]');
    const [id, file] = choosePlan(root, args[0]);
    const plan = readPlan(file);
    if (plan.unfinished) throw new Refusal(`${id} still has a TODO: fill it in first`);
    if (plan.size === 'L' && plan.phases.length === 0) throw new Refusal(`${id} is size L and needs its phases`);
    if (plan.rounds.at(-1)?.passed) throw new Refusal(`the last review of ${id} passed; close it with: done ${id}`);
    for (const role of ['builder', 'reviewer']) candidates(root, role);
    new Build(root, id, file, out).run(plan);
  });
}

module.exports = { build };
