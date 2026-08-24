const fs = require('fs');
const path = require('path');

function normalizeData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The Noto data file must contain a JSON object.');
  }
  return {
    version: 1,
    targetHours: Number.isFinite(data.targetHours) && data.targetHours >= 1 && data.targetHours <= 10000 ? data.targetHours : 40,
    baselineSeconds: Number.isFinite(data.baselineSeconds) ? Math.max(0, data.baselineSeconds) : 0,
    sessions: Array.isArray(data.sessions) ? data.sessions : []
  };
}

class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = normalizeData(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    this.queue = Promise.resolve();
  }

  get() {
    return structuredClone(this.data);
  }

  update(change) {
    const operation = this.queue.then(async () => {
      const next = normalizeData(change(this.get()));
      const temporaryPath = path.join(path.dirname(this.filePath), `.${path.basename(this.filePath)}.${process.pid}.${Date.now()}.tmp`);
      try {
        await fs.promises.writeFile(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
        await fs.promises.rename(temporaryPath, this.filePath);
      } catch (error) {
        await fs.promises.unlink(temporaryPath).catch(() => undefined);
        throw error;
      }
      this.data = next;
      return this.get();
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }
}

module.exports = { JsonStore, normalizeData };
