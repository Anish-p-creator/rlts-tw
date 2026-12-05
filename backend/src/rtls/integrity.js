'use strict';
const { Ring } = require('../util/ring');

/**
 * RTLS data-path integrity: flow-conservation ratios across pipeline stages
 * (Kirchhoff-style: what enters a stage must leave it) computed over a sliding
 * window, plus per-gateway sensing-layer signals from fixed reference beacons.
 *
 *   accept_ratio  (mosquitto)   = Σ broker_accepted / Σ gateway_published
 *   consume_ratio (rtls-engine) = Σ engine_consumed / Σ broker_accepted
 *   write_ratio   (clickhouse)  = Σ db_written      / Σ engine_positions
 */
class IntegrityMonitor {
  constructor({ window = 10 } = {}) {
    this.w = window;
    this.r = { pub: new Ring(window), acc: new Ring(window), con: new Ring(window), pos: new Ring(window), wr: new Ring(window) };
  }
  update(rtls) {
    const f = rtls.flow || {};
    this.r.pub.push(f.published || 0); this.r.acc.push(f.accepted || 0); this.r.con.push(f.consumed || 0);
    this.r.pos.push(f.positions || 0); this.r.wr.push(f.written || 0);
    const sum = (ring) => ring.toArray().reduce((a, b) => a + b, 0);
    const ratio = (num, den) => (den > 5 ? Math.min(1.5, num / den) : undefined);
    const out = {
      mosquitto: { accept_ratio: ratio(sum(this.r.acc), sum(this.r.pub)) },
      'rtls-engine': { consume_ratio: ratio(sum(this.r.con), sum(this.r.acc)), staleness_med: rtls.stalenessMed },
      clickhouse: { write_ratio: ratio(sum(this.r.wr), sum(this.r.pos)) },
    };
    for (const [gw, g] of Object.entries(rtls.gateways || {})) {
      out[gw] = { msg_rate: g.msgs, ref_sightings: g.refSightings, ref_error_m: g.refErrorM, staleness_p95: g.stalenessP95 };
    }
    return out;
  }
}
module.exports = { IntegrityMonitor };
