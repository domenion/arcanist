'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { locate } = require('../engine/process');
const { project } = require('./project');

// Each fake client plays its script one step per call: the files it writes, then its answer in that client's own format.
const FAKE = `
const fs = require('fs'), path = require('path');
const [, , name, folder, ...args] = process.argv;
const input = fs.readFileSync(0, 'utf8');
const steps = JSON.parse(fs.readFileSync(path.join(folder, 'script.json'), 'utf8'));
const step = (steps[name] || []).shift();
fs.writeFileSync(path.join(folder, 'script.json'), JSON.stringify(steps));
fs.appendFileSync(path.join(folder, 'calls.txt'), JSON.stringify({ name, args, input, role: process.env.ARCANIST_ROLE, shortCache: process.env.FORCE_PROMPT_CACHING_5M }) +'\\n');
if (!step) { console.error(name + ' has no step'); process.exit(1); }
for (const [file, text] of Object.entries(step.files || {})) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
const line = event => console.log(JSON.stringify(event));
if (name === 'claude') line({ session_id: 'c-1', is_error: Boolean(step.fails), result: step.fails || step.says });
if (name === 'agy') line({ conversation_id: 'g-1', status: 'SUCCESS', response: step.says, denied_actions: step.denied });
if (name === 'codex') {
  line({ type: 'thread.started', thread_id: 'x-1' });
  if (step.fails) line({ type: 'turn.failed', error: { message: step.fails } });
  else { line({ type: 'item.completed', item: { type: 'agent_message', text: step.says } }); line({ type: 'turn.completed' }); }
}
`;

function workshop(t, script, files = {}, config = {}) {
  const space = project(t, { 'src/a.js': '1\n', 'docs/dev/README.md': '# Dev\n', 'arcanist.json': JSON.stringify({ version: '5.0.0', ...config }), ...files });
  const folder = path.join(space.base, 'fake');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'fake.js'), FAKE);
  fs.writeFileSync(path.join(folder, 'script.json'), JSON.stringify(script));
  const windows = process.platform === 'win32';
  for (const name of ['claude', 'codex', 'agy']) {
    const command = `"${process.execPath}" "${path.join(folder, 'fake.js')}" ${name} "${folder}"`;
    fs.writeFileSync(path.join(folder, windows ? `${name}.cmd` : name), windows ? `@${command} %*\r\n` : `#!/bin/sh\nexec ${command} "$@"\n`, { mode: 0o755 });
  }
  const before = process.env.PATH;
  process.env.PATH = [folder, path.dirname(locate('git')), before].join(path.delimiter);
  t.after(() => { process.env.PATH = before; });
  const log = path.join(folder, 'calls.txt');
  return { ...space, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []) };
}

module.exports = { workshop };
