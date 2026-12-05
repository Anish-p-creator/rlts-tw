'use strict';
/**
 * Holt's linear-trend exponential smoothing with a residual-based band, used
 * for time-to-exhaustion forecasts (disk, memory, tag battery …).
 */
class Holt {
  constructor({ alpha = 0.1, beta = 0.02 } = {}) {
    this.alpha = alpha; this.beta = beta;
    this.level = null; this.trend = 0; this.n = 0; this.resVar = 0;
  }
  update(x) {
    if (this.level === null) { this.level = x; this.n = 1; return; }
    const pred = this.level + this.trend;
    const r = x - pred;
    this.resVar = this.n < 2 ? r * r : 0.98 * this.resVar + 0.02 * r * r;
    const prevLevel = this.level;
    this.level = this.alpha * x + (1 - this.alpha) * (this.level + this.trend);
    this.trend = this.beta * (this.level - prevLevel) + (1 - this.beta) * this.trend;
    this.n++;
  }
  forecast(h) { return this.level + h * this.trend; }
  /** Steps until the forecast crosses `threshold` (Infinity if never within maxH). */
  timeTo(threshold, maxH = 1e6) {
    if (this.level === null) return Infinity;
    if (this.level >= threshold) return 0;
    if (this.trend <= 1e-9) return Infinity;
    const h = (threshold - this.level) / this.trend;
    return h > maxH ? Infinity : h;
  }
  band(h) { const sd = Math.sqrt(this.resVar) * Math.sqrt(Math.max(1, h)); return [this.forecast(h) - 1.96 * sd, this.forecast(h) + 1.96 * sd]; }
}
module.exports = { Holt };
