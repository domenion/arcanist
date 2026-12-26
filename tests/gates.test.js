'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { select, plan, riskOf, fileCommands } = require('../engine/templates/gates');
const { project } = require('./project');

const CONFIG = {
  checks: {
    docs: 'node -e "process.exit(0)"',
    lint: 'node -e "process.exit(require(\'fs\').existsSync(\'bad.txt\') ? 1 : 0)"',
    unit: 'node -e "console.log(\'ran unit\')"',
    server: 'node -e "process.exit(0)"',
  },
  always: ['lint', 'unit', 'docs'],
  docsOnly: ['docs'],
  when: [{ files: ['^server/'], add: ['server'] }],
  everything: ['^package\\.json$'],
  full: ['lint', 'server'],
  quick: ['node -e "console.log(1)" {files}'],
};
const RISKY = { ...CONFIG, risk: { high: ['^db/', 'auth'], low: ['\\.css$'] }, tiers: { low: ['lint'], high: ['server'] } };

const configOf = space => JSON.parse(space.read('gates.json'));

// The runner as people and CI start it, without Arcanist.
function runner(space, ...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/gates.js', ...args], { cwd: space.root, encoding: 'utf8' });
  return { code: status, out: `${stdout}${stderr}` };
}

function withGates(t, config, files = {}) {
  const space = project(t, { 'gates.json': JSON.stringify(config), ...files });
  assert.equal(space.arc('gates').code, 0);
  return space;
}

test('gates finds the checks a project already has', t => {
  const space = project(t, {
    'package.json': JSON.stringify({ scripts: { lint: 'eslint .', test: 'vitest --watch', build: 'vite build' }, devDependencies: { typescript: '5' } }),
    'pnpm-lock.yaml': '',
    'tsconfig.json': '{}',
    'src/server/go.mod': 'module x\n',
    'src/server/.golangci.yml': '',
    'pyproject.toml': '[tool.ruff]\n[dependency-groups]\ndev = ["pytest"]\n',
  });
  const { code, out } = space.arc('gates', 'test=pnpm exec vitest run');
  assert.equal(code, 0, out);
  const config = configOf(space);
  assert.deepEqual(config.checks, {
    lint: 'pnpm run --silent lint',
    build: 'pnpm run --silent build',
    types: 'npx tsc --noEmit',
    'go-vet': 'go -C "src/server" vet ./...',
    'go-test': 'go -C "src/server" test ./...',
    'go-lint': 'cd "src/server" && golangci-lint run ./...',
    'py-lint': ['python', '-m', 'ruff', 'check', '.'],
    'py-test': ['python', '-m', 'pytest', '-q'],
    test: 'pnpm exec vitest run',
  });
  for (const set of ['always', 'ci', 'full']) assert.deepEqual(config[set], Object.keys(config.checks));
  assert.match(out, /^Wrote: scripts\/gates\.js and gates\.json[^]*\n {2}py-test: python -m pytest -q\n[^]*\nNext: /);
});

test('gates finds a test tool without a script, and says when nothing runs tests', t => {
  const checksOf = manifest => {
    const space = project(t, { 'package.json': JSON.stringify(manifest) });
    const { out } = space.arc('gates');
    return { checks: configOf(space).checks, warned: /none of these runs tests/.test(out) };
  };
  assert.deepEqual(checksOf({ scripts: { test: 'vitest --watch' }, devDependencies: { vitest: '4' } }), { checks: { test: 'npx vitest run' }, warned: false });
  assert.deepEqual(checksOf({ dependencies: { jest: '30' } }), { checks: { test: 'npx jest' }, warned: false });
  assert.deepEqual(checksOf({ scripts: { lint: 'eslint .' } }), { checks: { lint: 'npm run --silent lint' }, warned: true });
});

test('gates that were set up run at once, and a change to a manifest runs all of them', t => {
  const space = project(t, { 'a.js': '1\n', 'package.json': '{ "type": "module", "scripts": { "test": "echo \\"Error: no test specified\\" && exit 1" } }' });
  space.refused('gates', 'no test, lint or build command was found');
  assert.match(space.arc('check').out, /`arc gates` sets gates up/);
  assert.equal(space.arc('gates', 'lint=node -e "process.exit(0)"').code, 0);
  const { code, out } = runner(space);
  assert.equal(code, 0, out);
  assert.match(out, /✔ lint \d+s\nGates: pass\n$/, 'also where scripts are ES modules');
  assert.match(runner(space).out, /skipped, passed and unchanged: lint/);
  assert.match(runner(space, '--risk', '--list').out, /Risk: high — gates\.json/);
  assert.equal(space.arc('check').code, 0);
});

test('gates never overwrites what is there', t => {
  const both = project(t, { 'gates.json': '{}', 'scripts/gates.js': '' });
  both.refused('gates', 'has its gates already');
  project(t, { 'scripts/gates.js': 'mine' }).refused('gates', 'may be something else', 'lint=x');
  const half = project(t, { 'gates.json': '{ "checks": {} }' });
  half.refused('gates', 'only its runner is missing', 'lint=x');
  assert.match(half.arc('check').out, /no runner at scripts\/gates\.js; `arc gates` adds it/);
  assert.equal(half.arc('gates').code, 0);
  assert.equal(half.read('gates.json'), '{ "checks": {} }');
  for (const arg of ['--force', 'lint', 'lint=', '=x']) project(t, { 'a.js': '' }).refused('gates', 'usage', arg);
});

test('the runner selects by path and risk', () => {
  assert.deepEqual(select(CONFIG, []), []);
  assert.deepEqual(select(CONFIG, ['docs/a.md']), ['docs']);
  assert.deepEqual(select(CONFIG, ['server/a.js']), ['lint', 'unit', 'docs', 'server']);
  assert.deepEqual(select(CONFIG, ['package.json']), ['lint', 'unit', 'docs', 'server']);
  assert.deepEqual(riskOf(RISKY, ['src/auth/a.js', 'a.css']), { tier: 'high', reason: 'src/auth/a.js' });
  assert.equal(riskOf(RISKY, ['a.css', 'b.md']).tier, 'low');
  assert.equal(riskOf(CONFIG, ['a.css']).tier, 'medium');
  assert.deepEqual(select(RISKY, ['a.css']), ['lint']);
  assert.deepEqual(select(RISKY, ['db/1.sql']), ['lint', 'unit', 'docs', 'server']);
  assert.deepEqual(select({ ...RISKY, covers: { server: ['unit'] } }, ['db/1.sql']), ['lint', 'docs', 'server']);
});

test('the runner reuses a pass only while nothing it depends on changed', () => {
  const base = { head: 'a', runner: 'r', config: 'c', node: 'v' };
  const files = { 'src/a.js': '1' };
  const stamp = { base, files, passed: ['lint', 'unit', 'docs'] };
  assert.deepEqual(plan(CONFIG, { base, files }, stamp).run, []);
  assert.deepEqual(plan(CONFIG, { base: { ...base, head: 'b' }, files }, stamp).skipped, []);
  assert.deepEqual(plan({ ...CONFIG, uncached: ['unit'] }, { base, files }, stamp).run, ['unit']);
  assert.deepEqual(plan({ ...CONFIG, withoutFiles: { lint: 'docs' } }, { base, files: { 'src/a.js': 'deleted' } }, null).run, ['docs', 'unit']);
});

test('the runner hands over file names safely', () => {
  assert.deepEqual(fileCommands(['node', 'x.js', '{files}'], ['-a.js', 'b c.js']), [['node', 'x.js', './-a.js', 'b c.js']]);
  assert.ok(fileCommands(['node', 'x.js', '{files}'], Array.from({ length: 500 }, (_, i) => `src/file-${i}.js`)).length > 1);
  assert.throws(() => fileCommands('lint {files}', []), /withoutFiles/);
});

test('the runner reports failures shortly and fails on files a check leaves behind', t => {
  const noisy = 'node -e "for (let i = 0; i < 100; i++) console.log(\'line \' + i); process.exit(1)"';
  const litter = 'node -e "require(\'fs\').writeFileSync(\'litter.txt\', \'x\')"';
  const space = withGates(t, { ...CONFIG, checks: { ...CONFIG.checks, noisy, litter }, always: ['noisy', 'unit', 'litter', 'gone'] });
  const { code, out } = runner(space);
  assert.equal(code, 1);
  assert.match(out, /line 99/);
  assert.doesNotMatch(out, /line 69\b|ran unit/);
  assert.match(out, /✖ gone — not in gates\.json checks/);
  assert.match(out, /wrote files outside gitignored output: litter\.txt/);
  fs.rmSync(path.join(space.root, 'litter.txt'));
  assert.match(runner(space, '--full').out, /Gates \(full\): lint, server\n[^]*Gates: pass/);
  assert.match(runner(space, '--quick').out, /Quick: pass/);
});

test('the runner still names a failing test that logs have pushed far up', t => {
  const print = lines => `node -e "console.log(Buffer.from('${Buffer.from(lines.join('\n')).toString('base64')}', 'base64').toString()); process.exit(1)"`;
  const logs = count => Array.from({ length: count }, (_, i) => `log ${i}`);
  const report = lines => runner(withGates(t, { checks: { unit: print(lines) }, always: ['unit'] })).out;
  const go = report([...logs(20), '--- FAIL: TestInvite (0.01s)', '    invite_test.go:12: syntax error', ...logs(100), 'FAIL']);
  assert.match(go, /unit \d+s\n {2}Showing earlier lines[^\n]*\n {2}--- FAIL: TestInvite \(0\.01s\)\n {4,}invite_test\.go:12: syntax error\n[^]*\n {2}…\n {2}log 71\n[^]*log 99\n {2}FAIL\n/);
  for (const line of [' FAIL  tests/a.test.ts > adds', 'FAILED tests/test_a.py::test_adds', 'not ok 3 - adds', '✖ adds (2ms)', 'panic: nil map', 'AssertionError: 1 is not 2', 'src/a.ts(1,2): error TS2322: no', '  Failed Shop.Adds [2 ms]', 'test adds ... FAILED']) {
    assert.ok(report([line, ...logs(100)]).includes(line.trim()), line);
  }
  assert.doesNotMatch(report([...logs(100), 'level=ERROR msg="refused"', ...logs(40)]), /…|refused/, 'a log line is not a failure');
  assert.ok(report(Array.from({ length: 500 }, (_, i) => `FAIL ${i}`)).split('\n').length < 100, 'many failures stay short');
});
