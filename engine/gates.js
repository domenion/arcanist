'use strict';

const fs = require('fs');
const path = require('path');
const { Changes } = require('./changes');
const { GATES, RUNNER } = require('./check');
const { git } = require('./git');
const { Refusal, answer, read } = require('./job');

const TEMPLATE = path.join(__dirname, 'templates', 'gates.js');
const USAGE = 'usage: arc gates [<name>="<command>" …], for example: arc gates lint="npm run lint" test="npm test"';
const MAX_MODULES = 5;
// npm scripts that check something, by the name the gate gets. The first one a project has is used.
const SCRIPTS = {
  format: ['format:check', 'check:format'],
  lint: ['lint'],
  types: ['typecheck', 'type-check', 'check-types', 'types'],
  test: ['test'],
  build: ['build'],
};
const RUNNERS = { 'pnpm-lock.yaml': 'pnpm run --silent', 'yarn.lock': 'yarn run --silent', 'bun.lock': 'bun run --silent', 'bun.lockb': 'bun run --silent' };
const MANIFESTS = [
  '(^|/)package(-lock)?\\.json$', '(^|/)(pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?)$', '(^|/)tsconfig[^/]*\\.json$', '(^|/)go\\.(mod|sum)$',
  '(^|/)(pyproject\\.toml|uv\\.lock|requirements[^/]*\\.txt)$', '(^|/)Cargo\\.(toml|lock)$', '\\.(sln|slnx|csproj)$', '^gates\\.json$', '^scripts/gates\\.js$',
];

// A script that watches never ends, and npm's own placeholder always fails.
function usable(script) {
  return Boolean(script) && !/--watch(?!=false|All=false)|no test specified/.test(script);
}

function nodeChecks(root) {
  const text = read(path.join(root, 'package.json'));
  if (!text) return {};
  const { scripts = {}, devDependencies, dependencies } = JSON.parse(text);
  const installed = { ...dependencies, ...devDependencies };
  const run = Object.entries(RUNNERS).find(([lock]) => fs.existsSync(path.join(root, lock)))?.[1] ?? 'npm run --silent';
  const checks = {};
  for (const [name, options] of Object.entries(SCRIPTS)) {
    const script = options.find(option => usable(scripts[option]));
    if (script) checks[name] = `${run} ${script}`;
  }
  if (!checks.types && installed.typescript && fs.existsSync(path.join(root, 'tsconfig.json'))) checks.types = 'npx tsc --noEmit';
  if (!checks.test && (installed.vitest || installed.jest)) checks.test = installed.vitest ? 'npx vitest run' : 'npx jest';
  return checks;
}

function goChecks(files, tracked) {
  const linted = tracked.some(name => /(^|\/)\.golangci\.(ya?ml|toml|json)$/.test(name));
  return Object.assign({}, ...files.map(name => {
    const folder = path.posix.dirname(name);
    const at = folder === '.' ? '' : ` -C "${folder}"`;
    const suffix = files.length > 1 ? `-${path.posix.basename(folder)}` : '';
    return {
      [`go-vet${suffix}`]: `go${at} vet ./...`,
      [`go-test${suffix}`]: `go${at} test ./...`,
      ...(linted && { [`go-lint${suffix}`]: folder === '.' ? 'golangci-lint run ./...' : `cd "${folder}" && golangci-lint run ./...` }),
    };
  }));
}

function pythonChecks(root) {
  const text = ['pyproject.toml', 'requirements.txt', 'requirements-dev.txt'].map(name => read(path.join(root, name))).join('\n');
  return {
    ...(/\bruff\b/.test(text) && { 'py-lint': ['python', '-m', 'ruff', 'check', '.'] }),
    ...(/\bmypy\b/.test(text) && { 'py-types': ['python', '-m', 'mypy', '.'] }),
    ...(/\bpytest\b/.test(text) && { 'py-test': ['python', '-m', 'pytest', '-q'] }),
  };
}

// Only what the project itself shows it uses.
function detect(root) {
  const tracked = git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').out.split('\0').filter(Boolean);
  const modules = tracked.filter(name => /(^|\/)go\.mod$/.test(name) && !/["$`]/.test(name)).slice(0, MAX_MODULES);
  return {
    ...nodeChecks(root),
    ...goChecks(modules, tracked),
    ...pythonChecks(root),
    ...(tracked.includes('Cargo.toml') && { 'rust-lint': 'cargo clippy --quiet -- -D warnings', 'rust-test': 'cargo test --quiet' }),
    ...(tracked.some(name => /^[^/]+\.slnx?$/.test(name)) && { 'dotnet-test': 'dotnet test --nologo' }),
  };
}

function named(args) {
  return Object.fromEntries(args.map(arg => {
    const [, name, command] = /^([a-z][\w:-]*)=(.*)$/is.exec(arg) ?? [];
    if (!name || !command.trim()) throw new Refusal(USAGE);
    return [name, command.trim()];
  }));
}

function shown(command) {
  return Array.isArray(command) ? command.join(' ') : command;
}

// Gives the project its own gates: a runner that people and CI use without Arcanist, and a first gates.json that runs every check on every change.
function setUpGates({ project: { root }, args, out }) {
  return answer(out, 'Not written', () => {
    const asked = named(args);
    const [hasConfig, hasRunner] = [GATES, RUNNER].map(name => fs.existsSync(path.join(root, name)));
    if (hasConfig && hasRunner) throw new Refusal(`the project has its gates already. Edit ${GATES}; \`rules gates\` explains its keys`);
    if (hasRunner) throw new Refusal(`${RUNNER} exists without a ${GATES}, and it may be something else: look at it, then move it or write ${GATES} for it`);
    if (hasConfig && args.length) throw new Refusal(`${GATES} exists, so only its runner is missing: run gates without names, and edit ${GATES} yourself`);
    const checks = hasConfig ? {} : { ...detect(root), ...asked };
    const names = Object.keys(checks);
    if (!hasConfig && names.length === 0) throw new Refusal(`no test, lint or build command was found. Ask the user which ones the project has, then name them\n${USAGE}`);

    const changes = new Changes();
    try {
      changes.write(path.join(root, RUNNER), fs.readFileSync(TEMPLATE, 'utf8'));
      if (!hasConfig) changes.write(path.join(root, GATES), `${JSON.stringify({ checks, always: names, everything: MANIFESTS, ci: names, full: names }, null, 2)}\n`);
    } catch (error) {
      changes.undo();
      throw error;
    }
    out(`Wrote: ${changes.files.map(file => path.relative(root, file).split(path.sep).join('/')).join(' and ')}. ${GATES} is the project's own; an upgrade keeps ${RUNNER} current while nobody edits it.`);
    for (const name of names) out(`  ${name}: ${shown(checks[name])}`);
    if (names.length && !names.some(name => /test/.test(name))) out(`Note: none of these runs tests. When the project has some, add their command to ${GATES}`);
    out(`Next: run: node ${RUNNER} --full. Take out or correct what does not work here, show the user the checks, and offer to commit both files. Once some are slow, \`rules gates\` tells how to run them only for the files they concern`);
  });
}

module.exports = { setUpGates };
