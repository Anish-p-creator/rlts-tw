'use strict';
const fs = require('fs');
const { spawn } = require('child_process');
const { run, SAFE_NAME } = require('./executors');

/**
 * Live collector (MODE=live). Builds one sample per tick from
 *   • Prometheus (node-exporter, cAdvisor, service exporters) – config/live-signals.json
 *   • Docker Engine (liveness, restart counts, shared `docker logs -f` streams)
 *   • MQTT (optional): BLE ingress counts per gateway, engine positions,
 *     gateway stats, reference beacons, phantom-tag canary round-trips
 * Every input is optional; missing ones simply produce no signal.
 */
class LiveSource {
  constructor(cfg, log = console) {
    this.cfg = cfg; this.log = log; this.kind = 'live';
    this.signals = JSON.parse(fs.readFileSync(cfg.liveSignalsFile, 'utf8'));
    this.containers = cfg.containers.filter((c) => SAFE_NAME.test(c));
    this.logBuf = []; this.streams = [];
    this.docker = {}; this.lastDocker = 0;
    this.counts = this._zeroCounts(); this.canaryObs = [];
    this.refBeacons = this._parseRefs(cfg.referenceBeacons);
    this.lastSeen = new Map(); // tagId -> ts (for staleness)
    this.tagZone = new Map();
    this._startLogs();
    this._startMqtt();
  }

  _zeroCounts() { return { gw: {}, published: 0, accepted: 0, positions: 0, gwPublished: {}, ref: {}, refErr: {} }; }
  _parseRefs(s) {
    const out = new Map();
    for (const part of (s || '').split(';').map((x) => x.trim()).filter(Boolean)) {
      const [tag, gw, xy] = part.split('@'); const [x, y] = (xy || '0,0').split(',').map(Number);
      out.set(tag, { gw, x, y });
    }
    return out;
  }

  _startLogs() {
    for (const name of this.containers) {
      const spawnStream = () => {
        const p = spawn(this.cfg.dockerBin, ['logs', '-f', '--since', '1s', name]);
        const onData = (stream) => (d) => {
          for (const line of d.toString().split('\n')) if (line.trim()) {
            this.logBuf.push({ ts: Date.now(), svc: name, msg: line.slice(0, 4000), stream });
            if (this.logBuf.length > 20000) this.logBuf.shift();
          }
        };
        p.stdout.on('data', onData('stdout')); p.stderr.on('data', onData('stderr'));
        p.on('error', (e) => this.log.warn(`[live] docker logs ${name}: ${e.message}`));
        p.on('close', () => setTimeout(spawnStream, 5000).unref()); // follow container restarts
        this.streams.push(p);
      };
      spawnStream();
    }
  }

  _startMqtt() {
    const m = this.cfg.mqtt;
    if (!m.url) return;
    let mqtt;
    try { mqtt = require('mqtt'); } catch { this.log.warn('[live] MQTT_URL set but the optional "mqtt" package is not installed (npm i mqtt)'); return; }
    this.client = mqtt.connect(m.url, { username: m.username || undefined, password: m.password || undefined, clientId: `tw-sentinel-${process.pid}` });
    this.client.on('connect', () => {
      this.client.subscribe([m.ingressTopic, m.positionsTopic, m.gatewayStatsTopic]);
      this.log.info(`[live] MQTT connected ${m.url}`);
    });
    this.client.on('error', (e) => this.log.warn('[live] MQTT error ' + e.message));
    const match = (filter, topic) => {
      const f = filter.split('/'); const t = topic.split('/');
      for (let i = 0; i < f.length; i++) { if (f[i] === '#') return true; if (f[i] !== '+' && f[i] !== t[i]) return false; }
      return f.length === t.length;
    };
    this.client.on('message', (topic, payload) => {
      let msg = null; try { msg = JSON.parse(payload.toString()); } catch { /* non-JSON payloads still count */ }
      const tagId = msg && msg[m.tagIdField];
      const now = Date.now();
      if (msg && typeof tagId === 'string' && tagId.startsWith('CANARY-')) {
        const stage = match(m.positionsTopic, topic) ? 'engine' : 'broker';
        this.canaryObs.push({ id: tagId, stage, ts: now });
        if (stage === 'engine' && this.cfg.canaryDbProbeUrl) this._probeDb(tagId);
        return; // canaries are quarantined: never counted as clinical data
      }
      if (match(m.ingressTopic, topic)) {
        const gw = topic.split('/')[m.gatewayTopicIndex] || 'unknown';
        this.counts.accepted++; this.counts.gw[gw] = (this.counts.gw[gw] || 0) + 1;
        if (tagId && this.refBeacons.has(tagId)) this.counts.ref[gw] = (this.counts.ref[gw] || 0) + 1;
      } else if (match(m.positionsTopic, topic)) {
        this.counts.positions++;
        if (tagId) {
          this.lastSeen.set(tagId, now);
          if (msg.zone) this.tagZone.set(tagId, msg.zone);
          const ref = this.refBeacons.get(tagId);
          if (ref && Number.isFinite(msg.x) && Number.isFinite(msg.y)) (this.counts.refErr[ref.gw] ||= []).push(Math.hypot(msg.x - ref.x, msg.y - ref.y));
        }
      } else if (match(m.gatewayStatsTopic, topic) && msg) {
        const gw = topic.split('/')[2];
        if (Number.isFinite(msg.published)) this.counts.gwPublished[gw] = msg.published;
      }
    });
  }

  async _probeDb(id) {
    const url = this.cfg.canaryDbProbeUrl.replace('{id}', encodeURIComponent(id));
    for (let i = 0; i < 10; i++) {
      try { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); if (r.ok) { this.canaryObs.push({ id, stage: 'db', ts: Date.now() }); return; } } catch { /* retry */ }
      await new Promise((res) => setTimeout(res, 1000));
    }
  }

  injectCanary(pkt) {
    if (!this.client) return;
    this.client.publish(this.cfg.mqtt.canaryTopic, JSON.stringify({ [this.cfg.mqtt.tagIdField]: pkt.id, sentAt: pkt.sentAt, sig: pkt.sig, rssi: -60, canary: true }));
  }

  now() { return Date.now(); }

  async _prom(q) {
    try {
      const u = `${this.cfg.prometheusUrl}/api/v1/query?query=${encodeURIComponent(q)}`;
      const r = await fetch(u, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) return undefined;
      const j = await r.json();
      const v = j?.data?.result?.[0]?.value?.[1];
      return v === undefined ? undefined : Number(v);
    } catch { return undefined; }
  }

  async _dockerState() {
    if (Date.now() - this.lastDocker < 4000) return this.docker;
    this.lastDocker = Date.now();
    const res = await run(this.cfg.dockerBin, ['inspect', '--format', '{{.Name}}|{{.State.Running}}|{{.RestartCount}}', ...this.containers], 8000);
    const out = {};
    for (const line of (res.out || '').split('\n').filter(Boolean)) {
      const [n, running, rc] = line.split('|');
      out[n.replace(/^\//, '')] = { up: running === 'true' ? 1 : 0, restarts: Number(rc) || 0 };
    }
    for (const c of this.containers) if (!out[c]) out[c] = { up: 0, restarts: this.docker[c]?.restarts || 0 };
    this.docker = out;
    return out;
  }

  async next() {
    const S = this.signals;
    const comps = { host: {} };
    const jobs = [];
    for (const [sig, q] of Object.entries(S.host || {})) jobs.push(this._prom(q).then((v) => { if (v !== undefined) comps.host[sig] = v; }));
    for (const c of this.containers) {
      comps[c] = {};
      for (const [sig, q] of Object.entries(S.container || {})) jobs.push(this._prom(q.replaceAll('{name}', c)).then((v) => { if (v !== undefined) comps[c][sig] = v; }));
      for (const [sig, q] of Object.entries(S.components?.[c] || {})) jobs.push(this._prom(q.replaceAll('{name}', c)).then((v) => { if (v !== undefined) comps[c][sig] = v; }));
    }
    jobs.push(this._dockerState().then((d) => { for (const [c, v] of Object.entries(d)) Object.assign((comps[c] ||= {}), v); }));
    await Promise.all(jobs);

    const sample = { ts: Date.now(), components: comps, logs: this.logBuf.splice(0), canaryObs: this.canaryObs.splice(0) };
    if (this.client) {
      const k = this.counts; this.counts = this._zeroCounts();
      const gateways = {};
      for (const [gw, n] of Object.entries(k.gw)) {
        const errs = k.refErr[gw] || [];
        gateways[gw] = { msgs: n, refSightings: this.refBeacons.size ? (k.ref[gw] || 0) : undefined, refErrorM: errs.length ? errs.sort((a, b) => a - b)[errs.length >> 1] : undefined };
      }
      const published = Object.keys(k.gwPublished).length ? Object.values(k.gwPublished).reduce((a, b) => a + b, 0) : k.accepted;
      const now = Date.now(); const ages = [...this.lastSeen.values()].map((t) => (now - t) / 1000).filter((a) => a < 3600).sort((a, b) => a - b);
      sample.rtls = { flow: { published, accepted: k.accepted, consumed: k.accepted, positions: k.positions, written: k.positions }, gateways, stalenessMed: ages.length ? ages[ages.length >> 1] : undefined };
    }
    return sample;
  }

  stop() { for (const p of this.streams) try { p.kill(); } catch { /* ignore */ } if (this.client) this.client.end(true); }
}
module.exports = { LiveSource };
