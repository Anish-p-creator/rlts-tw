'use strict';
const { EventEmitter } = require('events');
const { specFor, INTEGRITY_SIGNALS, severity, isLocal } = require('./detect/signals');
const { makeDetector } = require('./detect/detector');
const { ComponentState } = require('./detect/component');
const { LogAnomaly } = require('./logs/logAnomaly');
const { IntegrityMonitor } = require('./rtls/integrity');
const { CanaryProber } = require('./rtls/canary');
const { rankRootCauses, rankByScore } = require('./rca/rank');
const { IncidentManager } = require('./incidents/manager');
const { Holt } = require('./forecast/holt');
const { Redactor } = require('./security/redact');
const { Ring } = require('./util/ring');

/** Map a log record's service tag to a topology node. */
function logComponent(rec, topology) {
  if (topology.byId.has(rec.svc)) return rec.svc;
  const m = /\[(gw-[a-z0-9-]+)\]/.exec(rec.msg || '');
  if (m && topology.byId.has(m[1])) return m[1];
  if (rec.svc === 'system') return 'host';
  return null;
}

/**
 * The analytics engine: one call to process(sample) per tick.
 * Pipeline: redact logs → mine templates → integrity & canary signals →
 * per-signal detectors → component fusion/alarms → incidents → RCA → CIS →
 * forecasts → remediation.
 */
class AnalyticsEngine extends EventEmitter {
  constructor({ topology, clinical, remediation = null, opts = {} }) {
    super();
    this.topology = topology; this.clinical = clinical; this.remediation = remediation;
    this.o = {
      useLogs: true, useIntegrity: true, useCanary: true, rca: 'ppr', persistence: 3, thetaOn: 0.5,
      detector: {}, rcaOpts: {}, canary: {}, keepLogs: 2000, historyLen: 600, anticipationSec: 600,
      clinicalGate: true, minImpair: 0.15, impairAlpha: 0.25, ...opts,
    };
    this.redactor = new Redactor(this.o.redaction || {});
    this.logAnomaly = new LogAnomaly(this.o.logs || {});
    this.integrity = new IntegrityMonitor();
    this.canary = new CanaryProber(this.o.canary);
    this.incidents = new IncidentManager({ topology });
    this.detectors = new Map();
    this.comps = new Map(topology.ids().map((id) => [id, new ComponentState(id, { persistence: this.o.persistence, thetaOn: this.o.thetaOn, historyLen: this.o.historyLen })]));
    this.forecasts = new Map();
    this.recentLogs = new Ring(this.o.keepLogs);
    this.logsByComp = {};
    this.lastSample = null; this.last = null;
    this.series = new Ring(this.o.historyLen); // compact per-tick snapshot for charts
    this.canaryHistory = new Ring(300);
    this.baselineOccupancy = null;
    this.impairEwma = {};
  }

  _det(comp, signal) {
    const key = comp + '|' + signal;
    let d = this.detectors.get(key);
    if (!d) { d = makeDetector(specFor(signal), this.o.detector); this.detectors.set(key, d); }
    return d;
  }

  _forecast(key, value) {
    let h = this.forecasts.get(key);
    if (!h) { h = new Holt({ alpha: 0.15, beta: 0.03 }); this.forecasts.set(key, h); }
    h.update(value);
  }

  process(sample) {
    const ts = sample.ts;
    // canary emission is time-driven; a no-op if the driver already emitted for this instant
    this.canary.maybeEmit(ts);

    // ── logs ───────────────────────────────────────────────────────────
    let logScores = {};
    const cleanLogs = (sample.logs || []).map((l) => {
      const { text, hits } = this.redactor.redact(l.msg);
      return { ...l, msg: text, redactions: hits };
    });
    const enriched = this.logAnomaly.ingest(cleanLogs);
    for (const l of enriched) {
      const c = logComponent(l, this.topology);
      l.component = c;
      this.recentLogs.push(l);
      if (c && l.level !== 'ok') { (this.logsByComp[c] ||= []).push(l.msg); if (this.logsByComp[c].length > 30) this.logsByComp[c].shift(); }
    }
    const errEv = {};
    if (this.o.useLogs) {
      for (const [svc, v] of Object.entries(this.logAnomaly.errorEvidence())) { const c = this.topology.byId.has(svc) ? svc : svc === 'system' ? 'host' : null; if (c) errEv[c] = Math.max(errEv[c] || 0, v); }
      const raw = this.logAnomaly.scores();
      for (const [svc, s] of Object.entries(raw)) {
        const c = this.topology.byId.has(svc) ? svc : svc === 'system' ? 'host' : null;
        if (c) logScores[c] = Math.max(logScores[c] || 0, s);
      }
      // gateway logs are tagged by gateway id inside the message
      for (const l of enriched) if (l.component && l.component.startsWith('gw-') && l.level !== 'ok') logScores[l.component] = Math.max(logScores[l.component] || 0, 0.3);
    }

    // ── RTLS integrity + canary ───────────────────────────────────────
    const integ = this.o.useIntegrity && sample.rtls ? this.integrity.update(sample.rtls) : {};
    for (const o of sample.canaryObs || []) this.canary.observe(o.id, o.stage, o.ts);
    const can = this.canary.collect(ts);
    if (can.e2e != null || Object.keys(can.loss).length) this.canaryHistory.push({ ts, e2e: can.e2e, loss: Object.values(can.loss).some((v) => v === 1) });

    // ── per-component detection ───────────────────────────────────────
    const out = {};
    const changes = [];
    for (const id of this.topology.ids()) {
      const raw = { ...(sample.components?.[id] || {}), ...(integ[id] || {}) };
      if (this.o.useCanary) {
        if (can.latency[id] !== undefined) raw.canary_ms = can.latency[id];
        raw.canary_loss = can.loss[id] !== undefined ? can.loss[id] : null;
      }
      const signals = {}; const scores = {};
      for (const [sig, val] of Object.entries(raw)) {
        if (!this.o.useIntegrity && INTEGRITY_SIGNALS.has(sig) && sig !== 'canary_ms' && sig !== 'canary_loss') continue;
        if (val === undefined || (val === null && sig !== 'canary_loss')) continue;
        const r = this._det(id, sig).update(val);
        const sev = r.score > 0 ? severity(sig, val, r.baseline) : 0;
        signals[sig] = { value: val, score: r.score, baseline: r.baseline, impair: r.score * sev };
        scores[sig] = r.score;
      }
      if (logScores[id]) { scores.logs = logScores[id]; signals.logs = { value: null, score: logScores[id], impair: (errEv[id] || 0) * 0.3 }; }
      // anticipatory severity: a resource trending towards exhaustion is
      // clinically relevant before it is exhausted (Holt time-to-threshold)
      for (const m of ['mem', 'disk']) {
        if (raw[m] === undefined) continue;
        this._forecast(id + ':' + m, raw[m]);
        const tts = this.forecasts.get(id + ':' + m).timeTo(95, 3600);
        if (signals[m] && signals[m].score > 0 && tts < this.o.anticipationSec) {
          const pre = signals[m].score * 0.8 * (1 - tts / this.o.anticipationSec);
          signals[m].impair = Math.max(signals[m].impair, pre);
          signals[m].secondsToExhaustion = Math.round(tts);
        }
      }
      const type = this.topology.byId.get(id).type;
      const loc = Object.entries(scores).filter(([k]) => isLocal(k, type)).map(([, v]) => v).sort((x, y) => y - x);
      const local = 1 - (1 - (loc[0] || 0)) * (1 - (loc[1] || 0));
      const st = this.comps.get(id);
      const hard = (signals.up && signals.up.score === 1) || false;
      // clinical gate: page only on sustained functional impairment or hard evidence
      let impMax = 0; for (const v of Object.values(signals)) if ((v.impair || 0) > impMax) impMax = v.impair;
      const ew = (this.impairEwma[id] = (1 - this.o.impairAlpha) * (this.impairEwma[id] || 0) + this.o.impairAlpha * impMax);
      const gate = !this.o.clinicalGate || ew >= this.o.minImpair || (errEv[id] || 0) >= 0.6 || (scores.restarts || 0) > 0;
      const ch = st.update(ts, scores, hard, gate);
      if (ch) changes.push([id, ch, st.onset]);
      out[id] = { score: st.score, local, alarm: st.alarm, observation: !!st.observation, impairment: +ew.toFixed(3), onset: st.onset, contrib: st.contrib, signals };
    }

    // ── incidents ─────────────────────────────────────────────────────
    for (const [id, ch, onset] of changes) if (ch === 'on') this.incidents.onAlarm(ts, id, onset);
    this.incidents.tick(ts, out);
    const occ = sample.rtls?.occupancy || {};
    if (!this.baselineOccupancy && Object.keys(occ).length) this.baselineOccupancy = { ...occ };
    const hour = new Date(ts).getUTCHours();
    for (const inc of this.incidents.open.values()) {
      const scores = {}; const local = {}; const hist = {}; const onsets = {};
      for (const [id, c] of Object.entries(out)) {
        scores[id] = Math.max(c.score, (inc.peaks[id] || 0) * 0.85);
        local[id] = Math.max(c.local, (inc.localPeaks[id] || 0) * 0.85);
        hist[id] = this.comps.get(id).history.slice(0, 60);
      }
      // Temporal precedence uses the onset of a member's *own* (local) evidence when it has
      // any: back-pressure that later produces local symptoms upstream (e.g. a broker queue
      // filling behind a stalled consumer) must not inherit the consumer's early onset.
      for (const [id, m] of Object.entries(inc.members)) {
        if (m.localOnset == null && (out[id]?.local || 0) >= 0.3) m.localOnset = ts;
        onsets[id] = m.localOnset ?? m.onset;
      }
      inc.rca = this.o.rca === 'ppr'
        ? rankRootCauses({ topology: this.topology, scores, localScores: this.o.rcaLocality === false ? null : local, histories: hist, onsets, opts: this.o.rcaOpts })
        : rankByScore(scores).map((r, i, arr) => ({ ...r, confidence: r.score / arr.reduce((s, x) => s + x.score, 0) }));
      inc.rcaHistory.push({ ts, top: inc.rca.slice(0, 3).map((r) => r.id) });
      if (inc.rcaHistory.length > 200) inc.rcaHistory.shift();
      const compScores = {};
      for (const [id, sp] of Object.entries(inc.impairPeaks)) compScores[id] = Math.max(0, ...Object.values(sp));
      inc.clinical = this.clinical.assess({ compScores, signalScores: inc.impairPeaks, durationSec: (ts - inc.onset) / 1000, occupancy: occ, baseline: this.baselineOccupancy || {}, hour });
      inc.cisHistory.push({ ts, cis: inc.clinical.cis, priority: inc.clinical.priority });
      if (inc.cisHistory.length > 600) inc.cisHistory.shift();
      if (this.remediation) this.remediation.evaluate(inc, { now: ts, logsByComp: this.logsByComp, occupancy: occ, baseline: this.baselineOccupancy || {}, hour });
    }
    if (this.remediation) {
      // verification judges functional health (no paging alarm, low sustained impairment),
      // not raw anomaly: a restarted service legitimately shows a CPU spike while it drains
      // its backlog, which is an observation, not a failed fix
      const health = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { alarm: v.alarm, impairment: v.impairment, score: v.score }]));
      const lastCan = this.canaryHistory.last(1);
      this.remediation.verify(ts, health, !lastCan || !lastCan.loss);
    }

    this.series.push({ ts, s: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +v.score.toFixed(3)])), e2e: can.e2e, cpu: sample.components?.host?.cpu, disk: sample.components?.host?.disk, flow: sample.rtls?.flow, stale: sample.rtls?.stalenessMed });
    this.lastSample = sample;
    this.last = { ts, components: out, logs: enriched, canary: can, changes };
    this.emit('tick', this.last);
    return this.last;
  }

  forecastSummary(threshold = { mem: 95, disk: 95 }) {
    const out = [];
    for (const [key, h] of this.forecasts) {
      const [comp, metric] = key.split(':');
      const thr = threshold[metric] ?? 95;
      const steps = h.timeTo(thr, 7 * 86400);
      out.push({ component: comp, metric, current: +h.level.toFixed(2), trendPerMin: +(h.trend * 60).toFixed(3), threshold: thr, secondsToThreshold: Number.isFinite(steps) ? Math.round(steps) : null });
    }
    return out.sort((a, b) => (a.secondsToThreshold ?? Infinity) - (b.secondsToThreshold ?? Infinity));
  }
}

module.exports = { AnalyticsEngine, logComponent };
