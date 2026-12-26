'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Changes } = require('./changes');
const { checkDocs, docFiles, LINK } = require('./docs');
const { git, changedFiles } = require('./git');
const { Refusal, Stop, answer } = require('./job');
const { plans } = require('./plan');
const { CONFIG, copiedWorkflow } = require('./project');

const COPY = '.arcanist';
const OVERLAY = '.arcanist-project';
const INSTALLER = `${COPY}/bin/arcanist.js`;
const GUIDES = `${COPY}/reference/`;
const KEPT = 'docs/reference/';
// The old workflow's rules that this version prints itself. Any other guide a document names is kept as a project document.
const PRINTED = {
  [`${COPY}/workflow.md`]: 'arc rules',
  [`${GUIDES}agents.md`]: 'arc rules',
  [`${GUIDES}conventions/principles.md`]: 'arc rules',
  [`${GUIDES}conventions/docs.md`]: 'arc rules docs',
  [`${GUIDES}conventions/features.md`]: 'arc rules docs',
  [`${GUIDES}gates.md`]: 'arc rules gates',
};
const DOCS_CHECK = /node\s+(?:\.\/)?\.arcanist\/scripts\/docs\/docs-check\.js/g;
const CHECK = 'node ~/.arcanist/plugin/cli/arc.js check';
const MENTION = /`(?:\.\/)?(\.arcanist\/[^`\s#]+\.md)(#[^`\s]*)?`/g;
const MACHINE_SETTINGS = '.claude/settings.local.json';
const HOOK_FILES = ['.codex/hooks.json', '.agents/hooks.json'];
const SHOWN = 20;

function hashes(buffer) {
  const text = buffer.toString('latin1').replaceAll('\r\n', '\n');
  return [buffer, Buffer.from(text, 'latin1'), Buffer.from(text.replaceAll('\n', '\r\n'), 'latin1')].map(bytes => crypto.createHash('sha256').update(bytes).digest('hex'));
}

function manifestOf(root) {
  try {
    const { files } = JSON.parse(fs.readFileSync(path.join(root, COPY, 'MANIFEST.json'), 'utf8'));
    if (files && fs.existsSync(path.join(root, INSTALLER))) return files;
  } catch {
    // Reported below: without its own list nothing tells the old files from the project's.
  }
  throw new Refusal(`${COPY}/ has no list of what it installed, or no ${INSTALLER} to take it out again`);
}

// A git checkout may have changed the line endings of a file that nobody edited.
function editedFiles(root, files) {
  return Object.keys(files).filter(name => {
    const file = path.join(root, name);
    return fs.existsSync(file) && !hashes(fs.readFileSync(file)).includes(files[name]);
  });
}

function list(names) {
  return `${names.slice(0, SHOWN).join(', ')}${names.length > SHOWN ? ` and ${names.length - SHOWN} more` : ''}`;
}

// Refuses while something must be settled first, all of it at once. Returns the edited files that git still holds afterwards.
function examine(root, files) {
  const open = [...plans(root).keys()];
  const changed = changedFiles(root);
  const committed = new Set(git(root, 'ls-files', '-z').out.split('\0').filter(name => !changed.includes(name)));
  const edited = editedFiles(root, files);
  const lost = edited.filter(name => !committed.has(name));
  const uncommitted = changed.filter(name => !name.startsWith(`${COPY}/`) && !Object.hasOwn(files, name));
  const problems = [
    open.length && `${open.length} plan(s) are open in docs/dev/ (${list(open)}): finish them with the workflow that opened them, or delete the ones nobody will build`,
    lost.length && `these files of the old workflow were edited here and are in no commit, so they would be lost: ${list(lost)}. Move what is worth keeping into AGENTS.md or docs/, then delete them`,
    uncommitted.length && `commit or put away the open changes first, so that the move is a commit of its own: ${list(uncommitted)}`,
  ].filter(Boolean);
  if (problems.length) throw new Refusal(problems.join('\n'));
  return edited;
}

function toRoot(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function newHome(name) {
  return `${KEPT}${name.slice(GUIDES.length)}`;
}

function isKept(root, name) {
  return name.startsWith(GUIDES) && name.endsWith('.md') && !Object.hasOwn(PRINTED, name) && fs.existsSync(path.join(root, name));
}

// Rewrites one document. `from` is where its links start, `to` where it will stand; `keep` takes a guide it needs and says whether that guide stays.
function repoint(text, from, to, keep) {
  const relink = (label, target, anchor) => `[${label}](${path.posix.relative(path.posix.dirname(to), target)}${anchor ? '#' + anchor : ''})`;
  return text
    .replace(DOCS_CHECK, CHECK)
    .replace(LINK, (link, href) => {
      if (/^[a-z][a-z0-9+.-]*:|^#/i.test(href)) return link;
      const [target, anchor] = href.split('#');
      const name = path.posix.normalize(path.posix.join(path.posix.dirname(from), decodeURIComponent(target)));
      const label = link.slice(1, link.indexOf(']('));
      if (Object.hasOwn(PRINTED, name)) return /\.arcanist\/|^`?[\w-]+\.md`?$/.test(label) ? `\`${PRINTED[name]}\`` : `${label} (\`${PRINTED[name]}\`)`;
      if (keep(name)) return relink(label.replace(name, newHome(name)), newHome(name), anchor);
      if (from === to) return link;
      return name.startsWith(`${COPY}/`) ? label : relink(label, name, anchor);
    })
    .replace(MENTION, (mention, name, anchor = '') => {
      if (Object.hasOwn(PRINTED, name)) return `\`${PRINTED[name]}\``;
      return keep(name) ? `\`${newHome(name)}${anchor}\`` : mention;
    });
}

// An index holds only links, so a line that lost its last one goes.
function withoutBareLines(before, after) {
  const old = before.split('\n');
  return after.split('\n').filter((line, i) => line === old[i] || line.includes('](')).join('\n');
}

// The documents after the move: name → text.
function rewrite(root) {
  const next = new Map();
  const guides = new Set();
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const named = name => isKept(root, name) && Boolean(guides.add(name));
  // A guide brings the general ones beside it, not every other style and language it links.
  const linked = name => guides.has(name) || (path.posix.dirname(name) === `${GUIDES}architecture` && named(name));
  for (const name of docFiles(root).map(file => toRoot(root, file))) {
    const text = read(name);
    const moved = repoint(text, name, name, named);
    if (moved !== text) next.set(name, /^docs\/(.+\/)?README\.md$/.test(name) ? withoutBareLines(text, moved) : moved);
  }
  // The set grows while it is read, so what a guide brings is moved too.
  for (const name of guides) next.set(newHome(name), repoint(read(name), name, newHome(name), linked));
  const kept = [...guides].map(newHome);
  const taken = kept.filter(name => fs.existsSync(path.join(root, name)));
  if (taken.length) throw new Refusal(`a guide would overwrite ${list(taken)}`);
  return { next, kept };
}

// Tracked files outside the old workflow that still name it once the documents are rewritten.
function leftovers(root, files, next) {
  const tracked = git(root, 'grep', '-l', '-z', '-I', '-F', `${COPY}/`).out.split('\0').filter(Boolean);
  return tracked.filter(name => !name.startsWith(`${COPY}/`) && !name.startsWith(`${OVERLAY}/`) && !HOOK_FILES.includes(name) && !Object.hasOwn(files, name))
    .filter(name => (next.get(name) ?? fs.readFileSync(path.join(root, name), 'utf8')).replaceAll(CHECK, '').includes(`${COPY}/`));
}

function problemKeys(root) {
  return checkDocs(root).filter(({ warning }) => !warning).map(({ file, line, problem }) => ({ key: `${file} ${problem}`, text: `${file}:${line}: ${problem}` }));
}

// Each copy knows how to take out exactly what it put in: files, hooks, its block in git's exclude file and its entry in the machine's list.
function uninstall(root) {
  const result = spawnSync(process.execPath, [path.join(root, INSTALLER), 'disable', root, '--force'], { cwd: path.dirname(root), encoding: 'utf8' });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`.trim();
  if (result.status !== 0 || copiedWorkflow(root)) throw new Stop(`the old workflow could not take itself out:\n${output}`);
}

// The old workflow hid this machine's own settings from git, and its block in the exclude file goes with it.
function hideMachineSettings(root) {
  if (!fs.existsSync(path.join(root, MACHINE_SETTINGS)) || !changedFiles(root).includes(MACHINE_SETTINGS) || git(root, 'ls-files', '--', MACHINE_SETTINGS).out) return;
  const file = path.resolve(root, git(root, 'rev-parse', '--git-path', 'info/exclude').out.trim());
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${MACHINE_SETTINGS}\n`);
}

function apply(root, next) {
  const before = new Set(problemKeys(root).map(({ key }) => key));
  const changes = new Changes();
  try {
    for (const [name, text] of next) changes.write(path.join(root, name), text);
    uninstall(root);
  } catch (error) {
    changes.undo();
    throw error;
  }
  hideMachineSettings(root);
  return problemKeys(root).filter(({ key }) => !before.has(key));
}

function migrate({ project: { root }, args, out }) {
  return answer(out, 'Not migrated', () => {
    if (args.length > 1 || (args[0] && args[0] !== '--apply')) throw new Refusal('usage: arc migrate [--apply]');
    const version = copiedWorkflow(root);
    if (!version) throw new Refusal(`there is no older workflow in ${COPY}/`);
    const files = manifestOf(root);
    const adapted = examine(root, files);
    const { next, kept } = rewrite(root);
    const rest = leftovers(root, files, next);
    const present = Object.keys(files).filter(name => fs.existsSync(path.join(root, name))).length;
    const applying = args[0] === '--apply';
    const found = applying ? apply(root, next) : [];

    const [removed, moved, copied] = applying ? ['Removed', 'Changed', 'Kept'] : ['Would remove', 'Would change', 'Would keep'];
    out(`${removed}: Arcanist ${version}, ${present} files it installed, with its hooks and settings`);
    const edited = [...next.keys()].filter(name => !kept.includes(name));
    if (edited.length) out(`${moved} the links to it in: ${list(edited)}`);
    if (kept.length) out(`${copied} as project documents, for others use them: ${list(kept)}`);
    const own = adapted.filter(name => name.endsWith('.md') && name.startsWith(`${COPY}/`) && !kept.includes(newHome(name)));
    if (own.length) out(`Edited in this project before, so they may hold rules of its own; git keeps them, and what still matters belongs in AGENTS.md or docs/: ${list(own)}`);
    if (rest.length) out(`Left for you to look at, they still name ${COPY}/: ${list(rest)}`);
    if (fs.existsSync(path.join(root, OVERLAY))) out(`Left alone: ${OVERLAY}/, which is the project's own. This version does not read it; move what is worth keeping, then delete it`);
    if (!applying) {
      out(`Untouched: ${CONFIG}, gates.json, scripts/gates.js and every other file`);
      out('Next: show the user this list. After their yes run: migrate --apply');
      return;
    }
    if (fs.existsSync(path.join(root, COPY))) out(`Left alone: ${COPY}/ still holds files that Arcanist did not install`);
    if (found.length) out(`New problems in the documents:\n${found.map(({ text }) => text).join('\n')}`);
    out(`Next: ${found.length ? 'fix those, then ' : ''}run check, show the user the diff and offer to commit it. Open a new session afterwards: this one still has the old hooks and skills`);
  });
}

module.exports = { migrate };
