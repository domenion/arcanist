'use strict';

const fs = require('fs');
const path = require('path');
const { RUNNER } = require('./check');
const { checkDocs, codeMapModules, docFiles, LINK } = require('./docs');
const { git } = require('./git');
const { read } = require('./job');

const CODE = /\.(ts|tsx|mts|js|jsx|mjs|cjs|go|cs|gd|py|rs|java|kt|swift|rb|php|vue|svelte)$/;
const NOT_OWN = /(^|\/)(node_modules|dist|build|out|vendor|coverage|generated|\.arcanist|\.claude|\.agents|\.codex)\/|\.(d\.ts|min\.js|pb\.go|gen\.go)$/;
const TEST = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[a-z]+$|_test\.go$/;
const NO_LOGIC = /(^|\/)(dtos?|ports|types|constants|configs?|migrations)\/|(^|\/)index\.[a-z]+$|\.config\.[a-z]+$/;
const ITEM_ID = /\b(?:PL|DS|TC|RF|PR|OQ)-\d+\b/;
const PATH_TOKEN = /`([^`\s*<>]+\/[^`\s*<>]*)`/g;
const MAX_LINES = 400;
const MAX_TEST_LINES = 800;

function inside(name, area) {
  return area === '.' || name === area || name.startsWith(`${area}/`);
}

function trackedCode(root) {
  return git(root, 'ls-files', '-z').out.split('\0').filter(name => CODE.test(name) && !NOT_OWN.test(name) && !name.startsWith('docs/') && name !== RUNNER && fs.existsSync(path.join(root, name)));
}

// Backticked paths of a document. Only those whose first folder exists are paths of this project.
function pathsIn(root, text) {
  return text.split(/\r?\n/).flatMap((line, index) => [...line.matchAll(PATH_TOKEN)]
    .map(([, token]) => ({ name: token.replace(/:\d+(-\d+)?$/, '').replace(/^\.\//, '').replace(/\/$/, ''), line: index + 1 }))
    .filter(({ name }) => /^[^/.]|^\.[^./]/.test(name) && fs.existsSync(path.join(root, name.split('/')[0]))));
}

function linksIn(root, doc) {
  return [...read(path.join(root, doc)).matchAll(LINK)].map(([, href]) => href.split('#')[0])
    .filter(href => href && !/^[a-z][a-z0-9+.-]*:/i.test(href))
    .map(href => path.posix.normalize(path.posix.join(path.posix.dirname(doc), decodeURIComponent(href))).replace(/\/$/, ''));
}

function documents(root) {
  return docFiles(root).map(file => path.relative(root, file).split(path.sep).join('/')).filter(name => name.startsWith('docs/'));
}

function unmappedFolders(root, source) {
  const modules = codeMapModules(root);
  if (modules.length === 0) return [];
  const maps = documents(root).filter(name => /^docs\/technical\/code-map[-/]/.test(name));
  const mapped = [...modules.flatMap(({ prefixes }) => prefixes.map(prefix => prefix.replace(/\/$/, ''))), ...maps.flatMap(map => [...linksIn(root, map), ...pathsIn(root, read(path.join(root, map))).map(({ name }) => name)])];
  const folders = [...new Set(source.map(name => path.posix.dirname(name)))].filter(folder => folder !== '.');
  return folders.filter(folder => !mapped.some(name => inside(folder, name) || inside(name, folder))).map(folder => ({ kind: 'folder without a code map entry', file: folder }));
}

function perFile(root, files, isTest) {
  const limit = isTest ? MAX_TEST_LINES : MAX_LINES;
  return files.flatMap(file => {
    const lines = read(path.join(root, file)).split('\n');
    const id = lines.findIndex(line => ITEM_ID.test(line));
    return [
      ...(lines.length > limit ? [{ kind: isTest ? 'long test file' : 'long file', file, detail: `${lines.length} lines` }] : []),
      ...(id === -1 ? [] : [{ kind: 'item ID in code', file, line: id + 1, detail: ITEM_ID.exec(lines[id])[0] }]),
    ];
  });
}

// What a script can tell for free. Each finding: kind, file, and a line and detail when there is one.
function scan(root) {
  const code = trackedCode(root);
  const [tests, source] = [code.filter(name => TEST.test(name)), code.filter(name => !TEST.test(name))];
  const stale = documents(root).filter(name => name.startsWith('docs/technical/')).flatMap(doc => pathsIn(root, read(path.join(root, doc)))
    .filter(({ name }) => !fs.existsSync(path.join(root, name)))
    .map(({ name, line }) => ({ kind: 'document names a missing path', file: doc, line, detail: name })));
  return [
    ...checkDocs(root).map(({ file, line, problem }) => ({ kind: 'documents check', file, line, detail: problem })),
    ...stale,
    ...unmappedFolders(root, source),
    ...perFile(root, source, false),
    ...perFile(root, tests, true),
  ];
}

// Only a hint: wiring and markup are meant to stay untested, so this goes to the auditor and never to the user.
function untested(root, area) {
  const code = trackedCode(root);
  const corpus = code.filter(name => TEST.test(name)).map(name => `${name}\n${read(path.join(root, name))}`).join('\n').toLowerCase();
  return code.filter(name => inside(name, area) && !TEST.test(name) && !NO_LOGIC.test(name) && !corpus.includes(path.posix.basename(name).replace(/\.[^.]+$/, '').toLowerCase()));
}

module.exports = { TEST, inside, trackedCode, documents, scan, untested };
