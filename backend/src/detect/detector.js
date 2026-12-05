'use strict';
const { Ring } = require('../util/ring');
const { medMad, median, clamp } = require('../util/stats');

/**
 * Lagged, anomaly-aware robust detector (LARD) for one univariate stream.
 *
 *  baseline  = median/MAD of the eligible history excluding the newest L samples
 *  current   = median of the newest `smooth` raw samples (spike suppression)
 *  z         = directional robust z-score of current vs. baseline
 *  + one-sided CUSUM on the per-sample directional z for small sustained shifts
 *
 * Anomaly-aware baseline: while the stream is scored anomalous, the baseline
 * history receives the baseline median instead of the raw value, so a
 * long-lasting fault does not "teach" the detector that the fault is normal.
 * The freeze is bounded (freezeMax) to allow re-baselining after a genuine,
 * permanent regime change.
 */
class SignalDetector {
  constructor(spec, opts = {}) {
    this.spec = spec;
    this.W = opts.W ?? 180;
    this.L = opts.L ?? 30;
    this.smooth = opts.smooth ?? 3;
    this.warmup = opts.warmup ?? 60;
    this.zMin = opts.zMin ?? 4;
    this.zMax = opts.zMax ?? 10;
    this.cusumK = opts.cusumK ?? 1.5;
    this.cusumH = opts.cusumH ?? 20;
    this.freezeAt = opts.freezeAt ?? 0.4;
    this.freezeMax = opts.freezeMax ?? 400;
    this.useCusum = opts.useCusum ?? true;
    this.hist = new Ring(this.W + this.L);
    this.raw = new Ring(Math.max(1, this.smooth));
    this.S = 0;
    this.frozenFor = 0;
    this.n = 0;
    this.last = { score: 0, z: 0, baseline: NaN, sigma: NaN, value: NaN };
    this._cache = null; this._cacheAge = 99;
  }

  _baseline() {
    // Recompute the robust baseline every 5 samples (it moves slowly) – keeps
    // the cost O(W log W / 5) per sample.
    if (this._cache && this._cacheAge < 5) { this._cacheAge++; return this._cache; }
    const base = this.hist.slice(this.L, this.W);
    this._cache = medMad(base); this._cacheAge = 0;
    return this._cache;
  }

  update(x) {
    if (x === undefined || x === null || Number.isNaN(x)) return this.last;
    this.n++;
    this.raw.push(x);
    if (this.hist.length < this.warmup + this.L) {
      this.hist.push(x);
      this.last = { score: 0, z: 0, baseline: x, sigma: NaN, value: x };
      return this.last;
    }
    const { median: med, mad } = this._baseline();
    const sp = this.spec;
    const sigma = Math.max(1.4826 * mad, sp.floorAbs || 0, (sp.floorRel || 0) * Math.abs(med), 1e-9);
    const cur = this.smooth > 1 ? median(this.raw.toArray()) : x;
    const signedZ = (cur - med) / sigma;
    const dirZ = sp.dir === 'up' ? signedZ : sp.dir === 'down' ? -signedZ : Math.abs(signedZ);
    const robust = clamp((dirZ - this.zMin) / (this.zMax - this.zMin));

    let cus = 0;
    if (this.useCusum) {
      const e0 = (x - med) / sigma;
      const e = clamp(sp.dir === 'up' ? e0 : sp.dir === 'down' ? -e0 : Math.abs(e0), -4, 8);
      this.S = Math.min(3 * this.cusumH, Math.max(0, this.S + e - this.cusumK));
      cus = clamp(this.S / this.cusumH - 1);
    }
    const score = Math.max(robust, cus);

    // freeze on robust evidence only: CUSUM alone (slow drift) must not lock the baseline
    if (robust >= this.freezeAt && this.frozenFor < this.freezeMax) {
      this.hist.push(med); this.frozenFor++;
    } else {
      this.hist.push(x); if (robust < this.freezeAt) this.frozenFor = 0;
    }
    this.last = { score, z: dirZ, baseline: med, sigma, value: x };
    return this.last;
  }
}

/** Liveness: up==0 → 1 immediately. */
class LivenessDetector {
  constructor() { this.last = { score: 0, value: 1 }; }
  update(x) { this.last = { score: x < 0.5 ? 1 : 0, value: x, z: x < 0.5 ? 99 : 0 }; return this.last; }
}

/** Restart counter: any increment → decaying score. */
class CounterDetector {
  constructor() { this.prev = null; this.level = 0; this.last = { score: 0 }; }
  update(x) {
    if (this.prev !== null && x > this.prev) this.level = 0.9;
    else this.level *= 0.93;
    this.prev = x;
    this.last = { score: this.level < 0.05 ? 0 : this.level, value: x, z: 0 };
    return this.last;
  }
}

/**
 * Canary loss: input is 1 per lost canary attributed to this stage, 0 per
 * delivered canary, null when no canary concluded this tick.
 */
class LossDetector {
  constructor(win = 4) { this.win = new Ring(win); this.last = { score: 0 }; this.idle = 0; }
  update(x) {
    if (x === null || x === undefined) {
      // decay when nothing new concluded
      if (++this.idle > 30) this.win.clear();
      return this.last;
    }
    this.idle = 0;
    this.win.push(x);
    const arr = this.win.toArray();
    const lost = arr.reduce((a, b) => a + b, 0);
    const score = lost >= 2 ? 1 : lost === 1 ? 0.45 : 0;
    this.last = { score, value: lost, z: lost };
    return this.last;
  }
}

function makeDetector(spec, opts) {
  switch (spec.kind) {
    case 'liveness': return new LivenessDetector();
    case 'counter': return new CounterDetector();
    case 'loss': return new LossDetector();
    default: return new SignalDetector(spec, opts);
  }
}

module.exports = { SignalDetector, LivenessDetector, CounterDetector, LossDetector, makeDetector };
