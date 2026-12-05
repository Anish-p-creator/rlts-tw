'use strict';
const { config } = require('./config');
const { Auth, AuditLog } = require('./security/auth');
const { Runtime } = require('./runtime');
const { createServer } = require('./server/app');

function main() {
  const auth = new Auth({ apiTokens: config.apiTokens, authDisabled: config.authDisabled });
  const audit = new AuditLog(config.dataDir);
  const rt = new Runtime(config, audit);
  const { server } = createServer(rt, config, auth, audit);
  server.listen(config.port, config.host, () => {
    console.log(`TrackerWave Sentinel v4 — http://${config.host}:${config.port}  (mode=${config.mode}, remediation=${config.remediationMode})`);
    if (config.mode === 'live') console.log(`Prometheus: ${config.prometheusUrl} | containers: ${config.containers.join(', ')} | MQTT: ${config.mqtt.url || 'off'}`);
    if (auth.disabled) console.warn('⚠  AUTH_DISABLED=true — every request is treated as admin. Never use this outside a lab.');
    else if (auth.bootstrapToken) console.log(`\n  No API_TOKENS configured. One-time admin token for this run:\n    ${auth.bootstrapToken}\n  Set API_TOKENS in .env for persistent tokens.\n`);
  });
  rt.start();
  audit.write({ type: 'server.start', mode: config.mode });
  const shutdown = () => { rt.stop(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}

if (require.main === module) main();
module.exports = { main };
