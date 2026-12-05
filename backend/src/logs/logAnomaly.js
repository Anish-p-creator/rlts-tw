'use strict';
const { Drain } = require('./drain');
const { classify } = require('./level');
const { poissonSf, clamp } = require('../util/stats');
const { Ring } = require('../util/ring');

/**
 * Per-component log anomaly scorer combining
 *  (a) template novelty – a template never seen during warm-up appears
 *      (weighted by severity and repetition), and
 *  (b) error-burst surprise – Poisson upper-tail probability of the recent
 *      error count under an adaptive baseline rate.
 */
class LogAnomaly {
  constructor(opts = {}) {
    this.drain = opts.drain || new Drain();
    this.warmupTicks = opts.warmupTicks ?? 90;
    this.win = opts.window ?? 10;
    this.alpha = opts.alpha ?? 0.02;
    this.comp = new Map();
    this.tick = 0;
  }

  _c(name) {
    if (!this.comp.has(name)) {
      this.comp.set(name, { errs: new Ring(this.win), lam: 0.3, novelty: 0, novelSeen: new Map(), score: 0, counts: new Map() });
    }
    return this.comp.get(name);
  }

  /** Ingest a batch of log records for one tick. Returns enriched records. */
  ingest(records) {
    this.tick++;
    const perComp = new Map();
    const enriched = [];
    for (const r of records) {
      const level = r.level || classify(r.msg, r.stream);
      const t = this.drain.add(r.msg);
      const c = this._c(r.svc);
      if (t) c.counts.set(t.id, (c.counts.get(t.id) || 0) + 1);
      perComp.set(r.svc, (perComp.get(r.svc) || 0) + (level === 'err' ? 1 : 0));
      if (t && this.tick > this.warmupTicks) {
        const firstTimeForComp = (c.counts.get(t.id) === 1);
        if (t.isNew || firstTimeForComp || c.novelSeen.has(t.id)) {
          const rep = (c.novelSeen.get(t.id) || 0) + 1;
          c.novelSeen.set(t.id, rep);
          // severity-capped: repeated novel INFO lines (deploys, backups) must not look like a failure
          const [base, cap] = level === 'err' ? [0.55, 0.95] : level === 'warn' ? [0.25, 0.45] : [0.1, 0.25];
          c.novelty = Math.max(c.novelty, clamp(base + 0.1 * (rep - 1), 0, cap));
          if (level === 'err') c.errNovelty = Math.max(c.errNovelty || 0, c.novelty);
        }
      }
      enriched.push({ ...r, level, templateId: t?.id, template: t?.template });
    }
    for (const [name, c] of this.comp) {
      c.errs.push(perComp.get(name) || 0);
      const k = c.errs.toArray().reduce((a, b) => a + b, 0);
      const lamWin = Math.max(0.3, c.lam * this.win);
      const p = poissonSf(k, lamWin);
      const burst = clamp((-Math.log10(Math.max(p, 1e-300)) - 3) / 5);
      if (burst < 0.2) c.lam = (1 - this.alpha) * c.lam + this.alpha * ((perComp.get(name) || 0));
      c.novelty *= 0.96; c.errNovelty = (c.errNovelty || 0) * 0.96;
      if (c.novelty < 0.05) { c.novelty = 0; }
      c.burst = burst;
      // forget novelty bookkeeping slowly
      if (this.tick % 120 === 0) c.novelSeen.clear();
      c.score = Math.max(burst, c.novelty);
    }
    return enriched;
  }

  scores() {
    const out = {};
    for (const [name, c] of this.comp) out[name] = c.score;
    return out;
  }

  /** Error-specific evidence (error bursts or novel error templates) – used by the paging gate. */
  errorEvidence() {
    const out = {};
    for (const [name, c] of this.comp) out[name] = Math.max(c.burst || 0, c.errNovelty || 0);
    return out;
  }
}

module.exports = { LogAnomaly };
