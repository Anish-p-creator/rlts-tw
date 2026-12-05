'use strict';
const { EventEmitter } = require('events');

/**
 * Groups component alarms into incidents, keeps RCA / clinical assessments
 * up to date and manages the lifecycle open → acknowledged → mitigating → resolved.
 */
class IncidentManager extends EventEmitter {
  constructor({ topology, joinWindowSec = 120, resolveAfterSec = 30, maxHistory = 500 } = {}) {
    super();
    this.topology = topology; this.joinWindow = joinWindowSec * 1000; this.resolveAfter = resolveAfterSec * 1000;
    this.open = new Map(); this.closed = []; this.seq = 0; this.maxHistory = maxHistory;
  }

  _distance(a, b) {
    if (a === b) return 0;
    const seen = new Set([a]); let frontier = [a];
    for (let d = 1; d <= 3; d++) {
      const next = [];
      for (const x of frontier) for (const e of this.topology.neighbors(x)) {
        if (e.id === b) return d;
        if (!seen.has(e.id)) { seen.add(e.id); next.push(e.id); }
      }
      frontier = next;
    }
    return Infinity;
  }

  onAlarm(ts, comp, onset) {
    for (const inc of this.open.values()) {
      const near = Object.keys(inc.members).some((m) => this._distance(m, comp) <= 2);
      if (inc.members[comp] || near || ts - inc.openedAt < this.joinWindow) {
        if (!inc.members[comp]) { inc.members[comp] = { onset, peak: 0 }; inc.timeline.push({ ts, event: `${comp} joined incident` }); }
        inc.onset = Math.min(inc.onset, onset); inc.lastAlarm = ts;
        return inc;
      }
    }
    const inc = {
      id: `INC-${String(++this.seq).padStart(4, '0')}`, status: 'open', openedAt: ts, onset, lastAlarm: ts,
      members: { [comp]: { onset, peak: 0 } }, peaks: {}, localPeaks: {}, signalPeaks: {}, impairPeaks: {}, rca: [], rcaHistory: [], clinical: null, cisHistory: [],
      timeline: [{ ts, event: `Detected: ${comp} anomalous` }], actions: [],
    };
    this.open.set(inc.id, inc);
    this.emit('opened', inc);
    return inc;
  }

  /** Update peaks; resolve incidents whose members are all quiet. */
  tick(ts, comps) {
    const resolved = [];
    for (const inc of this.open.values()) {
      let anyAlarm = false;
      for (const [name, c] of Object.entries(comps)) {
        if (c.score > (inc.peaks[name] || 0)) inc.peaks[name] = c.score;
        if (inc.members[name]) { inc.members[name].peak = Math.max(inc.members[name].peak, c.score); if (c.alarm) anyAlarm = true; }
        if ((c.local || 0) > (inc.localPeaks[name] || 0)) inc.localPeaks[name] = c.local;
        const sp = (inc.signalPeaks[name] ||= {}); const ip = (inc.impairPeaks[name] ||= {});
        for (const [s, v] of Object.entries(c.signals || {})) {
          if (v.score > (sp[s] || 0)) sp[s] = v.score;
          if ((v.impair || 0) > (ip[s] || 0)) ip[s] = v.impair;
        }
      }
      if (anyAlarm) inc.lastAlarm = ts;
      if (!anyAlarm && ts - inc.lastAlarm >= this.resolveAfter) {
        inc.status = 'resolved'; inc.resolvedAt = ts; inc.timeline.push({ ts, event: 'Resolved (all members quiet)' });
        resolved.push(inc);
      }
    }
    for (const inc of resolved) {
      this.open.delete(inc.id); this.closed.unshift(inc);
      if (this.closed.length > this.maxHistory) this.closed.pop();
      this.emit('resolved', inc);
    }
  }

  ack(id, user) {
    const inc = this.open.get(id); if (!inc) return null;
    if (inc.status === 'open') inc.status = 'acknowledged';
    inc.ackBy = user; inc.ackAt = Date.now(); inc.timeline.push({ ts: Date.now(), event: `Acknowledged by ${user}` });
    return inc;
  }

  all() { return [...this.open.values(), ...this.closed]; }
  get(id) { return this.open.get(id) || this.closed.find((i) => i.id === id); }
}

module.exports = { IncidentManager };
