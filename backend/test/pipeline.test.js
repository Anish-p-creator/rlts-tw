'use strict';
/* Integration tests: simulator → analytics engine → incidents / RCA / remediation. */
const test = require('node:test');
const assert = require('node:assert');
const { S } = require('./helpers');
const { RtlsSimulator } = S('sim/simulator');
const { AnalyticsEngine } = S('engine');
const { Topology } = S('rca/graph');
const { ClinicalImpact } = S('clinical/impact');
const { RemediationEngine } = S('remediation/engine');
const topology = Topology.load(); const clinical = ClinicalImpact.load();

function run({ fault = null, seed = 7, ticks = 520, start = 330, mode = null }) {
  const sim = new RtlsSimulator({ seed, startHour: 11, nuisance: false });
  if (fault) sim.inject(fault, { startTick: start, intensity: 1 });
  const rem = mode ? new RemediationEngine({ topology, clinical, mode, executor: { execute: async (d) => sim.remediate(d.component, d.action) }, clock: () => sim.now }) : null;
  const eng = new AnalyticsEngine({ topology, clinical, remediation: rem });
  for (let i = 0; i < ticks; i++) { const p = eng.canary.maybeEmit(sim.now); if (p) sim.injectCanary(p); eng.process(sim.step()); }
  return { sim, eng, rem, incidents: [...eng.incidents.open.values(), ...(eng.incidents.closed || [])] };
}

test('simulator is deterministic for a given seed', () => {
  const a = new RtlsSimulator({ seed: 11 }); const b = new RtlsSimulator({ seed: 11 });
  for (let i = 0; i < 50; i++) assert.deepEqual(JSON.stringify(a.step()), JSON.stringify(b.step()));
});

test('fault-free run raises no incident', () => {
  const { incidents } = run({});
  assert.equal(incidents.length, 0);
});

for (const [fault, root, prio] of [['engine-stall', 'rtls-engine', 'P1'], ['mysql-deadlock', 'mysql', null], ['gateway-silent', 'gw-nicu', 'P1']]) {
  test(`${fault}: detected, localised to ${root}${prio ? ', ' + prio : ''}`, () => {
    const { incidents } = run({ fault });
    assert.ok(incidents.length >= 1, 'no incident');
    const inc = incidents[0];
    assert.equal(inc.rca[0].id, root);
    if (prio) assert.equal(inc.clinical.priority, prio);
  });
}

test('remediation in auto mode heals a broker ACL fault and verifies it', async () => {
  const { sim, rem } = run({ fault: 'mosquitto-acl', mode: 'auto', ticks: 450 });
  await new Promise((r) => setImmediate(r));
  const exec = rem.history.filter((h) => h.executedAt);
  assert.ok(exec.length >= 1); assert.equal(exec[0].playbook, 'reload-broker-acl');
  assert.equal(sim.active('mosquitto-acl'), false);
});

test('remediation never auto-runs approval-required playbooks', () => {
  const { rem } = run({ fault: 'mysql-deadlock', mode: 'auto', ticks: 450 });
  assert.equal(rem.history.filter((h) => h.executedAt && h.playbook === 'kill-blocking-tx').length, 0);
  assert.ok([...rem.pending.values()].some((p) => p.playbook === 'kill-blocking-tx'));
});

test('dry-run mode never executes', () => {
  const { rem } = run({ fault: 'mosquitto-acl', mode: 'dryrun', ticks: 450 });
  assert.equal(rem.history.filter((h) => h.executedAt).length, 0);
});

test('verification credits a fix that restores function despite a post-restart CPU spike', async () => {
  const { sim, rem, eng } = run({ fault: 'engine-stall', mode: 'approve', ticks: 380 });
  const p = [...rem.pending.values()].find((x) => x.component === 'rtls-engine');
  assert.ok(p, 'no restart proposal for rtls-engine');
  const inc = eng.incidents.open.get(p.incidentId);
  await rem.approve(p.id, 'tester', inc);
  for (let i = 0; i < 120; i++) { const c = eng.canary.maybeEmit(sim.now); if (c) sim.injectCanary(c); eng.process(sim.step()); await new Promise((r) => setImmediate(r)); }
  const d = rem.history.find((h) => h.id === p.id);
  assert.equal(d.status, 'succeeded');
});
