'use strict';
const { RtlsSimulator } = require('../sim/simulator');
const { SimExecutor } = require('./executors');

/** Real-time driver around the digital twin (MODE=sim): demo, training, fault drills. */
class SimSource {
  constructor({ seed = 42 } = {}) {
    // the twin keeps its own clock; we anchor it to wall-clock time for the UI
    // the twin starts PREWARM seconds in the past so the detectors have a baseline at once
    this.prewarm = 200;
    const start = Date.now() - this.prewarm * 1000;
    this.sim = new RtlsSimulator({ seed, startHour: 0, t0: start, nuisance: false });
    this.executor = new SimExecutor(this.sim);
    this.kind = 'sim';
  }
  injectCanary(pkt) { this.sim.injectCanary(pkt); }
  now() { return this.sim.now; }
  async next() { return this.sim.step(); }
  inject(id, intensity = 1) { this.sim.inject(id, { intensity }); }
  clear(id) { if (id) this.sim.clear(id); else for (const [f] of this.sim.faults) this.sim.clear(f); }
  activeFaults() { return this.sim.activeFaults(); }
}
module.exports = { SimSource };
