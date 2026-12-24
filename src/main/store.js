// Small JSON file store kept in the user's profile folder.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

class JsonStore {
  constructor(name, defaults) {
    this.file = path.join(app.getPath('userData'), name + '.json');
    this.timer = null;
    let loaded = null;
    try {
      loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      loaded = null;
    }
    this.fresh = loaded === null;
    if (Array.isArray(defaults)) {
      this.data = Array.isArray(loaded) ? loaded : defaults;
    } else {
      this.data = { ...defaults, ...(loaded && typeof loaded === 'object' ? loaded : {}) };
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('store save failed', this.file, err);
    }
  }
}

module.exports = { JsonStore };
