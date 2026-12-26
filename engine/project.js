'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG = 'arcanist.json';
// The version becomes a folder name and a git tag, so nothing but a plain version may pass.
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9a-z]+(?:\.[0-9a-z]+)*)?$/;

function isVersion(text) {
  return VERSION.test(text);
}

function findProject(from) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, CONFIG);
    if (fs.existsSync(file)) return { root: dir, ...readConfig(file) };
    if (path.dirname(dir) === dir) return null;
  }
}

function readConfig(file) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
  if (!isVersion(config.version)) throw new Error(`${file} needs a "version" such as "5.0.0"`);
  return { version: config.version };
}

// Up to version 4 the whole workflow was copied into the project. While that copy is there, it runs the project's jobs.
function copiedWorkflow(root) {
  try {
    const version = fs.readFileSync(path.join(root, '.arcanist', 'VERSION'), 'utf8').trim();
    return isVersion(version) ? version : null;
  } catch {
    return null;
  }
}

module.exports = { CONFIG, isVersion, findProject, copiedWorkflow };
