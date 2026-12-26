'use strict';

// The project's own copy is an ES module when its package.json says "type": "module", where `require`, `module` and `__filename` do not exist.
const IS_COMMONJS = typeof require === 'function';
const load = IS_COMMONJS ? require : process.getBuiltinModule;
const fs = load('fs');
const path = load('path');
const crypto = load('crypto');
const { spawn, spawnSync } = load('child_process');
const { isDeepStrictEqual } = load('util');

const IS_ENTRY = IS_COMMONJS ? require.main === module : path.basename(process.argv[1] || '') === 'gates.js';
const RUNNER = IS_COMMONJS ? __filename : process.argv[1];

const CONFIG = 'gates.json';
const STAMP = 'gates-passed.json';
const TAIL = 30;
const EARLIER = 60;
const DETAIL = 4;
const FAILURE = /\bFAIL(ED|URES?)?\b|\bnot ok\b|\bpanicked at\b|\berror TS\d|^\s*(panic:|E\s|[✖✗×●]\s|Failed\s|error\b|\S*(Error|Exception):)/;
const BATCH_CHARS = 6000;
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

// Resolving git from PATH ourselves keeps a git.exe planted in the working tree from running on Windows.
function gitExecutable() {
  const name = process.platform === 'win32' ? 'git.exe' : 'git';
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const file = path.resolve(dir.replace(/^"|"$/g, ''), name);
    try {
      if (fs.statSync(file).isFile()) return file;
    } catch {
      continue;
    }
  }
  throw new Error('git executable not found on PATH');
}

function git(cwd, args) {
  const result = spawnSync(gitExecutable(), args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.error?.message || result.stderr.trim() || result.signal}`);
  return result.stdout;
}

function paths(text) {
  return text.split('\0').filter(Boolean);
}

function untracked(cwd) {
  return paths(git(cwd, ['ls-files', '-z', '--others', '--exclude-standard']));
}

function hash(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function changedFiles(cwd) {
  const changed = new Set([...paths(git(cwd, ['diff', '--name-only', '--no-renames', '-z', 'HEAD', '--'])), ...untracked(cwd)]);
  return Object.fromEntries([...changed].flatMap(file => {
    const full = path.join(cwd, file);
    if (!fs.existsSync(full)) return [[file, 'deleted']];
    return fs.statSync(full).isDirectory() ? [] : [[file, hash(fs.readFileSync(full))]];
  }));
}

function matches(patterns, file) {
  return (patterns || []).some(p => new RegExp(p).test(file));
}

function riskOf(config, files) {
  if (files.length === 0) return { tier: 'none', reason: 'no changes' };
  const risk = config.risk || {};
  const high = files.find(f => matches(risk.high, f) || matches(config.everything, f));
  if (high) return { tier: 'high', reason: high };
  const low = files.every(f => f.endsWith('.md') || matches(risk.low, f));
  if (low && risk.low) return { tier: 'low', reason: 'every file matches risk.low' };
  return { tier: 'medium', reason: `${files.length} file(s), none high` };
}

function select(config, files) {
  if (files.length === 0) return [];
  if (files.every(f => f.endsWith('.md'))) return [...(config.docsOnly || [])];
  const { tier } = riskOf(config, files);
  const tiers = config.tiers || {};
  const low = tier === 'low' && tiers.low;
  // On a low change only its markdown may add `when` checks, so a doc edited beside a stylesheet keeps its doc checks.
  const triggers = low ? files.filter(f => f.endsWith('.md')) : files;
  const everything = files.some(f => matches(config.everything, f));
  const added = (config.when || []).filter(rule => everything || triggers.some(f => matches(rule.files, f))).flatMap(rule => rule.add);
  const selected = [...new Set([...(low || config.always || []), ...added, ...(tier === 'high' ? tiers.high || [] : [])])];
  const covered = new Set(selected.flatMap(name => (config.covers || {})[name] || []));
  return selected.filter(name => !covered.has(name));
}

function stampPath(cwd) {
  return path.resolve(cwd, git(cwd, ['rev-parse', '--git-dir']).trim(), STAMP);
}

function readStamp(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// A pass is reused only on the same commit, runner, config and Node, and only while none of the files that select it changed since.
function plan(config, { base, files }, stamp) {
  const checks = select(config, Object.keys(files));
  const onlyDeleted = Object.values(files).every(h => h === 'deleted');
  const selected = onlyDeleted ? [...new Set(checks.map(name => config.withoutFiles?.[name] ?? name))] : checks;
  if (!stamp || !isDeepStrictEqual(base, stamp.base) || !Array.isArray(stamp.passed)) return { run: selected, skipped: [] };
  const since = [...new Set([...Object.keys(files), ...Object.keys(stamp.files || {})])].filter(f => files[f] !== stamp.files?.[f]);
  const touched = new Set(select(config, since));
  const skipped = selected.filter(name => stamp.passed.includes(name) && !touched.has(name) && !config.uncached?.includes(name));
  return { run: selected.filter(name => !skipped.includes(name)), skipped };
}

function quote(file) {
  return `"${file.replace(/"/g, '\\"')}"`;
}

// An argument array never meets a shell, so file names need no quoting; it is batched to stay under the command-line limit.
function fileCommands(command, files) {
  if (!command.includes('{files}')) return [command];
  if (files.length === 0) throw new Error('no existing paths for {files}; configure a check in withoutFiles');
  if (typeof command === 'string') return [command.replaceAll('{files}', () => files.map(quote).join(' '))];
  const expand = batch => command.flatMap(arg => (arg === '{files}' ? batch : [arg]));
  const commands = [];
  let batch = [];
  for (const name of files) {
    const file = name.startsWith('-') ? `./${name}` : name;
    if (batch.length && JSON.stringify(expand([...batch, file])).length > BATCH_CHARS) {
      commands.push(expand(batch));
      batch = [];
    }
    batch.push(file);
  }
  commands.push(expand(batch));
  return commands;
}

function start(command, options) {
  if (typeof command === 'string') return spawn(command, { ...options, shell: true });
  const [program, ...args] = command;
  return spawn(program === 'node' ? process.execPath : program, args, options);
}

// A test tool may name the failing test long before its last lines, so those lines are kept as well as the end.
function shorten(lines) {
  const end = Math.max(0, lines.length - TAIL);
  const kept = new Set();
  for (let i = 0; i < end; i++) {
    if (FAILURE.test(lines[i])) for (let j = i; j <= i + DETAIL && j < end; j++) kept.add(j);
  }
  const earlier = [...kept].slice(0, EARLIER).map(i => lines[i]);
  return [...earlier, ...(earlier.length ? ['…'] : []), ...lines.slice(end)];
}

function execute(name, command, { cwd, verbose }) {
  const began = Date.now();
  return new Promise(resolve => {
    let output = '';
    const child = start(command, { cwd, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const finish = (ok, extra = '') => {
      const seconds = Math.round((Date.now() - began) / 1000);
      const lines = `${output}${extra}`.replace(ANSI, '').split(/\r?\n/).filter(l => l.trim());
      const shown = verbose ? lines : ok ? [] : shorten(lines);
      const report = [`${ok ? '✔' : '✖'} ${name} ${seconds}s`];
      if (!ok && !verbose && lines.length > TAIL) report.push(`  Showing earlier lines that name a failure, then the last ${TAIL}; --verbose prints all.`);
      resolve({ ok, report: [...report, ...shown.map(l => `  ${l}`)] });
    };
    child.on('error', error => finish(false, error.message));
    child.on('close', code => finish(code === 0));
  });
}

async function runCheck(name, command, options) {
  let commands;
  try {
    commands = fileCommands(command, options.files);
  } catch (error) {
    return { name, ok: false, report: [`✖ ${name} — ${error.message}`] };
  }
  const report = [];
  for (const batch of commands) {
    const result = await execute(name, batch, options);
    report.push(...result.report);
    if (!result.ok) return { name, ok: false, report };
  }
  return { name, ok: true, report };
}

function presentFiles(cwd, files) {
  return Object.entries(files).filter(([file, h]) => h !== 'deleted' && fs.existsSync(path.join(cwd, file))).map(([file]) => file);
}

async function runChecks(names, config, log, options) {
  const before = new Set(untracked(options.cwd));
  const passed = [];
  const failed = [];
  const known = names.filter(name => config.checks && config.checks[name]);
  for (const name of names.filter(n => !known.includes(n))) {
    log(`✖ ${name} — not in gates.json checks`);
    failed.push(name);
  }
  const job = name => runCheck(name, config.checks[name], options);
  const inTurn = async list => {
    const out = [];
    for (const name of list) out.push(await job(name));
    return out;
  };
  // `serial` checks share a resource such as a test database, so they never overlap each other.
  const serial = known.filter(n => !config.parallel || (config.serial || []).includes(n));
  const together = known.filter(n => !serial.includes(n));
  const results = (await Promise.all([inTurn(serial), ...together.map(n => job(n).then(r => [r]))])).flat();
  for (const result of results) {
    result.report.forEach(line => log(line));
    (result.ok ? passed : failed).push(result.name);
  }
  const leftovers = untracked(options.cwd).filter(f => !before.has(f));
  if (leftovers.length) {
    log(`✖ checks wrote files outside gitignored output: ${leftovers.join(', ')}`);
    failed.push('untracked output');
  }
  return { passed, failed };
}

function commandName(command) {
  return (Array.isArray(command) ? command.join(' ') : command).replace('{files}', '').replace(/\s+/g, ' ').trim();
}

async function quick(config, options, log) {
  const present = presentFiles(options.cwd, changedFiles(options.cwd));
  if (present.length === 0) {
    log('Quick: no changes');
    return 0;
  }
  const commands = config.quick || [];
  if (options.list) {
    log(`Quick: ${commands.map(commandName).join(', ') || 'none'}`);
    return 0;
  }
  const failed = [];
  for (const command of commands) {
    const name = commandName(command);
    const result = await runCheck(name, command, { ...options, files: present });
    result.report.forEach(line => log(line));
    if (!result.ok) failed.push(name);
  }
  log(failed.length ? `Quick: fail — ${failed.join(', ')}` : 'Quick: pass');
  return failed.length ? 1 : 0;
}

async function runGates(argv, cwd, log) {
  const configFile = path.join(cwd, CONFIG);
  if (!fs.existsSync(configFile)) {
    log(`gates: no ${CONFIG} at the repo root`);
    return 2;
  }
  const configText = fs.readFileSync(configFile, 'utf8');
  const config = JSON.parse(configText);
  const options = { cwd, list: argv.includes('--list'), verbose: argv.includes('--verbose'), files: [] };
  if (argv.includes('--quick')) return quick(config, options, log);

  const set = ['full', 'ci'].find(name => argv.includes(`--${name}`));
  if (set) {
    log(`Gates (${set}): ${(config[set] || []).join(', ')}`);
    if (options.list) return 0;
    const { failed } = await runChecks(config[set] || [], config, log, options);
    log(failed.length ? `Gates: fail — ${failed.join(', ')}` : 'Gates: pass');
    return failed.length ? 1 : 0;
  }

  const inputs = {
    base: { head: git(cwd, ['rev-parse', 'HEAD']).trim(), runner: hash(fs.readFileSync(RUNNER)), config: hash(configText), node: process.version },
    files: changedFiles(cwd),
  };
  if (argv.includes('--risk')) {
    const { tier, reason } = riskOf(config, Object.keys(inputs.files));
    log(`Risk: ${tier} — ${reason}`);
  }
  const stampFile = stampPath(cwd);
  const { run, skipped } = plan(config, inputs, readStamp(stampFile));
  if (run.length === 0 && skipped.length === 0) {
    log(Object.keys(inputs.files).length ? 'Gates: none selected for the changed files' : 'Gates: no changes');
    return 0;
  }
  log(`Gates: ${run.join(', ') || 'none'}${skipped.length ? ` · skipped, passed and unchanged: ${skipped.join(', ')}` : ''}`);
  if (options.list) return 0;
  const { passed, failed } = await runChecks(run, config, log, { ...options, files: presentFiles(cwd, inputs.files) });
  if (!failed.includes('untracked output')) {
    try {
      fs.writeFileSync(stampFile, JSON.stringify({ ...inputs, passed: [...skipped, ...passed] }), 'utf8');
    } catch (error) {
      log(`Gates: could not save the pass record (${error.code || error.message})`);
    }
  }
  log(failed.length ? `Gates: fail — ${failed.join(', ')}` : 'Gates: pass');
  return failed.length ? 1 : 0;
}

async function main(argv, cwd = process.cwd(), log = console.log) {
  try {
    return await runGates(argv, cwd, log);
  } catch (error) {
    log(`Gates: error — ${error.message}`);
    return 2;
  }
}

// realpath gives the drive letter its real case on Windows; tools that compare paths (vitest) fail on a lowercase one.
if (IS_ENTRY) main(process.argv.slice(2), fs.realpathSync.native(process.cwd())).then(code => process.exit(code));

if (IS_COMMONJS) module.exports = { select, plan, riskOf, changedFiles, fileCommands, main };
