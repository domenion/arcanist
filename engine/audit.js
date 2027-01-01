'use strict';

const fs = require('fs');
const path = require('path');
const { fileItem } = require('./add');
const { ask } = require('./agents');
const { Changes } = require('./changes');
const { git, treeState, diffState } = require('./git');
const { ROADMAP, ISSUES } = require('./ids');
const { issues } = require('./issues');
const { Refusal, Stop, answer, clip, read } = require('./job');
const { addRow, costSince, today } = require('./metrics');
const { note, readNotes } = require('./notes');
const { rows } = require('./roadmap');
const { TEST, inside, trackedCode, documents, scan, untested } = require('./scan');

const USAGE = 'usage: arc audit [<folder> | --file <numbers> | --file all | --file none]';
const METRICS = 'docs/dev/METRICS.md';
// About what one agent can read well in one go.
const MAX_FILES = 60;
const MAX_CHARS = 300000;
const MIN_FILES = 3;
const COMMITS = 30;
const SUGGESTED = 4;
const EXAMPLES = 3;
const HINTS = 60;
const FINDING = /^\s*[-*]\s*\[\s*(high|medium|low)\s*\]\s*(RF|G|D)\s*\|([^|]+)\|([^|]+)\|(.+)$/gim;
const REPLY_CHARS = 300;

function where({ file, line }) {
  return line ? `${file}:${line}` : file;
}

function describe(finding) {
  return `${where(finding)}${finding.detail ? ` — ${finding.detail}` : ''}`;
}

function sizeOf(root, names) {
  return names.reduce((sum, name) => sum + fs.statSync(path.join(root, name)).size, 0);
}

function fits(root, names) {
  return names.length <= MAX_FILES && sizeOf(root, names) <= MAX_CHARS;
}

// The largest folders under `area` that one agent can read; a folder's own files next to larger ones are left to the folder's name.
function split(root, names, area) {
  const own = names.filter(name => inside(name, area));
  if (own.length === 0) return [];
  if (area !== '.' && fits(root, own)) return [{ area, files: own }];
  const depth = area === '.' ? 0 : area.split('/').length;
  const folders = [...new Set(own.map(name => name.split('/')).filter(parts => parts.length > depth + 1).map(parts => parts.slice(0, depth + 1).join('/')))];
  return folders.flatMap(folder => split(root, names, folder));
}

// Drift gathers where many jobs passed, so the areas that recent commits touched most come first.
function suggest(root, names, findings) {
  const commits = git(root, 'log', `-${COMMITS}`, '--name-only', '--relative', '--format=%x00').out.split('\0').slice(1).map(text => text.split('\n').filter(Boolean));
  return split(root, names, '.')
    .filter(({ files }) => files.length >= MIN_FILES)
    .map(({ area, files }) => ({
      area,
      files: files.length,
      touched: commits.filter(changed => changed.some(name => inside(name, area))).length,
      found: findings.filter(({ file }) => inside(file, area)).length,
    }))
    .sort((a, b) => (b.touched + b.found) - (a.touched + a.found) || b.files - a.files)
    .slice(0, SUGGESTED)
    .map(({ area, files, touched, found }) => `  ${area} — ${files} files, in ${touched} of the last ${commits.length} commits${found ? `, ${found} finding(s) above` : ''}`);
}

function overview(root, out) {
  const findings = scan(root);
  for (const kind of new Set(findings.map(finding => finding.kind))) {
    const own = findings.filter(finding => finding.kind === kind);
    out(`${kind}: ${own.length}`);
    for (const finding of own.slice(0, EXAMPLES)) out(`  ${describe(finding)}`);
    if (own.length > EXAMPLES) out(`  … ${own.length - EXAMPLES} more`);
  }
  if (findings.length === 0) out('The scan found nothing.');
  const lasting = documents(root).filter(name => /^docs\/(design|technical|proposal)\//.test(name));
  const [code, docs] = [suggest(root, trackedCode(root), findings), suggest(root, lasting, findings)];
  if (code.length) out(`Code worth an audit, the most changed first:\n${code.join('\n')}`);
  if (docs.length) out(`Documents:\n${docs.join('\n')}`);
  out('Nothing is changed. The scan costs nothing; auditing one folder is one agent run.');
  out('Next: show the user this in a few lines and ask which folder to audit, then run: audit <folder>, in the background where you can');
}

function areaOf(root, arg) {
  const area = path.relative(root, path.resolve(root, arg)).split(path.sep).join('/') || '.';
  const full = path.join(root, area);
  if (area === '..' || area.startsWith('../') || path.isAbsolute(area) || !fs.existsSync(full) || !fs.statSync(full).isDirectory()) throw new Refusal(`${arg} is not a folder in this project`);
  const isDocs = inside(area, 'docs');
  const names = isDocs ? documents(root) : trackedCode(root);
  const files = names.filter(name => inside(name, area));
  if (files.length === 0) throw new Refusal(`${area} holds no ${isDocs ? 'documents' : 'code'} that git tracks`);
  if (!fits(root, files)) {
    const parts = split(root, names, area).map(part => `${part.area} (${part.files.length})`);
    throw new Refusal(`${area} is too much for one audit: ${files.length} files, ${Math.round(sizeOf(root, files) / 1000)}k characters; at most ${MAX_FILES} and ${MAX_CHARS / 1000}k. Take a part: ${parts.join(', ') || 'none of its folders fits either; move files into folders first'}`);
  }
  return { area, isDocs, files };
}

function languageOf(name) {
  return path.posix.extname(name).replace(/^\.(m|c)?(j|t)sx?$/, '.js');
}

function bullets(title, lines) {
  return lines.length ? `${title}\n${lines.map(line => `- ${line}`).join('\n')}` : '';
}

function brief(root, { area, isDocs, files }) {
  const lengths = files.map(name => `${name} (${read(path.join(root, name)).split('\n').length} lines)`);
  const stems = files.map(name => path.posix.basename(name).replace(/(_test|[._-](test|spec))?\.[^.]+$/, '').toLowerCase()).filter(stem => stem.length > 3);
  const languages = new Set(files.map(languageOf));
  const tests = isDocs ? [] : trackedCode(root).filter(name => TEST.test(name) && !files.includes(name) && languages.has(languageOf(name)) && stems.some(stem => path.posix.basename(name).toLowerCase().includes(stem)));
  const about = isDocs ? [] : documents(root).filter(name => !name.startsWith('docs/dev/') && read(path.join(root, name)).includes(area));
  const known = [
    ...rows(read(path.join(root, ROADMAP))).filter(row => row.status !== 'Done' && row.id.startsWith('RF-')).map(row => `${row.id} ${row.cells[row.columns.indexOf('Feature')]}`),
    ...issues(read(path.join(root, ISSUES))).map(entry => `${entry.id} ${entry.title}`),
  ];
  return [
    `Audit ${area} in the current folder.`,
    bullets('Its files:', lengths),
    bullets('Tests that go with it:', tests),
    bullets('Documents that name it:', about),
    bullets('A script found:', scan(root).filter(({ file }) => inside(file, area)).slice(0, HINTS).map(finding => `${finding.kind}: ${describe(finding)}`)),
    isDocs ? '' : bullets('Files that no test names, which may be right:', untested(root, area).slice(0, HINTS)),
    bullets('Already known, leave out:', known),
  ].filter(Boolean).join('\n\n');
}

function readFindings(root, text) {
  const body = text.split(/^\W*FINDINGS:\W*$/im)[1];
  const all = [...(body ?? '').matchAll(FINDING)].map(([, severity, type, place, problem, remedy]) => {
    const [, file, line] = /^(.*?)(?::(\d+)(?:-\d+)?)?$/.exec(place.replaceAll('`', '').trim());
    return { severity: severity.toLowerCase(), type: type.toUpperCase(), file, line: line ? Number(line) : null, problem: problem.trim(), remedy: remedy.trim() };
  });
  if (body === undefined || (all.length === 0 && !/^\W*none\b/im.test(body))) throw new Stop(`the auditor gave no list of findings: ${clip(text.trim(), REPLY_CHARS)}`);
  // A finding about a file that does not exist was not read there.
  return all.filter(({ file }) => /^[^/~]/.test(file) && !file.split('/').includes('..') && fs.existsSync(path.join(root, file)));
}

function inspect(root, arg, out, client) {
  const target = areaOf(root, arg);
  const began = new Date().toISOString();
  const before = treeState(root);
  const reply = ask(root, 'reviewer', { brief: brief(root, target), instructions: 'auditor', client }, out);
  const changed = diffState(before, treeState(root));
  if (changed.length) throw new Stop(`${changed.join(', ')} changed while the auditor (${reply.name}) worked, so its findings do not count. Show the user the change, and undo it unless they want it`);
  const findings = readFindings(root, reply.text);
  const cost = costSince(root, began);
  note(root, notes => { notes.audit = { area: target.area, files: target.files.length, cost, findings }; });
  out(`Audited: ${target.area}, ${target.files.length} files; cost: ${cost}`);
  findings.forEach((finding, i) => out(`${i + 1}. [${finding.severity}] ${finding.type} ${where(finding)} — ${finding.problem}\n   ${finding.remedy}`));
  if (findings.length === 0) out('Nothing worth a job.');
  out(findings.length
    ? 'Next: look at what you doubt, then show the user the numbered list with your advice and ask which to keep. Run: audit --file <numbers>, or --file none. Fix nothing now'
    : 'Next: run: audit --file none, which records the audit');
}

function itemOf({ severity, type, problem, remedy, ...place }) {
  if (type === 'RF') return { type, title: `${problem} (\`${place.file}\`): ${remedy}`, options: {} };
  return { type, title: clip(problem, 90), options: {}, details: { severity: severity[0].toUpperCase() + severity.slice(1), location: where(place), expected: remedy, description: problem } };
}

function chosen(args, findings) {
  if (args.length === 1 && args[0] === 'none') return [];
  if (args.length === 1 && args[0] === 'all') return findings;
  const numbers = [...new Set(args.flatMap(arg => arg.split(',')).filter(Boolean))];
  const wrong = numbers.filter(number => !/^\d+$/.test(number) || !findings[number - 1]);
  if (numbers.length === 0) throw new Refusal(USAGE);
  if (wrong.length) throw new Refusal(`the last audit has no finding ${wrong.join(', ')}; it has ${findings.length}`);
  return numbers.map(number => findings[number - 1]);
}

function file(root, args, out) {
  const { audit } = readNotes(root);
  if (!audit) throw new Refusal('no audit is waiting: run audit <folder> first');
  const kept = chosen(args, audit.findings);
  const changes = new Changes();
  try {
    for (const finding of kept) {
      const item = itemOf(finding);
      const { id } = fileItem(root, item, changes);
      out(`${id} ${item.title}`);
    }
    const metrics = path.join(root, METRICS);
    changes.write(metrics, addRow(read(metrics), [today(), `Audit ${audit.area}`, 'audit', '—', audit.files, 0, audit.cost, `${kept.length} of ${audit.findings.length} kept`, '—']));
  } catch (error) {
    changes.undo();
    throw error;
  }
  note(root, notes => { delete notes.audit; });
  out(`Recorded the audit of ${audit.area}: ${kept.length} of ${audit.findings.length} kept`);
  out(`Next: ${kept.length ? 'run check, and tell the user which one you would do first: a D or G with start <ID>, an RF with schedule <ID>' : 'tell the user it is recorded'}. Leave the documents uncommitted: the next job commits them`);
}

function audit({ project: { root }, args, out, client }) {
  return answer(out, 'Not audited', () => {
    if (args.length === 0) return overview(root, out);
    if (args[0] === '--file') return file(root, args.slice(1), out);
    if (args.length > 1 || args[0].startsWith('-')) throw new Refusal(USAGE);
    return inspect(root, args[0], out, client);
  });
}

module.exports = { audit };
