'use strict';
/**
 * Deterministic PRNG (mulberry32) + helpers so that every simulation and
 * experiment is exactly reproducible from a seed.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  constructor(seed = 1) { this.r = mulberry32(seed); this._spare = null; }
  next() { return this.r(); }
  uniform(a = 0, b = 1) { return a + (b - a) * this.r(); }
  int(a, b) { return Math.floor(this.uniform(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.r() * arr.length)]; }
  chance(p) { return this.r() < p; }
  normal(mu = 0, sigma = 1) {
    if (this._spare !== null) { const s = this._spare; this._spare = null; return mu + sigma * s; }
    let u, v, s;
    do { u = this.r() * 2 - 1; v = this.r() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s);
    this._spare = v * m;
    return mu + sigma * u * m;
  }
  /** Poisson sample (Knuth for small lambda, normal approx for large). */
  poisson(lambda) {
    if (lambda <= 0) return 0;
    if (lambda > 50) return Math.max(0, Math.round(this.normal(lambda, Math.sqrt(lambda))));
    const L = Math.exp(-lambda); let k = 0, p = 1;
    do { k++; p *= this.r(); } while (p > L);
    return k - 1;
  }
  /** Heavy-tailed noise: mostly gaussian with occasional spikes. */
  spiky(sigma, pSpike = 0.01, spikeMul = 6) {
    return this.chance(pSpike) ? this.normal(0, sigma * spikeMul) : this.normal(0, sigma);
  }
}

module.exports = { Rng, mulberry32 };
