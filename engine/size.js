'use strict';

const fs = require('fs');
const path = require('path');
const { codeMapModules } = require('./docs');

const SIZES = [
  { size: 'S', files: 6, modules: 1 },
  { size: 'M', files: 30, modules: 4 },
  { size: 'L', files: 99, modules: 9 },
];
// Up to about here, a session that has read the code builds for fewer tokens than a fresh agent that reads it again.
const LIGHT_FILES = 10;
const DATA_FILE =/(^|\/)data\/.+\.json$/;
const DATA_WEIGHT = 0.2;

function matches(patterns, file) {
  return (patterns ?? []).some(pattern => new RegExp(pattern).test(file));
}

// The same reading of gates.json as the project's gate runner, for files that have not changed yet.
function riskOf(root, files) {
  const file = path.join(root, 'gates.json');
  const { risk = {}, everything } = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (files.some(name => matches(risk.high, name) || matches(everything, name))) return 'high';
  return risk.low && files.every(name => name.endsWith('.md') || matches(risk.low, name)) ? 'low' : 'medium';
}

// The longest code-map prefix owns the file.
function moduleOf(file, modules) {
  const owners = modules.flatMap(({ module, prefixes }) => prefixes.map(prefix => ({ module, prefix: prefix.replace(/\/$/, '') })))
    .filter(({ prefix }) => file === prefix || file.startsWith(`${prefix}/`))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  return owners[0]?.module ?? `${file.split('/')[0]} (not in the code map)`;
}

// A job edits its documents as a matter of course, so they count only when it edits nothing else.
function sizeOf(root, files, changesInterface) {
  const map = codeMapModules(root);
  const outsideDocs = files.filter(file => !file.startsWith('docs/'));
  const counted = outsideDocs.length ? outsideDocs : files;
  const modules = new Map();
  for (const name of counted.map(file => moduleOf(file, map))) modules.set(name, (modules.get(name) ?? 0) + 1);
  const data = counted.filter(file => DATA_FILE.test(file)).length;
  const weight = counted.length - data + Math.ceil(data * DATA_WEIGHT);
  const risk = riskOf(root, files);
  const fits = SIZES.find(limit => weight <= limit.files && modules.size <= limit.modules)?.size ?? 'XL';
  const size = fits === 'S' && (changesInterface || risk === 'high') ? 'M' : fits;
  return { size, risk, modules, light: size === 'M' && weight <= LIGHT_FILES };
}

module.exports = { sizeOf };
