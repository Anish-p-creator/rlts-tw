# TrackerWave Sentinel v4: clinically-aware monitoring for hospital RTLS

> Detect statistically, page clinically.

Sentinel monitors the infrastructure behind a BLE real-time location system in a hospital: zone
gateways, the MQTT broker, the positioning engine, ClickHouse, MySQL, Tomcat and nginx. It finds
the failures that matter clinically, including the **silent** ones where every process is up but
locations are stale, missing or wrong. It explains *why* something broke and pages only when a
clinical function is actually at risk.

It grew out of the v3 internship dashboard (kept, sanitised, in [`legacy/v3/`](legacy/v3/)).

## What is new compared with v3

| | v3 (internship) | v4 Sentinel |
|---|---|---|
| Detection | container up/down and fixed CPU/RAM thresholds | per-signal robust detector (lagged median/MAD + CUSUM, frozen baseline), noisy-OR fusion, persistence and hysteresis |
| Silent RTLS faults | invisible | flow conservation across broker, engine and DB; reference beacons; zone staleness; **HMAC-signed phantom-tag canary** with per-stage loss attribution |
| Logs | raw `docker logs -f` streamed to the browser | **PHI/secret redaction first** (HIPAA, India DPDP: MRN, Aadhaar, phones, e-mail, names, passwords, tokens), then Drain template mining, novelty and error-burst scoring |
| Root cause | none | **TA-PPR**: topology-aware personalised PageRank with local evidence, direction priors and local-onset precedence |
| Priority | severity colours | **Clinical Impact Score**: impact on infant protection, code-blue location, wander prevention, cold chain, … with tolerance-time urgency and live zone occupancy; P1–P4 |
| Paging | every threshold breach | **clinical paging gate**: only sustained functional impairment pages; other anomalies are recorded as observations |
| Forecasting | none | Holt time-to-exhaustion for memory and disk, fed into anticipatory severity |
| Self-healing | manual runbook text | decision-theoretic and guarded: expected clinical harm, blast radius, contra-evidence, ambiguity margin, Beta-posterior success rates, rate limits, approval playbooks, post-action verification |
| Security | no auth, `cors(*)`, credentials in source | token RBAC, strict CSP, same-origin CORS, rate limits, hash-chained audit log, no secrets in code |
| Evidence | none | reproducible benchmark: digital twin, 11 ground-truth faults, baselines, ablations, held-out split, CI |

## Results (simulated, held-out seeds; see [docs/EVALUATION.md](docs/EVALUATION.md))

| | Recall | Silent-fault recall | False pages/h | RCA top-1 | P1 recall |
|---|---|---|---|---|---|
| **Sentinel v4** | **96.4 %** | **100 %** | **0.42** | **94.7 %** | **100 %** |
| v3 dashboard rules | 22.7 % | 0 % | 0 | – | 25 % |
| Gaussian 3σ | 100 % | 100 % | 61.1 | 52.4 % | 3.3 % |

All numbers come from the digital twin, not from a hospital. Read the threats to validity
before quoting them.

## Quick start

```bash
cd backend
npm ci
API_TOKENS=my-admin-token-0123456789:admin MODE=sim npm start
```

Open <http://localhost:3000>, paste the token, and press **Connect**. In the **Fault Lab** tab,
inject a fault (for example *engine stall*) and watch detection, the root-cause ranking, the
clinical priority and the self-healing decision.

```bash
npm test             # unit and integration tests
npm run eval         # full held-out evaluation (~4 min) → experiments/results/, paper/results_table.tex
```

Docker testbed with Prometheus alert rules: see [`deploy/docker-compose.yml`](deploy/docker-compose.yml).
For a real site, set `MODE=live` (see [`backend/.env.example`](backend/.env.example) and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)) and keep `REMEDIATION_MODE=dryrun` during the
shadow phase.

## PDFs (in [`pdf/`](pdf/))
| File | Contents |
|---|---|
| `1_Paper_Draft_IEEE.pdf` | 4-page IEEE conference draft with dashboard figures and results |
| `2_Draft_Provisional_Patent_Specification.pdf` | Form-2 style draft provisional specification with 6 drawings and draft claims (for a patent agent) |
| `3_Patent_and_Publication_Scope.pdf` | What can be patented or published, prior art, venues, IP/ownership checklist |
| `4_Technical_Report.pdf` | Architecture, algorithms, full evaluation tables, security, API |
| `5_Dashboard_Walkthrough.pdf` | Captioned screenshots: silent engine stall, detected, diagnosed, approved fix, verified recovery |

Rebuild with `bash tools/pdf/build.sh` (needs pandoc, a TeX Live with IEEEtran/TikZ/pgfplots, and Playwright).

## Documentation
- [Patent and publication scope](docs/PATENT_AND_PUBLICATION_SCOPE.md): **read this before making the repository public**
- [Architecture](docs/ARCHITECTURE.md) · [Algorithms](docs/ALGORITHMS.md) · [Evaluation](docs/EVALUATION.md) · [API](docs/API.md) · [Security and privacy](docs/SECURITY_AND_PRIVACY.md)
- [Paper draft (IEEEtran)](paper/main.tex)

## Status and caveats
Research prototype. The evaluation is simulation-only. The clinical use-case weights and
tolerances are author assumptions that clinicians have not yet validated. Do not use Sentinel as
a medical device or as the only safety monitor for clinical functions.
