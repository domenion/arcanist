'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const WINDOWS = process.platform === 'win32';

function locate(command) {
  const names = WINDOWS ? ['.exe', '.cmd', '.bat'].map(ext => command + ext) : [command];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute)) {
    const hit = names.map(name => path.join(dir, name)).find(file => fs.existsSync(file));
    if (hit) return hit;
  }
  return null;
}

// Windows starts a .cmd shim only through a shell, which re-parses the arguments, so each one is quoted.
function run(command, args, options = {}) {
  const file = locate(command);
  if (!file) return { ok: false, stdout: '', output: `${command} is not installed` };
  const shell = WINDOWS && !file.endsWith('.exe');
  const quote = text => `"${text}"`;
  const result = spawnSync(shell ? quote(file) : file, shell ? args.map(quote) : args, { encoding: 'utf8', timeout: 120000, maxBuffer: 256 * 1024 * 1024, input: '', ...options, shell });
  const stdout = result.stdout || '';
  const output = `${stdout}${result.stderr || ''}${result.error ? result.error.message : ''}`.trim();
  return { ok: result.status === 0, stdout, output };
}

module.exports = { locate, run };
