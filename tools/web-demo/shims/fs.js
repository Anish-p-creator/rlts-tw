'use strict';
/* Config files are inlined at build time; everything else is a no-op in the browser demo. */
const FILES = {
  'topology.json': JSON.stringify(require('../../../backend/config/topology.json')),
  'clinical-usecases.json': JSON.stringify(require('../../../backend/config/clinical-usecases.json')),
  'playbooks.json': JSON.stringify(require('../../../backend/config/playbooks.json')),
};
const base = (p) => String(p).split('/').pop();
module.exports = {
  readFileSync(p) { const f = FILES[base(p)]; if (f === undefined) throw new Error('demo fs: no file ' + p); return f; },
  existsSync(p) { return base(p) in FILES; },
  mkdirSync() {}, appendFile(p, d, cb) { if (cb) cb(); }, appendFileSync() {}, writeFileSync() {},
};
