'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkDocs } = require('./docs');

const GATES = 'gates.json';
const RUNNER = 'scripts/gates.js';

// The runner belongs to the project, so people and CI get the same gates without Arcanist. Its output streams as it runs, or goes to `out` when captured.
function gates(root, quick, out, captured = false) {
  if (!fs.existsSync(path.join(root, GATES))) {
    out(`Gates: not run, no ${GATES} — run the test and lint commands AGENTS.md names; \`arc gates\` sets gates up`);
    return 'not run';
  }
  if (!fs.existsSync(path.join(root, RUNNER))) {
    out(`Gates: fail — ${GATES} has no runner at ${RUNNER}; \`arc gates\` adds it`);
    return 'fail';
  }
  const result = spawnSync(process.execPath, [path.join(root, RUNNER), ...(quick ? ['--quick'] : [])], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: captured ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'] });
  if (captured) out(`${result.stdout}${result.stderr}`.trim());
  if (result.error || result.signal) out(`Gates: stopped — ${result.error?.message || result.signal}`);
  return result.status === 0 ? 'pass' : 'fail';
}

function docs(root, out) {
  if (!fs.existsSync(path.join(root, 'docs'))) {
    out('Docs: not run, no docs/ folder');
    return 'not run';
  }
  const problems = checkDocs(root);
  for (const { file, line, problem, warning } of problems) out(`${file}:${line}: ${warning ? 'warning: ' : ''}${problem}`);
  const warnings = problems.filter(p => p.warning).length;
  const errors = problems.length - warnings;
  out(`Docs: ${errors ? `fail — ${errors} problem(s)` : 'pass'}${warnings ? `, ${warnings} warning(s)` : ''}`);
  return errors ? 'fail' : 'pass';
}

// Gates run first: `--quick` holds fixers that may rewrite a document.
function check({ project: { root }, args, out, captured }) {
  const results = { gates: gates(root, args.includes('--quick'), out, captured), docs: docs(root, out) };
  const named = result => Object.keys(results).filter(name => results[name] === result).join(' and ');
  if (named('fail')) {
    out(`Check: fail — ${named('fail')}. Fix what is listed above, then run check again.`);
    return 1;
  }
  out(named('pass') ? `Check: pass — ${named('pass')}` : 'Check: nothing to run in this project');
  return 0;
}

module.exports = { GATES, RUNNER, check, gates, docs };
