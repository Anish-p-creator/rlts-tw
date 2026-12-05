'use strict';
const { parentPort, workerData } = require('worker_threads');
const L = require('./lib');
const PRIO = { P1: 3, P2: 2, P3: 1, P4: 0 };

function evalScenario(sc) {
  const run = L.generate(sc);
  const out = [];
  const fault = sc.fault ? L.BY_ID[sc.fault] : null;
  const rec = (method, r) => {
    const pre = r.alarms.filter((t) => run.faultStartTick === null || t < run.faultStartTick);
    out.push({
      method, fault: sc.fault, seed: sc.seed, surge: !!sc.surge, intensity: run.intensity,
      detected: fault ? r.detectTick !== null : null,
      delay: fault && r.detectTick !== null ? r.detectTick - run.faultStartTick : null,
      falseAlarms: pre.length,
      fpObservedSec: (run.faultStartTick ?? L.RUN_TICKS) - L.WARMUP_TICKS,
      top1: fault && r.rcaTop ? r.rcaTop[0] === fault.root : fault ? false : null,
      top3: fault && r.rcaTop ? r.rcaTop.includes(fault.root) : fault ? false : null,
      prio: r.prioTriage ?? null, gtPrio: fault ? fault.gtPriority : null, cis: r.cisTriage ?? null, cisPeak: r.cisPeak ?? null,
      silent: fault ? fault.silent : null,
    });
  };
  for (const cfg of workerData.configs) rec('P-' + cfg, L.runProposed(run, cfg));
  for (const [name, fn] of Object.entries(L.METHODS)) rec(name, fn(run));
  return out;
}

parentPort.on('message', (msg) => {
  if (msg.type === 'scenario') parentPort.postMessage({ type: 'result', rows: evalScenario(msg.sc) });
  else if (msg.type === 'closed') parentPort.postMessage({ type: 'result', rows: [L.runClosedLoop(msg.sc)] });
  else if (msg.type === 'exit') process.exit(0);
});
