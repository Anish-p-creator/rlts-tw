'use strict';
const { Rng } = require('../util/prng');
const { quantile, median } = require('../util/stats');
const { BY_ID } = require('./faults');

/**
 * Digital twin of a hospital BLE-RTLS deployment:
 *   BLE tags → zone gateways → MQTT broker → RTLS positioning engine
 *   → ClickHouse (history)        nginx → tomcat → MySQL/ClickHouse (staff apps)
 * It produces the same sample format as the live collectors, plus ground
 * truth, so detectors can be evaluated reproducibly under injected faults.
 */
const ZONES = [
  { zone: 'ICU', gw: 'gw-icu', tags: 30 },
  { zone: 'NICU', gw: 'gw-nicu', tags: 12 },
  { zone: 'Emergency', gw: 'gw-ed', tags: 35 },
  { zone: 'OT', gw: 'gw-ot', tags: 20 },
  { zone: 'Ward-B', gw: 'gw-wardb', tags: 40 },
  { zone: 'Pharmacy', gw: 'gw-pharmacy', tags: 13 },
];
const CONTAINERS = ['mosquitto', 'rtls-engine', 'clickhouse', 'mysql', 'tomcat', 'nginx'];
const NAMES = ['Anita Rao', 'Rahul Menon', 'Priya Sharma', 'John Mathew', 'Fatima Khan'];

class RtlsSimulator {
  constructor({ seed = 1, startHour = 10, surge = false, nuisance = true, t0 = Date.UTC(2026, 0, 12, 0, 0, 0) } = {}) {
    this.rng = new Rng(seed);
    this.t = 0;
    this.t0 = t0 + startHour * 3600e3;
    this.surge = surge; // benign shift-change workload surge
    this.tags = [];
    let k = 0;
    for (const z of ZONES) for (let i = 0; i < z.tags; i++) this.tags.push({ id: `TAG-${String(++k).padStart(4, '0')}`, zone: z.zone, last: this.t0 });
    this.gwOf = Object.fromEntries(ZONES.map((z) => [z.zone, z.gw]));
    this.zoneOfGw = Object.fromEntries(ZONES.map((z) => [z.gw, z.zone]));
    this.faults = new Map(); // id -> {startTick, endTick}
    this.down = {}; // component -> ticks remaining down (restart/crash)
    this.restarts = Object.fromEntries([...CONTAINERS, ...ZONES.map((z) => z.gw)].map((c) => [c, 0]));
    this.qBroker = 0; this.qEngine = 0; this.qStuck = 0;
    this.mem = { mosquitto: 14, 'rtls-engine': 46, clickhouse: 38, mysql: 55, tomcat: 44, nginx: 7 };
    this.disk = 68 + this.rng.uniform(0, 4);
    this.prev = null;
    this.pendingCanary = [];
    this.lastLatency = { mosquitto: 2, 'rtls-engine': 10, clickhouse: 6, mysql: 3, tomcat: 25, nginx: 26 };
    this.writeCap = 3000; this.consumeCap = 5200;
    // Benign nuisance events (never ground-truth faults): scheduled backup,
    // application deploy, Wi-Fi blip, GC pauses, traffic spike.
    this.nuisance = [];
    if (nuisance) {
      const nr = new Rng(seed * 31 + 7);
      if (nr.chance(0.5)) this.nuisance.push({ kind: 'backup', at: nr.int(130, 600), dur: nr.int(60, 120) });
      if (nr.chance(0.4)) this.nuisance.push({ kind: 'deploy', at: nr.int(130, 600), dur: 12 });
      for (let i = 0; i < 2; i++) if (nr.chance(0.5)) this.nuisance.push({ kind: 'wifi-blip', at: nr.int(130, 640), dur: nr.int(2, 5), gw: nr.pick(ZONES).gw });
      for (let i = 0; i < 3; i++) if (nr.chance(0.5)) this.nuisance.push({ kind: 'gc-pause', at: nr.int(130, 640), dur: nr.int(2, 4) });
      if (nr.chance(0.4)) this.nuisance.push({ kind: 'traffic-spike', at: nr.int(130, 600), dur: nr.int(20, 45) });
    }
  }

  nuis(kind) { return this.nuisance.find((e) => e.kind === kind && this.t >= e.at && this.t < e.at + e.dur); }

  get now() { return this.t0 + this.t * 1000; }
  active(id) { const f = this.faults.get(id); return f && this.t >= f.startTick && this.t < f.endTick; }
  progress(id) { const f = this.faults.get(id); return f ? this.t - f.startTick : 0; }

  /** intensity ∈ (0,1] scales the fault's magnitude (1 = full failure). */
  inject(id, { startTick = this.t, duration = 1e9, intensity = 1 } = {}) {
    if (!BY_ID[id]) throw new Error('unknown fault ' + id);
    this.faults.set(id, { startTick, endTick: startTick + duration, intensity: Math.max(0.05, Math.min(1, intensity)) });
  }
  I(id) { return this.faults.get(id)?.intensity ?? 1; }
  clear(id) { const f = this.faults.get(id); if (f) f.endTick = Math.min(f.endTick, this.t); }
  activeFaults() { return [...this.faults.entries()].filter(([id]) => this.active(id)).map(([id, f]) => ({ id, root: BY_ID[id].root, startTs: this.t0 + f.startTick * 1000 })); }

  /** Remediation hook. Returns {ok, cleared:[faultIds], downtime}. */
  remediate(component, action) {
    const downtime = { restart: component === 'mosquitto' ? 3 : component === 'clickhouse' ? 10 : 6, 'gateway-reboot': 20 }[action] || 0;
    if (downtime && component !== 'host') { this.down[component] = downtime; this.restarts[component] = (this.restarts[component] || 0) + 1; }
    const cleared = [];
    for (const [id] of this.faults) {
      const f = BY_ID[id];
      if (this.active(id) && f.root === component && f.fixes.includes(action)) { this.clear(id); cleared.push(id); }
    }
    if (action === 'restart' && component === 'tomcat') this.mem.tomcat = 44;
    if (action === 'restart' && component === 'clickhouse') this.mem.clickhouse = 38;
    if (action === 'disk-cleanup') this.disk = Math.min(this.disk, 75);
    return { ok: true, cleared, downtime };
  }

  injectCanary(pkt) { this.pendingCanary.push({ pkt, stage: 'ingress', at: this.now }); }

  _log(logs, svc, msg, stream = 'stdout') { logs.push({ ts: this.now, svc, msg, stream }); }

  step() {
    const r = this.rng; const now = this.now; const t = this.t;
    const logs = [];
    const isDown = (c) => (this.down[c] || 0) > 0;

    // ── workload ───────────────────────────────────────────────────────
    const hourF = 1 + 0.08 * Math.sin((t / 600) * Math.PI);
    const surgeF = this.surge && t > 200 ? 1 + 0.5 * Math.min(1, (t - 200) / 240) : 1;
    const spike = this.nuis('traffic-spike') ? 1.8 : 1;
    const webReq = Math.max(5, 60 * hourF * surgeF * spike + r.normal(0, 4));

    // tag mobility (non-NICU)
    for (const tag of this.tags) if (tag.zone !== 'NICU' && r.chance(0.0015)) tag.zone = r.pick(ZONES.filter((z) => z.zone !== 'NICU')).zone;
    const occupancy = {}; for (const z of ZONES) occupancy[z.zone] = 0;
    for (const tag of this.tags) occupancy[tag.zone]++;

    // ── fault effect flags ─────────────────────────────────────────────
    const A = (id) => this.active(id);
    const P = (id) => this.progress(id);
    const cpuSat = A('cpu-saturation') ? this.I('cpu-saturation') * Math.min(1, P('cpu-saturation') / 20) : 0;
    const backup = this.nuis('backup') ? 1 : 0;
    if (A('disk-pressure')) this.disk = Math.min(99.5, this.disk + (0.45 + r.uniform(0, 0.1)) * this.I('disk-pressure'));
    else this.disk += 0.0008;
    const diskFull = this.disk > 96;
    if (A('mosquitto-crashloop')) {
      const ph = P('mosquitto-crashloop') % 22;
      if (ph === 0) { this.down.mosquitto = 7; this.restarts.mosquitto++; this.qBroker = 0; this._log(logs, 'mosquitto', 'Error: Segmentation fault (core dumped) — mosquitto exited with code 139', 'stderr'); }
    }
    if (A('tomcat-memleak')) {
      this.mem.tomcat += (0.11 + r.uniform(0, 0.03)) * (0.4 + 0.6 * this.I('tomcat-memleak'));
      if (this.mem.tomcat >= 97 && !isDown('tomcat')) {
        this._log(logs, 'tomcat', 'SEVERE [http-nio-8080-exec-14] java.lang.OutOfMemoryError: Java heap space', 'stderr');
        this.down.tomcat = 8; this.restarts.tomcat++; this.mem.tomcat = 44;
      }
    }
    if (A('clickhouse-oom')) this.mem.clickhouse = Math.min(98, this.mem.clickhouse + 1.5 * this.I('clickhouse-oom'));

    // ── sensing layer (gateways) ───────────────────────────────────────
    const gateways = {}; let published = 0; const gwComp = {};
    const brokerUp = !isDown('mosquitto');
    const acl = A('mosquitto-acl') ? 1 - 0.94 * this.I('mosquitto-acl') : 1;
    for (const z of ZONES) {
      const stall = z.gw === 'gw-nicu' && A('gateway-silent') ? this.I('gateway-silent') : 0;
      const silent = stall >= 0.999 || isDown(z.gw);
      const blip = this.nuis('wifi-blip'); const blipF = blip && blip.gw === z.gw ? 0.5 : 1;
      const interf = z.gw === 'gw-ed' && A('rf-interference') ? this.I('rf-interference') * Math.min(1, P('rf-interference') / 30) : 0;
      const det = 0.95 * (1 - 0.12 * interf) * (1 - stall) * blipF;
      const msgs = silent ? 0 : r.poisson(occupancy[z.zone] * det * surgeF);
      const refS = silent ? 0 : (r.chance(0.97 * (1 - stall)) ? 1 : 0) + (r.chance(0.97 * (1 - stall)) ? 1 : 0);
      const refErr = Math.abs(r.normal(1.2 + 2.6 * interf, 0.25 + 0.5 * interf));
      published += msgs;
      const rejected = !brokerUp ? msgs : Math.round(msgs * (1 - acl));
      gateways[z.gw] = { msgs, refSightings: refS, refErrorM: refS ? refErr : undefined, rejected, silent, interf, pTag: (1 - stall) * blipF };
      gwComp[z.gw] = { up: 1, cpu: 14 + r.normal(0, 1.5) + (silent ? -6 : 0), err_rate: msgs > 0 ? rejected / msgs : 0, restarts: this.restarts[z.gw] };
      if (stall > 0 && r.chance(0.02 * stall)) this._log(logs, 'ble-gateway', `[${z.gw}] hci0: scan timeout, no advertisements received`, 'stdout');
      if (rejected > 0 && r.chance(0.3)) this._log(logs, 'ble-gateway', `[${z.gw}] MQTT publish failed rc=5 (not authorized)`, 'stderr');
    }

    // ── broker ─────────────────────────────────────────────────────────
    const accepted = brokerUp ? Math.round(published * acl) : 0;
    const satF = (1 - 0.45 * cpuSat) * (1 - 0.15 * backup);
    const engStall = A('engine-stall');
    const engDown = isDown('rtls-engine');
    // engine stall = a share I of consumer partitions deadlocked: their messages pile up
    const stuckShare = engStall ? this.I('engine-stall') : 0;
    const consumeCap = engDown || stuckShare >= 0.999 ? 0 : this.consumeCap * satF;
    let available = this.qBroker + accepted * (1 - stuckShare);
    const consumed = brokerUp ? Math.min(available, consumeCap) : 0;
    this.qBroker = brokerUp ? Math.min(200000, available - consumed) : 0;
    this.qStuck = brokerUp ? (engStall ? Math.min(200000, this.qStuck + accepted * stuckShare) : 0) : 0;
    const healthyAvail = available;
    const brokerLat = brokerUp ? 1.5 + Math.min(15, (this.qBroker + this.qStuck) / 3000) + Math.abs(r.spiky(0.3)) + cpuSat * 4 : undefined;
    if (acl < 1 && r.chance(0.5)) this._log(logs, 'mosquitto', `Denied PUBLISH from ble-gw-${r.int(1, 6)} (d0, q0, r0, m0, 'hospital/ble/${r.pick(ZONES).zone}', ... (${r.int(20, 90)} bytes))`);

    // ── engine ─────────────────────────────────────────────────────────
    const positions = consumed / 3;
    const util = Math.min(0.97, consumed / Math.max(1, this.consumeCap * satF));
    const engLat = consumeCap === 0 ? undefined : 8 + 6 * util / (1 - util) + Math.abs(r.spiky(0.8)) + cpuSat * 25;
    if (engStall && r.chance(0.03)) this._log(logs, 'rtls-engine', 'WARN consumer-thread-2 heartbeat late by ' + r.int(5, 60) + 's');

    // tag freshness
    const consumeFrac = (1 - stuckShare) * (healthyAvail > 0 ? consumed / healthyAvail : 1);
    for (const tag of this.tags) {
      const g = gateways[this.gwOf[tag.zone]];
      const pDeliver = g.silent ? 0 : 0.95 * g.pTag * acl * (brokerUp ? 1 : 0) * Math.min(1, consumeFrac * 1.02);
      if (r.chance(pDeliver)) tag.last = now;
    }
    const staleAll = [];
    for (const z of ZONES) {
      const ages = this.tags.filter((tg) => tg.zone === z.zone).map((tg) => (now - tg.last) / 1000);
      gateways[z.gw].stalenessP95 = ages.length ? quantile(ages, 0.95) : 0;
      staleAll.push(...ages);
    }
    const stalenessMed = median(staleAll);

    // ── clickhouse writer ──────────────────────────────────────────────
    const chDown = isDown('clickhouse');
    let wcap = this.writeCap * satF;
    if (A('clickhouse-oom') && this.mem.clickhouse > 90) wcap *= 1 - 0.92 * this.I('clickhouse-oom');
    if (diskFull || chDown) wcap = 0;
    const toWrite = this.qEngine + positions;
    const written = Math.min(toWrite, wcap);
    this.qEngine = Math.min(500000, toWrite - written);
    const chErr = chDown ? 0 : (A('clickhouse-oom') && this.mem.clickhouse > 90 ? 0.6 * this.I('clickhouse-oom') : 0) + (diskFull ? 0.9 : 0) + Math.abs(r.normal(0, 0.002));
    if (A('clickhouse-oom') && this.mem.clickhouse > 90 && r.chance(0.6)) this._log(logs, 'clickhouse', `Code: 241. DB::Exception: Memory limit (total) exceeded: would use ${r.uniform(7.5, 8).toFixed(2)} GiB (attempt to allocate chunk of ${r.int(1, 9)} MiB), maximum: 7.45 GiB. (MEMORY_LIMIT_EXCEEDED)`, 'stderr');
    if (diskFull && r.chance(0.6)) this._log(logs, r.chance(0.5) ? 'clickhouse' : 'mysql', 'Error: write failed: No space left on device (errno 28)', 'stderr');
    if (A('disk-pressure') && r.chance(0.8)) this._log(logs, 'tomcat', `DEBUG audit trace dump chunk ${r.int(1, 99999)} size=${r.int(10, 99)}MB`);

    // ── mysql / tomcat / nginx (request path, 1-tick propagation lag) ───
    const L = this.lastLatency;
    const nginxBad = A('nginx-misconfig') ? 0.65 * this.I('nginx-misconfig') : 0;
    const tomcatDown = isDown('tomcat');
    const tomcatReq = webReq * (1 - nginxBad);
    const mysqlQ = tomcatReq * 2.2 + 6;
    const mysqlUtil = Math.min(0.95, mysqlQ / 900);
    let mysqlLat = (3 / (1 - mysqlUtil) + Math.abs(r.spiky(0.4)) + cpuSat * 10) * (1 + 0.6 * backup);
    let mysqlErr = Math.abs(r.normal(0, 0.002));
    if (A('mysql-deadlock')) {
      const k = Math.min(1, P('mysql-deadlock') / 10);
      const di = this.I('mysql-deadlock'); mysqlLat *= 1 + 40 * k * di; mysqlErr += 0.18 * k * di;
      if (r.chance(0.5 * k)) this._log(logs, 'mysql', `[ERROR] [MY-012574] [InnoDB] Lock wait timeout exceeded; try restarting transaction (thread ${r.int(100, 999)})`, 'stderr');
      if (r.chance(0.1 * k)) this._log(logs, 'mysql', 'LATEST DETECTED DEADLOCK: *** (1) TRANSACTION ' + r.int(700000, 799999) + ', ACTIVE ' + r.int(5, 600) + ' sec starting index read');
    }
    if (diskFull) { mysqlErr += 0.4; mysqlLat *= 3; }
    const gcPenalty = (this.mem.tomcat > 85 ? (this.mem.tomcat - 85) * 12 : 0) + (this.nuis('gc-pause') ? r.uniform(150, 600) : 0) + (this.nuis('deploy') ? r.uniform(50, 200) : 0);
    const tomcatLat = tomcatDown ? undefined : 18 + 1.6 * L.mysql + 0.3 * L.clickhouse + gcPenalty + Math.abs(r.spiky(2)) + cpuSat * 40;
    const tomcatErr = tomcatDown ? 1 : Math.min(1, 0.8 * (this.prevMysqlErr ?? 0) + (this.mem.tomcat > 92 ? 0.08 : 0) + Math.abs(r.normal(0, 0.002)));
    if (this.mem.tomcat > 88 && r.chance(0.3)) this._log(logs, 'tomcat', `WARNING [GC] GC overhead high: ${r.int(60, 98)}% time in full GC, heap ${this.mem.tomcat.toFixed(0)}%`);
    if ((this.prevMysqlErr ?? 0) > 0.05 && r.chance(0.5)) this._log(logs, 'tomcat', 'SEVERE [http-nio-8080-exec-' + r.int(1, 40) + '] org.hibernate.exception.LockAcquisitionException: could not execute statement', 'stderr');
    const nginxErr = Math.min(1, nginxBad + (tomcatDown ? 0.95 : (1 - nginxBad) * (this.prevTomcatErr ?? 0)) + Math.abs(r.normal(0, 0.002)));
    const nginxLat = nginxBad ? 2 + Math.abs(r.normal(0, 0.5)) : (L.tomcat ?? 30) + 1 + Math.abs(r.spiky(0.5));
    if (nginxBad && r.chance(0.7)) this._log(logs, 'nginx', `[error] ${r.int(20, 40)}#${r.int(20, 40)}: *${r.int(1000, 99999)} no live upstreams while connecting to upstream, client: 10.7.${r.int(0, 9)}.${r.int(2, 250)}, request: "GET /api/v2/location HTTP/1.1", upstream: "http://rtls_app_v2/api/v2/location"`, 'stderr');
    if ((tomcatDown || (this.prevTomcatErr ?? 0) > 0.05) && !nginxBad && r.chance(0.4)) this._log(logs, 'nginx', `[error] upstream prematurely closed connection while reading response header from upstream, client: 10.7.1.${r.int(2, 250)}`, 'stderr');
    this.prevMysqlErr = mysqlErr; this.prevTomcatErr = tomcatErr;

    // ── nuisance logs ──────────────────────────────────────────────────
    const dep = this.nuis('deploy');
    if (dep && t === dep.at) { this._log(logs, 'tomcat', 'INFO [main] org.apache.catalina.startup.HostConfig.deployWAR Deploying web application archive [/usr/local/tomcat/webapps/rtls-api-v3.4.2.war]'); this._log(logs, 'tomcat', 'WARNING [main] org.apache.tomcat.util.scan.StandardJarScanner.processURLs Failed to scan [file:/usr/local/tomcat/lib/jaxb.jar] from classloader hierarchy'); }
    if (dep && t === dep.at + 5) this._log(logs, 'tomcat', 'INFO [main] org.apache.catalina.startup.HostConfig.deployWAR Deployment of web application archive [/usr/local/tomcat/webapps/rtls-api-v3.4.2.war] has finished in [4,812] ms');
    const bk = this.nuis('backup');
    if (bk && t === bk.at) this._log(logs, 'mysql', '[Note] Starting scheduled logical backup of hospital_rtls (mysqldump --single-transaction)');
    if (bk && r.chance(0.1)) this._log(logs, 'clickhouse', `<Information> BackupsWorker: Backing up table hospital.location_log part ${r.int(1, 999)}`);
    if (this.nuis('gc-pause') && r.chance(0.5)) this._log(logs, 'tomcat', `WARNING [GC] Pause Young (G1 Evacuation Pause) ${r.int(150, 600)}ms`);

    // ── normal background logs ─────────────────────────────────────────
    if (r.chance(0.5)) this._log(logs, 'nginx', `10.7.${r.int(0, 9)}.${r.int(2, 250)} - - "GET ${r.pick(['/api/v2/location', '/api/v2/tags', '/health', '/api/v2/zones'])} HTTP/1.1" 200 ${r.int(200, 9000)} ${r.uniform(0.01, 0.09).toFixed(3)}`);
    if (r.chance(0.25)) this._log(logs, 'tomcat', `INFO [http-nio-8080-exec-${r.int(1, 40)}] c.t.rtls.api.LocationController - served ${r.int(1, 80)} tag locations in ${r.int(3, 40)}ms`);
    if (r.chance(0.04)) this._log(logs, 'tomcat', `INFO Patient MRN ${r.int(10000000, 99999999)} assigned TAG-BED-${r.int(1, 150)} by nurse ${r.pick(NAMES)}`);
    if (r.chance(0.2)) this._log(logs, 'rtls-engine', `INFO fix TAG-${String(r.int(1, 150)).padStart(4, '0')} zone=${r.pick(ZONES).zone} anchors=${r.int(3, 6)} err=${r.uniform(0.5, 2).toFixed(2)}m kalman=ok`);
    if (r.chance(0.1)) this._log(logs, 'mosquitto', `New client connected from 10.7.0.${r.int(2, 60)} as ble-gw-${r.int(1, 6)} (p2, c1, k60).`);
    if (r.chance(0.08)) this._log(logs, 'clickhouse', `<Information> executeQuery: Read ${r.int(1000, 90000)} rows, ${r.uniform(0.1, 9).toFixed(2)} MiB in ${r.uniform(0.002, 0.2).toFixed(3)} sec.`);
    if (r.chance(0.06)) this._log(logs, 'mysql', `[Note] [MY-010914] Aborted connection ${r.int(100, 9999)} to db: 'hospital_rtls' (Got timeout reading communication packets)`);

    // ── assemble component metrics ─────────────────────────────────────
    const n = (mu, s) => mu + r.spiky(s, 0.01, 5);
    for (const c of Object.keys(this.mem)) if (!(c === 'tomcat' && A('tomcat-memleak')) && !(c === 'clickhouse' && A('clickhouse-oom'))) this.mem[c] += (({ mosquitto: 14, 'rtls-engine': 46, clickhouse: 38, mysql: 55, tomcat: 44, nginx: 7 })[c] - this.mem[c]) * 0.01 + r.normal(0, 0.15);
    const comp = {
      mosquitto: { up: brokerUp ? 1 : 0, restarts: this.restarts.mosquitto, cpu: brokerUp ? n(3 + accepted / 6000 * 30 + cpuSat * 8, 0.8) : 0, mem: this.mem.mosquitto + (this.qBroker + this.qStuck) / 4000,
        latency_ms: brokerLat, err_rate: published > 0 ? (published - accepted) / published : 0, throughput: consumed, queue: this.qBroker + this.qStuck },
      'rtls-engine': { up: engDown ? 0 : 1, restarts: this.restarts['rtls-engine'], cpu: engDown ? 0 : n(2 + (1 - stuckShare) * (8 + util * 55) + cpuSat * 10, stuckShare >= 0.999 ? 0.4 : 2), mem: this.mem['rtls-engine'] + this.qEngine / 20000,
        latency_ms: engLat, throughput: positions, queue: this.qEngine },
      clickhouse: { up: chDown ? 0 : 1, restarts: this.restarts.clickhouse, cpu: chDown ? 0 : n(6 + written / this.writeCap * 25 + cpuSat * 10 + backup * 25, 1.2), mem: this.mem.clickhouse,
        latency_ms: chDown ? undefined : n(6 + (this.mem.clickhouse > 90 ? 60 : 0) + cpuSat * 15, 0.8), err_rate: chErr, throughput: written },
      mysql: { up: 1, restarts: this.restarts.mysql, cpu: n(8 + mysqlUtil * 40 + cpuSat * 8 + backup * 20 - (A('mysql-deadlock') ? 4 : 0), 1.2), mem: this.mem.mysql,
        latency_ms: mysqlLat, err_rate: mysqlErr, throughput: mysqlQ * (1 - mysqlErr) },
      tomcat: { up: tomcatDown ? 0 : 1, restarts: this.restarts.tomcat, cpu: tomcatDown ? 0 : n(15 + tomcatReq / 6 + (this.mem.tomcat > 85 ? 30 : 0) + cpuSat * 15, 1.5), mem: tomcatDown ? undefined : this.mem.tomcat,
        latency_ms: tomcatLat, err_rate: tomcatErr, throughput: tomcatDown ? 0 : tomcatReq },
      nginx: { up: 1, restarts: this.restarts.nginx, cpu: n(3 + webReq / 30 + cpuSat * 5, 0.5), mem: this.mem.nginx, latency_ms: nginxLat, err_rate: nginxErr, throughput: webReq },
      ...gwComp,
    };
    const hostCpu = Math.min(100, 12 + CONTAINERS.reduce((s, c) => s + (comp[c].cpu || 0) * 0.25, 0) + cpuSat * 72 + r.normal(0, 1.5));
    comp.host = { cpu: hostCpu, mem: 58 + r.normal(0, 0.4), disk: this.disk };
    if (cpuSat && r.chance(0.05)) this._log(logs, 'system', `kernel: [${t}] sched: RT throttling activated; load average: ${(8 + r.uniform(0, 4)).toFixed(2)}`);

    this.lastLatency = { mosquitto: brokerLat ?? 1000, 'rtls-engine': engLat ?? 1000, clickhouse: comp.clickhouse.latency_ms ?? 1000, mysql: mysqlLat, tomcat: tomcatLat ?? 1000, nginx: nginxLat };

    // ── canary propagation ─────────────────────────────────────────────
    const canaryObs = [];
    const consumeRate = Math.max(consumed, 1);
    for (const c of this.pendingCanary) {
      if (c.stage === 'ingress') {
        if (!brokerUp || acl < 1) { c.stage = 'dropped'; continue; }
        c.next = now + (brokerLat || 2); c.stage = 'toBroker'; c.stuck = r.chance(stuckShare);
      }
      while (c.next !== undefined && c.next <= now + 1000 && c.stage !== 'dropped' && c.stage !== 'done') {
        if (c.stage === 'toBroker') { canaryObs.push({ id: c.pkt.id, stage: 'broker', ts: c.next });
          if (consumeCap === 0 || (c.stuck && this.active('engine-stall'))) { c.stage = 'stuckBroker'; c.next = undefined; break; }
          c.next += (this.qBroker / consumeRate) * 1000 + (engLat || 10); c.stage = 'toEngine'; }
        else if (c.stage === 'toEngine') { canaryObs.push({ id: c.pkt.id, stage: 'engine', ts: c.next });
          if (wcap < 1) { c.stage = 'stuckEngine'; c.next = undefined; break; }
          c.next += (this.qEngine / Math.max(written, 1)) * 1000 + (comp.clickhouse.latency_ms || 6); c.stage = 'toDb'; }
        else if (c.stage === 'toDb') { canaryObs.push({ id: c.pkt.id, stage: 'db', ts: c.next }); c.stage = 'done'; }
      }
      if (c.stage === 'stuckBroker' && consumeCap > 0 && !(c.stuck && this.active('engine-stall'))) { c.stage = 'toEngine'; c.next = now + (this.qBroker / consumeRate) * 1000; }
      if (c.stage === 'stuckEngine' && wcap >= 1) { c.stage = 'toDb'; c.next = now + (this.qEngine / Math.max(written, 1)) * 1000; }
    }
    this.pendingCanary = this.pendingCanary.filter((c) => c.stage !== 'done' && c.stage !== 'dropped' && now - c.at < 60000);

    for (const k of Object.keys(this.down)) if (this.down[k] > 0) this.down[k]--;

    const sample = {
      ts: now, tick: t, components: comp,
      rtls: { flow: { published, accepted, consumed, positions, written }, gateways, stalenessMed, occupancy },
      logs, canaryObs, truth: { activeFaults: this.activeFaults() },
    };
    this.t++;
    return sample;
  }
}

module.exports = { RtlsSimulator, ZONES, CONTAINERS };
