'use strict';
const { EventEmitter } = require('events');
const { AnalyticsEngine } = require('./engine');
const { Topology } = require('./rca/graph');
const { ClinicalImpact } = require('./clinical/impact');
const { RemediationEngine } = require('./remediation/engine');
const { SimSource } = require('./collectors/simsource');
const { LiveSource } = require('./collectors/live');
const { DockerExecutor } = require('./collectors/executors');

/** Wires a data source (sim | live) to the analytics engine and drives the tick loop. */
class Runtime extends EventEmitter {
  constructor(cfg, audit, log = console) {
    super();
    this.cfg = cfg; this.audit = audit; this.log = log;
    this.topology = Topology.load();
    this.clinical = ClinicalImpact.load();
    this.source = cfg.mode === 'live' ? new LiveSource(cfg, log) : new SimSource({ seed: cfg.simSeed });
    const executor = cfg.mode === 'live'
      ? new DockerExecutor({ dockerBin: cfg.dockerBin, containers: cfg.containers, mqttPublish: this.source.client ? (t, m) => this.source.client.publish(t, m) : null })
      : this.source.executor;
    this.remediation = new RemediationEngine({ topology: this.topology, clinical: this.clinical, executor, mode: cfg.remediationMode, audit: (e) => audit.write(e), clock: () => this.source.now() });
    const secret = cfg.canarySecret || require('crypto').randomBytes(16).toString('hex');
    this.engine = new AnalyticsEngine({
      topology: this.topology, clinical: this.clinical, remediation: this.remediation,
      opts: { redaction: { redactIps: cfg.redactIps }, canary: { secret, interval: cfg.canaryIntervalSec, stages: cfg.mode === 'live' && !cfg.canaryDbProbeUrl ? ['broker', 'engine'] : ['broker', 'engine', 'db'] } },
    });
    this.engine.incidents.on('opened', (i) => { audit.write({ type: 'incident.opened', id: i.id }); this.emit('incident', i); });
    this.engine.incidents.on('resolved', (i) => { audit.write({ type: 'incident.resolved', id: i.id }); this.emit('incident', i); });
    this.remediation.on('action', (a) => this.emit('action', a));
    this.lastTickMs = 0; this.ticks = 0; this.running = false;
  }

  /** Sim mode: replay `prewarm` seconds of simulated history instantly so the UI is useful immediately. */
  async prewarm() {
    const n = this.source.prewarm || 0;
    for (let i = 0; i < n; i++) {
      const pkt = this.engine.canary.maybeEmit(this.source.now());
      if (pkt) this.source.injectCanary(pkt);
      this.engine.process(await this.source.next());
    }
  }

  async start() {
    if (this.cfg.mode === 'sim') await this.prewarm();
    this.running = true;
    const loop = async () => {
      if (!this.running) return;
      const t0 = Date.now();
      try {
        const pkt = this.engine.canary.maybeEmit(this.source.now());
        if (pkt) this.source.injectCanary(pkt);
        const sample = await this.source.next();
        const res = this.engine.process(sample);
        this.ticks++;
        this.lastTickMs = Date.now() - t0;
        this.emit('tick', res, sample);
      } catch (e) { this.log.error('[runtime] tick failed:', e.stack || e.message); }
      this.timer = setTimeout(loop, Math.max(0, this.cfg.tickMs - (Date.now() - t0)));
    };
    loop();
  }
  stop() { this.running = false; clearTimeout(this.timer); if (this.source.stop) this.source.stop(); }
}
module.exports = { Runtime };
