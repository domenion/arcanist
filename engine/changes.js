'use strict';

const fs = require('fs');
const path = require('path');

// File edits that belong together: each file's first state is kept, so `undo` puts all of them back.
class Changes {
  #before = new Map();

  #remember(file) {
    if (!this.#before.has(file)) this.#before.set(file, fs.existsSync(file) ? fs.readFileSync(file) : null);
  }

  // Returns whether the text differs from what the file held.
  write(file, text) {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
    this.#remember(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return true;
  }

  edit(file, change) {
    return fs.existsSync(file) && this.write(file, change(fs.readFileSync(file, 'utf8')));
  }

  remove(file) {
    this.#remember(file);
    fs.rmSync(file);
  }

  get files() {
    return [...this.#before.keys()];
  }

  undo() {
    for (const [file, content] of this.#before) {
      if (content === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, content);
    }
  }
}

module.exports = { Changes };
