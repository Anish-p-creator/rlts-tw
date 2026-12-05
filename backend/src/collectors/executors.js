'use strict';
const { spawn } = require('child_process');

const SAFE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;

function run(bin, args, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const p = spawn(bin, args, { timeout: timeoutMs });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => resolve({ ok: false, error: e.message }));
    p.on('close', (code) => resolve({ ok: code === 0, code, out: out.slice(0, 2000), err: err.slice(0, 2000) }));
  });
}

/**
 * Executes remediation actions against the local Docker engine. Only
 * containers in the configured allow-list can be touched, names are validated,
 * and arguments are passed as an argv array (no shell) – no injection surface.
 * Actions without a safe automatic implementation return a runbook instead.
 */
class DockerExecutor {
  constructor({ dockerBin = 'docker', containers = [], mqttPublish = null }) {
    this.bin = dockerBin; this.allowed = new Set(containers); this.mqttPublish = mqttPublish;
  }
  async execute(d) {
    const c = d.container;
    switch (d.action) {
      case 'restart':
        if (!c || !SAFE_NAME.test(c) || !this.allowed.has(c)) return { ok: false, error: `container "${c}" not in allow-list` };
        return run(this.bin, ['restart', '--time', '10', c]);
      case 'reload-config':
        if (!c || !SAFE_NAME.test(c) || !this.allowed.has(c)) return { ok: false, error: 'not allowed' };
        return run(this.bin, ['kill', '--signal', 'HUP', c]);
      case 'gateway-reboot':
        if (!this.mqttPublish) return { ok: false, error: 'no MQTT command channel configured', runbook: d.runbook };
        await this.mqttPublish(`hospital/gw/${d.component}/cmd`, JSON.stringify({ action: 'reboot', requestId: d.id }));
        return { ok: true };
      default:
        return { ok: false, manual: true, runbook: d.runbook, error: `action "${d.action}" requires a human – runbook attached` };
    }
  }
}

class SimExecutor {
  constructor(sim) { this.sim = sim; }
  async execute(d) { return this.sim.remediate(d.component, d.action); }
}

module.exports = { DockerExecutor, SimExecutor, run, SAFE_NAME };
