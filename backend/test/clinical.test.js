'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { S } = require('./helpers');
const { ClinicalImpact } = S('clinical/impact');
const ci = ClinicalImpact.load();

test('no anomaly → P4 / zero impact', () => {
  const r = ci.assess({ compScores: {}, durationSec: 300 });
  assert.equal(r.priority, 'P4'); assert.ok(r.cis < 1);
});

test('NICU gateway outage is P1 within 30 s; a pharmacy (cold-chain) outage is not yet P1', () => {
  const nicu = ci.assess({ compScores: { 'gw-nicu': 1 }, signalScores: { 'gw-nicu': { msg_rate: 1, liveness: 1, ref_sightings: 1, staleness_p95: 1 } }, durationSec: 30 });
  assert.equal(nicu.priority, 'P1');
  const ph = ci.assess({ compScores: { 'gw-pharmacy': 1 }, signalScores: { 'gw-pharmacy': { msg_rate: 1, liveness: 1, ref_sightings: 1, staleness_p95: 1 } }, durationSec: 30 });
  assert.notEqual(ph.priority, 'P1');
  assert.ok(nicu.cis > ph.cis);
});

test('impact grows with outage duration (urgency)', () => {
  const at = (d) => ci.assess({ compScores: { 'gw-icu': 1 }, signalScores: { 'gw-icu': { msg_rate: 1, liveness: 1 } }, durationSec: d }).cis;
  assert.ok(at(30) < at(300)); assert.ok(at(300) <= at(3000));
});

test('priority thresholds are monotone', () => {
  const order = ['P4', 'P3', 'P2', 'P1']; let last = 0;
  for (let c = 0; c <= 100; c += 5) { const k = order.indexOf(ci.priorityOf(c)); assert.ok(k >= last); last = k; }
});
