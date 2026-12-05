'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { S } = require('./helpers');
const { Holt } = S('forecast/holt');
const { CanaryProber } = S('rtls/canary');

test('Holt estimates time-to-threshold on a linear trend', () => {
  const h = new Holt({ alpha: 0.3, beta: 0.1 });
  for (let i = 0; i < 300; i++) h.update(50 + 0.1 * i);
  const t = h.timeTo(95); // at i=299 value≈79.9 → (95-79.9)/0.1 ≈ 151
  assert.ok(Math.abs(t - 151) < 10, `t=${t}`);
  const flat = new Holt(); for (let i = 0; i < 100; i++) flat.update(40); assert.equal(flat.timeTo(95), Infinity);
});

test('canary: signatures verify and forged packets are rejected', () => {
  const c = new CanaryProber({ secret: 's3cret' });
  const p = c.maybeEmit(0);
  assert.ok(c.verify(p)); assert.ok(!c.verify({ ...p, sig: 'deadbeefdeadbeef' }));
  assert.ok(!new CanaryProber({ secret: 'other' }).verify(p));
  assert.ok(CanaryProber.isCanaryId(p.id));
});

test('canary: per-stage latency and loss attribution', () => {
  const c = new CanaryProber({ interval: 1, timeout: 5 });
  const a = c.maybeEmit(0);
  c.observe(a.id, 'broker', 10); c.observe(a.id, 'engine', 40); c.observe(a.id, 'db', 100);
  let r = c.collect(200);
  assert.deepEqual(r.latency, { mosquitto: 10, 'rtls-engine': 30, clickhouse: 60 });
  assert.equal(r.e2e, 100);
  const b = c.maybeEmit(1000); c.observe(b.id, 'broker', 1010); // never reaches engine
  r = c.collect(1000 + 6000);
  assert.equal(r.loss['rtls-engine'], 1); assert.equal(r.loss.mosquitto, 0);
  assert.equal(c.recent.at(-1).lostAt, 'engine');
});
