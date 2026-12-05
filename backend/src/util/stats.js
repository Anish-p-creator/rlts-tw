'use strict';

function median(arr) {
  const n = arr.length;
  if (!n) return NaN;
  const s = Float64Array.from(arr).sort();
  return n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}

/** Returns {median, mad} with a single sort per call. */
function medMad(arr) {
  const n = arr.length;
  if (!n) return { median: NaN, mad: NaN };
  const s = Float64Array.from(arr).sort();
  const med = n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
  for (let i = 0; i < n; i++) s[i] = Math.abs(s[i] - med);
  s.sort();
  const mad = n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
  return { median: med, mad };
}

function mean(arr) { let s = 0; for (const x of arr) s += x; return arr.length ? s / arr.length : NaN; }

function std(arr) {
  const m = mean(arr); let s = 0;
  for (const x of arr) s += (x - m) * (x - m);
  return arr.length > 1 ? Math.sqrt(s / (arr.length - 1)) : 0;
}

function quantile(arr, q) {
  if (!arr.length) return NaN;
  const s = Float64Array.from(arr).sort();
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Pearson correlation of two equal-length arrays; 0 when degenerate. */
function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  if (da < 1e-12 || db < 1e-12) return 0;
  return num / Math.sqrt(da * db);
}

/** Spearman rank correlation. */
function spearman(a, b) {
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]);
    const r = new Array(v.length);
    for (let i = 0; i < idx.length;) {
      let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  return pearson(rank(a), rank(b));
}

/** Upper-tail Poisson probability P(X >= k | lambda). */
function poissonSf(k, lambda) {
  if (k <= 0) return 1;
  if (lambda <= 0) return 0;
  let term = Math.exp(-lambda), cdf = term;
  for (let i = 1; i < k; i++) { term *= lambda / i; cdf += term; }
  return Math.max(0, 1 - cdf);
}

const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);

/** Bootstrap 95% CI of the mean (deterministic given rng). */
function bootstrapCI(values, rng, iters = 1000) {
  if (!values.length) return [NaN, NaN];
  const means = [];
  for (let b = 0; b < iters; b++) {
    let s = 0;
    for (let i = 0; i < values.length; i++) s += values[Math.floor(rng.next() * values.length)];
    means.push(s / values.length);
  }
  return [quantile(means, 0.025), quantile(means, 0.975)];
}

module.exports = { median, medMad, mean, std, quantile, pearson, spearman, poissonSf, clamp, bootstrapCI };
