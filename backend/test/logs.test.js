'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { S } = require('./helpers');
const { Drain } = S('logs/drain');
const { Redactor } = S('security/redact');

test('Drain groups lines that differ only in variable fields', () => {
  const d = new Drain();
  const a = d.add('INFO fix TAG-0074 zone=ICU anchors=4 err=1.00m kalman=ok');
  const b = d.add('INFO fix TAG-0145 zone=OT anchors=3 err=1.89m kalman=ok');
  const c = d.add('ERROR Lock wait timeout exceeded; try restarting transaction');
  assert.equal(a.id ?? a.cluster?.id ?? JSON.stringify(a.template), b.id ?? b.cluster?.id ?? JSON.stringify(b.template));
  assert.notEqual(JSON.stringify(a), JSON.stringify(c));
});

test('Drain masks IPs and numbers', () => {
  const d = new Drain();
  d.add('New client connected from 10.7.0.43 as ble-gw-1 (p2, c1, k60).');
  const r = d.add('New client connected from 10.7.0.10 as ble-gw-5 (p2, c1, k60).');
  const tpl = Array.isArray(r.template) ? r.template.join(' ') : String(r.template ?? r.cluster?.template?.join(' '));
  assert.match(tpl, /<IP>/);
});

const red = new Redactor();
const cases = [
  ['Password: *** (Hunter2x)', /Hunter2x/],
  ['login ok token=abcd1234efgh5678', /abcd1234efgh5678/],
  ['Authorization: Bearer eyJhbGciOi.abc.def', /eyJhbGciOi/],
  ['Patient MRN:00012345 assigned TAG-BED-12', /00012345/],
  ['aadhaar 2345 6789 0123 verified', /2345 6789 0123/],
  ['call +91 98765 43210 now', /98765/],
  ['mail jdoe@example.com', /jdoe@example\.com/],
  ['patient: Ravi Kumar moved to ICU', /Ravi Kumar/],
  ['dob: 1990-04-12 recorded', /1990-04-12/],
];
for (const [line, leak] of cases) {
  test(`redacts: ${line.slice(0, 24)}…`, () => {
    const { text, hits } = red.redact(line);
    assert.ok(hits > 0, text); assert.doesNotMatch(text, leak);
  });
}

test('does not mangle ordinary infrastructure logs', () => {
  for (const l of ['10.7.4.170 - - "GET /health HTTP/1.1" 200 8926 0.026', 'INFO fix TAG-0030 zone=ICU anchors=4 err=0.56m kalman=ok']) {
    assert.equal(red.redact(l).text, l);
  }
});
