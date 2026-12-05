'use strict';
const crypto = require('crypto');

/**
 * Phantom-tag canary prober.
 *
 * Every `interval` seconds a synthetic, HMAC-signed tag sighting is injected
 * at the ingress of the BLE pipeline. Each stage (broker → engine → database)
 * reports when the canary passed it. Per-stage latency and, on timeout, the
 * first stage it never reached are attributed to that stage's component.
 * The signature lets every downstream consumer recognise – and quarantine –
 * canaries so that they never appear in clinical views or raise clinical alarms.
 */
class CanaryProber {
  constructor({ interval = 5, timeout = 12, secret = 'change-me', stages = ['broker', 'engine', 'db'],
    stageComponent = { broker: 'mosquitto', engine: 'rtls-engine', db: 'clickhouse' } } = {}) {
    this.interval = interval * 1000; this.timeout = timeout * 1000;
    this.secret = secret; this.stages = stages; this.stageComponent = stageComponent;
    this.seq = 0; this.lastEmit = -Infinity; this.inflight = new Map();
    this.recent = []; // last concluded results
  }

  sign(id, sentAt) {
    return crypto.createHmac('sha256', this.secret).update(`${id}|${sentAt}`).digest('hex').slice(0, 16);
  }
  verify(pkt) { return pkt && pkt.sig === this.sign(pkt.id, pkt.sentAt); }
  static isCanaryId(id) { return typeof id === 'string' && id.startsWith('CANARY-'); }

  maybeEmit(now) {
    if (now - this.lastEmit < this.interval) return null;
    this.lastEmit = now;
    const id = `CANARY-${++this.seq}`;
    const pkt = { id, seq: this.seq, sentAt: now, sig: this.sign(id, now) };
    this.inflight.set(id, { ...pkt, seen: {} });
    return pkt;
  }

  observe(id, stage, ts) {
    const c = this.inflight.get(id);
    if (c && c.seen[stage] === undefined) c.seen[stage] = ts;
  }

  /** Conclude finished/timed-out canaries. Returns per-component signals for this tick. */
  collect(now) {
    const latency = {}; const loss = {};
    let e2e = null;
    for (const [id, c] of this.inflight) {
      const last = this.stages[this.stages.length - 1];
      const done = c.seen[last] !== undefined;
      const expired = now - c.sentAt > this.timeout;
      if (!done && !expired) continue;
      this.inflight.delete(id);
      let prev = c.sentAt; let lostAt = null;
      for (const st of this.stages) {
        const comp = this.stageComponent[st];
        if (c.seen[st] === undefined) { lostAt = st; loss[comp] = 1; break; }
        latency[comp] = Math.max(0, c.seen[st] - prev); loss[comp] = 0; prev = c.seen[st];
      }
      if (!lostAt) e2e = c.seen[last] - c.sentAt;
      this.recent.push({ id, sentAt: c.sentAt, e2eMs: lostAt ? null : e2e, lostAt, stages: { ...c.seen } });
      if (this.recent.length > 200) this.recent.shift();
    }
    return { latency, loss, e2e };
  }
}

module.exports = { CanaryProber };
