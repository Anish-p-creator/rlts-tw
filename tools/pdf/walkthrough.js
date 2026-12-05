// node walkthrough.js <screenshotDir> <out.html> <css>  — captioned dashboard walkthrough
const fs = require('fs'); const path = require('path');
const [dir, out, css] = process.argv.slice(2);
const steps = [
  ['01-overview-healthy.png', '1. Healthy baseline', 'Digital-twin mode. Clinical Impact Score 0, no incidents, phantom-tag canary passing end-to-end in about 17 ms, location freshness 0 s, and every pipeline stage conserving flow (published = accepted = consumed = written). All six zone gateways and the backend are green.'],
  ['02-fault-lab.png', '2. Fault lab', 'Eleven ground-truth faults can be injected (operator role, simulator only), each with its true root component, whether it is silent, and its ground-truth clinical priority.'],
  ['03-fault-injected.png', '3. Injecting a silent fault', 'An <b>engine stall</b> is injected: the positioning engine keeps running and stays "up", but stops consuming messages. Liveness checks and CPU/RAM thresholds (the v3 approach) cannot see this.'],
  ['04-overview-incident.png', '4. P1 incident detected', 'Within seconds a P1 banner appears. Consumption has dropped to 0/s, the canary is lost at the engine, and location freshness has degraded to 27 s (shown in red). The topology rings every component in alarm, and the dashed purple ring marks the probable root cause, <b>rtls-engine</b>. The clinical cards show infant-abduction protection and code-blue location as the most impaired functions.'],
  ['05-incident-rca-clinical.png', '5. Root cause and clinical impact', 'Incident detail. TA-PPR ranks rtls-engine first (83%) because it is the only member with <i>local</i> evidence (consume ratio, canary loss, staleness); broker and gateways are only showing symptoms. The table lists each clinical function with its impairment, its urgency (rising with time against the function\'s tolerance), zone exposure, risk, and the components driving it.'],
  ['06-data-path-integrity.png', '6. Data-path integrity', 'Canary end-to-end latency with the lost probes marked, flow conservation across pipeline stages (gateway publish and broker accept continue while engine consume and DB write drop to zero), and the sensing layer per gateway: message rate, reference-beacon sightings and position error, zone staleness.'],
  ['07-anomaly-map.png', '7. Anomaly map', 'Five-minute anomaly heat-map per component and the top contributing signals. Each signal is scored by its own robust detector; the fused score and the severity-weighted impairment decide between a paging alarm and a silent observation.'],
  ['08-logs-phi-safe.png', '8. PHI-safe logs', 'Logs are redacted for patient identifiers and secrets <i>before</i> they are stored, mined or shown (note <code>MRN:&lt;PHI&gt;</code>). Drain groups the lines into templates; new error templates and error bursts feed detection.'],
  ['09-forecast-self-healing.png', '9. Forecasts and self-healing proposal', 'Holt time-to-exhaustion forecasts per resource. In <i>approve</i> mode the remediation engine has proposed <b>restart-container on rtls-engine</b>: the expected harm of acting (30752) is lower than that of waiting for on-call (60000), so it asks an admin to approve.'],
  ['11-self-healing-approved.png', '10. Action approved and verified', 'After approval the restart runs, and the engine checks the component\'s functional health once the downtime and a verification window have passed. A short CPU peak while the engine works through its backlog does not count as failure.'],
  ['12-overview-recovered.png', '11. Recovered', 'Consumption and writes are back (143 msgs/s at every stage), freshness is 0 s, CIS is 0 and the incident has resolved (toast at the bottom right).'],
  ['10-audit.png', '12. Tamper-evident audit trail', 'Every step is recorded in a hash-chained audit log: server start, fault injection, incident opened, remediation approved, executed and verified as succeeded, incident resolved. Editing any record breaks the chain.'],
];
let h = `<!doctype html><html><head><meta charset=utf-8><style>${fs.readFileSync(css, 'utf8')}</style></head><body>`;
h += `<div class=cover><h1>Dashboard Walkthrough</h1><div class=sub>A silent positioning-engine stall, from detection to verified recovery</div><div class=meta>TrackerWave Sentinel v4 &middot; captured from a live run in digital-twin mode (MODE=sim, REMEDIATION_MODE=approve)</div><div class=warn>Screens come from the simulator. In a hospital deployment the same views are fed by Prometheus, Docker and MQTT (MODE=live).</div></div>`;
for (const [f, t, c] of steps) {
  const p = path.join(dir, f); if (!fs.existsSync(p)) continue;
  const b64 = fs.readFileSync(p).toString('base64');
  h += `<div class=shot><h3>${t}</h3><img src="data:image/png;base64,${b64}"><div class=cap>${c}</div></div>`;
}
fs.writeFileSync(out, h + '</body></html>');
