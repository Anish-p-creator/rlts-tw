# API

Authentication: `Authorization: Bearer <token>`. Roles: **viewer** < **operator** < **admin**.
WebSocket: connect to `/ws` with sub-protocols `tw.v2, bearer.<token>`.

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/api/health` | – | Liveness (no data) |
| GET | `/api/v2/whoami` | viewer | Caller's name and role, server mode |
| GET | `/api/v2/state` | viewer | Full snapshot: components, scores, alarms, incidents, CIS, canary, freshness |
| GET | `/api/v2/series?n=300` | viewer | Recent per-component score series (n ≤ 600) |
| GET | `/api/v2/topology` | viewer | Nodes and edges |
| GET | `/api/v2/incidents` | viewer | Incidents (open first), newest 200 |
| GET | `/api/v2/incidents/:id` | viewer | Full incident: members, RCA ranking with evidence, timeline, clinical breakdown, actions |
| POST | `/api/v2/incidents/:id/ack` | operator | Acknowledge (audited) |
| GET | `/api/v2/clinical` | viewer | Use-case catalogue and current clinical assessment |
| GET | `/api/v2/forecast` | viewer | Holt time-to-exhaustion per component/resource |
| GET | `/api/v2/canary` | viewer | Recent canary results (latency, lost-at stage) |
| GET | `/api/v2/logs?n=&svc=&level=` | viewer | Redacted recent logs |
| GET | `/api/v2/logs/templates` | viewer | Mined Drain templates |
| GET | `/api/v2/privacy` | viewer | Redaction counters |
| GET | `/api/v2/remediation` | viewer | Mode, playbook posteriors, pending approvals, history |
| POST | `/api/v2/remediation/:id/approve` | admin | Approve and execute a pending action (audited) |
| POST | `/api/v2/remediation/:id/reject` | operator | Reject a pending action (audited) |
| GET | `/api/v2/audit?n=100` | admin | Recent audit entries |
| GET | `/api/v2/faults` | viewer | Fault catalogue (sim mode) and active faults |
| POST | `/api/v2/faults/inject` `{fault, intensity}` | operator | Inject a fault (sim mode only, audited) |
| POST | `/api/v2/faults/clear` `{fault?}` | operator | Clear one or all faults (sim mode only) |
| GET | `/metrics` | viewer (or public with `METRICS_PUBLIC=true`) | Prometheus exposition: `tw_component_anomaly_score`, `tw_component_alarm`, `tw_component_impairment`, `tw_clinical_impact_score`, `tw_incidents_open`, `tw_canary_e2e_milliseconds`, `tw_redactions_total`, `tw_tick_duration_milliseconds` |

Legacy v3 endpoints `/api/metrics` and `/api/services`, and the plain WebSocket log stream,
still answer, with authentication. The old dashboard served at `/legacy/` cannot send a token, so it only works against a local instance started with `AUTH_DISABLED=true`; it is kept for comparison, not for use.

### WebSocket messages
- `{type: "hello", user, role, mode}` on connect
- `{type: "tick", data: <state>, logs: [...]}` every tick
- `{type: "incident", ...}` and `{type: "action", ...}` on changes
