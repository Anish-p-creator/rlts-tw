'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { S } = require('./helpers');
const { Auth, AuditLog } = S('security/auth');
const quiet = { warn() {} };

test('RBAC: tokens resolve to roles; short tokens rejected', () => {
  const a = new Auth({ apiTokens: 'viewer-token-0123456789:viewer,admin-token-0123456789:admin,short:admin', log: quiet });
  assert.equal(a.identify('viewer-token-0123456789').role, 'viewer');
  assert.equal(a.identify('admin-token-0123456789').role, 'admin');
  assert.equal(a.identify('short'), null);
  assert.equal(a.identify('nope'), null);
});

test('secure by default: bootstrap admin token when none configured', () => {
  const a = new Auth({ log: quiet });
  assert.ok(a.bootstrapToken && a.bootstrapToken.length >= 24);
  assert.equal(a.identify(a.bootstrapToken).role, 'admin');
});

test('middleware enforces minimum role', () => {
  const a = new Auth({ apiTokens: 'viewer-token-0123456789:viewer', log: quiet });
  const mw = a.require('operator'); let status = 0;
  const res = { status(s) { status = s; return this; }, json() {} };
  mw({ headers: { authorization: 'Bearer viewer-token-0123456789' }, url: '/' }, res, () => { status = 200; });
  assert.equal(status, 403);
  mw({ headers: {}, url: '/' }, res, () => { status = 200; });
  assert.equal(status, 401);
});

test('audit log hash chain detects tampering', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  const log = new AuditLog(dir);
  for (let i = 0; i < 5; i++) log.write({ type: 'test', i });
  await new Promise((r) => setTimeout(r, 50));
  const f = path.join(dir, 'audit.jsonl');
  assert.equal(AuditLog.verify(f).ok, true);
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n');
  const rec = JSON.parse(lines[2]); rec.i = 99; lines[2] = JSON.stringify(rec);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  const v = AuditLog.verify(f); assert.equal(v.ok, false); assert.equal(v.line, 3);
});
