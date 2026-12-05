'use strict';
/** Prometheus text exposition of the engine's derived signals (for Grafana / Alertmanager). */
function exposition(engine, runtime) {
  const L = [];
  const g = (name, help, rows) => {
    L.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
    for (const [labels, v] of rows) if (v !== undefined && v !== null && Number.isFinite(v)) L.push(`${name}${labels} ${v}`);
  };
  const last = engine.last;
  if (last) {
    g('tw_component_anomaly_score', 'Fused anomaly score per component (0-1)', Object.entries(last.components).map(([c, v]) => [`{component="${c}"}`, v.score]));
    g('tw_component_alarm', 'Component paging alarm state (1 = alarm)', Object.entries(last.components).map(([c, v]) => [`{component="${c}"}`, v.alarm ? 1 : 0]));
    g('tw_component_impairment', 'Sustained functional impairment per component (0-1)', Object.entries(last.components).map(([c, v]) => [`{component="${c}"}`, v.impairment]));
  }
  const lc = engine.canaryHistory.last(1);
  g('tw_canary_e2e_milliseconds', 'Last phantom-tag end-to-end latency', [['', lc?.e2e ?? undefined]]);
  const open = [...engine.incidents.open.values()];
  g('tw_incidents_open', 'Open incidents', [['', open.length]]);
  g('tw_clinical_impact_score', 'Highest Clinical Impact Score among open incidents (0-100)', [['', open.reduce((m, i) => Math.max(m, i.clinical?.cis || 0), 0)]]);
  g('tw_redactions_total', 'PHI/secret redactions applied to logs', Object.entries(engine.redactor.counts).map(([t, n]) => [`{type="${t}"}`, n]));
  g('tw_tick_duration_milliseconds', 'Engine processing time of the last tick', [['', runtime.lastTickMs]]);
  return L.join('\n') + '\n';
}
module.exports = { exposition };
