'use strict';
/** View models shared by the HTTP server and the in-browser demo build. */
const r3 = (x) => (typeof x === 'number' ? +x.toFixed(3) : x);

function incidentSummary(i) {
  return {
    id: i.id, status: i.status, openedAt: i.openedAt, onset: i.onset, resolvedAt: i.resolvedAt || null,
    members: Object.keys(i.members), rootCause: i.rca[0] ? { id: i.rca[0].id, confidence: r3(i.rca[0].confidence) } : null,
    cis: i.clinical?.cis ?? 0, priority: i.clinical?.priority ?? 'P4', ackBy: i.ackBy || null,
  };
}

function snapshot(rt) {
  const e = rt.engine; const last = e.last; const sample = e.lastSample;
  const comps = {};
  if (last) for (const [id, c] of Object.entries(last.components)) {
    const node = rt.topology.byId.get(id);
    comps[id] = {
      type: node.type, zone: node.zone || null, score: r3(c.score), alarm: c.alarm, observation: c.observation, impairment: c.impairment,
      contrib: c.contrib, values: Object.fromEntries(Object.entries(c.signals).filter(([, v]) => v.value !== null).map(([k, v]) => [k, r3(v.value)])),
    };
  }
  const open = [...e.incidents.open.values()].sort((a, b) => (b.clinical?.cis || 0) - (a.clinical?.cis || 0));
  const canary = e.canaryHistory.toArray().slice(-30);
  const delivered = canary.filter((c) => c.e2e != null);
  return {
    mode: rt.cfg.mode, ts: last?.ts, tick: rt.ticks, tickMs: rt.lastTickMs, components: comps,
    incidents: open.map(incidentSummary),
    kpi: {
      cis: open[0]?.clinical?.cis ?? 0, priority: open[0]?.clinical?.priority ?? 'P4', openIncidents: open.length,
      alarms: Object.values(comps).filter((c) => c.alarm).length, observations: Object.values(comps).filter((c) => c.observation).length,
      canaryE2eMs: delivered.length ? r3(delivered[delivered.length - 1].e2e) : null,
      canaryLossPct: canary.length ? Math.round((100 * canary.filter((c) => c.loss).length) / canary.length) : null,
      stalenessMedSec: sample?.rtls?.stalenessMed ?? null, flow: sample?.rtls?.flow || null,
      occupancy: sample?.rtls?.occupancy || null,
    },
    remediation: { mode: rt.remediation.mode, pending: [...rt.remediation.pending.values()] },
    activeFaults: rt.cfg.mode === 'sim' ? rt.source.activeFaults() : undefined,
  };
}

module.exports = { r3, incidentSummary, snapshot };
