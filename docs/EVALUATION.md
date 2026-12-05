# Evaluation

```bash
cd backend
npm run eval:tune     # seeds 1–10   (used while tuning; ~1.5 min)
npm run eval          # seeds 101–130 held out + closed-loop self-healing (~4 min)
npm run eval:quick    # 3 seeds, CI smoke test
```
Outputs: `experiments/results/summary-<split>.md|json` and `paper/results_table.tex`. Runs are
fully deterministic given the seed (mulberry32 PRNG). Worker threads parallelise over runs.

## Protocol
- **Digital twin** (`backend/src/sim/`): six zone gateways with reference beacons, Mosquitto,
  the positioning engine, ClickHouse, MySQL, Tomcat, nginx and the host. It produces realistic
  diurnal load, tag traffic, flow counts, logs (including PHI-like strings so that redaction is
  exercised) and canary stage observations.
- **Faults:** 11 types with a ground-truth root component and a ground-truth clinical priority.
  Four are *silent* (every process up, data missing or wrong): broker ACL denial, engine stall
  (stuck partition), silent NICU gateway, ED RF interference.
  Each run injects one fault at t ∈ [300, 360] s with random intensity ∈ [0.3, 1].
- **Nuisance events** (never ground truth): backups, deploys, Wi-Fi blips, GC pauses, traffic
  spikes. Half of the fault-free runs also include a benign shift-change surge.
- **Split:** parameters were tuned on seeds 1–10 and then frozen. Seeds 101–130 are reported
  (330 faulty and 60 fault-free runs of 11 minutes each).
- **Metrics:** recall; detection delay (first paging alarm on any component at or after fault
  start), with bootstrap 95 % CI; false pages per hour on fault-free runs; RCA top-1/top-3
  10 s after detection; priority 60 s after detection compared with ground truth (exact match,
  P1 recall, over-triage, Spearman ρ); closed-loop mitigation.
- **Baselines:** B1 = v3 backend (container liveness only); B2 = v3 dashboard static thresholds;
  B2+ = B2 plus SLO rules (latency, error rate, staleness); B3 = Gaussian 3σ per signal with
  3-sample persistence (a typical "statistical" monitor).

## Results — held-out split (seeds 101–130)

| Method | Recall | Silent-fault recall | Mean delay (s) | False pages/h | RCA top-1 | P1 recall | ρ |
|---|---|---|---|---|---|---|---|
| **Sentinel v4 (full)** | **96.4 %** | **100 %** | 20.7 [17.5, 24.0] | **0.42** | **94.7 %** | **100 %** | **0.93** |
| − integrity & canary | 78.2 % | 50 % | 20.4 | 0.42 | 92.6 % | 75 % | 0.53 |
| − clinical gate | 100 % | 100 % | 15.7 | 24.3 | 87.0 % | 100 % | 0.91 |
| − anticipation | 87.3 % | 100 % | 22.4 | 0.42 | 95.1 % | 100 % | 0.87 |
| RCA score-only | – | – | – | – | 65.4 % | – | – |
| RCA plain PPR | – | – | – | – | 84.3 % | – | – |
| B1 v3 liveness | 9.1 % | 0 % | 0.0 | 0 | – | 25 % | 0.38 |
| B2 v3 static rules | 22.7 % | 0 % | 160.0 | 0 | – | 25 % | −0.12 |
| B2+ rules + SLO | 57.6 % | 25 % | 97.9 | 0 | 84.2 % | 50 % | −0.07 |
| B3 Gaussian 3σ | 100 % | 100 % | 17.3 | 61.1 | 52.4 % | 3.3 % | −0.04 |

Full tables, including per-fault results, are in `experiments/results/summary-test.md`.

**Closed loop (auto mode, 10 seeds × 11 faults):** 57 of 110 faults mitigated automatically.
2 of 59 executed actions hit a non-root component, against 11 of 56 before the contra-evidence,
membership, ambiguity-margin and watchful-waiting guards were added. Data-changing playbooks
(killing a MySQL transaction) were always left for human approval.

### What the numbers say
1. The v3 system would have missed **every silent fault**, and those include three of the four
   P1 faults.
2. Pure statistics (B3) finds everything but pages about 61 times an hour: it would be switched
   off within a day. Sentinel's clinical gate reduces false pages from about 24/h to about
   0.4/h, at a cost of about 5 s in mean delay and of not paging for clinically minor CPU
   saturation (P3/P4).
3. The integrity signals and the canary are what make silent faults visible (recall on silent
   faults 50 % → 100 %, P1 recall 75 % → 100 %).
4. Local evidence and direction priors give TA-PPR +29 points top-1 over score-only ranking and
   +10 over plain PPR.

## Threats to validity (put these in the paper)
- **Simulated data.** Fault signatures, noise and nuisance events come from the authors'
  digital twin. Real hospitals will have failure modes and noise the twin lacks. Results show
  the method works *under the modelled assumptions*; they do not show field performance. A
  shadow-mode deployment is the essential next step.
- **Author-set clinical model.** Use-case criticality, tolerance times, dependency weights and
  the ground-truth priorities were set by the authors, which risks circularity with the CIS
  definition. Validate them through a modified-Delphi study with clinicians before making
  clinical claims.
- **Tuning.** Parameters were tuned on seeds 1–10 of the *same* simulator. The held-out seeds
  guard against overfitting to particular random draws, not to the simulator's structure.
- **Scale.** Six zones and 13 components. Larger topologies may change RCA accuracy.
- **Single-fault runs.** Concurrent independent faults are not evaluated. Incident grouping by
  join window can merge an unrelated transient anomaly into an incident; the remediation
  ambiguity guard then escalates to a human, as seen for `gateway-silent`.
- **Ground-truth detection** credits the first paging alarm on *any* component after fault
  start. Localisation is measured separately.
