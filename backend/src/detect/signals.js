'use strict';
/**
 * Signal registry. `dir` says which direction is harmful:
 *   up   – only increases are anomalous (latency, errors, queue …)
 *   down – only decreases are anomalous (throughput, flow-conservation ratios …)
 *   both – two-sided
 * Floors stop the robust sigma collapsing to 0 on very flat signals
 * (sigma = max(1.4826·MAD, floorAbs, floorRel·|median|)).
 * `kind` = 'metric' (statistical detector), 'liveness', 'counter', 'loss'.
 */
const SIGNALS = {
  up:            { kind: 'liveness', label: 'Container liveness' },
  restarts:      { kind: 'counter', label: 'Restart counter' },
  cpu:           { kind: 'metric', dir: 'up', floorAbs: 2.5, floorRel: 0.05, label: 'CPU %' },
  mem:           { kind: 'metric', dir: 'up', floorAbs: 2.5, floorRel: 0.02, label: 'Memory %' },
  disk:          { kind: 'metric', dir: 'up', floorAbs: 1.0, floorRel: 0.0, label: 'Disk %' },
  latency_ms:    { kind: 'metric', dir: 'up', floorAbs: 2, floorRel: 0.12, label: 'Latency (ms)' },
  err_rate:      { kind: 'metric', dir: 'up', floorAbs: 0.006, floorRel: 0.2, label: 'Error ratio' },
  throughput:    { kind: 'metric', dir: 'down', floorAbs: 2, floorRel: 0.08, label: 'Throughput (/s)' },
  queue:         { kind: 'metric', dir: 'up', floorAbs: 8, floorRel: 0.2, label: 'Queue depth' },
  msg_rate:      { kind: 'metric', dir: 'down', floorAbs: 1.5, floorRel: 0.1, label: 'BLE msgs/s' },
  ref_sightings: { kind: 'metric', dir: 'down', floorAbs: 0.25, floorRel: 0.1, label: 'Reference-beacon sightings/s' },
  ref_error_m:   { kind: 'metric', dir: 'up', floorAbs: 0.35, floorRel: 0.15, label: 'Reference-beacon position error (m)' },
  accept_ratio:  { kind: 'metric', dir: 'down', floorAbs: 0.03, floorRel: 0, label: 'Broker accept ratio' },
  consume_ratio: { kind: 'metric', dir: 'down', floorAbs: 0.04, floorRel: 0, label: 'Engine consume ratio' },
  write_ratio:   { kind: 'metric', dir: 'down', floorAbs: 0.04, floorRel: 0, label: 'DB write ratio' },
  canary_ms:     { kind: 'metric', dir: 'up', floorAbs: 25, floorRel: 0.2, label: 'Canary stage latency (ms)' },
  canary_loss:   { kind: 'loss', label: 'Canary loss' },
  staleness_p95: { kind: 'metric', dir: 'up', floorAbs: 1.2, floorRel: 0.15, label: 'Zone tag staleness p95 (s)' },
  staleness_med: { kind: 'metric', dir: 'up', floorAbs: 0.8, floorRel: 0.15, label: 'Hospital-wide tag staleness median (s)' },
};

/** Signals that belong to the "RTLS data-path integrity" family (for ablation). */
const INTEGRITY_SIGNALS = new Set(['msg_rate', 'ref_sightings', 'ref_error_m', 'accept_ratio',
  'consume_ratio', 'write_ratio', 'canary_ms', 'canary_loss', 'staleness_p95', 'staleness_med']);

/**
 * Functional severity of a signal value (0..1), independent of how
 * statistically surprising it is. Used by the Clinical Impact Score so that a
 * "certainly abnormal but harmless" deviation (e.g. +20 ms latency) does not
 * count as an outage. b = detector baseline.
 */
const c01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const rel = (v, b) => (b > 1e-9 ? v / b : v > 0 ? 10 : 1);
const SEVERITY = {
  up: (v) => (v < 0.5 ? 1 : 0),
  restarts: () => 0.5,
  cpu: (v) => c01((v - 80) / 20),
  mem: (v) => c01((v - 85) / 15),
  disk: (v) => c01((v - 90) / 8),
  // absolute, tolerance-oriented: <200 ms is harmless for any clinical workflow, ≥2 s is an outage
  latency_ms: (v) => c01((v - 200) / 1800),
  err_rate: (v) => c01(v / 0.3),
  throughput: (v, b) => c01(1 - rel(v, b)),
  queue: (v, b) => c01((v - b) / 50000),
  msg_rate: (v, b) => c01(1 - rel(v, b)),
  ref_sightings: (v, b) => c01(1 - rel(v, b)),
  ref_error_m: (v, b) => c01((v - b) / 4),
  accept_ratio: (v) => c01(1 - v),
  consume_ratio: (v) => c01(1 - v),
  write_ratio: (v) => c01(1 - v),
  canary_ms: (v) => c01((v - 1000) / 9000),
  canary_loss: (v) => c01(v),
  staleness_p95: (v, b) => c01((v - b) / 30),
  staleness_med: (v, b) => c01((v - b) / 30),
  logs: () => 0.3,
};
function severity(signal, value, baseline) {
  const f = SEVERITY[signal];
  if (!f || value === null || value === undefined) return 0.3;
  return f(value, baseline);
}

/**
 * Signals that mostly reflect *other* components' behaviour (back-pressure,
 * starvation, end-user symptoms). They still raise alarms, but are
 * down-weighted as root-cause evidence in RCA.
 */
const NON_LOCAL = new Set(['queue', 'throughput', 'staleness_p95', 'staleness_med']);
const NON_LOCAL_BY_TYPE = { gateway: new Set(['err_rate']) };
function isLocal(signal, nodeType) {
  if (NON_LOCAL.has(signal)) return false;
  if (NON_LOCAL_BY_TYPE[nodeType] && NON_LOCAL_BY_TYPE[nodeType].has(signal)) return false;
  return true;
}

function specFor(name) { return SIGNALS[name] || { kind: 'metric', dir: 'both', floorAbs: 1, floorRel: 0.1, label: name }; }

module.exports = { SIGNALS, INTEGRITY_SIGNALS, specFor, severity, isLocal };
