'use strict';
const { Ring } = require('../util/ring');

/**
 * Fuses per-signal scores of one component into a component anomaly score
 * and an alarm state with persistence + hysteresis.
 *
 *   fused = 1 - Π_{j in top-m}(1 - s_j)    (noisy-OR over the m strongest signals)
 *   alarm ON  when fused ≥ θon for k consecutive ticks AND the clinical gate is
 *             open (sustained functional impairment or hard evidence), or a hard
 *             signal (liveness) fires
 *   alarm OFF when fused <  θoff for `clearAfter` consecutive ticks
 * Anomalies that never pass the gate are kept as non-paging "observations".
 */
class ComponentState {
  constructor(name, opts = {}) {
    this.name = name;
    this.thetaOn = opts.thetaOn ?? 0.5;
    this.thetaOff = opts.thetaOff ?? 0.25;
    this.k = opts.persistence ?? 3;
    this.clearAfter = opts.clearAfter ?? 15;
    this.topM = opts.topM ?? 2;
    this.history = new Ring(opts.historyLen ?? 600);
    this.above = 0; this.below = 0;
    this.alarm = false; this.onset = null; this.firstAbove = null;
    this.score = 0; this.contrib = [];
  }

  update(ts, signalScores, hard = false, gate = true) {
    const entries = Object.entries(signalScores).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    let prod = 1;
    for (let i = 0; i < Math.min(this.topM, entries.length); i++) prod *= 1 - entries[i][1];
    const fused = 1 - prod;
    this.score = fused;
    this.contrib = entries.slice(0, 4).map(([signal, score]) => ({ signal, score: +score.toFixed(3) }));
    this.history.push(fused);

    let changed = null;
    if (fused >= this.thetaOn) {
      if (this.above === 0) this.firstAbove = ts;
      this.above++; this.below = 0;
    } else {
      this.above = 0;
      if (fused < this.thetaOff) this.below++; else this.below = 0;
    }
    this.observation = !this.alarm && this.above >= this.k && !gate;
    if (!this.alarm && ((this.above >= this.k && gate) || hard)) {
      this.alarm = true; this.onset = hard && this.above < 1 ? ts : (this.firstAbove ?? ts); changed = 'on';
    } else if (this.alarm && this.below >= this.clearAfter) {
      this.alarm = false; changed = 'off';
    }
    return changed;
  }
}

module.exports = { ComponentState };
