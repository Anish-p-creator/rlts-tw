# Algorithms

Notation: one *tick* = one sample per signal (1 s by default). Component c, signal j, value x_t.
The defaults below are the frozen parameters used for the held-out evaluation.

## 1. Per-signal detection — LARD (lagged robust detector)
`backend/src/detect/detector.js`

- **Lagged robust baseline.** Median m and MAD over a window of W = 180 samples that ends
  L = 30 samples in the past, so a developing anomaly does not drag its own baseline.
  σ = max(1.4826·MAD, floor_abs, floor_rel·|m|). The floors are per signal
  (`signals.js`) and stop near-constant signals from producing huge z-scores.
- **Robust score.** z = (median₃(x) − m)/σ, taken in the signal's harmful direction
  (up / down / both). s_rob = clip((z − z_min)/(z_max − z_min)), with z_min = 4 and z_max = 10.
- **CUSUM for drifts** (Page 1954). S_t = min(3h, max(0, S_{t−1} + e_t − k)), with k = 1.5 and
  h = 20. s_cus = clip(S_t/h − 1).
- s = max(s_rob, s_cus).
- **Anomaly-aware freezing.** While s_rob ≥ 0.4, the baseline window takes m instead of x, so a
  long outage does not become the new normal (for at most 400 samples). Freezing reacts only to
  the robust score: a slow CUSUM drift must not lock the baseline.
- Specialised detectors: liveness (up = 0 → 1 at once), restart counters, canary loss.

## 2. Fusion, persistence and the clinical paging gate
`backend/src/detect/component.js`, `backend/src/engine.js`

- Component score: noisy-OR over the m = 2 strongest signals,
  a_c = 1 − Π_{j∈top-2}(1 − s_j).
- Alarm ON when a_c ≥ θ_on = 0.5 for k = 3 consecutive ticks **and** the clinical gate is open,
  or at once on hard evidence (liveness). Alarm OFF after 15 ticks below θ_off = 0.25.
- **Severity.** Every signal has an SLO-normalised severity sev_j(x) ∈ [0, 1]: absolute for
  latency (200 ms → 2 s) and resources (CPU 80 → 100 %, disk 90 → 98 %), and 1 − ratio for
  flow-conservation ratios. Functional impairment of a signal = s_j · sev_j.
- **Anticipation.** For memory and disk, a Holt linear-trend forecaster estimates the time to
  95 %. If it is less than A = 600 s, impairment ≥ 0.8·s·(1 − tts/A).
- **Gate.** EWMA (α = 0.25) of the component's maximum impairment ≥ 0.15, or log error
  evidence ≥ 0.6, or a restart. Anomalies that never open the gate are kept as non-paging
  **observations**. Detection stays statistical; paging becomes clinical.

## 3. Logs
`backend/src/logs/`

Lines are **redacted first** (PHI and secrets), then parsed into templates with Drain (depth 4,
similarity 0.5). Two scores per service: *novelty* (a new template, capped by its severity
level so a new INFO line cannot page), and *error-burst surprise*, the Poisson tail probability
of the error count in the last window given the baseline rate. Logs contribute to impairment
only through error evidence.

## 4. RTLS data-path integrity and the phantom-tag canary
`backend/src/rtls/integrity.js`, `backend/src/rtls/canary.js`

- **Flow conservation** over a 10 s window: accept_ratio = Σaccepted/Σpublished (broker),
  consume_ratio = Σconsumed/Σaccepted (engine), write_ratio = Σwritten/Σpositions (DB).
- **Sensing layer, per gateway:** message rate, reference-beacon sightings, reference-beacon
  position error (m), and p95 staleness of location fixes in the zone.
- **Canary:** every 5 s an HMAC-signed synthetic sighting enters at the ingress. Stages report
  when they observe it. Latency is attributed per stage. On a 12 s timeout, loss goes to the
  first stage that never saw it. Verified canaries are quarantined from clinical consumers.

## 5. Root-cause ranking — TA-PPR
`backend/src/rca/rank.js`

Personalised PageRank on the service topology (edge types: dataflow, call, host).

- Transition weight i → j: prior(type, direction) · (ε_c + |ρ(h_i, h_j)|) · (ε_a + â_j), where
  â_j is j's **local-evidence** score (signals that measure j itself: its liveness, its canary
  stage, its conservation ratio, its own latency/errors/resources) and ρ the correlation of the
  two components' recent score histories. Direction priors: call edges caller → callee 1.0 and
  back 0.3; host edges container → host 1.0 and back 0.5; dataflow 1.0 both ways.
- Self-loop λ·max(0, â_i − max_{j∈E(i)} â_j), with λ = 2. E(i) holds only the neighbours that
  could *explain* i: callees, its host, dataflow peers.
- Restart vector ∝ â² + κ·a², with κ = 0.1. Damping α = 0.15, 60 iterations.
- **Temporal precedence:** r_i = π_i · (1 + β·exp(−(t_i − t_min)/τ)), with β = 0.6 and
  τ = 15 s. t_i is the onset of the member's **own local evidence** (or its alarm onset if it
  has none). This stops back-pressure that later shows up as local symptoms upstream, such as a
  broker queue filling behind a stalled consumer, from taking over the ranking.

## 6. Clinical Impact Score (CIS)
`backend/src/clinical/impact.js`, `backend/config/clinical-usecases.json`

For each clinical use case u (criticality κ_u ∈ 1..5, tolerance T_u, zones Z_u, and
dependencies (c, w, capability)):

- impairment p_u = 1 − Π_deps(1 − w·a_{c,cap}), where a_{c,cap} is the component's anomaly
  restricted to the signals of that capability (realtime, accuracy, history, app, storage)
- urgency f_u = 1 − exp(−D/T_u), D = time since incident onset
- exposure e_u = clip(occupancy(Z_u)/baseline(Z_u), 0.2, 1.5) × night factor
- r_u = (κ_u/5)·p_u·f_u·e_u,  CIS = 100·(1 − Π_u(1 − r_u))
- Priority: P1 ≥ 60, P2 ≥ 30, P3 ≥ 10, else P4.

The use cases, weights and tolerances are **author-set assumptions** to be validated with
clinicians (see `docs/EVALUATION.md`).

## 7. Guarded, decision-theoretic self-healing
`backend/src/remediation/engine.js`, `backend/config/playbooks.json`

For the incident's top-ranked root cause:
1. The target must be an anomalous member of the incident.
2. Choose the first playbook that applies to the component type with the required evidence
   (signals and/or log keywords) and **no contra-evidence** (e.g. no gateway reboot while the
   reference-beacon error is high, since that points to RF interference).
3. Generic actions (restart) wait until the incident is ≥ 30 s old (watchful waiting).
4. Expected harms: H_wait = CIS_now · MTTR_human, and
   H_act = CIS_blast · downtime + (1 − p̂)·H_wait, where p̂ = a/(a + b) is the Beta posterior of
   the playbook's success and CIS_blast is the CIS of taking the target fully offline for the
   action's downtime.
5. Block (escalate to a human) if H_act ≥ H_wait; if the blast radius alone would cause P1 while
   the incident is not P1; if the root cause is ambiguous (confidence margin < 0.15); if rate
   limits or cooldowns apply; or if the playbook requires approval.
6. After execution, wait for the action's downtime plus 45 s, check that the target is healthy again, and update the posterior
   (a += 1 on success, b += 1 on failure). Every step is audited.
