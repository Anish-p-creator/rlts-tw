# Evaluation results — split `test`

Seeds: 101–130 (30); 11 fault types × 30 seeds = 330 faulty runs; 60 fault-free runs (half with a benign shift-change workload surge). Generated 2026-12-05 in 239s. **All data are from the digital-twin simulator** (see docs/EVALUATION.md for threats to validity).

## Detection

| Method | Recall | Recall (silent faults) | Recall (loud faults) | Mean delay s [95% CI] | Median delay s | False alarms / h | Fault-free runs with ≥1 FA |
|---|---|---|---|---|---|---|---|
| P-full | 96.4% | 100.0% | 94.3% | 20.7 [17.3, 24.3] | 8.5 | 0.42 | 1.7% |
| P-no-logs | 96.4% | 100.0% | 94.3% | 21.0 [17.8, 24.6] | 10.0 | 0.00 | 0.0% |
| P-no-integrity | 78.2% | 50.0% | 94.3% | 20.4 [16.3, 24.7] | 7.0 | 0.42 | 1.7% |
| P-no-canary | 96.4% | 100.0% | 94.3% | 20.7 [17.6, 24.4] | 8.5 | 0.42 | 1.7% |
| P-no-integrity-no-canary | 78.2% | 50.0% | 94.3% | 20.4 [16.6, 24.4] | 7.0 | 0.42 | 1.7% |
| P-rca-score-only | 96.4% | 100.0% | 94.3% | 20.7 [17.5, 24.0] | 8.5 | 0.42 | 1.7% |
| P-rca-plain-ppr | 96.4% | 100.0% | 94.3% | 20.7 [17.6, 24.6] | 8.5 | 0.42 | 1.7% |
| P-persistence-1 | 96.4% | 100.0% | 94.3% | 19.7 [16.2, 23.1] | 7.0 | 0.42 | 1.7% |
| P-no-anticipation | 87.3% | 100.0% | 80.0% | 22.4 [19.3, 26.1] | 7.0 | 0.42 | 1.7% |
| P-no-clinical-gate | 100.0% | 100.0% | 100.0% | 15.7 [13.6, 18.2] | 6.0 | 24.26 | 93.3% |
| B1-liveness (v3 backend) | 9.1% | 0.0% | 14.3% | 0.0 [0.0, 0.0] | 0.0 | 0.00 | 0.0% |
| B2-static-rules (v3 dashboard) | 22.7% | 0.0% | 35.7% | 160.0 [148.9, 172.8] | 136.0 | 0.00 | 0.0% |
| B2+-static-rules+SLO | 57.6% | 25.0% | 76.2% | 97.9 [92.7, 103.3] | 104.0 | 0.00 | 0.0% |
| B3-gaussian-3sigma | 100.0% | 100.0% | 100.0% | 17.3 [13.8, 21.3] | 2.0 | 61.10 | 100.0% |

## Root-cause localisation (detected runs, ranking 10 s after detection)

| Method | Top-1 | Top-3 | Top-1 over all faulty runs |
|---|---|---|---|
| P-full | 94.7% | 100.0% | 91.2% |
| P-no-logs | 94.3% | 100.0% | 90.9% |
| P-no-integrity | 93.4% | 98.8% | 73.0% |
| P-no-canary | 94.7% | 100.0% | 91.2% |
| P-no-integrity-no-canary | 92.6% | 97.7% | 72.4% |
| P-rca-score-only | 65.4% | 78.3% | 63.0% |
| P-rca-plain-ppr | 84.3% | 99.7% | 81.2% |
| P-persistence-1 | 94.0% | 100.0% | 90.6% |
| P-no-anticipation | 95.1% | 100.0% | 83.0% |
| P-no-clinical-gate | 87.0% | 97.3% | 87.0% |
| B1-liveness (v3 backend) | 100.0% | 100.0% | 9.1% |
| B2-static-rules (v3 dashboard) | 100.0% | 100.0% | 22.7% |
| B2+-static-rules+SLO | 84.2% | 84.2% | 48.5% |
| B3-gaussian-3sigma | 52.4% | 54.2% | 52.4% |

## Clinical triage (priority 60 s after detection vs. ground-truth priority)

| Method | Exact priority | P1 recall | Over-triage (GT P3 → P1) | Spearman ρ |
|---|---|---|---|---|
| P-full | 64.8% | 100.0% | 0.0% | 0.93 |
| P-no-logs | 64.8% | 100.0% | 0.0% | 0.93 |
| P-no-integrity | 50.0% | 75.0% | 0.0% | 0.54 |
| P-no-canary | 64.8% | 100.0% | 0.0% | 0.91 |
| P-no-integrity-no-canary | 50.0% | 75.0% | 0.0% | 0.53 |
| P-rca-score-only | 64.8% | 100.0% | 0.0% | 0.93 |
| P-rca-plain-ppr | 64.8% | 100.0% | 0.0% | 0.93 |
| P-persistence-1 | 65.8% | 100.0% | 0.0% | 0.93 |
| P-no-anticipation | 51.5% | 100.0% | 5.0% | 0.87 |
| P-no-clinical-gate | 61.2% | 100.0% | 0.0% | 0.91 |
| B1-liveness (v3 backend) | 9.1% | 25.0% | 0.0% | 0.38 |
| B2-static-rules (v3 dashboard) | 10.6% | 25.0% | 0.0% | -0.12 |
| B2+-static-rules+SLO | 18.2% | 50.0% | 50.0% | -0.07 |
| B3-gaussian-3sigma | 20.3% | 3.3% | 1.7% | -0.04 |

## Per-fault (recall / mean delay s / top-1 / modal priority)

| Fault | GT | silent | P-full | B2-static-rules (v3 dashboard) | B2+-static-rules+SLO | B3-gaussian-3sigma |
|---|---|---|---|---|---|---|
| mysql-deadlock | P2 |  | 100.0% / 6.8 / 96.7% / P1 | 0.0% / – / – / missed | 100.0% / 64.1 / 100.0% / P1 | 100.0% / 2.5 / 93.3% / P3 |
| tomcat-memleak | P2 |  | 100.0% / 100.0 / 90.0% / P2 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 34.9 / 60.0% / P3 |
| nginx-misconfig | P2 |  | 100.0% / 2.2 / 86.7% / P1 | 0.0% / – / – / missed | 100.0% / 59.0 / 100.0% / P1 | 100.0% / 3.4 / 23.3% / P3 |
| mosquitto-acl | P1 | yes | 100.0% / 2.5 / 96.7% / P1 | 0.0% / – / – / missed | 100.0% / 59.0 / 100.0% / P1 | 100.0% / 1.8 / 96.7% / P3 |
| mosquitto-crashloop | P1 |  | 100.0% / 0.0 / 96.7% / P1 | 100.0% / 125.0 / 100.0% / P1 | 100.0% / 125.0 / 100.0% / P1 | 100.0% / 1.9 / 100.0% / P3 |
| engine-stall | P1 | yes | 100.0% / 4.4 / 96.7% / P1 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 2.0 / 0.0% / P3 |
| clickhouse-oom | P3 |  | 100.0% / 18.5 / 93.3% / P3 | 100.0% / 172.9 / 100.0% / P2 | 100.0% / 118.8 / 100.0% / P1 | 100.0% / 3.8 / 93.3% / P3 |
| disk-pressure | P2 |  | 100.0% / 20.3 / 100.0% / P1 | 16.7% / 342.2 / 100.0% / missed | 100.0% / 149.0 / 0.0% / P1 | 100.0% / 1.9 / 90.0% / P3 |
| cpu-saturation | P3 |  | 60.0% / 34.5 / 100.0% / P4 | 33.3% / 135.3 / 100.0% / missed | 33.3% / 135.3 / 100.0% / missed | 100.0% / 4.3 / 20.0% / P3 |
| gateway-silent | P1 | yes | 100.0% / 9.8 / 96.7% / P1 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 65.8 / 0.0% / P3 |
| rf-interference | P2 | yes | 100.0% / 34.7 / 90.0% / P2 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 67.6 / 0.0% / P3 |

## Closed-loop self-healing (mode = auto, simulator in the loop)

| Fault | Detected | Auto-mitigated | Mean time-to-mitigation s | Actions executed | Wrong-target actions | Induced downtime s | Left for human approval |
|---|---|---|---|---|---|---|---|
| mosquitto-acl | 100.0% | 100.0% | 2.6 | 1.00 | 0 | 0.0 | – |
| tomcat-memleak | 100.0% | 70.0% | 101.9 | 0.70 | 0 | 5.6 | – |
| nginx-misconfig | 100.0% | 60.0% | 2.2 | 0.80 | 2 | 1.6 | – |
| mysql-deadlock | 100.0% | 0.0% | – | 0.00 | 0 | 0.0 | kill-blocking-tx@mysql: playbook requires human approval |
| mosquitto-crashloop | 100.0% | 80.0% | 30.0 | 0.80 | 0 | 2.4 | – |
| engine-stall | 100.0% | 80.0% | 33.0 | 0.80 | 0 | 6.4 | – |
| clickhouse-oom | 100.0% | 80.0% | 43.9 | 0.80 | 0 | 8.0 | – |
| disk-pressure | 100.0% | 100.0% | 14.8 | 1.00 | 0 | 0.0 | – |
| cpu-saturation | 100.0% | 0.0% | – | 0.00 | 0 | 0.0 | – |
| gateway-silent | 100.0% | 0.0% | – | 0.00 | 0 | 0.0 | reboot-gateway@gw-nicu: root cause ambiguous (margin 0.00 over tomcat) |
| rf-interference | 100.0% | 0.0% | – | 0.00 | 0 | 0.0 | – |

Overall: 57/110 faults mitigated automatically; 2 of 59 executed actions targeted a non-root component.
