'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const clients = require('../clients');
const { run } = require('../engine');

function git(root, ...args) {
  const result = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

// A committed project with empty client folders, so no transcript of this machine is read.
function project(t, files) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arc-project-')));
  const root = path.join(base, 'project');
  const own = { CLAUDE_CONFIG_DIR: path.join(base, 'claude'), CODEX_HOME: path.join(base, 'codex'), HOME: base, USERPROFILE: base };
  const cleared = Object.values(clients).flatMap(client => client.sessionEnv ?? []);
  const before = [...Object.keys(own), ...cleared].map(name => [name, process.env[name]]);
  Object.assign(process.env, own);
  for (const name of cleared) delete process.env[name];
  t.after(() => {
    for (const [name, value] of before) value === undefined ? delete process.env[name] : process.env[name] = value;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const arcAs = (client, command, ...args) => {
    const lines = [];
    const code = run(command, { project: { root }, home: base, args, client, out: line => lines.push(line) });
    return { code, out: lines.join('\n') };
  };
  const arc = (command, ...args) => arcAs(undefined, command, ...args);
  const space = {
    base,
    root,
    arc,
    arcAs,
    put: (name, text) => {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), text);
    },
    read: name => fs.readFileSync(path.join(root, name), 'utf8'),
    has: name => fs.existsSync(path.join(root, name)),
    state: () => git(root, 'status', '--porcelain') + git(root, 'diff', 'HEAD'),
    refused: (command, why, ...args) => {
      const state = space.state();
      const result = arc(command, ...args);
      assert.equal(result.code, 1, result.out);
      assert.match(result.out, new RegExp(`^Not \\w+, nothing changed: .*${why}`, 'm'));
      assert.equal(space.state(), state);
    },
  };
  for (const [name, text] of Object.entries({ 'arcanist.json': '{ "version": "5.0.0" }', ...files })) space.put(name, text);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'start');
  return space;
}

module.exports = { git, project };
