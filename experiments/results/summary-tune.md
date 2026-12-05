# Evaluation results — split `tune`

Seeds: 1–10 (10); 11 fault types × 10 seeds = 110 faulty runs; 20 fault-free runs (half with a benign shift-change workload surge). Generated 2026-12-05 in 86s. **All data are from the digital-twin simulator** (see docs/EVALUATION.md for threats to validity).

## Detection

| Method | Recall | Recall (silent faults) | Recall (loud faults) | Mean delay s [95% CI] | Median delay s | False alarms / h | Fault-free runs with ≥1 FA |
|---|---|---|---|---|---|---|---|
| P-full | 96.4% | 100.0% | 94.3% | 23.3 [16.1, 32.1] | 8.0 | 0.00 | 0.0% |
| P-no-logs | 96.4% | 100.0% | 94.3% | 23.7 [16.9, 32.1] | 9.0 | 0.00 | 0.0% |
| P-no-integrity | 78.2% | 50.0% | 94.3% | 22.8 [14.6, 33.7] | 6.5 | 0.00 | 0.0% |
| P-no-canary | 96.4% | 100.0% | 94.3% | 23.3 [16.4, 31.5] | 8.0 | 0.00 | 0.0% |
| P-no-integrity-no-canary | 78.2% | 50.0% | 94.3% | 22.8 [14.7, 32.1] | 6.5 | 0.00 | 0.0% |
| P-rca-score-only | 96.4% | 100.0% | 94.3% | 23.3 [16.4, 31.8] | 8.0 | 0.00 | 0.0% |
| P-rca-plain-ppr | 96.4% | 100.0% | 94.3% | 23.3 [16.3, 30.7] | 8.0 | 0.00 | 0.0% |
| P-persistence-1 | 96.4% | 100.0% | 94.3% | 22.5 [16.3, 30.7] | 7.0 | 0.00 | 0.0% |
| P-no-anticipation | 87.3% | 100.0% | 80.0% | 25.0 [18.4, 32.7] | 6.5 | 0.00 | 0.0% |
| P-no-clinical-gate | 100.0% | 100.0% | 100.0% | 18.4 [14.0, 23.3] | 7.0 | 21.12 | 100.0% |
| B1-liveness (v3 backend) | 9.1% | 0.0% | 14.3% | 0.0 [0.0, 0.0] | 0.0 | 0.00 | 0.0% |
| B2-static-rules (v3 dashboard) | 20.9% | 0.0% | 32.9% | 157.7 [141.8, 181.6] | 134.0 | 0.00 | 0.0% |
| B2+-static-rules+SLO | 56.4% | 25.0% | 74.3% | 98.3 [88.9, 108.4] | 95.0 | 0.00 | 0.0% |
| B3-gaussian-3sigma | 100.0% | 100.0% | 100.0% | 22.9 [14.9, 32.6] | 2.0 | 52.38 | 100.0% |

## Root-cause localisation (detected runs, ranking 10 s after detection)

| Method | Top-1 | Top-3 | Top-1 over all faulty runs |
|---|---|---|---|
| P-full | 91.5% | 100.0% | 88.2% |
| P-no-logs | 91.5% | 100.0% | 88.2% |
| P-no-integrity | 91.9% | 98.8% | 71.8% |
| P-no-canary | 91.5% | 100.0% | 88.2% |
| P-no-integrity-no-canary | 91.9% | 98.8% | 71.8% |
| P-rca-score-only | 69.8% | 78.3% | 67.3% |
| P-rca-plain-ppr | 85.8% | 100.0% | 82.7% |
| P-persistence-1 | 91.5% | 100.0% | 88.2% |
| P-no-anticipation | 91.7% | 100.0% | 80.0% |
| P-no-clinical-gate | 87.3% | 97.3% | 87.3% |
| B1-liveness (v3 backend) | 100.0% | 100.0% | 9.1% |
| B2-static-rules (v3 dashboard) | 100.0% | 100.0% | 20.9% |
| B2+-static-rules+SLO | 83.9% | 83.9% | 47.3% |
| B3-gaussian-3sigma | 56.4% | 60.0% | 56.4% |

## Clinical triage (priority 60 s after detection vs. ground-truth priority)

| Method | Exact priority | P1 recall | Over-triage (GT P3 → P1) | Spearman ρ |
|---|---|---|---|---|
| P-full | 63.6% | 100.0% | 0.0% | 0.93 |
| P-no-logs | 62.7% | 100.0% | 0.0% | 0.93 |
| P-no-integrity | 51.8% | 75.0% | 0.0% | 0.57 |
| P-no-canary | 63.6% | 100.0% | 0.0% | 0.91 |
| P-no-integrity-no-canary | 51.8% | 75.0% | 0.0% | 0.55 |
| P-rca-score-only | 63.6% | 100.0% | 0.0% | 0.93 |
| P-rca-plain-ppr | 63.6% | 100.0% | 0.0% | 0.93 |
| P-persistence-1 | 63.6% | 100.0% | 0.0% | 0.93 |
| P-no-anticipation | 48.2% | 100.0% | 5.0% | 0.87 |
| P-no-clinical-gate | 60.0% | 100.0% | 5.0% | 0.90 |
| B1-liveness (v3 backend) | 9.1% | 25.0% | 0.0% | 0.38 |
| B2-static-rules (v3 dashboard) | 10.0% | 25.0% | 0.0% | -0.08 |
| B2+-static-rules+SLO | 18.2% | 50.0% | 50.0% | -0.06 |
| B3-gaussian-3sigma | 19.1% | 0.0% | 0.0% | -0.12 |

## Per-fault (recall / mean delay s / top-1 / modal priority)

| Fault | GT | silent | P-full | B2-static-rules (v3 dashboard) | B2+-static-rules+SLO | B3-gaussian-3sigma |
|---|---|---|---|---|---|---|
| mysql-deadlock | P2 |  | 100.0% / 6.4 / 90.0% / P2 | 0.0% / – / – / missed | 100.0% / 64.4 / 100.0% / P1 | 100.0% / 2.5 / 100.0% / P3 |
| tomcat-memleak | P2 |  | 100.0% / 108.9 / 90.0% / P2 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 49.3 / 60.0% / P3 |
| nginx-misconfig | P2 |  | 100.0% / 2.0 / 90.0% / P1 | 0.0% / – / – / missed | 100.0% / 59.0 / 100.0% / P1 | 100.0% / 2.4 / 30.0% / P3 |
| mosquitto-acl | P1 | yes | 100.0% / 2.1 / 90.0% / P1 | 0.0% / – / – / missed | 100.0% / 59.0 / 100.0% / P1 | 100.0% / 2.0 / 100.0% / P3 |
| mosquitto-crashloop | P1 |  | 100.0% / 0.0 / 90.0% / P1 | 100.0% / 125.0 / 100.0% / P1 | 100.0% / 125.0 / 100.0% / P1 | 100.0% / 1.9 / 100.0% / P3 |
| engine-stall | P1 | yes | 100.0% / 4.2 / 90.0% / P1 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 1.8 / 0.0% / P3 |
| clickhouse-oom | P3 |  | 100.0% / 18.3 / 90.0% / P3 | 100.0% / 175.3 / 100.0% / P2 | 100.0% / 121.3 / 100.0% / P1 | 100.0% / 3.4 / 100.0% / P3 |
| disk-pressure | P2 |  | 100.0% / 20.9 / 100.0% / P1 | 10.0% / 358.0 / 100.0% / missed | 100.0% / 153.9 / 0.0% / P1 | 100.0% / 2.0 / 100.0% / P3 |
| cpu-saturation | P3 |  | 60.0% / 54.3 / 100.0% / P4 | 20.0% / 133.5 / 100.0% / missed | 20.0% / 133.5 / 100.0% / missed | 100.0% / 4.5 / 30.0% / P3 |
| gateway-silent | P1 | yes | 100.0% / 7.9 / 90.0% / P1 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 77.6 / 0.0% / P3 |
| rf-interference | P2 | yes | 100.0% / 44.2 / 90.0% / P3 | 0.0% / – / – / missed | 0.0% / – / – / missed | 100.0% / 104.5 / 0.0% / P3 |
