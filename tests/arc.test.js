'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const clients = require('../clients');
const { precedes } = require('../engine/setup');

const ROOT = path.join(__dirname, '..');
const { version: VERSION, files: FILES } = require('../package.json');
const WINDOWS = process.platform === 'win32';

function workspace(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arc test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = name => path.join(root, name);
  for (const name of ['home', 'project', 'commands']) fs.mkdirSync(at(name));
  return { root, home: at('home'), project: at('project'), commands: at('commands') };
}

// A stand-in for a client's own CLI: it writes down each call and exits as told.
function fakeCommand(space, name, exit = 0) {
  const script = path.join(space.commands, `${name}.js`);
  const log = path.join(space.root, 'calls.txt');
  fs.writeFileSync(script, `require('fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify([${JSON.stringify(name)}, ...process.argv.slice(2)]) + '\\n');process.exit(${exit});`);
  const shim = path.join(space.commands, WINDOWS ? `${name}.cmd` : name);
  fs.writeFileSync(shim, WINDOWS ? `@"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
  return () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []);
}

function arc(space, args, { cwd = space.project, input = '', launcher = ROOT } = {}) {
  const env = { ...process.env, ARCANIST_HOME: space.home, PATH: space.commands };
  const result = spawnSync(process.execPath, [path.join(launcher, 'cli', 'arc.js'), ...args], { cwd, input, env, encoding: 'utf8' });
  return { code: result.status, out: result.stdout + result.stderr };
}

function pin(dir, version) {
  fs.writeFileSync(path.join(dir, 'arcanist.json'), JSON.stringify({ version }));
}

// Another release of this package, as the store would hold it.
function installRelease(space, version) {
  const dir = path.join(space.home, 'versions', version);
  for (const entry of ['package.json', ...FILES]) fs.cpSync(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...manifest, version }));
}

test('init then setup makes a project ready with every client on the machine', t => {
  const space = workspace(t);
  const calls = fakeCommand(space, 'claude');
  fakeCommand(space, 'agy');
  assert.equal(arc(space, ['init']).code, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(space.project, 'arcanist.json'), 'utf8')), { version: VERSION });
  assert.match(fs.readFileSync(path.join(space.project, 'AGENTS.md'), 'utf8'), new RegExp(`npx --yes github:\\S+#v${VERSION} setup`));

  const done = arc(space, ['setup']);
  assert.equal(done.code, 0, done.out);
  assert.match(done.out, /claude: plugin installed/);
  assert.match(done.out, /antigravity: plugin installed/);
  assert.match(done.out, /codex: not on this machine/);
  const plugin = path.join(space.home, 'plugin');
  assert.deepEqual(calls().filter(call => call.includes(plugin)), [['agy', 'plugin', 'install', plugin], ['claude', 'plugin', 'marketplace', 'add', plugin]], 'a path with a space arrives as one argument');
  assert.match(arc(space, ['status']).out, new RegExp(`^Arcanist ${VERSION.replaceAll('.', '\\.')}`));
});

test('init keeps the project\'s own AGENTS.md and changes nothing the second time', t => {
  const space = workspace(t);
  const doc = path.join(space.project, 'AGENTS.md');
  fs.writeFileSync(doc, '# Mine\n\nKeep this.\n');
  arc(space, ['init']);
  const first = fs.readFileSync(doc, 'utf8');
  assert.match(first, /^# Mine\n\nKeep this\.\n\n## Arcanist\n/);
  assert.match(arc(space, ['init']).out, /already asks for/);
  assert.equal(fs.readFileSync(doc, 'utf8'), first);
});

test('setup reports a client whose own command fails', t => {
  const space = workspace(t);
  fakeCommand(space, 'claude', 3);
  pin(space.project, VERSION);
  const result = arc(space, ['setup']);
  assert.equal(result.code, 1);
  assert.match(result.out, /claude: failed at `claude plugin/);
});

test('two projects on one machine each run the version they ask for', t => {
  const space = workspace(t);
  const other = path.join(space.root, 'other');
  fs.mkdirSync(path.join(other, 'src'), { recursive: true });
  for (const version of ['5.0.1', '6.0.0']) installRelease(space, version);
  pin(space.project, '5.0.1');
  pin(other, '6.0.0');
  assert.match(arc(space, ['status']).out, /^Arcanist 5\.0\.1\n/);
  assert.match(arc(space, ['status'], { cwd: path.join(other, 'src') }).out, /^Arcanist 6\.0\.0\n/);
  for (const [cwd, version] of [[space.project, '5.0.1'], [other, '6.0.0']]) {
    assert.match(arc(space, ['hook', 'claude'], { cwd: ROOT, input: JSON.stringify({ cwd }) }).out, new RegExp(`Arcanist ${version.replaceAll('.', '\\.')} runs this project`));
  }
});

test('a version that is not installed is named with the command that installs it', t => {
  const space = workspace(t);
  pin(space.project, '7.1.0');
  const result = arc(space, ['status']);
  assert.equal(result.code, 1);
  assert.match(result.out, /needs Arcanist 7\.1\.0.*#v7\.1\.0 setup/);
});

test('a version that is not a plain version never reaches a path or a download', t => {
  const space = workspace(t);
  for (const version of ['../../evil', '5.0.0#main', 'latest', '', null]) {
    pin(space.project, version);
    const result = arc(space, ['setup']);
    assert.equal(result.code, 1, String(version));
    assert.match(result.out, /needs a "version"/, String(version));
  }
  assert.deepEqual(fs.readdirSync(space.home), []);
});

test('the shared plugin copy only moves forward', t => {
  const space = workspace(t);
  installRelease(space, '4.0.0');
  pin(space.project, VERSION);
  arc(space, ['setup']);
  pin(space.project, '4.0.0');
  assert.match(arc(space, ['setup']).out, new RegExp(`plugin: ${VERSION.replaceAll('.', '\\.')}`));
  assert.ok(precedes('5.0.0-alpha.1', '5.0.0-alpha.2'));
  assert.ok(precedes('5.0.0-alpha.2', '5.0.0'));
  assert.ok(precedes('5.0.9', '5.0.10'));
  assert.ok(!precedes('5.0.0', '5.0.0-alpha.1'));
  assert.ok(!precedes('5.0.0', '5.0.0'));
});

test('an unknown flag, command or extra argument starts nothing', t => {
  const space = workspace(t);
  const calls = fakeCommand(space, 'claude');
  pin(space.project, VERSION);
  for (const args of [['setup', '--help'], ['--dry-run'], ['hook'], ['hook', 'nobody'], ['remove', 'x']]) {
    assert.match(arc(space, args).out, /^usage: arc/, args.join(' '));
  }
  assert.deepEqual(calls(), []);
  assert.deepEqual(fs.readdirSync(space.home), []);
});

for (const [name, client] of Object.entries(clients)) {
  test(`${name}: the adapter fulfils the client contract`, t => {
    const space = workspace(t);
    assert.equal(typeof client.command, 'string');
    for (const steps of [client.install('/plugin'), client.remove()]) {
      assert.ok(steps.length > 0 && steps.flat().every(arg => typeof arg === 'string'));
    }
    installRelease(space, VERSION);
    pin(space.project, VERSION);
    const hook = event => arc(space, ['hook', name], { cwd: ROOT, input: event });
    const inside = hook(JSON.stringify({ cwd: space.project }));
    assert.equal(inside.code, 0);
    assert.equal(inside.out.trimEnd(), client.context(inside.out.includes('{"') ? JSON.parse(inside.out).injectSteps[0].userMessage : inside.out.trimEnd()));
    assert.match(inside.out, /runs this project/);
    assert.equal(hook(JSON.stringify({ cwd: space.commands })).out, client.context(''), 'silent outside an Arcanist project');
    const broken = hook('not json');
    assert.equal(broken.code, 0, 'a bad event never fails the session');
  });
}

test('every manifest carries the package version', () => {
  for (const file of ['plugin.json', '.claude-plugin/plugin.json', '.antigravity-plugin/plugin.json']) {
    assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')).version, VERSION, file);
  }
});
