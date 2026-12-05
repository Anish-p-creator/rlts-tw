'use strict';
/**
 * Evaluation library: run generation, proposed-system configurations,
 * baselines (v3 liveness, v3 static rules, Gaussian 3-sigma) and metrics.
 */
const path = require('path');
const B = path.join(__dirname, '../backend/src/');
const { RtlsSimulator } = require(B + 'sim/simulator');
const { FAULTS, BY_ID } = require(B + 'sim/faults');
const { CanaryProber } = require(B + 'rtls/canary');
const { AnalyticsEngine } = require(B + 'engine');
const { Topology } = require(B + 'rca/graph');
const { ClinicalImpact } = require(B + 'clinical/impact');
const { RemediationEngine } = require(B + 'remediation/engine');
const { Rng } = require(B + 'util/prng');
const { Ring } = require(B + 'util/ring');
const { mean, std } = require(B + 'util/stats');

const RUN_TICKS = 660;
const WARMUP_TICKS = 120; // alarms before this are ignored everywhere (detector warm-up)
const DETECT_GRACE = 0; // an alarm counts as detection only at/after fault start

const topology = Topology.load();
const clinical = ClinicalImpact.load();

/** Scenario = {fault|null, seed, surge}. Returns {samples, faultStartTick, faultStartTs, t0}. */
function generate({ fault = null, seed = 1, surge = false, intensity: fixedIntensity = null }) {
  const rng = new Rng(seed * 7919 + (fault ? fault.length : 0));
  const sim = new RtlsSimulator({ seed, surge, startHour: rng.int(0, 23) });
  const prober = new CanaryProber();
  const startTick = fault ? rng.int(300, 360) : null;
  const intensity = fault ? (fixedIntensity ?? +rng.uniform(0.3, 1).toFixed(2)) : null;
  if (fault) sim.inject(fault, { startTick, intensity });
  const samples = [];
  for (let i = 0; i < RUN_TICKS; i++) {
    const pkt = prober.maybeEmit(sim.now);
    if (pkt) sim.injectCanary(pkt);
    samples.push(sim.step());
  }
  return { samples, faultStartTick: startTick, faultStartTs: fault ? sim.t0 + startTick * 1000 : null, t0: sim.t0, intensity };
}

const CONFIGS = {
  full: {},
  'no-logs': { useLogs: false },
  'no-integrity': { useIntegrity: false },
  'no-canary': { useCanary: false },
  'no-integrity-no-canary': { useIntegrity: false, useCanary: false },
  'rca-score-only': { rca: 'score' },
  'rca-plain-ppr': { rcaLocality: false, rcaOpts: { priors: { dataflow: [1, 1], call: [1, 1], host: [1, 1] } } },
  'persistence-1': { persistence: 1 },
  'no-anticipation': { anticipationSec: 0.0001 },
  'no-clinical-gate': { clinicalGate: false },
};

/** Run the proposed engine over a sample stream; returns a uniform detection record. */
function runProposed(run, cfgName) {
  const cfg = CONFIGS[cfgName];
  const eng = new AnalyticsEngine({ topology, clinical, opts: { ...cfg } });
  const alarms = []; // {ts, tick}
  let trackedInc = null; const rec = { detectTick: null, rcaTop: null, cisTriage: null, prioTriage: null, cisPeak: 0 };
  for (let i = 0; i < run.samples.length; i++) {
    const s = run.samples[i];
    const r = eng.process(s);
    for (const [comp, ch] of r.changes) {
      if (ch !== 'on' || i < WARMUP_TICKS) continue;
      alarms.push(i);
      // detection = first component alarm at/after fault onset; the incident it
      // belongs to (possibly opened earlier) provides RCA and clinical triage
      if (run.faultStartTick !== null && i >= run.faultStartTick && !trackedInc) {
        trackedInc = [...eng.incidents.open.values()].find((inc) => inc.members[comp]) || null;
        if (trackedInc) rec.detectTick = i;
      }
    }
    if (trackedInc) {
      const dt = i - rec.detectTick;
      if (dt === 10 || (dt < 10 && i === run.samples.length - 1)) rec.rcaTop = trackedInc.rca.slice(0, 3).map((x) => x.id);
      if (trackedInc.clinical) rec.cisPeak = Math.max(rec.cisPeak, trackedInc.clinical.cis);
      if ((dt === 60 || i === run.samples.length - 1) && rec.cisTriage === null && trackedInc.clinical) { rec.cisTriage = trackedInc.clinical.cis; rec.prioTriage = trackedInc.clinical.priority; }
    }
  }
  return { alarms, ...rec };
}

// ── Baselines ──────────────────────────────────────────────────────────
/** B1: container liveness only (what `docker ps` in the v3 backend exposed). */
function runLiveness(run) {
  const alarms = []; let detectTick = null; let rcaTop = null;
  const downFor = {};
  run.samples.forEach((s, i) => {
    for (const [c, m] of Object.entries(s.components)) {
      if (m.up === undefined) continue;
      downFor[c] = m.up < 0.5 ? (downFor[c] || 0) + 1 : 0;
      if (downFor[c] === 1 && i >= WARMUP_TICKS) {
        alarms.push(i);
        if (run.faultStartTick !== null && i >= run.faultStartTick && detectTick === null) { detectTick = i; rcaTop = [c]; }
      }
    }
  });
  return { alarms, detectTick, rcaTop, prioTriage: detectTick !== null ? 'P1' : null };
}

/** B2: the v3 dashboard's Prometheus alert rules, with their `for:` durations. */
const V3_RULES = [
  { name: 'ServiceDown', test: (m) => m.up !== undefined && m.up < 0.5, forSec: 30, sev: 'critical' },
  { name: 'HighCPU', test: (m) => m.cpu > 85, forSec: 120, sev: 'warning' },
  { name: 'HighMemory', test: (m) => m.mem > 85, forSec: 120, sev: 'warning' },
  { name: 'DiskPressure', test: (m) => m.disk > 90, forSec: 300, sev: 'warning' },
];
const SLO_RULES = [
  { name: 'HighErrorRate', test: (m) => m.err_rate > 0.05, forSec: 60, sev: 'critical' },
  { name: 'HighLatency', test: (m) => m.latency_ms > 500, forSec: 60, sev: 'warning' },
];
function runRules(run, rules) {
  const alarms = []; let detectTick = null; let rcaTop = null; let sev = null;
  const cnt = {}; const restarts = {}; const firing = new Set();
  run.samples.forEach((s, i) => {
    for (const [c, m] of Object.entries(s.components)) {
      // PodCrashLoop: > 3 restarts within 15 min
      const rs = (restarts[c] ||= new Ring(900)); rs.push(m.restarts || 0);
      const crash = rs.length > 1 && (m.restarts || 0) - rs.toArray()[0] > 3;
      const all = [...rules.map((r) => ({ name: r.name, on: r.test(m), forSec: r.forSec, sev: r.sev })), { name: 'PodCrashLoop', on: crash, forSec: 60, sev: 'critical' }];
      for (const r of all) {
        const k = c + r.name;
        cnt[k] = r.on ? (cnt[k] || 0) + 1 : 0;
        if (cnt[k] === r.forSec) {
          if (i >= WARMUP_TICKS) alarms.push(i);
          if (run.faultStartTick !== null && i >= run.faultStartTick && detectTick === null) { detectTick = i; rcaTop = [c]; sev = r.sev; }
          firing.add(k);
        }
      }
    }
  });
  return { alarms, detectTick, rcaTop, prioTriage: detectTick === null ? null : sev === 'critical' ? 'P1' : 'P2' };
}

/** B3: per-signal Gaussian 3-sigma (non-robust, trailing window) on raw metrics, 3-tick persistence. */
function runSigma(run) {
  const alarms = []; let detectTick = null; let rcaTop = null; let prio = null;
  const win = {}; const above = {}; const alarmOn = {};
  run.samples.forEach((s, i) => {
    const zs = {};
    for (const [c, m] of Object.entries(s.components)) {
      let zmax = 0;
      for (const [k, v] of Object.entries(m)) {
        if (v === undefined || k === 'restarts') continue;
        const w = (win[c + k] ||= new Ring(180));
        if (w.length >= 60) { const a = w.toArray(); const mu = mean(a); const sd = std(a) || 1e-6; zmax = Math.max(zmax, Math.abs(v - mu) / sd); }
        w.push(v);
      }
      zs[c] = zmax;
      above[c] = zmax > 3 ? (above[c] || 0) + 1 : 0;
      if (above[c] >= 3 && !alarmOn[c]) {
        alarmOn[c] = true;
        if (i >= WARMUP_TICKS) alarms.push(i);
        if (run.faultStartTick !== null && i >= run.faultStartTick && detectTick === null) {
          detectTick = i; rcaTop = Object.entries(zs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
          const n = Object.values(alarmOn).filter(Boolean).length; prio = n >= 3 ? 'P1' : n === 2 ? 'P2' : 'P3';
        }
      }
      if (above[c] === 0 && zmax < 2) alarmOn[c] = false;
    }
  });
  return { alarms, detectTick, rcaTop, prioTriage: prio };
}

const METHODS = {
  'B1-liveness (v3 backend)': runLiveness,
  'B2-static-rules (v3 dashboard)': (r) => runRules(r, V3_RULES),
  'B2+-static-rules+SLO': (r) => runRules(r, [...V3_RULES, ...SLO_RULES]),
  'B3-gaussian-3sigma': runSigma,
};

/** Closed-loop self-healing on one scenario (simulator in the loop). */
function runClosedLoop({ fault, seed, mode = 'auto' }) {
  const rng = new Rng(seed * 104729 + fault.length);
  const sim = new RtlsSimulator({ seed, startHour: rng.int(0, 23) });
  const startTick = rng.int(300, 360);
  sim.inject(fault, { startTick, intensity: 1 });
  const executor = { execute: async (d) => sim.remediate(d.component, d.action) };
  const rem = new RemediationEngine({ topology, clinical, executor, mode, clock: () => sim.now });
  const eng = new AnalyticsEngine({ topology, clinical, remediation: rem });
  let clearedTick = null; let detectTick = null;
  for (let i = 0; i < 900; i++) {
    const pkt = eng.canary.maybeEmit(sim.now); if (pkt) sim.injectCanary(pkt);
    eng.process(sim.step());
    if (detectTick === null && i >= startTick && [...eng.incidents.open.values()].some((x) => x.openedAt >= sim.t0 + startTick * 1000)) detectTick = i;
    if (clearedTick === null && i > startTick && !sim.active(fault)) clearedTick = i;
  }
  const actions = rem.history;
  const root = BY_ID[fault].root;
  return {
    fault, seed, detected: detectTick !== null, detectDelay: detectTick !== null ? detectTick - startTick : null,
    mitigated: clearedTick !== null, ttm: clearedTick !== null ? clearedTick - startTick : null,
    executed: actions.filter((a) => a.executedAt).length,
    wrongTarget: actions.filter((a) => a.executedAt && a.component !== root).length,
    blocked: actions.filter((a) => a.status === 'awaiting-approval' || (a.blockedBy && a.blockedBy.length)).length,
    pendingApproval: [...rem.pending.values()].map((p) => `${p.playbook}@${p.component}: ${p.blockedBy.join('; ')}`),
    inducedDowntimeSec: actions.filter((a) => a.executedAt).reduce((s, a) => s + (a.downtimeSec || 0), 0),
    succeeded: actions.filter((a) => a.status === 'succeeded').length,
  };
}

module.exports = { generate, runProposed, METHODS, CONFIGS, FAULTS, BY_ID, runClosedLoop, RUN_TICKS, WARMUP_TICKS };
