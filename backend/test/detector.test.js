'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { S } = require('./helpers');
const { SignalDetector } = S('detect/detector');
const { Rng } = S('util/prng');

const spec = { dir: 'up', floorAbs: 1 };

test('stays quiet on stationary noise', () => {
  const d = new SignalDetector(spec); const r = new Rng(3);
  let max = 0;
  for (let i = 0; i < 1500; i++) { const o = d.update(100 + r.normal() * 2); if (i > 200) max = Math.max(max, o.score); }
  assert.ok(max < 0.3, `max score ${max}`);
});

test('flags a step change quickly and keeps flagging (frozen baseline)', () => {
  const d = new SignalDetector(spec); const r = new Rng(4);
  for (let i = 0; i < 300; i++) d.update(100 + r.normal());
  let first = null;
  for (let i = 0; i < 400; i++) {
    const o = d.update(160 + r.normal());
    if (first === null && o.score >= 0.5) first = i;
    if (i > 50) assert.ok(o.score >= 0.5, `score decayed at ${i}: ${o.score}`);
  }
  assert.ok(first !== null && first < 10, `detected after ${first}`);
});

test('CUSUM catches a slow drift that the z-score alone misses', () => {
  const run = (useCusum) => {
    const d = new SignalDetector(spec, { useCusum }); const r = new Rng(5); let hit = false;
    for (let i = 0; i < 300; i++) d.update(100 + r.normal());
    for (let i = 0; i < 300; i++) if (d.update(102.5 + r.normal()).score >= 0.5) hit = true;
    return hit;
  };
  assert.equal(run(true), true);
  assert.equal(run(false), false);
});

test('direction: "up" detector ignores drops', () => {
  const d = new SignalDetector(spec); const r = new Rng(6);
  for (let i = 0; i < 300; i++) d.update(100 + r.normal());
  for (let i = 0; i < 50; i++) assert.ok(d.update(20).score === 0);
});

test('ignores NaN / missing samples', () => {
  const d = new SignalDetector(spec);
  for (let i = 0; i < 200; i++) d.update(10);
  const before = d.n; d.update(NaN); d.update(undefined); assert.equal(d.n, before);
});
