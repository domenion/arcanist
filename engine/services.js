'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REFUSED = /connection refused|ECONNREFUSED|actively refused/i;
const NO_DOCKER = /cannot connect to the docker daemon|is the docker daemon running|docker\.sock.*permission denied|permission denied.*docker\.sock|could not find a (?:valid docker environment|working container runtime)/i;
const ADDRESS = /(\d{1,3}(?:\.\d{1,3}){3}|localhost|\[?::1\]?):(\d{2,5})\b/;
const POSTGRES_ADDRESS = /server at "([^"]+)".*?port (\d{2,5})/;
const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'];
const PROBE = 'const [h,p]=process.argv.slice(1);require("net").connect({host:h,port:+p}).on("connect",()=>process.exit(0)).on("error",()=>process.exit(1))';

function answers(host, port) {
  return spawnSync(process.execPath, ['-e', PROBE, host, port], { stdio: 'ignore', timeout: 5000 }).status === 0;
}

// Read by indentation, for the service whose block publishes the port; anything unusual is simply not found.
function composeService(root, port) {
  const file = COMPOSE_FILES.find(name => fs.existsSync(path.join(root, name)));
  if (!file) return null;
  const published = new RegExp(`(?:^|[^\\d])${port}\\}?:\\d|published:\\s*["']?${port}\\b`);
  let inServices = false;
  let depth = null;
  let service = null;
  for (const line of fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/)) {
    const key = /^(\s*)([\w.-]+):\s*(?:#.*)?$/.exec(line);
    if (/^\S/.test(line) && !line.startsWith('#')) inServices = key?.[2] === 'services';
    else if (inServices && key && (depth === null || key[1].length === depth)) {
      depth = key[1].length;
      service = key[2];
    } else if (inServices && service && published.test(line)) return { service, file };
  }
  return null;
}

// What failed checks could not reach and still cannot be reached now, so that no change of code would help. An address that answers is left out.
function unreachable(root, report) {
  const found = new Map();
  for (const line of report.split(/\r?\n/)) {
    if (NO_DOCKER.test(line)) found.set('Docker', 'Docker, which is not running or not allowed here');
    if (!REFUSED.test(line)) continue;
    const [, rawHost, port] = ADDRESS.exec(line) ?? POSTGRES_ADDRESS.exec(line) ?? [];
    if (!port || found.has(port)) continue;
    const host = rawHost.replace(/[[\]]/g, '');
    if (answers(host, port)) continue;
    const owner = composeService(root, port);
    found.set(port, `${rawHost}:${port}${owner ? `, which is the service "${owner.service}" in ${owner.file}` : ''}`);
  }
  return found;
}

module.exports = { unreachable };
