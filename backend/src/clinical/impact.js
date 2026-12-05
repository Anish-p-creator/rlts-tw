'use strict';
const fs = require('fs');
const path = require('path');
const { clamp } = require('../util/stats');

/**
 * Clinical Impact Score (CIS).
 *
 * For each clinical use-case u:
 *   impairment  p_u = 1 − Π_{(c,w,cap) ∈ deps(u)} (1 − w · a_c^cap)
 *                 where a_c^cap = max over the signals of capability `cap` of
 *                 (anomaly score × functional severity) – a capability-scoped,
 *                 SLO-normalised degradation of component c
 *   urgency     f_u = 1 − exp(−D / T_u)      D = time since onset, T_u = tolerance
 *   exposure    e_u = clamp(occupancy(zones_u)/baseline, 0.2, 1.5) · night factor
 *   risk        r_u = (criticality_u / 5) · p_u · f_u · e_u
 * CIS = 100 · (1 − Π_u (1 − r_u)),  mapped to P1..P4 by thresholds.
 */
class ClinicalImpact {
  constructor(def) {
    this.def = def;
    this.useCases = def.useCases;
    this.caps = def.capabilities || {};
    this.th = def.priorityThresholds || { P1: 45, P2: 22, P3: 8 };
  }
  static load(file) {
    const f = file || path.join(__dirname, '../../config/clinical-usecases.json');
    return new ClinicalImpact(JSON.parse(fs.readFileSync(f, 'utf8')));
  }

  /** a_c restricted to a capability (max over the capability's signals). */
  _anomaly(c, cap, compScores, signalScores) {
    if (!cap) return compScores[c] || 0;
    const allowed = this.caps[cap] || [];
    const sig = signalScores[c] || {};
    let m = 0;
    for (const s of allowed) if (sig[s] > m) m = sig[s];
    return m;
  }

  priorityOf(cis) {
    if (cis >= this.th.P1) return 'P1';
    if (cis >= this.th.P2) return 'P2';
    if (cis >= this.th.P3) return 'P3';
    return 'P4';
  }

  /**
   * @param {object} p
   *  compScores   {component: 0..1}
   *  signalScores {component: {signal: 0..1}}
   *  durationSec  time since incident onset
   *  occupancy    {zone: tags currently present}, baseline {zone: typical}
   *  hour         local hour (0-23)
   */
  assess({ compScores, signalScores = {}, durationSec = 0, occupancy = {}, baseline = {}, hour = 12 }) {
    const out = [];
    let prod = 1;
    const night = hour < 7 || hour >= 21;
    for (const u of this.useCases) {
      let keep = 1; const drivers = [];
      for (const [c, w, cap] of u.deps) {
        const a = this._anomaly(c, cap, compScores, signalScores);
        if (a > 0.05) drivers.push({ component: c, capability: cap || 'any', anomaly: +a.toFixed(2), weight: w });
        keep *= 1 - clamp(w * a);
      }
      const p = 1 - keep;
      const f = 1 - Math.exp(-Math.max(0, durationSec) / u.toleranceSec);
      let e = 1;
      if (u.zones && u.zones.length) {
        let occ = 0, base = 0;
        for (const z of u.zones) { occ += occupancy[z] ?? baseline[z] ?? 1; base += baseline[z] ?? occupancy[z] ?? 1; }
        e = clamp(base > 0 ? occ / base : 1, 0.2, 1.5);
      }
      if (night && u.nightFactor) e *= u.nightFactor;
      const r = clamp((u.criticality / 5) * p * f * e);
      prod *= 1 - r;
      out.push({
        id: u.id, name: u.name, criticality: u.criticality, toleranceSec: u.toleranceSec, zones: u.zones,
        impairment: +p.toFixed(3), urgency: +f.toFixed(3), exposure: +e.toFixed(2), risk: +r.toFixed(3),
        drivers: drivers.sort((x, y) => y.anomaly * y.weight - x.anomaly * x.weight).slice(0, 3),
        narrative: p > 0.1
          ? `${u.name}: ${(p * 100).toFixed(0)}% impaired${u.zones?.length ? ' in ' + u.zones.join('/') : ''}; ${Math.round(durationSec)}s elapsed vs ${u.toleranceSec}s tolerance`
          : null,
      });
    }
    const cis = 100 * (1 - prod);
    out.sort((x, y) => y.risk - x.risk);
    return { cis: +cis.toFixed(1), priority: this.priorityOf(cis), useCases: out };
  }

  /** Expected clinical cost of taking `component` fully offline for `sec` seconds (blast radius). */
  blastRadius(component, sec, ctx = {}) {
    const compScores = { [component]: 1 };
    const signalScores = { [component]: Object.fromEntries(Object.values(this.caps).flat().map((s) => [s, 1])) };
    return this.assess({ ...ctx, compScores, signalScores, durationSec: sec });
  }
}

module.exports = { ClinicalImpact };
