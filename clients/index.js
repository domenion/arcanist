'use strict';

const fs = require('fs');
const path = require('path');

// A client is one file in this folder; nothing else in the repository names one.
function load() {
  return Object.fromEntries(fs.readdirSync(__dirname)
    .filter(file => file.endsWith('.js') && file !== 'index.js')
    .map(file => [path.basename(file, '.js'), require(path.join(__dirname, file))]));
}

module.exports = load();
