'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { git, project } = require('./project');

// Stands in for the uninstaller each older version copied into its projects.
const INSTALLER = `
const fs = require('fs'), path = require('path');
const [, , command, root, force] = process.argv;
if (command !== 'disable' || force !== '--force' || fs.existsSync(path.join(root, 'stuck'))) { console.log('FAILED'); process.exit(1); }
const { files } = JSON.parse(fs.readFileSync(path.join(root, '.arcanist/MANIFEST.json'), 'utf8'));
for (const name of [...Object.keys(files), '.arcanist/MANIFEST.json']) fs.rmSync(path.join(root, name), { force: true });
`;
const OLD = {
  '.arcanist/VERSION': '4.3.1\n',
  '.arcanist/bin/arcanist.js': INSTALLER,
  '.arcanist/workflow.md': '# Workflow\n',
  '.arcanist/scripts/docs/docs-check.js': '',
  '.arcanist/reference/conventions/docs.md': '# Docs\n',
  '.arcanist/reference/architecture/styles/hexagonal.md': '# Hexagonal\n\nShared: [contracts](../layer-contracts.md#rules), [Clean](clean.md), [docs](../../conventions/docs.md), [app](../../../../docs/README.md)\n',
  '.arcanist/reference/architecture/styles/clean.md': '# Clean\n',
  '.arcanist/reference/architecture/layer-contracts.md': '# Contracts\n\n## Rules\n',
  '.claude/skills/build/SKILL.md': 'build\n',
};
const OWN = {
  'arcanist.json': '{ "version": "5.0.0" }',
  'AGENTS.md': '# App\n\n| Docs check | `node .arcanist/scripts/docs/docs-check.js` |\n\nDocs follow [the rules](.arcanist/reference/conventions/docs.md) and [`.arcanist/workflow.md`](.arcanist/workflow.md).\n',
  'CLAUDE.md': '@AGENTS.md\n',
  'docs/README.md': '# Docs\n\nRules: [docs.md](../.arcanist/reference/conventions/docs.md)\n\n- [Architecture](technical/architecture.md)\n',
  'docs/technical/README.md': '# Technical\n\n- [Architecture](architecture.md)\n',
  'docs/technical/architecture.md': '# Architecture\n\nUp: [Technical](README.md) · Code: none\n\nPer `.arcanist/reference/architecture/styles/hexagonal.md` and [contracts](../../.arcanist/reference/architecture/layer-contracts.md#rules).\n',
  '.prettierignore': '.arcanist/\n',
  '.claude/skills/own/SKILL.md': 'mine\n',
};
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const manifest = JSON.stringify({ files: Object.fromEntries(Object.entries(OLD).map(([name, text]) => [name, hash(text)])) });

const older = (t, files = {}) => project(t, { ...OWN, ...OLD, '.arcanist/MANIFEST.json': manifest, ...files });

test('migrate first only shows what it would do', t => {
  const space = older(t);
  const before = space.state();
  const { code, out } = space.arc('migrate');
  assert.equal(code, 0, out);
  assert.match(out, /^Would remove: Arcanist 4\.3\.1, 9 files/);
  assert.match(out, /Would change the links to it in: AGENTS\.md, docs\/README\.md, docs\/technical\/architecture\.md\n/);
  assert.match(out, /Left for you to look at, they still name \.arcanist\/: \.prettierignore\n/);
  assert.match(out, /Next: .*migrate --apply$/);
  assert.equal(space.state(), before);
});

test('migrate --apply takes the older workflow out and leaves the documents sound', t => {
  const space = older(t);
  const { code, out } = space.arc('migrate', '--apply');
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /New problems/);
  assert.ok(!space.has('.arcanist/VERSION') && !space.has('.claude/skills/build/SKILL.md'));
  assert.ok(space.has('.claude/skills/own/SKILL.md'));
  assert.match(space.read('AGENTS.md'), /`node ~\/\.arcanist\/plugin\/cli\/arc\.js check`[^]*Docs follow the rules \(`arc rules docs`\) and `arc rules`\./);
  assert.equal(space.read('docs/README.md'), '# Docs\n\n\n- [Architecture](technical/architecture.md)\n', 'a line of an index without a link goes');
  assert.match(space.read('docs/technical/architecture.md'), /`docs\/reference\/architecture\/styles\/hexagonal\.md` and \[contracts\]\(\.\.\/reference\/architecture\/layer-contracts\.md#rules\)/);
  assert.match(space.read('docs/reference/architecture/styles/hexagonal.md'), /\[contracts\]\(\.\.\/layer-contracts\.md#rules\), Clean, docs \(`arc rules docs`\), \[app\]\(\.\.\/\.\.\/\.\.\/README\.md\)/);
  assert.ok(!space.has('docs/reference/architecture/styles/clean.md'), 'a style nobody uses is not kept');
  assert.equal(space.arc('check').code, 0);
  assert.match(space.arc('migrate').out, /there is no older workflow/);
});

test('migrate waits for open plans, open changes and edits that no commit holds', t => {
  const space = older(t, { 'docs/dev/PL-004_X.md': '# PL-004\n' });
  space.put('.arcanist/workflow.md', '# Workflow\n\nOur own rule\n');
  space.put('src.js', '');
  for (const args of [[], ['--apply']]) {
    space.refused('migrate', '1 plan\\(s\\) are open in docs/dev/ \\(PL-004\\)[^]*edited here and are in no commit[^\\n]*\\.arcanist/workflow\\.md[^]*commit or put away the open changes first[^\\n]*src\\.js', ...args);
  }
  space.refused('migrate', 'usage', '--force');
  fs.rmSync(path.join(space.root, 'docs/dev'), { recursive: true });
  git(space.root, 'add', '-A');
  git(space.root, 'commit', '-qm', 'adapted');
  const { code, out } = space.arc('migrate', '--apply');
  assert.equal(code, 0, out);
  assert.match(out, /Edited in this project before[^\n]*: \.arcanist\/workflow\.md\n/);
});

test('other line endings are no edit', t => {
  const space = older(t, { '.arcanist/workflow.md': '# Workflow\r\n' });
  assert.doesNotMatch(space.arc('migrate').out, /Edited in this project/);
});

test('machine settings that the older workflow hid from git stay hidden', t => {
  const space = older(t);
  space.put('.git/info/exclude', '/.claude/settings.local.json\n');
  space.put('.claude/settings.local.json', '{}');
  space.put('.arcanist/bin/arcanist.js', `${INSTALLER}fs.writeFileSync(path.join(root, '.git/info/exclude'), '');`);
  const files = JSON.parse(manifest);
  files.files['.arcanist/bin/arcanist.js'] = hash(space.read('.arcanist/bin/arcanist.js'));
  space.put('.arcanist/MANIFEST.json', JSON.stringify(files));
  assert.equal(space.arc('migrate', '--apply').code, 0);
  assert.doesNotMatch(git(space.root, 'status', '--porcelain'), /settings\.local/);
});

test('when the older workflow cannot take itself out, the documents stay as they were', t => {
  const space = older(t, { stuck: '' });
  const before = space.state();
  const { code, out } = space.arc('migrate', '--apply');
  assert.equal(code, 1);
  assert.match(out, /^Stopped: the old workflow could not take itself out:\nFAILED/);
  assert.equal(space.state(), before);
});
