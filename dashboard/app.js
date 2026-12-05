'use strict';
/* TrackerWave Sentinel dashboard v4 — zero dependencies, CSP-safe (no inline JS, no CDN). */
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (x, d = 1) => (x === null || x === undefined || Number.isNaN(x) ? '–' : Number(x).toFixed(d));
  const tstr = (ts) => (ts ? new Date(ts).toLocaleTimeString('en-GB', { hour12: false }) : '–');
  const dur = (s) => (s === null || s === undefined ? '—' : s < 120 ? `${Math.round(s)} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

  const S = {
    base: sessionStorage.getItem('tw.base') || '', token: sessionStorage.getItem('tw.token') || '',
    ws: null, snap: null, logs: [], paused: false, lvl: 'all', q: '', svc: '', selInc: null, series: [],
    canary: [], role: null, faults: [], page: 'overview', seenInc: new Set(),
  };
  $('backend').value = S.base; $('token').value = S.token;
  setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false }); }, 1000);

  // ── helpers ────────────────────────────────────────────────────────────
  function apiBase() { return (S.base || location.origin).replace(/\/$/, ''); }
  async function api(path, opts = {}) {
    const r = await fetch(apiBase() + path, { ...opts, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.token, ...(opts.headers || {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || r.status); }
    return r.json();
  }
  function toast(title, body, color = 'var(--blue)') {
    const d = document.createElement('div'); d.className = 'toast'; d.style.borderLeftColor = color;
    d.innerHTML = `<b>${esc(title)}</b>${esc(body || '')}`; $('toasts').appendChild(d);
    setTimeout(() => d.remove(), 5000);
  }
  function setConn(state, msg) { const d = $('conn-dot'); d.className = 'dot ' + state; $('conn-msg').textContent = msg; }
  function scoreColor(s) {
    if (s < 0.25) return '#22C55E';
    if (s < 0.5) return '#84CC16';
    if (s < 0.75) return '#F59E0B';
    return '#EF4444';
  }
  function heatColor(s) {
    if (s <= 0.02) return '#0f1a2b';
    const a = Math.min(1, s); const r = Math.round(60 + 179 * a), g = Math.round(40 + 28 * (1 - a)), b = Math.round(160 - 92 * a);
    return `rgb(${r},${g},${b})`;
  }

  // ── navigation ─────────────────────────────────────────────────────────
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab'); if (!b) return;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === b));
    document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + b.dataset.page));
    S.page = b.dataset.page; refreshPage();
  });

  // ── connection ─────────────────────────────────────────────────────────
  $('btn-connect').addEventListener('click', connect);
  async function connect() {
    S.base = $('backend').value.trim(); S.token = $('token').value.trim();
    sessionStorage.setItem('tw.base', S.base); sessionStorage.setItem('tw.token', S.token);
    try {
      const who = await api('/api/v2/whoami');
      S.role = who.role; $('whoami').textContent = `${who.name} (${who.role})`;
      $('mode-badge').textContent = `mode: ${who.mode} · role: ${who.role}`;
      openWs(); loadFaults(); refreshPage();
      toast('Connected', `${who.name} · ${who.role}`, 'var(--green)');
    } catch (e) { setConn('bad', 'Auth failed: ' + e.message); toast('Connection failed', e.message, 'var(--red)'); }
  }
  function openWs() {
    if (S.ws) { S.ws.onclose = null; S.ws.close(); }
    const url = apiBase().replace(/^http/, 'ws') + '/ws';
    const ws = new WebSocket(url, ['tw.v2', 'bearer.' + S.token]);
    S.ws = ws;
    ws.onopen = () => setConn('ok', 'Live');
    ws.onclose = () => { setConn('warn', 'Disconnected — retrying'); setTimeout(() => { if (S.ws === ws) openWs(); }, 3000); };
    ws.onerror = () => setConn('bad', 'WebSocket error');
    ws.onmessage = (m) => {
      let msg; try { msg = JSON.parse(m.data); } catch { return; }
      if (msg.type === 'tick') onTick(msg.data, msg.logs);
      else if (msg.type === 'incident') onIncident(msg.data);
      else if (msg.type === 'action') onAction(msg.data);
    };
  }

  // ── tick handling ──────────────────────────────────────────────────────
  function onTick(snap, logs) {
    S.snap = snap;
    S.series.push({ ts: snap.ts, flow: snap.kpi.flow, s: Object.fromEntries(Object.entries(snap.components).map(([k, v]) => [k, v.score])) });
    if (S.series.length > 300) S.series.shift();
    if (!S.paused && logs && logs.length) { for (const l of logs) S.logs.push(l); if (S.logs.length > 3000) S.logs.splice(0, S.logs.length - 3000); }
    renderKpis(); renderTopology(); renderFeed();
    if (S.page === 'overview') renderUseCases();
    if (S.page === 'integrity') renderIntegrity();
    if (S.page === 'anomaly') renderAnomaly();
    if (S.page === 'logs' && logs && logs.length && !S.paused) appendLogs(logs);
    if (S.page === 'incidents') renderIncidentRows();
  }
  function onIncident(i) {
    if (i.status === 'resolved') toast(`${i.id} resolved`, `${i.rootCause ? i.rootCause.id : ''}`, 'var(--green)');
    else if (!S.seenInc.has(i.id)) { S.seenInc.add(i.id); toast(`New incident ${i.id}`, `root cause: ${i.rootCause ? i.rootCause.id : 'analysing…'}`, 'var(--red)'); }
  }
  function onAction(a) {
    const col = a.status === 'succeeded' ? 'var(--green)' : a.status.startsWith('failed') ? 'var(--red)' : 'var(--purple)';
    toast(`Self-healing: ${a.action} → ${a.component}`, `${a.status}${a.blockedBy && a.blockedBy.length ? ' — ' + a.blockedBy[0] : ''}`, col);
    if (S.page === 'ops') loadOps();
  }

  // ── KPIs ───────────────────────────────────────────────────────────────
  function renderKpis() {
    const k = S.snap.kpi;
    const prioCol = { P1: 'var(--red)', P2: 'var(--amber)', P3: 'var(--blue)', P4: 'var(--green)' }[k.priority];
    $('kpi-cis-card').style.setProperty('--acc', prioCol);
    $('kpi-cis').textContent = fmt(k.cis, 0);
    $('kpi-cis-s').textContent = k.openIncidents ? `priority ${k.priority} · top incident ${S.snap.incidents[0].id}` : 'No open incident';
    $('kpi-inc').textContent = k.openIncidents;
    $('kpi-inc-s').textContent = `paging alarms ${k.alarms} · non-paging observations ${k.observations}`;
    $('kpi-can').textContent = k.canaryE2eMs === null ? '–' : `${fmt(k.canaryE2eMs, 0)} ms`;
    $('kpi-can-s').textContent = `end-to-end · loss ${k.canaryLossPct ?? '–'}% (last 30)`;
    $('kpi-fresh').textContent = k.stalenessMedSec === null ? '–' : `${fmt(k.stalenessMedSec, 1)} s`;
    $('kpi-fresh').style.color = k.stalenessMedSec == null ? '' : k.stalenessMedSec > 10 ? 'var(--red)' : k.stalenessMedSec > 5 ? 'var(--amber)' : 'var(--green)';
    const occ = k.occupancy ? Object.values(k.occupancy).reduce((a, b) => a + b, 0) : null;
    $('kpi-fresh-s').textContent = `tags tracked ${occ ?? '–'}`;
    $('kpi-flow').textContent = k.flow ? fmt(k.flow.published, 0) : '–';
    $('kpi-flow-s').textContent = k.flow ? `accepted ${fmt(k.flow.accepted, 0)} · consumed ${fmt(k.flow.consumed, 0)} · written ${fmt(k.flow.written * 3, 0)}` : 'no RTLS feed';
    const top = S.snap.incidents[0];
    const ban = $('p1-banner');
    if (top && top.priority === 'P1') { ban.classList.add('on'); ban.textContent = `⚠ P1 clinical incident ${top.id}: probable root cause ${top.rootCause ? top.rootCause.id : '…'} — CIS ${fmt(top.cis, 0)}. Patient-safety functions affected; see Incidents & RCA.`; }
    else ban.classList.remove('on');
  }

  // ── topology ───────────────────────────────────────────────────────────
  const POS = { 'gw-icu': [120, 40], 'gw-nicu': [120, 95], 'gw-ed': [120, 150], 'gw-ot': [120, 205], 'gw-wardb': [120, 260], 'gw-pharmacy': [120, 315],
    mosquitto: [260, 178], 'rtls-engine': [430, 178], clickhouse: [600, 90], mysql: [600, 262], tomcat: [740, 178], nginx: [850, 178], host: [430, 300] };
  const EDGES = [['gw-icu', 'mosquitto'], ['gw-nicu', 'mosquitto'], ['gw-ed', 'mosquitto'], ['gw-ot', 'mosquitto'], ['gw-wardb', 'mosquitto'], ['gw-pharmacy', 'mosquitto'],
    ['mosquitto', 'rtls-engine'], ['rtls-engine', 'clickhouse'], ['rtls-engine', 'mysql'], ['tomcat', 'mysql'], ['tomcat', 'clickhouse'], ['nginx', 'tomcat'], ['tomcat', 'mosquitto', 'curve']];
  function renderTopology() {
    const c = S.snap.components; const top = S.snap.incidents[0]; const root = top && top.rootCause ? top.rootCause.id : null;
    let h = '<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0L10,5L0,10z" fill="#3D5A7A"/></marker></defs>';
    for (const n of ['mosquitto', 'rtls-engine', 'clickhouse', 'mysql', 'tomcat', 'nginx']) { const [x1, y1] = POS.host, [x2, y2] = POS[n]; h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1A2A40" stroke-dasharray="3 4"/>`; }
    for (const [a, b, kind] of EDGES) {
      const [x1, y1] = POS[a], [x2, y2] = POS[b];
      const hot = Math.max(c[a]?.score || 0, c[b]?.score || 0) > 0.5;
      const col = hot ? '#7f3b3b' : '#2b4566';
      if (kind === 'curve') h += `<path d="M${x1},${y1 - 22} C${x1 - 120},${y1 - 150} ${x2 + 120},${y2 - 150} ${x2},${y2 - 22}" fill="none" stroke="${col}" stroke-width="1.5" marker-end="url(#ar)"/>`;
      else h += `<line x1="${x1 + 24}" y1="${y1}" x2="${x2 - 26}" y2="${y2}" stroke="${col}" stroke-width="${hot ? 2.5 : 1.5}" marker-end="url(#ar)"/>`;
    }
    const f = S.snap.kpi.flow;
    if (f) {
      h += `<text x="196" y="166" fill="#56708F" font-size="10">${fmt(f.published, 0)}/s</text>`;
      h += `<text x="315" y="170" fill="#56708F" font-size="10">${fmt(f.consumed, 0)}/s</text>`;
      h += `<text x="490" y="128" fill="#56708F" font-size="10">${fmt(f.written, 0)}/s</text>`;
    }
    for (const [id, [x, y]] of Object.entries(POS)) {
      const n = c[id] || { score: 0 }; const col = scoreColor(n.score || 0);
      const r = id.startsWith('gw-') ? 17 : 24;
      if (n.alarm) h += `<circle cx="${x}" cy="${y}" r="${r + 7}" fill="none" stroke="#EF4444" stroke-width="2"><animate attributeName="r" values="${r + 4};${r + 10};${r + 4}" dur="1.6s" repeatCount="indefinite"/></circle>`;
      if (id === root) h += `<circle cx="${x}" cy="${y}" r="${r + 13}" fill="none" stroke="#A78BFA" stroke-width="2" stroke-dasharray="4 3"/>`;
      h += `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}22" stroke="${col}" stroke-width="2"/>`;
      if (id.startsWith('gw-')) {
        // short zone code inside the circle, gateway name + live rate to the left (clear of the edges)
        const code = { 'gw-icu': 'ICU', 'gw-nicu': 'NICU', 'gw-ed': 'ED', 'gw-ot': 'OT', 'gw-wardb': 'WB', 'gw-pharmacy': 'PH' }[id] || id.slice(3, 6).toUpperCase();
        h += `<text x="${x}" y="${y + 3}" text-anchor="middle" fill="#E2EAF4" font-size="8.5">${esc(code)}</text>`;
        h += `<text x="${x - r - 16}" y="${y - 1}" text-anchor="end" fill="#C9D6E6" font-size="9">${esc(id)}</text>`;
        h += `<text x="${x - r - 16}" y="${y + 10}" text-anchor="end" fill="#56708F" font-size="8.5">${esc(n.zone || '')} · ${n.values?.msg_rate !== undefined ? fmt(n.values.msg_rate, 0) + '/s' : '–'}</text>`;
      } else {
        // score inside the circle, component name underneath
        h += `<text x="${x}" y="${y + 3}" text-anchor="middle" fill="#E2EAF4" font-size="9.5">${(n.score || 0).toFixed(2)}</text>`;
        h += `<text x="${x}" y="${y + r + 24}" text-anchor="middle" fill="#C9D6E6" font-size="9.5">${esc(id)}${n.observation ? ' (obs)' : ''}</text>`;
      }
    }
    if (root) h += `<text x="890" y="350" text-anchor="end" fill="#A78BFA" font-size="10">◌ probable root cause: ${esc(root)}</text>`;
    $('topo').innerHTML = h;
  }

  // ── incident feed + use cases ──────────────────────────────────────────
  function renderFeed() {
    const inc = S.snap.incidents;
    $('feed-count').textContent = `${inc.length} open`;
    $('feed').innerHTML = inc.length ? inc.map((i) => `<div class="it"><span class="badge ${i.priority}">${i.priority}</span><div style="flex:1"><b>${esc(i.id)}</b> · root cause <b style="color:var(--purple)">${esc(i.rootCause ? i.rootCause.id : '…')}</b> (${i.rootCause ? Math.round(100 * i.rootCause.confidence) : 0}%)<div class="muted small">members: ${esc(i.members.join(', '))}</div></div><div class="muted small">CIS ${fmt(i.cis, 0)}<br>${tstr(i.openedAt)}</div></div>`).join('')
      : '<div class="empty">No incidents — all clinical functions nominal</div>';
  }
  let ucBusy = false;
  async function renderUseCases() {
    if (ucBusy) return; ucBusy = true;
    try {
      const d = await api('/api/v2/clinical');
      const byId = Object.fromEntries((d.current.useCases || []).map((u) => [u.id, u]));
      $('uc').innerHTML = d.catalog.map((u) => {
        const x = byId[u.id] || { risk: 0, impairment: 0 };
        const col = x.risk > 0.5 ? 'var(--red)' : x.risk > 0.2 ? 'var(--amber)' : x.impairment > 0.1 ? 'var(--blue)' : 'var(--green)';
        return `<div class="uc-tile" style="border-left-color:${col}"><div class="n">${esc(u.name)}</div><div class="m">criticality ${u.criticality}/5 · tolerance ${dur(u.toleranceSec)}${u.zones.length ? ' · ' + esc(u.zones.join('/')) : ''}</div><div class="m">impaired ${Math.round(100 * (x.impairment || 0))}% · risk ${fmt(x.risk, 2)}</div><div class="bar"><i style="width:${Math.round(100 * (x.risk || 0))}%"></i></div>${x.narrative ? `<div class="m" style="margin-top:4px;color:var(--text2)">${esc(x.narrative)}</div>` : ''}</div>`;
      }).join('');
    } catch { /* not connected */ } finally { ucBusy = false; }
  }

  // ── incidents page ─────────────────────────────────────────────────────
  let incList = [];
  async function loadIncidents() { try { incList = await api('/api/v2/incidents'); renderIncidentRows(); } catch { /* */ } }
  function renderIncidentRows() {
    const openIds = new Set((S.snap?.incidents || []).map((i) => i.id));
    const merged = [...(S.snap?.incidents || []), ...incList.filter((i) => !openIds.has(i.id))];
    $('inc-rows').innerHTML = merged.length ? merged.map((i) => `<tr class="click ${S.selInc === i.id ? 'sel' : ''}" data-id="${esc(i.id)}"><td>${esc(i.id)}<div class="muted small">${tstr(i.openedAt)}</div></td><td><span class="badge ${i.priority}">${i.priority}</span></td><td>${fmt(i.cis, 0)}</td><td>${esc(i.rootCause ? i.rootCause.id : '–')}</td><td class="st-${i.status}">${esc(i.status)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="empty">No incidents yet — try the Fault lab</td></tr>';
  }
  $('inc-rows').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (!tr) return; S.selInc = tr.dataset.id; renderIncidentRows(); loadIncidentDetail(); });
  async function loadIncidentDetail() {
    if (!S.selInc) return;
    let d; try { d = await api('/api/v2/incidents/' + encodeURIComponent(S.selInc)); } catch { return; }
    $('inc-title').firstChild.textContent = `${d.id} — ${d.status} `;
    $('inc-actions').innerHTML = d.status === 'open' ? '<button class="btn a" id="btn-ack">Acknowledge</button>' : '';
    const maxS = Math.max(...d.rca.map((r) => r.score), 1e-9);
    const rca = d.rca.map((r) => `<div class="rbar"><span class="nm">${esc(r.id)}</span><span class="tr"><i style="width:${Math.round((100 * r.score) / maxS)}%"></i></span><span class="vv">${Math.round(100 * r.confidence)}%</span></div><div class="muted small" style="margin:-3px 0 6px 118px">anomaly ${fmt(r.anomaly, 2)} · local evidence ${fmt(r.local, 2)} · precedence ${fmt(r.precedence, 2)}</div>`).join('');
    const uc = (d.clinical?.useCases || []).filter((u) => u.risk > 0.005).slice(0, 6).map((u) => `<tr><td>${esc(u.name)}</td><td>${Math.round(100 * u.impairment)}%</td><td>${fmt(u.urgency, 2)}</td><td>${fmt(u.exposure, 2)}</td><td><b>${fmt(u.risk, 2)}</b></td><td class="small">${esc(u.drivers.map((x) => `${x.component}:${x.capability}`).join(', '))}</td></tr>`).join('');
    const tl = d.timeline.slice(-12).map((t) => `<div class="small"><span class="muted">${tstr(t.ts)}</span> ${esc(t.event)}</div>`).join('');
    const acts = (d.actions || []).map((a) => `<div class="small">• <b>${esc(a.playbook)}</b> on ${esc(a.component)} — ${esc(a.status)} (harm act ${a.harmAct} vs wait ${a.harmWait}; p̂=${a.pSuccess})${a.blockedBy && a.blockedBy.length ? ' — <span style="color:var(--amber)">' + esc(a.blockedBy.join('; ')) + '</span>' : ''}<div class="muted">runbook: ${esc(a.runbook)}</div></div>`).join('') || '<div class="muted small">none</div>';
    $('inc-detail').innerHTML = `
      <div class="kv" style="margin-bottom:10px"><b>Priority</b><span><span class="badge ${d.priority}">${d.priority}</span> · Clinical Impact Score <b>${fmt(d.cis, 1)}</b></span><b>Members</b><span>${esc(d.members.join(', '))}</span><b>Onset</b><span>${tstr(d.onset)} (detected ${tstr(d.openedAt)})</span></div>
      <div class="grid c2"><div><div class="sub" style="margin-bottom:8px">Root-cause ranking (TA-PPR)</div>${rca || '<div class="muted">analysing…</div>'}</div>
      <div><div class="sub" style="margin-bottom:8px">Timeline</div>${tl}<div class="sub" style="margin:10px 0 6px">Self-healing</div>${acts}</div></div>
      <div class="sub" style="margin:8px 0">Clinical functions at risk</div>
      <table><thead><tr><th>Function</th><th>Impaired</th><th>Urgency</th><th>Exposure</th><th>Risk</th><th>Drivers</th></tr></thead><tbody>${uc || '<tr><td colspan="6" class="muted">no clinical function currently at risk</td></tr>'}</tbody></table>`;
    const ack = $('btn-ack'); if (ack) ack.onclick = async () => { try { await api(`/api/v2/incidents/${encodeURIComponent(d.id)}/ack`, { method: 'POST' }); toast('Acknowledged', d.id, 'var(--amber)'); loadIncidentDetail(); } catch (e) { toast('Not allowed', e.message, 'var(--red)'); } };
  }

  // ── charts ─────────────────────────────────────────────────────────────
  function drawLines(canvas, series, { yMin = 0, yMax = null, marks = [] } = {}) {
    const dpr = window.devicePixelRatio || 1; const w = canvas.clientWidth; const h = canvas.height / (canvas._dpr || 1);
    if (!canvas._dpr || canvas.width !== Math.round(w * dpr)) { canvas._dpr = dpr; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.height = h + 'px'; }
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const all = series.flatMap((s) => s.data.filter((v) => v !== null && v !== undefined));
    const hi = yMax ?? Math.max(1, ...all) * 1.1; const lo = yMin;
    const pad = { l: 40, r: 8, t: 8, b: 16 }; const W = w - pad.l - pad.r, H = h - pad.t - pad.b;
    ctx.strokeStyle = '#1A2A40'; ctx.fillStyle = '#56708F'; ctx.font = '10px ui-monospace,monospace'; ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) { const y = pad.t + (H * i) / 3; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.fillText(fmt(hi - ((hi - lo) * i) / 3, 0), 2, y + 3); }
    for (const s of series) {
      const n = s.data.length; if (n < 2) continue;
      ctx.strokeStyle = s.color; ctx.lineWidth = 1.6; ctx.beginPath(); let started = false;
      s.data.forEach((v, i) => { if (v === null || v === undefined) { started = false; return; } const x = pad.l + (W * i) / (n - 1); const y = pad.t + H - (H * (Math.min(v, hi) - lo)) / (hi - lo || 1); if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); });
      ctx.stroke();
    }
    for (const m of marks) { const x = pad.l + (W * m.i) / Math.max(1, m.n - 1); ctx.fillStyle = m.color; ctx.fillRect(x - 1.5, pad.t, 3, H); }
  }
  async function renderIntegrity() {
    const f = S.series.map((x) => x.flow || {});
    drawLines($('ch-flow'), [
      { data: f.map((x) => x.published), color: '#0EA5E9' }, { data: f.map((x) => x.accepted), color: '#22C55E' },
      { data: f.map((x) => x.consumed), color: '#A78BFA' }, { data: f.map((x) => (x.written ?? 0) * 3), color: '#F59E0B' }]);
    if (!renderIntegrity.t || Date.now() - renderIntegrity.t > 2500) {
      renderIntegrity.t = Date.now();
      try { const c = await api('/api/v2/canary'); S.canary = c.recent; } catch { /* */ }
    }
    const rec = S.canary; const n = rec.length;
    drawLines($('ch-canary'), [{ data: rec.map((r) => r.e2eMs), color: '#06B6D4' }], { marks: rec.map((r, i) => (r.lostAt ? { i, n, color: '#EF4444' } : null)).filter(Boolean) });
    const lost = rec.filter((r) => r.lostAt).length;
    $('can-sum').textContent = `${n} probes · ${lost} lost${lost ? ' (at ' + [...new Set(rec.filter((r) => r.lostAt).map((r) => r.lostAt))].join(', ') + ')' : ''}`;
    const c = S.snap.components;
    $('gw-rows').innerHTML = Object.entries(c).filter(([id]) => id.startsWith('gw-')).map(([id, g]) => `<tr><td>${esc(id)}</td><td>${esc(g.zone)}</td><td>${fmt(g.values.msg_rate, 0)}</td><td>${fmt(g.values.ref_sightings, 0)}</td><td>${fmt(g.values.ref_error_m, 2)}</td><td>${fmt(g.values.staleness_p95, 1)}</td><td style="color:${scoreColor(g.score)}">${fmt(g.score, 2)}${g.alarm ? ' ALARM' : ''}</td></tr>`).join('');
  }

  // ── anomaly map ────────────────────────────────────────────────────────
  function renderAnomaly() {
    const ids = Object.keys(S.snap.components);
    const heat = $('heat');
    if (heat.childElementCount !== ids.length * 2) heat.innerHTML = ids.map((id) => `<span>${esc(id)}</span><canvas data-id="${esc(id)}" height="14"></canvas>`).join('');
    heat.querySelectorAll('canvas').forEach((cv) => {
      const id = cv.dataset.id; const w = cv.clientWidth; if (cv.width !== w) cv.width = w;
      const ctx = cv.getContext('2d'); const data = S.series.map((x) => x.s[id] || 0); const bw = w / 300;
      ctx.fillStyle = '#0f1a2b'; ctx.fillRect(0, 0, w, 14);
      data.forEach((v, i) => { ctx.fillStyle = heatColor(v); ctx.fillRect(w - (data.length - i) * bw, 0, Math.ceil(bw), 14); });
    });
    const rows = Object.entries(S.snap.components).sort((a, b) => b[1].score - a[1].score).slice(0, 10);
    $('contrib-rows').innerHTML = rows.map(([id, c]) => `<tr><td>${esc(id)}</td><td style="color:${scoreColor(c.score)}">${fmt(c.score, 2)}</td><td>${fmt(c.impairment, 2)}</td><td class="small">${esc(c.contrib.map((x) => `${x.signal} ${x.score}`).join(' · ') || '—')}</td><td>${c.alarm ? '<span class="badge P1">ALARM</span>' : c.observation ? '<span class="badge P3">observation</span>' : '<span class="muted">normal</span>'}</td></tr>`).join('');
  }

  // ── logs ───────────────────────────────────────────────────────────────
  const phiHl = (s) => esc(s).replace(/\[REDACTED:[A-Z_]+\]/g, (m) => `<span class="phi">${m}</span>`);
  function logVisible(l) {
    if (S.lvl !== 'all' && l.level !== S.lvl) return false;
    if (S.svc && l.svc !== S.svc && l.component !== S.svc) return false;
    if (S.q && !l.msg.toLowerCase().includes(S.q)) return false;
    return true;
  }
  function logRow(l) { return `<div class="ll ${l.level}"><span class="t">${tstr(l.ts)}</span><span class="s">${esc(l.component || l.svc)}</span><span class="lv ${l.level}">${l.level.toUpperCase()}</span><span class="m">${phiHl(l.msg)}</span></div>`; }
  function rebuildLogs() {
    const el = $('log'); el.innerHTML = S.logs.filter(logVisible).slice(-800).map(logRow).join(''); el.scrollTop = el.scrollHeight;
    const svcs = [...new Set(S.logs.map((l) => l.component || l.svc))].sort();
    const sel = $('log-svc'); if (sel.options.length - 1 !== svcs.length) sel.innerHTML = '<option value="">all services</option>' + svcs.map((s) => `<option ${s === S.svc ? 'selected' : ''}>${esc(s)}</option>`).join('');
    stats();
  }
  function appendLogs(logs) {
    const el = $('log'); const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    el.insertAdjacentHTML('beforeend', logs.filter(logVisible).map(logRow).join(''));
    while (el.childElementCount > 1000) el.removeChild(el.firstChild);
    if (atBottom) el.scrollTop = el.scrollHeight; stats();
  }
  function stats() {
    const err = S.logs.filter((l) => l.level === 'err').length, warn = S.logs.filter((l) => l.level === 'warn').length, red = S.logs.reduce((a, l) => a + (l.redactions || 0), 0);
    $('log-stats').textContent = `${S.logs.length} lines · ${err} err · ${warn} warn · ${red} PHI/secret redactions`;
  }
  $('log-q').addEventListener('input', (e) => { S.q = e.target.value.toLowerCase(); rebuildLogs(); });
  $('log-svc').addEventListener('change', (e) => { S.svc = e.target.value; rebuildLogs(); });
  document.querySelectorAll('[data-lvl]').forEach((b) => b.addEventListener('click', () => { S.lvl = b.dataset.lvl; document.querySelectorAll('[data-lvl]').forEach((x) => x.classList.toggle('on', x === b)); rebuildLogs(); }));
  $('log-pause').addEventListener('click', () => { S.paused = !S.paused; $('log-pause').textContent = S.paused ? '▶ Resume' : '⏸ Pause'; });
  async function loadTemplates() {
    try {
      const t = await api('/api/v2/logs/templates'); $('tpl-count').textContent = `${t.length} templates`;
      $('tpl-rows').innerHTML = t.slice(0, 120).map((x) => `<tr><td>${x.id}</td><td>${x.size}</td><td class="small">${esc(x.template)}</td></tr>`).join('');
    } catch { /* */ }
  }

  // ── ops ────────────────────────────────────────────────────────────────
  async function loadOps() {
    try {
      const fc = await api('/api/v2/forecast');
      $('fc-rows').innerHTML = fc.slice(0, 14).map((f) => `<tr><td>${esc(f.component)}</td><td>${esc(f.metric)}</td><td>${fmt(f.current, 1)}%</td><td>${f.trendPerMin > 0 ? '+' : ''}${fmt(f.trendPerMin, 2)}</td><td style="color:${f.secondsToThreshold !== null && f.secondsToThreshold < 1800 ? 'var(--red)' : 'var(--text2)'}">${f.secondsToThreshold === null ? 'not trending' : dur(f.secondsToThreshold)}</td></tr>`).join('');
      const r = await api('/api/v2/remediation');
      $('rem-mode').textContent = `mode: ${r.mode}`;
      $('rem-post').innerHTML = Object.entries(r.posteriors).map(([k, v]) => `<b>${esc(k)}</b><span>p̂ success ${fmt(v.mean, 2)} (Beta ${v.a}/${v.b})</span>`).join('');
      const rows = [...r.pending, ...r.history.filter((h) => !r.pending.find((p) => p.id === h.id))];
      $('rem-rows').innerHTML = rows.length ? rows.map((a) => `<tr><td>${esc(a.id)}</td><td>${esc(a.incidentId)}</td><td>${esc(a.playbook)}</td><td>${esc(a.component)}</td><td>${fmt(a.pSuccess, 2)}</td><td>${a.harmAct} / ${a.harmWait}</td><td>${esc(a.status)}</td><td class="small">${esc((a.blockedBy || []).join('; '))}</td><td>${a.status === 'awaiting-approval' ? `<button class="btn g" data-approve="${esc(a.id)}">Approve</button> <button class="btn r" data-reject="${esc(a.id)}">Reject</button>` : ''}</td></tr>`).join('')
        : '<tr><td colspan="9" class="empty">No remediation proposals yet</td></tr>';
    } catch { /* */ }
  }
  $('rem-rows').addEventListener('click', async (e) => {
    const a = e.target.dataset.approve, r = e.target.dataset.reject; if (!a && !r) return;
    try { await api(`/api/v2/remediation/${encodeURIComponent(a || r)}/${a ? 'approve' : 'reject'}`, { method: 'POST' }); toast(a ? 'Approved' : 'Rejected', a || r, a ? 'var(--green)' : 'var(--amber)'); loadOps(); }
    catch (err) { toast('Not allowed', err.message, 'var(--red)'); }
  });

  // ── fault lab ──────────────────────────────────────────────────────────
  $('intensity').addEventListener('input', (e) => { $('intensity-v').textContent = Number(e.target.value).toFixed(1); });
  async function loadFaults() {
    try {
      const d = await api('/api/v2/faults'); S.faults = d.faults;
      $('lab-active').textContent = d.available ? `active: ${d.active.map((a) => a.id).join(', ') || 'none'}` : 'Fault injection is only available in MODE=sim';
      $('faults').innerHTML = d.faults.map((f) => `<div class="fault"><div class="n">${esc(f.name)}</div><div><span class="tag">root: ${esc(f.root)}</span>${f.silent ? '<span class="tag">silent</span>' : ''}<span class="badge ${f.gtPriority}">${f.gtPriority}</span></div><div class="d">${esc(f.description)}</div><button class="btn r" data-inject="${esc(f.id)}" ${d.available ? '' : 'disabled'}>⚡ Inject</button></div>`).join('');
    } catch { /* */ }
  }
  $('faults').addEventListener('click', async (e) => {
    const id = e.target.dataset.inject; if (!id) return;
    try { await api('/api/v2/faults/inject', { method: 'POST', body: JSON.stringify({ fault: id, intensity: Number($('intensity').value) }) }); toast('Fault injected', `${id} — watch Overview / Incidents`, 'var(--amber)'); loadFaults(); }
    catch (err) { toast('Injection failed', err.message, 'var(--red)'); }
  });
  $('btn-clear').addEventListener('click', async () => { try { await api('/api/v2/faults/clear', { method: 'POST', body: '{}' }); toast('Faults cleared', '', 'var(--green)'); loadFaults(); } catch (err) { toast('Failed', err.message, 'var(--red)'); } });

  // ── audit ──────────────────────────────────────────────────────────────
  async function loadAudit() {
    try {
      const a = await api('/api/v2/audit?n=200');
      $('audit-rows').innerHTML = a.map((x) => { const { ts, type, hash, prev, ...rest } = x; return `<tr><td>${esc(ts)}</td><td>${esc(type)}</td><td class="small">${esc(JSON.stringify(rest))}</td><td class="small muted">${esc(hash.slice(0, 12))}…</td></tr>`; }).join('');
    } catch (e) { $('audit-rows').innerHTML = `<tr><td colspan="4" class="empty">${esc(e.message)} — admin role required</td></tr>`; }
  }

  // ── incident report ────────────────────────────────────────────────────
  $('btn-report').addEventListener('click', async () => {
    const id = S.selInc || S.snap?.incidents?.[0]?.id || incList[0]?.id;
    if (!id) return toast('No incident', 'Nothing to report yet');
    const d = await api('/api/v2/incidents/' + encodeURIComponent(id));
    const L = [`# Incident report ${d.id}`, '', `- Priority: **${d.priority}** (Clinical Impact Score ${d.cis})`, `- Status: ${d.status}`, `- Onset: ${new Date(d.onset).toISOString()}  · Detected: ${new Date(d.openedAt).toISOString()}`, `- Members: ${d.members.join(', ')}`, '', '## Root-cause ranking', ...d.rca.map((r, i) => `${i + 1}. ${r.id} — ${Math.round(100 * r.confidence)}% (anomaly ${r.anomaly.toFixed(2)}, local ${r.local?.toFixed(2)}, precedence ${r.precedence.toFixed(2)})`), '', '## Clinical functions at risk', ...(d.clinical?.useCases || []).filter((u) => u.narrative).map((u) => `- ${u.narrative} (risk ${u.risk})`), '', '## Timeline', ...d.timeline.map((t) => `- ${new Date(t.ts).toISOString()} ${t.event}`), '', '## Remediation', ...(d.actions || []).map((a) => `- ${a.playbook} on ${a.component}: ${a.status}${a.blockedBy?.length ? ' — blocked: ' + a.blockedBy.join('; ') : ''}`), '', '_Generated by TrackerWave Sentinel. Logs referenced in this report were PHI-redacted at source._'];
    const blob = new Blob([L.join('\n')], { type: 'text/markdown' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${d.id}.md`; a.click(); URL.revokeObjectURL(a.href);
  });

  // ── page refresh loop ──────────────────────────────────────────────────
  function refreshPage() {
    if (!S.token && location.protocol !== 'file:') { /* allow auth-disabled backends */ }
    if (S.page === 'incidents') { loadIncidents(); loadIncidentDetail(); }
    if (S.page === 'logs') { rebuildLogs(); loadTemplates(); }
    if (S.page === 'ops') loadOps();
    if (S.page === 'lab') loadFaults();
    if (S.page === 'audit') loadAudit();
    if (S.page === 'overview') renderUseCases();
  }
  setInterval(() => { if (S.snap) refreshPage(); }, 3000);
  window.addEventListener('resize', () => { if (S.snap && S.page === 'integrity') renderIntegrity(); });
  if (S.token || location.search.includes('autoconnect')) connect();
})();
