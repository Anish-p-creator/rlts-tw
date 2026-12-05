# Architecture

```
            Hospital RTLS (monitored system)                         TrackerWave Sentinel v4
 ┌────────────────────────────────────────────────────┐   ┌─────────────────────────────────────────────┐
 │ BLE tags ─► zone gateways (ICU, NICU, ED, OT, …)   │   │ collectors                                  │
 │                 │  MQTT  hospital/ble/<gw>/sighting │──►│  live.js   Prometheus · docker logs · MQTT  │
 │                 ▼                                   │   │  simsource digital twin (MODE=sim)          │
 │            mosquitto ─► rtls-engine ─► clickhouse   │   │        │ one sample per tick                │
 │                              │                      │   │        ▼                                    │
 │                              └──► mysql ◄─ tomcat ◄─ nginx  │ engine.js                          │
 │  reference beacons (fixed, known positions)         │   │  redact ─► Drain ─► log scores              │
 │  phantom-tag canary (signed, injected at ingress) ◄─┼───│  integrity (flow conservation, beacons)     │
 └────────────────────────────────────────────────────┘   │  canary (per-stage latency / loss)          │
                                                          │  LARD detectors ─► fusion ─► clinical gate  │
                                                          │  incidents ─► TA-PPR RCA ─► CIS / priority  │
                                                          │  Holt forecasts                             │
                                                          │  remediation (guarded, audited)             │
                                                          │        │                                    │
                                                          │ server: REST /api/v2 · WebSocket /ws ·      │
                                                          │         /metrics (Prometheus) · dashboard   │
                                                          └─────────────────────────────────────────────┘
```

## Repository layout

| Path | Contents |
|---|---|
| `backend/src/detect/` | signal registry and severities (`signals.js`), LARD detector, component fusion and alarm state |
| `backend/src/logs/` | Drain template miner, log-level classifier, novelty and error-burst scoring |
| `backend/src/rtls/` | data-path integrity monitor, phantom-tag canary prober |
| `backend/src/rca/` | topology model, TA-PPR ranking |
| `backend/src/clinical/` | Clinical Impact Score, blast radius |
| `backend/src/forecast/` | Holt time-to-exhaustion |
| `backend/src/incidents/` | incident grouping (alarm onset, topology neighbourhood, join window), timeline |
| `backend/src/remediation/` | guarded self-healing engine |
| `backend/src/security/` | PHI/secret redaction, RBAC, hash-chained audit log, rate limiting |
| `backend/src/sim/` | digital twin of the RTLS stack, fault catalogue (11 faults with ground truth) |
| `backend/src/collectors/` | live collectors (Prometheus, docker, MQTT), simulator source, allow-listed executors |
| `backend/src/server/` | Express app, WebSocket, Prometheus exporter |
| `backend/config/` | topology, clinical use cases, playbooks, live signal queries |
| `backend/test/` | unit and integration tests (`npm test`) |
| `dashboard/` | v4 operations UI (no build step, CSP-safe, no third-party code) |
| `experiments/` | reproducible evaluation harness, baselines, results |
| `paper/` | IEEE-style paper draft, auto-generated results table |
| `deploy/` | Docker Compose testbed, Prometheus alert rules, hardened Mosquitto config, systemd unit |
| `legacy/v3/` | the original internship code (sanitised), kept as the baseline |

## Data flow per tick
1. The collector produces one **sample**: per-component metrics, RTLS flow counts and gateway
   stats, new log lines, and canary stage observations.
2. Logs are redacted, then mined. Integrity ratios and canary results are computed.
3. Each (component, signal) pair has its own detector. Scores are fused per component, and the
   clinical gate decides between alarm and observation.
4. Alarms open or join incidents. For every open incident, TA-PPR ranks root causes and CIS
   gives the priority.
5. Remediation evaluates the incident (dry-run, approve or auto).
6. State is broadcast over WebSocket and exported to Prometheus.

## Live mode
`MODE=live` reads metrics through PromQL queries in `config/live-signals.json` (cAdvisor,
node_exporter and similar), container status and logs through docker, and RTLS flow counts and
gateway statistics through MQTT. Reference beacons are configured with `REFERENCE_BEACONS`. The
DB stage of the canary is confirmed with `CANARY_DB_PROBE_URL`. Anything a site cannot provide
simply leaves that signal out; detectors only run on signals that exist.

Recommended rollout: shadow mode (`REMEDIATION_MODE=dryrun`) for several weeks, compare with
the existing alerts, then `approve`, and only then `auto` for low-risk playbooks.
