'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const WebSocket = require('ws');
const { exposition } = require('./exporter');
const { rateLimit, ROLE_RANK } = require('../security/auth');
const { FAULTS } = require('../sim/faults');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'");
  next();
}

function cors(origins) {
  const allow = new Set(origins.split(',').map((s) => s.trim()).filter(Boolean));
  return (req, res, next) => {
    const o = req.headers.origin;
    if (o && (allow.has(o) || allow.has('*'))) {
      res.setHeader('Access-Control-Allow-Origin', o);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  };
}

const r3 = (x) => (typeof x === 'number' ? +x.toFixed(3) : x);

function incidentSummary(i) {
  return {
    id: i.id, status: i.status, openedAt: i.openedAt, onset: i.onset, resolvedAt: i.resolvedAt || null,
    members: Object.keys(i.members), rootCause: i.rca[0] ? { id: i.rca[0].id, confidence: r3(i.rca[0].confidence) } : null,
    cis: i.clinical?.cis ?? 0, priority: i.clinical?.priority ?? 'P4', ackBy: i.ackBy || null,
  };
}

function snapshot(rt) {
  const e = rt.engine; const last = e.last; const sample = e.lastSample;
  const comps = {};
  if (last) for (const [id, c] of Object.entries(last.components)) {
    const node = rt.topology.byId.get(id);
    comps[id] = {
      type: node.type, zone: node.zone || null, score: r3(c.score), alarm: c.alarm, observation: c.observation, impairment: c.impairment,
      contrib: c.contrib, values: Object.fromEntries(Object.entries(c.signals).filter(([, v]) => v.value !== null).map(([k, v]) => [k, r3(v.value)])),
    };
  }
  const open = [...e.incidents.open.values()].sort((a, b) => (b.clinical?.cis || 0) - (a.clinical?.cis || 0));
  const canary = e.canaryHistory.toArray().slice(-30);
  const delivered = canary.filter((c) => c.e2e != null);
  return {
    mode: rt.cfg.mode, ts: last?.ts, tick: rt.ticks, tickMs: rt.lastTickMs, components: comps,
    incidents: open.map(incidentSummary),
    kpi: {
      cis: open[0]?.clinical?.cis ?? 0, priority: open[0]?.clinical?.priority ?? 'P4', openIncidents: open.length,
      alarms: Object.values(comps).filter((c) => c.alarm).length, observations: Object.values(comps).filter((c) => c.observation).length,
      canaryE2eMs: delivered.length ? r3(delivered[delivered.length - 1].e2e) : null,
      canaryLossPct: canary.length ? Math.round((100 * canary.filter((c) => c.loss).length) / canary.length) : null,
      stalenessMedSec: sample?.rtls?.stalenessMed ?? null, flow: sample?.rtls?.flow || null,
      occupancy: sample?.rtls?.occupancy || null,
    },
    remediation: { mode: rt.remediation.mode, pending: [...rt.remediation.pending.values()] },
    activeFaults: rt.cfg.mode === 'sim' ? rt.source.activeFaults() : undefined,
  };
}

function createServer(rt, cfg, auth, audit, log = console) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(securityHeaders);
  app.use(cors(cfg.corsOrigins));
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', rateLimit(cfg.rateLimitPerMin));

  const viewer = auth.require('viewer'); const operator = auth.require('operator'); const admin = auth.require('admin');
  const e = rt.engine;

  // ── public ───────────────────────────────────────────────────────────
  app.get('/api/health', (req, res) => res.json({ status: 'healthy', mode: cfg.mode, tick: rt.ticks, timestamp: new Date().toISOString() }));

  // ── v1 compatibility (used by the legacy v3 dashboard) ───────────────
  app.get('/api/metrics', viewer, (req, res) => {
    const h = e.lastSample?.components?.host || {};
    res.json({ cpu: h.cpu ?? 0, mem: h.mem ?? 0, netIn: h.netIn ?? 0, netOut: h.netOut ?? 0, timestamp: new Date().toISOString() });
  });
  app.get('/api/services', viewer, (req, res) => {
    const comps = e.last?.components || {};
    const services = rt.topology.containers().map((n) => ({ name: n.container, status: comps[n.id]?.alarm ? 'critical' : comps[n.id]?.observation ? 'warning' : 'healthy', score: r3(comps[n.id]?.score || 0) }));
    res.json({ services, timestamp: new Date().toISOString() });
  });

  // ── v2 ───────────────────────────────────────────────────────────────
  app.get('/api/v2/whoami', viewer, (req, res) => res.json({ ...req.user, mode: cfg.mode }));
  app.get('/api/v2/state', viewer, (req, res) => res.json(snapshot(rt)));
  app.get('/api/v2/series', viewer, (req, res) => {
    const n = Math.min(600, Number(req.query.n) || 300);
    res.json(e.series.toArray().slice(-n));
  });
  app.get('/api/v2/topology', viewer, (req, res) => res.json({ nodes: rt.topology.nodes, edges: rt.topology.edges }));
  app.get('/api/v2/incidents', viewer, (req, res) => res.json(e.incidents.all().slice(0, 200).map(incidentSummary)));
  app.get('/api/v2/incidents/:id', viewer, (req, res) => {
    const i = e.incidents.get(req.params.id); if (!i) return res.status(404).json({ error: 'not found' });
    res.json({ ...incidentSummary(i), rca: i.rca.slice(0, 8), clinical: i.clinical, timeline: i.timeline, actions: i.actions, cisHistory: i.cisHistory.slice(-300), signalPeaks: i.signalPeaks });
  });
  app.post('/api/v2/incidents/:id/ack', operator, (req, res) => {
    const i = e.incidents.ack(req.params.id, req.user.name); if (!i) return res.status(404).json({ error: 'no open incident with that id' });
    audit.write({ type: 'incident.ack', id: i.id, user: req.user.name }); res.json(incidentSummary(i));
  });
  app.get('/api/v2/clinical', viewer, (req, res) => {
    const top = [...e.incidents.open.values()].sort((a, b) => (b.clinical?.cis || 0) - (a.clinical?.cis || 0))[0];
    res.json({ current: top?.clinical || { cis: 0, priority: 'P4', useCases: [] }, incident: top?.id || null, catalog: rt.clinical.useCases.map((u) => ({ id: u.id, name: u.name, criticality: u.criticality, toleranceSec: u.toleranceSec, zones: u.zones })) });
  });
  app.get('/api/v2/forecast', viewer, (req, res) => res.json(e.forecastSummary()));
  app.get('/api/v2/canary', viewer, (req, res) => res.json({ recent: e.canary.recent.slice(-60), interval: e.canary.interval / 1000 }));
  app.get('/api/v2/logs', viewer, (req, res) => {
    const n = Math.min(2000, Number(req.query.n) || 300);
    let logs = e.recentLogs.toArray();
    if (req.query.svc) logs = logs.filter((l) => l.svc === req.query.svc || l.component === req.query.svc);
    if (req.query.level) logs = logs.filter((l) => l.level === req.query.level);
    res.json(logs.slice(-n));
  });
  app.get('/api/v2/logs/templates', viewer, (req, res) => res.json(e.logAnomaly.drain.templates().sort((a, b) => b.size - a.size).slice(0, 300)));
  app.get('/api/v2/privacy', viewer, (req, res) => res.json({ redactions: e.redactor.counts, redactIps: cfg.redactIps }));
  app.get('/api/v2/remediation', viewer, (req, res) => res.json({
    mode: rt.remediation.mode, pending: [...rt.remediation.pending.values()], history: rt.remediation.history.slice(-100).reverse(),
    posteriors: Object.fromEntries(Object.entries(rt.remediation.posterior).map(([k, [a, b]]) => [k, { a, b, mean: r3(a / (a + b)) }])),
  }));
  app.post('/api/v2/remediation/:id/approve', admin, async (req, res) => {
    const pend = rt.remediation.pending.get(req.params.id); if (!pend) return res.status(404).json({ error: 'no pending action' });
    const d = await rt.remediation.approve(req.params.id, req.user.name, e.incidents.get(pend.incidentId)); res.json(d);
  });
  app.post('/api/v2/remediation/:id/reject', operator, (req, res) => {
    const d = rt.remediation.reject(req.params.id, req.user.name); if (!d) return res.status(404).json({ error: 'no pending action' }); res.json(d);
  });
  app.get('/api/v2/audit', admin, (req, res) => res.json(audit.recent(Number(req.query.n) || 100)));

  // fault lab (simulation only)
  app.get('/api/v2/faults', viewer, (req, res) => res.json({ available: cfg.mode === 'sim', faults: FAULTS.map(({ id, name, root, silent, gtPriority, description }) => ({ id, name, root, silent, gtPriority, description })), active: cfg.mode === 'sim' ? rt.source.activeFaults() : [] }));
  app.post('/api/v2/faults/inject', operator, (req, res) => {
    if (cfg.mode !== 'sim') return res.status(400).json({ error: 'fault injection is only available in MODE=sim' });
    const { fault, intensity = 1 } = req.body || {};
    if (!FAULTS.find((f) => f.id === fault)) return res.status(400).json({ error: 'unknown fault' });
    rt.source.inject(fault, Math.max(0.1, Math.min(1, Number(intensity) || 1)));
    audit.write({ type: 'fault.inject', fault, intensity, user: req.user.name }); res.json({ ok: true, active: rt.source.activeFaults() });
  });
  app.post('/api/v2/faults/clear', operator, (req, res) => {
    if (cfg.mode !== 'sim') return res.status(400).json({ error: 'only in MODE=sim' });
    rt.source.clear(req.body?.fault); audit.write({ type: 'fault.clear', fault: req.body?.fault || 'all', user: req.user.name }); res.json({ ok: true });
  });

  // Prometheus exposition
  app.get('/metrics', cfg.metricsPublic ? (req, res, next) => next() : viewer, (req, res) => { res.type('text/plain; version=0.0.4'); res.send(exposition(e, rt)); });

  // static dashboards
  app.use('/', express.static(path.join(__dirname, '../../../dashboard'), { index: 'index.html', maxAge: 0 }));
  app.use('/legacy', express.static(path.join(__dirname, '../../../legacy/v3')));
  app.use((req, res) => res.status(404).json({ error: 'not found' }));

  // ── WebSocket ────────────────────────────────────────────────────────
  const server = http.createServer(app);
  const wss = new WebSocket.Server({
    server, maxPayload: 4096,
    handleProtocols: (protocols) => (protocols.has('tw.v2') ? 'tw.v2' : false),
    verifyClient: (info, done) => {
      const who = auth.identify(auth.tokenFromReq(info.req));
      if (!who) return done(false, 401, 'Unauthorized');
      const o = info.origin; const allow = cfg.corsOrigins.split(',').map((s) => s.trim());
      const host = info.req.headers.host;
      if (o && o !== 'null' && !allow.includes(o) && !allow.includes('*') && new URL(o).host !== host) return done(false, 403, 'Origin not allowed');
      info.req.user = who; done(true);
    },
  });
  wss.on('connection', (ws, req) => {
    ws.user = req.user;
    ws.legacy = !req.url.startsWith('/ws');
    ws.isAlive = true; ws.on('pong', () => (ws.isAlive = true));
    if (ws.legacy) ws.send(JSON.stringify({ type: 'system', level: 'ok', msg: `Connected to TrackerWave Sentinel (${cfg.mode}). Logs are PHI-redacted.` }));
    else ws.send(JSON.stringify({ type: 'hello', user: req.user.name, role: req.user.role, mode: cfg.mode }));
  });
  const hb = setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
  hb.unref();
  const broadcast = (obj, legacyObjs) => {
    const s = JSON.stringify(obj);
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (ws.legacy) { if (legacyObjs) for (const l of legacyObjs) ws.send(JSON.stringify(l)); }
      else if (obj) ws.send(s);
    }
  };
  rt.on('tick', (res) => {
    const logs = res.logs.map((l) => ({ ts: l.ts, svc: l.svc, component: l.component, level: l.level, msg: l.msg, templateId: l.templateId, redactions: l.redactions }));
    broadcast({ type: 'tick', data: snapshot(rt), logs }, logs.map((l) => ({ type: l.svc, level: l.level, msg: l.msg })));
  });
  rt.on('incident', (i) => broadcast({ type: 'incident', data: incidentSummary(i) }));
  rt.on('action', (a) => broadcast({ type: 'action', data: a }));

  return { app, server, wss };
}

module.exports = { createServer, snapshot, ROLE_RANK };
