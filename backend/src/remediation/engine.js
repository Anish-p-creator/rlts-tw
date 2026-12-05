'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

/**
 * Clinically-guarded, decision-theoretic self-healing.
 *
 * For the top root-cause candidate the applicable playbook is chosen and
 * the expected clinical harm of acting vs. waiting for a human is compared:
 *   H_wait = CIS_incident · T_human
 *   H_act  = CIS_blast(component, downtime) · downtime + (1 − p̂) · H_wait
 * where CIS_blast is the clinical impact of the component being *fully* offline
 * during the action and p̂ the Beta-posterior success rate of the playbook.
 * The action runs automatically only if H_act < H_wait AND every guardrail
 * passes (mode, rate limits, cooldown, approval requirements, blast radius);
 * otherwise it is queued for human approval. Every action is verified in
 * closed loop (root anomaly gone and canary flowing) and the outcome updates p̂.
 */
class RemediationEngine extends EventEmitter {
  constructor({ topology, clinical, executor, mode = 'dryrun', config, audit, clock = () => Date.now() } = {}) {
    super();
    this.topology = topology; this.clinical = clinical; this.executor = executor; this.mode = mode;
    this.cfg = config || JSON.parse(fs.readFileSync(path.join(__dirname, '../../config/playbooks.json'), 'utf8'));
    this.audit = audit || (() => {}); this.clock = clock;
    this.posterior = Object.fromEntries(this.cfg.playbooks.map((p) => [p.id, [...p.prior]]));
    this.history = []; this.pending = new Map(); this.verifying = []; this.seq = 0;
    this.handled = new Map(); // incidentId -> number of attempts
  }

  pSuccess(pbId) { const [a, b] = this.posterior[pbId]; return a / (a + b); }

  _applicable(node, evidence) {
    const out = [];
    for (const pb of this.cfg.playbooks) {
      if (!pb.types.includes(node.type)) continue;
      const generic = !pb.evidenceSignals.length && !pb.evidenceLogs.length;
      const sigHit = pb.evidenceSignals.some((s) => (evidence.signals[s] || 0) >= 0.3);
      const logHit = pb.evidenceLogs.some((k) => evidence.logs.some((l) => l.includes(k)));
      const ok = generic || (pb.evidenceMode === 'any' ? sigHit || logHit : sigHit && logHit);
      // contra-evidence: symptoms showing this action cannot fix the cause (e.g. RF interference vs. reboot)
      const contra = (pb.contraSignals || []).some((s) => (evidence.signals[s] || 0) >= 0.3);
      if (ok && !contra) out.push(pb);
    }
    // specific playbooks before generic restart
    return out.sort((x, y) => (x.id === 'restart-container') - (y.id === 'restart-container'));
  }

  _guardrails(component, now) {
    const recent = this.history.filter((h) => h.executedAt && now - h.executedAt < 3600e3);
    if (recent.length >= this.cfg.maxPerHour) return 'global hourly action budget exhausted';
    const compRecent = recent.filter((h) => h.component === component && now - h.executedAt < 1800e3);
    if (compRecent.length >= this.cfg.maxPerComponentPer30Min) return `rate limit: ${component} already remediated ${compRecent.length}× in 30 min`;
    const last = compRecent[compRecent.length - 1];
    if (last && now - last.executedAt < this.cfg.cooldownSec * 1000) return 'cooldown active';
    return null;
  }

  /** Consider one open incident. ctx: {now, logsByComp, occupancy, baseline, hour} */
  evaluate(incident, ctx) {
    if (this.mode === 'off' || !incident.rca.length || incident.status === 'resolved') return null;
    const attempts = this.handled.get(incident.id) || 0;
    if (attempts >= 2 || this.verifying.some((v) => v.incidentId === incident.id) || [...this.pending.values()].some((p) => p.incidentId === incident.id)) return null;
    const top = incident.rca[0];
    if (!top || top.confidence < 0.3) return null;
    const node = this.topology.byId.get(top.id);
    if (!node) return null;
    // Never act on a component that is not itself anomalous in this incident.
    if (incident.members && !incident.members[top.id]) return null;
    const margin = top.confidence - (incident.rca[1]?.confidence ?? 0);
    const evidence = { signals: incident.signalPeaks[top.id] || {}, logs: ctx.logsByComp?.[top.id] || [] };
    const tried = new Set(incident.actions.map((a) => a.playbook));
    const pb = this._applicable(node, evidence).find((p) => !tried.has(p.id));
    if (!pb) return null;
    // Watchful waiting: an evidence-free (generic) action such as a restart is only
    // considered once the incident has persisted, so transient events (GC pause,
    // deploy, traffic spike) are not "healed" by a restart they did not need.
    const generic = !pb.evidenceSignals.length && !pb.evidenceLogs.length;
    if (generic && ctx.now - incident.openedAt < (this.cfg.genericMinAgeSec ?? 30) * 1000) return null;

    const cisNow = incident.clinical?.cis ?? 0;
    const downtime = pb.action === 'restart' ? ({ broker: 3, tsdb: 10 }[node.type] ?? pb.downtimeSec) : pb.downtimeSec;
    const blast = downtime > 0 ? this.clinical.blastRadius(top.id, downtime, ctx) : { cis: 0, priority: 'P4' };
    const p = this.pSuccess(pb.id);
    const Hwait = cisNow * this.cfg.humanMttrSec;
    const Hact = blast.cis * downtime + (1 - p) * Hwait;
    const decision = {
      id: `ACT-${String(++this.seq).padStart(4, '0')}`, incidentId: incident.id, component: top.id, container: node.container,
      playbook: pb.id, action: pb.action, risk: pb.risk, runbook: pb.runbook, downtimeSec: downtime,
      pSuccess: +p.toFixed(2), harmWait: +Hwait.toFixed(0), harmAct: +Hact.toFixed(0), blastCis: blast.cis, blastPriority: blast.priority,
      rcaConfidence: +top.confidence.toFixed(2), createdAt: ctx.now, status: 'proposed',
    };
    const why = [];
    if (Hact >= Hwait) why.push('expected harm of acting ≥ waiting for on-call');
    const g = this._guardrails(top.id, ctx.now); if (g) why.push(g);
    if (pb.requiresApproval) why.push('playbook requires human approval');
    if (margin < (this.cfg.minRcaMargin ?? 0.15)) why.push(`root cause ambiguous (margin ${margin.toFixed(2)} over ${incident.rca[1]?.id})`);
    if (blast.priority === 'P1' && incident.clinical?.priority !== 'P1') why.push('blast radius would cause a P1 clinical outage');
    decision.blockedBy = why;

    this.handled.set(incident.id, attempts + 1);
    incident.actions.push({ ...decision });
    if (this.mode === 'auto' && !why.length) return this._execute(decision, incident, ctx.now);
    if (this.mode === 'dryrun') { decision.status = 'dry-run'; this.history.push(decision); this.emit('action', decision); return decision; }
    decision.status = 'awaiting-approval';
    this.pending.set(decision.id, decision);
    this.emit('action', decision);
    return decision;
  }

  async approve(id, user, incident) {
    const d = this.pending.get(id); if (!d) return null;
    this.pending.delete(id); d.approvedBy = user;
    this.audit({ type: 'remediation.approve', id, user });
    return this._execute(d, incident, this.clock());
  }
  reject(id, user) {
    const d = this.pending.get(id); if (!d) return null;
    this.pending.delete(id); d.status = 'rejected'; d.rejectedBy = user; this.history.push(d);
    this.audit({ type: 'remediation.reject', id, user }); this.emit('action', d); return d;
  }

  _execute(d, incident, now) {
    d.status = 'executing'; d.executedAt = now;
    this.history.push(d);
    this.audit({ type: 'remediation.execute', id: d.id, component: d.component, action: d.action, by: d.approvedBy || 'auto' });
    if (incident) { incident.status = 'mitigating'; incident.timeline.push({ ts: now, event: `${d.action} on ${d.component} (${d.approvedBy ? 'approved by ' + d.approvedBy : 'automatic'})` }); }
    Promise.resolve(this.executor ? this.executor.execute(d) : { ok: false, error: 'no executor' })
      .then((res) => { d.result = res; d.status = res && res.ok ? 'verifying' : 'failed'; this.emit('action', d); })
      .catch((e) => { d.status = 'failed'; d.result = { ok: false, error: e.message }; this.emit('action', d); });
    d.verifyAt = now + (d.downtimeSec + this.cfg.verifyWindowSec) * 1000;
    this.verifying.push(d);
    this.emit('action', d);
    return d;
  }

  /**
   * Closed-loop verification. health: {component: {alarm, impairment}} (a bare number is read
   * as an anomaly score, for backward compatibility); canaryHealthy: last canary got through.
   */
  verify(now, health, canaryHealthy) {
    const done = [];
    for (const d of this.verifying) {
      if (now < d.verifyAt || d.status === 'executing') continue;
      const h = health[d.component];
      const fnOk = typeof h === 'number' || h === undefined ? (h ?? 0) < 0.3 : !h.alarm && (h.impairment ?? 0) < (this.cfg.verifyMaxImpairment ?? 0.15);
      const healthy = fnOk && canaryHealthy;
      d.status = healthy ? 'succeeded' : 'failed-verification';
      d.verifiedAt = now;
      const post = this.posterior[d.playbook]; if (healthy) post[0]++; else post[1]++;
      this.audit({ type: 'remediation.verify', id: d.id, outcome: d.status });
      this.emit('action', d); done.push(d);
    }
    this.verifying = this.verifying.filter((d) => !done.includes(d));
    return done;
  }
}

module.exports = { RemediationEngine };
