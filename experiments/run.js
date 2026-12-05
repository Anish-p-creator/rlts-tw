#!/usr/bin/env node
'use strict';
/**
 * Reproducible evaluation.
 *   node experiments/run.js --split tune   (seeds 1-10, used for parameter tuning)
 *   node experiments/run.js --split test   (seeds 101-130, held out, reported in the paper)
 *   node experiments/run.js --quick        (3 seeds, CI smoke test)
 * Options: --closed-loop (also run self-healing experiment), --workers N
 */
const { Worker } = require('worker_threads');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { FAULTS, CONFIGS } = require('./lib');
const { spearman, bootstrapCI, mean, median } = require('../backend/src/util/stats');
const { Rng } = require('../backend/src/util/prng');

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const quick = flag('--quick');
const split = quick ? 'quick' : opt('--split', 'test');
const seeds = quick ? [1, 2, 3] : split === 'tune' ? range(1, 10) : range(101, 130);
const configs = quick ? ['full', 'no-integrity-no-canary', 'rca-score-only'] : Object.keys(CONFIGS);
const nWorkers = +opt('--workers', Math.max(1, os.cpus().length));
const outDir = path.join(__dirname, 'results');
fs.mkdirSync(outDir, { recursive: true });
function range(a, b) { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; }

function pool(jobs) {
  return new Promise((resolve) => {
    const rows = []; let next = 0; let done = 0; const t0 = Date.now();
    const workers = [];
    const feed = (w) => { if (next < jobs.length) w.postMessage(jobs[next++]); };
    for (let i = 0; i < Math.min(nWorkers, jobs.length); i++) {
      const w = new Worker(path.join(__dirname, 'worker.js'), { workerData: { configs } });
      w.on('message', (m) => {
        rows.push(...m.rows); done++;
        if (done % 20 === 0 || done === jobs.length) process.stderr.write(`  ${done}/${jobs.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
        if (done === jobs.length) { workers.forEach((x) => x.postMessage({ type: 'exit' })); resolve(rows); } else feed(w);
      });
      workers.push(w); feed(w);
    }
  });
}

const PRIO = { P1: 3, P2: 2, P3: 1, P4: 0 };
const pct = (x) => (x === null || Number.isNaN(x) ? '–' : (100 * x).toFixed(1) + '%');
const f1 = (x, d = 1) => (x === null || Number.isNaN(x) ? '–' : x.toFixed(d));

function summarize(rows) {
  const rng = new Rng(42);
  const methods = [...new Set(rows.map((r) => r.method))];
  const S = {};
  for (const m of methods) {
    const R = rows.filter((r) => r.method === m);
    const F = R.filter((r) => r.fault);
    const det = F.filter((r) => r.detected);
    const delays = det.map((r) => r.delay);
    const faHours = R.reduce((s, r) => s + r.fpObservedSec, 0) / 3600;
    const fa = R.reduce((s, r) => s + r.falseAlarms, 0);
    const normal = R.filter((r) => !r.fault);
    const runsWithFA = normal.filter((r) => r.falseAlarms > 0).length;
    const tri = F.filter((r) => r.prio);
    const prioAcc = F.length ? F.filter((r) => r.prio === r.gtPrio).length / F.length : null;
    const p1 = F.filter((r) => r.gtPrio === 'P1');
    const p3 = F.filter((r) => r.gtPrio === 'P3');
    const score = (r) => (r.cis !== null ? r.cis : PRIO[r.prio] ?? 0);
    S[m] = {
      recall: F.length ? det.length / F.length : null,
      recallSilent: F.filter((r) => r.silent).length ? F.filter((r) => r.silent && r.detected).length / F.filter((r) => r.silent).length : null,
      recallLoud: F.filter((r) => !r.silent).length ? F.filter((r) => !r.silent && r.detected).length / F.filter((r) => !r.silent).length : null,
      delayMean: delays.length ? mean(delays) : null, delayMedian: delays.length ? median(delays) : null,
      delayCI: delays.length ? bootstrapCI(delays, rng) : [null, null],
      faPerHour: faHours ? fa / faHours : null, normalRunsWithFA: normal.length ? runsWithFA / normal.length : null,
      top1: det.length ? det.filter((r) => r.top1).length / det.length : null,
      top3: det.length ? det.filter((r) => r.top3).length / det.length : null,
      top1All: F.length ? F.filter((r) => r.top1).length / F.length : null,
      prioAcc,
      p1Recall: p1.length ? p1.filter((r) => r.prio === 'P1').length / p1.length : null,
      overTriage: p3.length ? p3.filter((r) => r.prio === 'P1').length / p3.length : null,
      spearman: tri.length > 3 ? spearman(F.map(score), F.map((r) => PRIO[r.gtPrio])) : null,
      n: F.length, nNormal: normal.length,
    };
    // per fault
    S[m].perFault = {};
    for (const f of FAULTS) {
      const X = F.filter((r) => r.fault === f.id); const D = X.filter((r) => r.detected);
      S[m].perFault[f.id] = { recall: X.length ? D.length / X.length : null, delay: D.length ? mean(D.map((r) => r.delay)) : null, top1: D.length ? D.filter((r) => r.top1).length / D.length : null, prio: modeOf(X.map((r) => r.prio || 'missed')), cis: X.filter((r) => r.cis !== null).length ? mean(X.filter((r) => r.cis !== null).map((r) => r.cis)) : null };
    }
  }
  return S;
}
function modeOf(a) { const c = {}; a.forEach((x) => (c[x] = (c[x] || 0) + 1)); return Object.entries(c).sort((x, y) => y[1] - x[1])[0]?.[0] ?? '–'; }

function markdown(S, meta) {
  const L = [];
  L.push(`# Evaluation results — split \`${meta.split}\``, '');
  L.push(`Seeds: ${meta.seeds[0]}–${meta.seeds[meta.seeds.length - 1]} (${meta.seeds.length}); ${FAULTS.length} fault types × ${meta.seeds.length} seeds = ${FAULTS.length * meta.seeds.length} faulty runs; ${2 * meta.seeds.length} fault-free runs (half with a benign shift-change workload surge). Generated ${meta.date} in ${meta.elapsed}s. **All data are from the digital-twin simulator** (see docs/EVALUATION.md for threats to validity).`, '');
  L.push('## Detection', '', '| Method | Recall | Recall (silent faults) | Recall (loud faults) | Mean delay s [95% CI] | Median delay s | False alarms / h | Fault-free runs with ≥1 FA |', '|---|---|---|---|---|---|---|---|');
  for (const [m, s] of Object.entries(S)) L.push(`| ${m} | ${pct(s.recall)} | ${pct(s.recallSilent)} | ${pct(s.recallLoud)} | ${f1(s.delayMean)} [${f1(s.delayCI[0])}, ${f1(s.delayCI[1])}] | ${f1(s.delayMedian)} | ${f1(s.faPerHour, 2)} | ${pct(s.normalRunsWithFA)} |`);
  L.push('', '## Root-cause localisation (detected runs, ranking 10 s after detection)', '', '| Method | Top-1 | Top-3 | Top-1 over all faulty runs |', '|---|---|---|---|');
  for (const [m, s] of Object.entries(S)) L.push(`| ${m} | ${pct(s.top1)} | ${pct(s.top3)} | ${pct(s.top1All)} |`);
  L.push('', '## Clinical triage (priority 60 s after detection vs. ground-truth priority)', '', '| Method | Exact priority | P1 recall | Over-triage (GT P3 → P1) | Spearman ρ |', '|---|---|---|---|---|');
  for (const [m, s] of Object.entries(S)) L.push(`| ${m} | ${pct(s.prioAcc)} | ${pct(s.p1Recall)} | ${pct(s.overTriage)} | ${f1(s.spearman, 2)} |`);
  const main = ['P-full', 'B2-static-rules (v3 dashboard)', 'B2+-static-rules+SLO', 'B3-gaussian-3sigma'].filter((m) => S[m]);
  L.push('', '## Per-fault (recall / mean delay s / top-1 / modal priority)', '', '| Fault | GT | silent | ' + main.join(' | ') + ' |', '|---|---|---|' + main.map(() => '---').join('|') + '|');
  for (const f of FAULTS) L.push(`| ${f.id} | ${f.gtPriority} | ${f.silent ? 'yes' : ''} | ` + main.map((m) => { const p = S[m].perFault[f.id]; return `${pct(p.recall)} / ${f1(p.delay)} / ${pct(p.top1)} / ${p.prio}`; }).join(' | ') + ' |');
  return L.join('\n') + '\n';
}

function closedLoopMd(rows) {
  const L = ['', '## Closed-loop self-healing (mode = auto, simulator in the loop)', '', '| Fault | Detected | Auto-mitigated | Mean time-to-mitigation s | Actions executed | Wrong-target actions | Induced downtime s | Left for human approval |', '|---|---|---|---|---|---|---|---|'];
  const byF = {};
  rows.forEach((r) => (byF[r.fault] ||= []).push(r));
  let tot = { n: 0, mit: 0, wrong: 0, exec: 0 };
  for (const [f, R] of Object.entries(byF)) {
    const mit = R.filter((r) => r.mitigated);
    tot.n += R.length; tot.mit += mit.length; tot.wrong += R.reduce((s, r) => s + r.wrongTarget, 0); tot.exec += R.reduce((s, r) => s + r.executed, 0);
    const why = [...new Set(R.flatMap((r) => r.pendingApproval))].slice(0, 1).join('; ');
    L.push(`| ${f} | ${pct(R.filter((r) => r.detected).length / R.length)} | ${pct(mit.length / R.length)} | ${mit.length ? f1(mean(mit.map((r) => r.ttm))) : '–'} | ${f1(mean(R.map((r) => r.executed)), 2)} | ${R.reduce((s, r) => s + r.wrongTarget, 0)} | ${f1(mean(R.map((r) => r.inducedDowntimeSec)))} | ${why || '–'} |`);
  }
  L.push('', `Overall: ${tot.mit}/${tot.n} faults mitigated automatically; ${tot.wrong} of ${tot.exec} executed actions targeted a non-root component.`);
  return L.join('\n') + '\n';
}

function latex(S) {
  const rows = ['P-full', 'P-no-integrity-no-canary', 'P-no-logs', 'P-rca-score-only', 'P-rca-plain-ppr', 'B1-liveness (v3 backend)', 'B2-static-rules (v3 dashboard)', 'B2+-static-rules+SLO', 'B3-gaussian-3sigma'].filter((m) => S[m]);
  const esc = (s) => s.replace(/_/g, '\\_').replace(/%/g, '\\%');
  const L = ['% auto-generated by experiments/run.js — do not edit', '\\begin{table*}[t]\\centering', '\\caption{Detection, localisation and triage on the held-out test split (simulated; mean over seeds).}\\label{tab:main}',
    '\\begin{tabular}{lcccccccc}\\toprule', 'Method & Recall & Recall$_{silent}$ & Delay (s) & FA/h & Top-1 & Top-3 & Prio.\\ acc. & $\\rho$ \\\\ \\midrule'];
  for (const m of rows) { const s = S[m]; L.push(`${esc(m)} & ${esc(pct(s.recall))} & ${esc(pct(s.recallSilent))} & ${f1(s.delayMean)} & ${f1(s.faPerHour, 2)} & ${esc(pct(s.top1))} & ${esc(pct(s.top3))} & ${esc(pct(s.prioAcc))} & ${f1(s.spearman, 2)} \\\\`); }
  L.push('\\bottomrule\\end{tabular}\\end{table*}');
  return L.join('\n') + '\n';
}

(async () => {
  const t0 = Date.now();
  const scenarios = [];
  for (const seed of seeds) {
    for (const f of FAULTS) scenarios.push({ type: 'scenario', sc: { fault: f.id, seed } });
    scenarios.push({ type: 'scenario', sc: { fault: null, seed } });
    scenarios.push({ type: 'scenario', sc: { fault: null, seed, surge: true } });
  }
  process.stderr.write(`split=${split} seeds=${seeds.length} scenarios=${scenarios.length} configs=${configs.length} workers=${nWorkers}\n`);
  const rows = await pool(scenarios);
  const S = summarize(rows);
  const meta = { split, seeds, date: new Date().toISOString().slice(0, 10), elapsed: ((Date.now() - t0) / 1000).toFixed(0) };
  let md = markdown(S, meta);
  let closed = null;
  if (flag('--closed-loop')) {
    const cl = [];
    for (const seed of seeds.slice(0, quick ? 2 : 10)) for (const f of FAULTS) cl.push({ type: 'closed', sc: { fault: f.id, seed } });
    process.stderr.write(`closed-loop runs=${cl.length}\n`);
    closed = await pool(cl);
    md += closedLoopMd(closed);
  }
  fs.writeFileSync(path.join(outDir, `raw-${split}.json`), JSON.stringify({ meta, rows, closed }, null, 0));
  fs.writeFileSync(path.join(outDir, `summary-${split}.json`), JSON.stringify(S, null, 2));
  fs.writeFileSync(path.join(outDir, `summary-${split}.md`), md);
  if (split === 'test') fs.writeFileSync(path.join(__dirname, '../paper/results_table.tex'), latex(S));
  console.log(md);
})();
