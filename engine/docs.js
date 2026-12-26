'use strict';

const fs = require('fs');
const path = require('path');
const clients = require('../clients');
const { rows } = require('./roadmap');
const { issues } = require('./issues');

const ROOT_FILES = ['README.md', 'AGENTS.md'];
const MAX_CHARS = 12000;
const LOOKUP_TABLES = new Set(['CODE_MAP.md', 'FEATURES.md', 'METRICS.md', 'ROADMAP.md', 'KNOWN_ISSUES.md', 'open-questions.md']);
const DOC_FOLDERS = new Set(['design', 'technical', 'dev', 'proposal', 'reference']);
const MAX_PARAGRAPH_LINES = 3;
const MAX_PARAGRAPH_CHARS = 400;
const MIN_DUPLICATE_WORDS = 8;
const STATUS_WORDS = /\b(Done|Shipped|Implemented|In progress|Planned)\b/;
const LINK = /\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g;

function markdownUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdownUnder(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

function proseLines(lines) {
  let fenced = false;
  const frontmatterEnd = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  return lines.map((text, index) => {
    if (frontmatterEnd > 0 && index <= frontmatterEnd) return null;
    if (/^\s*(```|~~~)/.test(text)) {
      fenced = !fenced;
      return null;
    }
    return fenced ? null : text;
  });
}

function slug(heading) {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/ /g, '-');
}

function headingSlugs(lines) {
  const counts = new Map();
  const slugs = new Set();
  for (const text of proseLines(lines)) {
    const heading = text?.match(/^#{1,6}\s+(.*?)\s*#*\s*$/);
    if (!heading) continue;
    const base = slug(heading[1]);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    slugs.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return slugs;
}

function linkProblem(file, link, slugCache) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(link)) return null;
  const [rawPath, anchor] = link.split('#');
  const target = rawPath ? path.resolve(path.dirname(file), decodeURIComponent(rawPath)) : file;
  if (!fs.existsSync(target)) return `broken link: ${link}`;
  if (!anchor || !target.endsWith('.md') || fs.statSync(target).isDirectory()) return null;
  if (!slugCache.has(target)) slugCache.set(target, headingSlugs(fs.readFileSync(target, 'utf8').split(/\r?\n/)));
  return slugCache.get(target).has(decodeURIComponent(anchor).toLowerCase()) ? null : `broken anchor: ${link}`;
}

function isProse(text) {
  const trimmed = text.trim();
  return trimmed !== '' && !/^(#|\||[-*+]\s|\d+[.)]\s|>|<!--|<\/?\w|---|\*\*\*)/.test(trimmed) && !/^\s{2,}/.test(text);
}

function checkParagraphs(lines, report) {
  let start = -1;
  let block = [];
  const flush = () => {
    const chars = block.join(' ').length;
    if (block.length > MAX_PARAGRAPH_LINES || chars > MAX_PARAGRAPH_CHARS) report(start + 1, `paragraph too long: ${block.length} lines, ${chars} chars`);
    block = [];
  };
  proseLines(lines).forEach((text, index) => {
    if (text === null || !isProse(text)) return flush();
    if (block.length === 0) start = index;
    block.push(text.trim());
  });
  flush();
}

function checkIndex(lines, report) {
  proseLines(lines).forEach((text, index) => {
    const trimmed = text?.trim();
    if (!trimmed || /^(#|\|)/.test(trimmed)) return;
    if (!/\]\(/.test(trimmed)) report(index + 1, 'index holds a fact: README.md is links only');
  });
}

function checkStatusWords(lines, report) {
  proseLines(lines).forEach((text, index) => {
    const bare = text?.replace(/`[^`]*`/g, '');
    const hit = bare && STATUS_WORDS.exec(bare);
    if (hit) report(index + 1, `status word in design: "${hit[1]}" — status lives in ROADMAP.md`);
  });
}

function sentences(lines) {
  const found = [];
  proseLines(lines).forEach((text, index) => {
    // A TODO that `add` wrote reads the same in every new item, and `schedule` asks for it to be filled in.
    if (!text || /^\s*(#|\||Pillar:)|\bTODO\b/.test(text)) return;
    const plain = text
      .replace(/^\s*([-*+]|\d+[.)])\s+/, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`]/g, '');
    for (const part of plain.split(/(?<=[.;!?])\s+/)) {
      const words = part.toLowerCase().match(/[\p{L}\p{N}-]+/gu) || [];
      if (words.length >= MIN_DUPLICATE_WORDS) found.push({ key: words.join(' '), line: index + 1 });
    }
  });
  return found;
}

function locationProblems(root, text) {
  const problems = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const value = /^\s*-\s*\*\*Location:\*\*\s*(.*)$/.exec(line)?.[1];
    if (!value) return;
    for (const token of value.split(/[;,]\s*/)) {
      const candidate = token.trim().replace(/`/g, '').replace(/:\d+(-\d+)?$/, '');
      if (!/[/.]/.test(candidate) || /\s/.test(candidate)) continue;
      if (!fs.existsSync(path.join(root, candidate))) problems.push({ line: index + 1, problem: `issue location missing: ${candidate}` });
    }
  });
  return problems;
}

function checkIds(root, report) {
  const roadmapFile = path.join(root, 'docs', 'dev', 'ROADMAP.md');
  const roadmap = fs.existsSync(roadmapFile) ? rows(fs.readFileSync(roadmapFile, 'utf8')) : [];
  const inRoadmap = new Set(roadmap.map(r => r.id));
  const files = new Map();
  const roots = [path.join(root, 'docs', 'design'), path.join(root, 'docs', 'technical'), path.join(root, 'docs', 'dev')];
  for (const file of roots.flatMap(markdownUnder)) {
    const id = /^(DS|TC|FT|PR)-\d+(?=_.+\.md$)/.exec(path.basename(file))?.[0];
    if (!id) continue;
    const expected = id.startsWith('DS-') ? 'design' : id.startsWith('TC-') ? 'technical' : id.startsWith('FT-') ? 'design' : 'dev';
    if (!file.startsWith(path.join(root, 'docs', expected) + path.sep)) report(file, 1, `${id} belongs in docs/${expected}`);
    if (files.has(id)) report(file, 1, `duplicate specification ${id}: ${path.relative(root, files.get(id))}`);
    else files.set(id, file);
  }
  for (const [id, file] of files) if (!inRoadmap.has(id)) report(file, 1, `${id} has no roadmap row`);
  const issuesFile = path.join(root, 'docs', 'dev', 'KNOWN_ISSUES.md');
  const findings = new Set(fs.existsSync(issuesFile) ? issues(fs.readFileSync(issuesFile, 'utf8')).map(entry => entry.id) : []);
  for (const row of roadmap) {
    if (/^[DG]\d+$/.test(row.id)) {
      if (row.section === 'Done') {
        if (findings.has(row.id)) report(roadmapFile, row.index + 1, `${row.id} finding entry not removed after Done`);
      } else if (!findings.has(row.id)) report(roadmapFile, row.index + 1, `${row.id} missing finding entry in KNOWN_ISSUES.md`);
      continue;
    }
    if (files.has(row.id)) continue;
    if (row.id.startsWith('RF-') || ((row.id.startsWith('PR-') || row.id.startsWith('DS-') || row.id.startsWith('TC-')) && row.status === 'Done')) continue;
    report(roadmapFile, row.index + 1, `${row.id} has no file`);
  }
  for (const file of markdownUnder(path.join(root, 'docs', 'dev')).filter(file => /^PL-\d+[a-z]?_.+\.md$/.test(path.basename(file)))) {
    fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, index) => {
      const value = /^\s*-?\s*\*\*Roadmap:\*\*\s*(.*)$/.exec(line)?.[1];
      if (!value || /^`?none`?\.?$/i.test(value)) return;
      const targets = value.match(/\b(?:(?:DS|TC|RF|PR|FT)-\d+|[DG]\d+)\b/g) || [];
      if (targets.length === 0) report(file, index + 1, `unsupported plan roadmap target: ${value}`);
      for (const target of targets) if (!inRoadmap.has(target)) report(file, index + 1, `plan target ${target} has no roadmap row`);
    });
  }
  const allowed = new Set(['DS', 'TC', 'PR', 'RF', 'OQ']);
  if (roadmap.some(row => row.id.startsWith('FT-')) || fs.existsSync(path.join(root, 'docs', 'spec'))) allowed.add('FT');
  if (fs.existsSync(roadmapFile)) fs.readFileSync(roadmapFile, 'utf8').split(/\r?\n/).forEach((line, index) => {
    const counters = /<!--\s*next-ids:([^>]*)-->/.exec(line)?.[1];
    if (!counters) return;
    const seen = new Set();
    for (const token of counters.trim().split(/\s+/)) {
      const match = /^([A-Z]+)([1-9]\d*)$/.exec(token);
      if (!match || !allowed.has(match[1])) report(roadmapFile, index + 1, `unsupported roadmap counter ${match?.[1] || token}`);
      else if (seen.has(match[1])) report(roadmapFile, index + 1, `duplicate roadmap counter ${match[1]}`);
      if (match) seen.add(match[1]);
    }
  });
}

function checkQuestions(root, files, report) {
  const questionsFile = path.join(root, 'docs', 'design', 'open-questions.md');
  const open = new Set(fs.existsSync(questionsFile) ? [...fs.readFileSync(questionsFile, 'utf8').matchAll(/^\|\s*(OQ-\d+)\s*\|/gm)].map(m => m[1]) : []);
  for (const file of files) {
    if (file === questionsFile) continue;
    fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, index) => {
      for (const [id] of line.matchAll(/\bOQ-\d+\b/g)) if (!open.has(id)) report(file, index + 1, `${id} is not an open question`);
    });
  }
}

// `.docs-ignore`: a folder per line is skipped; `long <file>` keeps every check but the length limit.
function docsIgnore(docs) {
  const file = path.join(docs, '.docs-ignore');
  if (!fs.existsSync(file)) return { dirs: [], long: new Set(), migrating: false };
  const entries = fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  return {
    migrating: entries.includes('migrating'),
    dirs: entries.filter(e => !e.startsWith('long ') && e !== 'migrating').map(dir => path.join(docs, dir) + path.sep),
    long: new Set(entries.filter(e => e.startsWith('long ')).map(e => path.join(docs, e.slice(5).trim()))),
  };
}

function docFiles(root) {
  const docs = path.join(root, 'docs');
  const ignored = docsIgnore(docs).dirs;
  const checked = markdownUnder(docs).filter(file => !ignored.some(dir => file.startsWith(dir)));
  return [...ROOT_FILES.map(name => path.join(root, name)).filter(f => fs.existsSync(f)), ...checked];
}

function checkDevLayout(root, reportAt) {
  const dev = path.join(root, 'docs', 'dev');
  if (!fs.existsSync(dev)) return;
  const allowed = new Set(['README.md', 'ROADMAP.md', 'KNOWN_ISSUES.md', 'METRICS.md']);
  const hint = 'dev layout: only README, ROADMAP, KNOWN_ISSUES, METRICS, PL-NNN and PR-N files; quote evidence inline, git keeps history, findings go to KNOWN_ISSUES.md';
  for (const entry of fs.readdirSync(dev, { withFileTypes: true })) {
    if (entry.isFile() && (allowed.has(entry.name) || /^(?:PL-\d{3}[a-z]?|PR-\d+)_\w[\w-]*\.md$/.test(entry.name))) continue;
    reportAt(path.join(dev, entry.name), 1, hint);
  }
}

function checkFolders(docs, reportAt) {
  if (!fs.existsSync(docs)) return;
  for (const entry of fs.readdirSync(docs, { withFileTypes: true })) {
    if (entry.isDirectory() && !DOC_FOLDERS.has(entry.name)) reportAt(path.join(docs, entry.name), 1, `unknown docs folder: move into ${[...DOC_FOLDERS].join(', ')}`);
  }
}

function checkNodes(root, files, inbound, reportAt) {
  const nodeDirs = ['design', 'technical'].map(dir => path.join(root, 'docs', dir) + path.sep);
  for (const file of files) {
    if (!nodeDirs.some(dir => file.startsWith(dir)) || path.basename(file) === 'README.md') continue;
    if (!/^Up:/m.test(fs.readFileSync(file, 'utf8'))) reportAt(file, 1, 'node has no Up: link to its parent index');
    if (!inbound.has(file)) reportAt(file, 1, 'orphan node: no document links here');
  }
}

function codeMapIndex(root) {
  return path.join(root, 'docs', 'technical', 'CODE_MAP.md');
}

function codeMapModules(root) {
  const index = codeMapIndex(root);
  if (!fs.existsSync(index)) return [];
  const modules = [];
  let column = -1;
  let mapColumn = -1;
  fs.readFileSync(index, 'utf8').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim().startsWith('|')) {
      column = -1;
      return;
    }
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    if (column === -1) {
      column = cells.findIndex(c => /^path/i.test(c));
      mapColumn = cells.findIndex(c => /^map$/i.test(c));
      return;
    }
    if (cells.every(c => /^:?-+:?$/.test(c))) return;
    const prefixes = (cells[column] || '').split(/[,;]/).map(p => p.replaceAll('`', '').trim()).filter(Boolean);
    const link = new RegExp(LINK.source).exec(cells[mapColumn] || '')?.[1];
    const map = link ? path.posix.join('docs/technical', link) : null;
    modules.push({ module: cells[0].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'), prefixes, map, line: i + 1 });
  });
  return modules;
}

function checkCodeMap(root, reportAt) {
  for (const { prefixes, line } of codeMapModules(root)) {
    for (const prefix of prefixes) {
      if (!fs.existsSync(path.join(root, prefix))) reportAt(codeMapIndex(root), line, `code map prefix missing: ${prefix}`);
    }
  }
}

function featureRegistry(root) {
  return path.join(root, 'docs', 'technical', 'FEATURES.md');
}

function featureRows(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const cells = /^\|\s*([A-Z]{2}-\d{2})\s*\|/.test(line) ? line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()) : null;
    if (cells) found.push({ id: cells[0], roadmap: cells[cells.length - 1], index });
  });
  return found;
}

function checkFeatures(root, reportAt) {
  const file = featureRegistry(root);
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const retired = new Set(/^IDs:.*Retired:([^.]*)\./m.exec(text)?.[1].match(/[A-Z]{2}-\d{2}/g) || []);
  const roadmapFile = path.join(root, 'docs', 'dev', 'ROADMAP.md');
  const roadmap = fs.existsSync(roadmapFile) ? rows(fs.readFileSync(roadmapFile, 'utf8')) : [];
  const open = new Set(roadmap.filter(r => r.section !== 'Done' && r.status !== 'Done').map(r => r.id));
  const seen = new Set();
  for (const { id, roadmap: cell, index } of featureRows(text)) {
    if (seen.has(id)) reportAt(file, index + 1, `duplicate feature ${id}`);
    if (retired.has(id)) reportAt(file, index + 1, `${id} is retired and never reused`);
    seen.add(id);
    for (const ref of cell.match(/\b(?:DS|TC|RF|PR)-\d+\b|\b[DG]\d+\b/g) || []) {
      if (!open.has(ref)) reportAt(file, index + 1, `${id} roadmap ref ${ref} is not an open roadmap row`);
    }
  }
}

function checkClients(root, reportAt) {
  for (const client of Object.values(clients)) {
    for (const { file, problem } of client.docProblems?.(root) ?? []) reportAt(path.join(root, file), 1, problem);
  }
}

function hasCode(text) {
  const upLine = text.split(/\r?\n/).find(l => /^Up:/.test(l)) || '';
  return /(?:^|·\s*)Code:\s*(?:\[[^\]]+\]\([^)]+\)|none\b)/i.test(upLine);
}

function hasChanges(text) {
  const upLine = text.split(/\r?\n/).find(l => /^Up:/.test(l)) || '';
  return /(?:^|·\s*)Changes:\s*\[[^\]]+\]\([^)]+\)/.test(upLine);
}

function specFiles(root) {
  const found = new Map();
  for (const file of ['design', 'technical'].flatMap(dir => markdownUnder(path.join(root, 'docs', dir)))) {
    const id = /^(DS|TC)-\d+(?=_)/.exec(path.basename(file))?.[0];
    if (id) found.set(id, file);
  }
  return found;
}

function checkSpecCode(root, reportAt) {
  const roadmapFile = path.join(root, 'docs', 'dev', 'ROADMAP.md');
  if (!fs.existsSync(roadmapFile)) return;
  const roadmapRows = rows(fs.readFileSync(roadmapFile, 'utf8'));
  const done = new Set(roadmapRows.filter(r => r.status === 'Done').map(r => r.id));
  const { migrating } = docsIgnore(path.join(root, 'docs'));
  for (const [id, file] of specFiles(root)) {
    if (done.has(id)) {
      reportAt(file, 1, `${id} is Done but intent remains`, migrating);
    } else if (!hasChanges(fs.readFileSync(file, 'utf8'))) {
      reportAt(file, 1, `${id} intent has no Changes: link to its system doc`, migrating);
    }
  }
  const checkedSystemDocs = new Set();
  for (const row of roadmapRows) {
    if (row.status !== 'Done' || !/^(DS|TC)-\d+$/.test(row.id)) continue;
    const featureCell = row.cells[row.columns.indexOf('Feature')] || '';
    for (const match of featureCell.matchAll(LINK)) {
      const rawPath = match[1].split('#')[0];
      if (!rawPath || /^[a-z][a-z0-9+.-]*:/i.test(rawPath)) continue;
      const target = path.resolve(path.dirname(roadmapFile), decodeURIComponent(rawPath));
      if (checkedSystemDocs.has(target) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) continue;
      if (/^(?:DS|TC)-\d+_/.test(path.basename(target))) continue;
      checkedSystemDocs.add(target);
      if (!hasCode(fs.readFileSync(target, 'utf8'))) {
        reportAt(target, 1, 'system doc has no Code: add Code: <module link> or Code: none to its Up: line');
      }
    }
  }
}

function checkDocs(root) {
  const docs = path.join(root, 'docs');
  const designDir = path.join(docs, 'design') + path.sep;
  const files = docFiles(root);
  const { long, migrating } = docsIgnore(docs);
  const slugCache = new Map();
  const problems = [];
  const rel = file => path.relative(root, file).split(path.sep).join('/');
  const reportAt = (file, line, problem, warning = false) => problems.push({ file: rel(file), line, problem, ...(warning ? { warning: true } : {}) });
  const seen = new Map();
  const inbound = new Set();

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const report = (line, problem) => reportAt(file, line, problem);
    const name = path.basename(file);
    proseLines(lines).forEach((line, index) => {
      if (line === null) return;
      for (const match of line.replace(/`[^`]*`/g, '').matchAll(LINK)) {
        const problem = linkProblem(file, match[1], slugCache);
        if (problem) report(index + 1, problem);
        const target = match[1].split('#')[0];
        if (target && !/^[a-z][a-z0-9+.-]*:/i.test(target)) {
          const resolved = path.resolve(path.dirname(file), decodeURIComponent(target));
          if (resolved !== file) inbound.add(resolved);
        }
      }
    });
    const workFile = /^(PL|PR)-/.test(name);
    // Reference material came from outside, so its wording is not the project's to change.
    const ownStyle = workFile || file.startsWith(path.join(docs, 'reference') + path.sep);
    if (!ownStyle) checkParagraphs(lines, report);
    const lookupTable = LOOKUP_TABLES.has(name);
    if (text.length > MAX_CHARS && !lookupTable && !workFile && !long.has(file)) reportAt(file, 1, `${text.length} chars: split into sub-files (limit ${MAX_CHARS})`, migrating);
    if (name === 'README.md' && file.startsWith(docs + path.sep)) checkIndex(lines, report);
    if (file.startsWith(designDir)) checkStatusWords(lines, report);
    if (name === 'KNOWN_ISSUES.md') for (const p of locationProblems(root, text)) report(p.line, p.problem);
    if (!ownStyle && name !== 'METRICS.md') {
      for (const { key, line } of sentences(lines)) {
        const first = seen.get(key);
        if (first && first.file !== file) report(line, `duplicate sentence, first in ${rel(first.file)}:${first.line}`);
        else if (!first) seen.set(key, { file, line });
      }
    }
  }
  checkFolders(docs, reportAt);
  checkNodes(root, files, inbound, reportAt);
  checkCodeMap(root, reportAt);
  checkFeatures(root, reportAt);
  checkSpecCode(root, reportAt);
  checkClients(root, reportAt);
  checkDevLayout(root, reportAt);
  checkIds(root, reportAt);
  checkQuestions(root, files, reportAt);
  return problems;
}

module.exports = { checkDocs, codeMapModules, docFiles, specFiles, LINK };
