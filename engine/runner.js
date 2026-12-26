'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { GATES, RUNNER } = require('./check');

// Every runner ever released, the older workflow's included, as sha256 with LF line endings. A changed template adds its own; none is ever taken out.
const RELEASED = new Set([
  'b008de4dfb5134eed06870100e33ace7a8ba58b9e8181bd6e0ddc2ceef4a970d',
  'e1a40d43fc3365692317fbdb45560077503638cc89240b74afd9eb29f6127c05',
  'fd341829f61a7b27b9c166fbdb7f793fb50129944381e353530126f32338ac77',
  'd14260a7e497d27007edea7abb74a89a23a17f137d55aeadbd0642b60b61546e',
  '3fd518e2dcee200ca2c46afdb2620ec7c5ecd2f974e88cddff9b413bf6fc30c1',
  '9ec6af2f38ad844e54c046c0b0eaf05cb122018fb07414e324056cfaa14a4149',
  '113a6e1c872ad6fac000ffd8620e4ff12d33ec241de67b8da1a81171686bafc3',
]);

function normal(file) {
  return fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
}

function isReleased(text) {
  return RELEASED.has(crypto.createHash('sha256').update(text).digest('hex'));
}

// The project keeps a copy so that people and CI need no Arcanist, but the code is Arcanist's: a copy nobody edited follows the version, an edited one stays.
function refreshRunner(root, engine, version, out) {
  const [config, runner, template] = [path.join(root, GATES), path.join(root, RUNNER), path.join(engine, 'engine', 'templates', 'gates.js')];
  if (![config, runner, template].every(file => fs.existsSync(file))) return;
  const [current, next] = [normal(runner), normal(template)];
  if (current === next) return;
  if (!isReleased(current)) {
    out(`${RUNNER}: edited in this project, so it stays as it is. To take the runner of ${version} instead, move yours away and run \`arc gates\``);
    return;
  }
  fs.writeFileSync(runner, next);
  out(`${RUNNER}: updated to the runner of ${version}. Run it once with --full, then commit it`);
}

module.exports = { refreshRunner, isReleased };
