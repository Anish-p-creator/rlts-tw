'use strict';
const { pearson } = require('../util/stats');

/**
 * Topology-aware root-cause ranking (TA-PPR).
 *
 * A random walker moves over the service topology. From node i it steps to
 * neighbour j with weight
 *     w_ij = prior(type, direction) · (ε_c + |ρ(h_i, h_j)|) · (ε_a + â_j)
 * where â_j is j's *local-evidence* anomaly score (signals that measure j's
 * own behaviour: liveness, per-stage canary latency/loss, flow-conservation
 * ratios, its own latency/errors/resources – not back-pressure or starvation
 * symptoms) and ρ the correlation of their anomaly-score histories.
 * Direction priors encode how faults propagate: along a call edge the walker
 * prefers caller→callee (a slow callee explains a slow caller); along a host
 * edge container→host. A self-loop w_ii = λ·max(0, â_i − max_{j∈E(i)} â_j), with
 * E(i) the neighbours able to explain i (callees, host, data-flow peers), keeps
 * the walker on nodes whose evidence is not explained by a dependency. Personalised PageRank with restart
 * vector v ∝ â² + κ·a² yields π; the final score multiplies in a temporal
 * precedence factor (components that became anomalous first are more likely
 * causes):  r_i = π_i · (1 + β·exp(−(t_i − t_min)/τ)).
 */
const DEFAULTS = {
  alpha: 0.15, iters: 60, epsC: 0.15, epsA: 0.05, selfLoop: 2.0, beta: 0.6, tau: 15, kappa: 0.1,
  // [forward (from→to), backward (to→from)] weights per edge type
  priors: { dataflow: [1.0, 1.0], call: [1.0, 0.3], host: [0.5, 1.0] },
};

function rankRootCauses({ topology, scores, localScores = null, histories = {}, onsets = {}, opts = {} }) {
  const o = { ...DEFAULTS, ...opts, priors: { ...DEFAULTS.priors, ...(opts.priors || {}) } };
  const ids = topology.ids();
  const n = ids.length;
  const idx = new Map(ids.map((id, i) => [id, i]));
  const a = ids.map((id) => scores[id] || 0);
  const al = localScores ? ids.map((id) => localScores[id] || 0) : a;
  const vRaw = ids.map((id, i) => al[i] * al[i] + o.kappa * a[i] * a[i]);
  const total = vRaw.reduce((s, x) => s + x, 0);
  if (total < 1e-9) return [];

  // transition matrix rows
  const P = ids.map(() => new Float64Array(n));
  ids.forEach((id, i) => {
    const nb = topology.neighbors(id);
    let maxNb = 0;
    for (const e of nb) {
      const j = idx.get(e.id);
      const rho = histories[id] && histories[e.id] ? Math.abs(pearson(histories[id], histories[e.id])) : 0;
      const pr = o.priors[e.type] || [1, 1];
      const prior = e.dir === 'out' ? pr[0] : pr[1];
      const w = prior * (o.epsC + rho) * (o.epsA + al[j]);
      P[i][j] += w;
      // only neighbours that could *explain* i's anomaly compete with its self-loop:
      // its callees, its host, and data-flow peers (starvation or back-pressure)
      const explainer = e.type === 'dataflow' || (e.type === 'call' && e.dir === 'out') || (e.type === 'host' && e.dir === 'in');
      if (explainer && al[j] > maxNb) maxNb = al[j];
    }
    P[i][i] += o.selfLoop * Math.max(0, al[i] - maxNb) + 1e-6;
    let s = 0; for (let j = 0; j < n; j++) s += P[i][j];
    for (let j = 0; j < n; j++) P[i][j] /= s;
  });

  const v = vRaw.map((x) => x / total);
  let pi = v.slice();
  for (let it = 0; it < o.iters; it++) {
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (pi[i] === 0) continue;
      for (let j = 0; j < n; j++) if (P[i][j]) next[j] += pi[i] * P[i][j];
    }
    for (let j = 0; j < n; j++) next[j] = (1 - o.alpha) * next[j] + o.alpha * v[j];
    pi = Array.from(next);
  }

  const onsetVals = Object.entries(onsets).filter(([k, t]) => t != null && idx.has(k)).map(([, t]) => t);
  const tMin = onsetVals.length ? Math.min(...onsetVals) : null;
  const ranked = ids.map((id, i) => {
    const t = onsets[id];
    const prec = tMin !== null && t != null ? Math.exp(-(t - tMin) / 1000 / o.tau) : 0;
    return { id, score: pi[i] * (1 + o.beta * prec), pagerank: pi[i], anomaly: a[i], local: al[i], precedence: prec };
  }).filter((r) => r.anomaly > 0.05);
  ranked.sort((x, y) => y.score - x.score);
  const z = ranked.reduce((s, r) => s + r.score, 0) || 1;
  return ranked.map((r) => ({ ...r, confidence: r.score / z }));
}

/** Baseline: rank by anomaly score only (no topology, no time). */
function rankByScore(scores) {
  return Object.entries(scores).filter(([, s]) => s > 0.05).sort((x, y) => y[1] - x[1]).map(([id, s]) => ({ id, score: s }));
}

module.exports = { rankRootCauses, rankByScore, DEFAULTS };
