# Patent and publication scope

This document lists the parts of TrackerWave Sentinel v4 that could be patented or published,
the prior art you need to check for each, suitable venues, and the legal and ethical points to
settle **before** anything is filed, submitted or made public.

> **This is not legal advice.** It is an engineering assessment meant to help you and your
> professor brief a patent attorney or your university's IPR / technology-transfer cell. Every
> novelty statement below is a *hypothesis*. A professional prior-art search has to confirm it.

---

## 0. Settle these first (they decide whether you can patent at all)

### 0.1 Public disclosure destroys novelty
India (Patents Act 1970, s. 2(1)(j), s. 29–31) and the European Patent Office apply
**absolute novelty**: anything made public before the filing date, anywhere and in any form,
counts as prior art against you. That includes a public GitHub repository, a preprint, a
conference talk, a poster, a thesis in a library, or a demo video. India's grace provisions
(s. 31) are narrow and do not cover an ordinary public repository. The US has a one-year grace
period for the inventor's own disclosure (35 U.S.C. §102(b)(1)), but relying on it costs you
Europe and, in practice, India.

**Consequence:** if you might file, keep the repository **private** until at least a
*provisional* application is on file. A provisional specification in India (Form 1 + Form 2)
fixes the priority date. You then have 12 months to file the complete specification, which also
starts the PCT clock if you want protection abroad. After filing, publishing the paper and
opening the repository are safe.

### 0.2 Who owns the internship work
Most internship agreements and NDAs give the company the IP created during the internship, and
sometimes improvements built on it later. Version 3 (in `legacy/v3/`) was written at the
company, uses its product name, and describes its deployment. Before you file or publish:

1. Read your internship agreement or offer letter and look for "intellectual property",
   "assignment", "confidential information" and "work product".
2. Get **written** permission from the company to publish and/or file. Typical arrangements:
   the company is co-applicant, you get a licence to publish, or the company waives its rights
   in the v4 research.
3. Check your university's IPR policy. Work done with university resources or under a faculty
   supervisor is often co-owned by the institute.
4. "TrackerWave" is the company's name and brand. Unless the company agrees, publish the
   research under a neutral name (for example "Sentinel: clinically-aware monitoring for
   hospital RTLS") and describe the deployment generically.

### 0.3 Inventorship and AI assistance
Only natural persons can be inventors (UK Supreme Court, *Thaler v Comptroller-General*, 2023;
US Federal Circuit, *Thaler v. Vidal*, 2022; USPTO inventorship guidance for AI-assisted
inventions, February 2024). Much of the v4 code and text was produced with an AI coding
assistant. Inventorship has to rest on a **significant contribution to the conception of each
claim by a human**: you, your professor, and possibly company engineers. Go through every
claim with your attorney and record who conceived what. If you cannot honestly say a human
conceived a claimed feature, drop it or rework it until one has.

Most publishers (IEEE, ACM, Elsevier, Springer) also require you to **disclose AI-tool use**
in the manuscript and do not allow an AI as an author. Rewrite the paper draft in `paper/` in
your own words and state how AI tools were used.

### 0.4 Patentability of software in India
Section 3(k) excludes "a mathematical or business method or a computer programme per se or
algorithms". Under the Indian Patent Office's guidelines for Computer Related Inventions (CRI),
claims are allowable only when they show a **technical effect or technical contribution**.
Write the claims around the hospital RTLS system (gateways, broker, positioning engine,
reference beacons, injected signed packets, quarantine of synthetic data, control of
remediation actions on infrastructure) and its measurable technical effects (faults found that
were invisible before, fewer false pages, no clinical outage caused by remediation). Do not
claim "a method of computing a score". EPO practice ("further technical effect") and US
*Alice* step two lead to the same advice.

---

## 1. Candidate inventions (patent scope)

Each candidate lists the core idea, a draft independent claim (attorney to rewrite), why it may
be new, the closest known prior art to check, and an honest rating.

### P1. Clinical-impact-gated incident prioritisation for RTLS infrastructure ★★★ (strongest)

**Idea.** Anomalies in IT components (gateways, broker, positioning engine, databases, web tier)
are mapped to **clinical functions** through a dependency model scoped by *capability*
(real-time location, positional accuracy, history, application, storage). Each function has a
criticality, a **clinical tolerance time** and the zones it serves. A Clinical Impact Score
combines:

- impairment p_u = 1 − Π(1 − w·a_c,cap), restricted to the signals that matter for the capability
- urgency f_u = 1 − exp(−D / T_u), where D is the outage duration so far and T_u the function's tolerance
- exposure e_u = current occupancy of the served zones relative to baseline (plus a night-time factor)
- CIS = 100·(1 − Π_u (1 − (crit_u/5)·p_u·f_u·e_u)) → priority P1–P4

**Paging gate.** A component pages only when its *severity-weighted functional impairment*
(the EWMA of anomaly × SLO-normalised severity) passes a threshold, or on hard evidence (dead
process, restart, burst of log errors). Statistical anomalies that never pass the gate are kept
as non-paging "observations". **Anticipatory severity** adds Holt time-to-exhaustion forecasts,
so a resource that will run out inside the anticipation window counts as impaired now.

**Draft claim.** A system for monitoring a hospital real-time location system comprising
zone gateways, a message broker, a positioning engine and data stores, the system configured to
(a) compute per-signal anomaly scores for each component; (b) map each anomaly through a
capability-scoped dependency model to a set of clinical location-dependent functions, each
having a criticality, a tolerance time and served zones; (c) compute for each function an
impairment, a time-dependent urgency 1 − exp(−D/T) and an occupancy-based exposure; (d) combine
them into a clinical impact score and priority; and (e) suppress paging notifications for
anomalies whose severity-weighted functional impairment stays below a threshold, while still
recording them.

**Why it may be new.** Business-impact and service-level prioritisation exists in IT service
management, and clinical alarm-fatigue work exists for bedside medical devices. Joining the two,
by scoring *infrastructure* faults by their effect on *location-dependent clinical workflows*
with tolerance-time urgency and live zone occupancy, appears to be unexplored in the RTLS
setting.

**Prior art to check.** Patents on "business impact" / "service impact" scoring in IT
operations (search: *service impact score topology alert prioritisation*); alarm-management
patents for medical devices and nurse-call systems; RTLS vendor patents on "system health"
dashboards. Literature: The Joint Commission, Sentinel Event Alert #50 on medical-device alarm
safety (2013), for the alarm-fatigue motivation.

**Evidence (simulation, held-out split).** P1 recall 100%, Spearman ρ = 0.93 between computed
and ground-truth priority, 0 over-triage (GT P3 → P1). Removing the gate gives ≈24 false pages
per hour against 0.4 with it.

### P2. Signed phantom-tag canary with per-stage loss and latency attribution and clinical quarantine ★★☆

**Idea.** Every few seconds an **HMAC-signed synthetic tag sighting** is injected at the BLE
ingress (as if a real gateway had seen it). Each pipeline stage (broker → positioning engine →
time-series DB) reports when the canary passed. The monitor attributes per-stage latency, and
**on loss, the first stage the canary never reached**, to that stage's component. The signature
lets every consumer recognise canaries and **quarantine** them, so they never appear in clinical
views, never trigger clinical alarms, and are never stored as patient or asset history.

**Draft claim.** A method of verifying end-to-end operation of a location-tracking data path
comprising: generating a synthetic location sighting carrying a keyed message authentication
code; injecting it at the ingress of the data path; recording the time at which each of a
plurality of processing stages observes it; attributing latency and, on time-out, loss to the
first stage at which the sighting was not observed; and, at every consumer, verifying the
authentication code and excluding verified synthetic sightings from clinical displays, alarms
and storage.

**Why it may be new.** Synthetic transactions and canary requests are standard in web
monitoring, so the general idea is known. Possible novelty lies in the **RTLS-specific
combination**: injection at the sensor ingress, per-stage attribution across broker, engine and
database, cryptographic quarantine from clinical consumers, and use as an input to root-cause
ranking. Expect examiners to raise obviousness; dependent claims (quarantine, stage attribution
feeding RCA) carry the weight.

**Prior art to check.** Synthetic monitoring and "heartbeat message" patents for message queues
and IoT pipelines; "test tag" or "dummy tag" patents from RTLS vendors.

### P3. Data-path integrity monitoring by flow conservation and reference beacons ("silent-failure" detection) ★★☆

**Idea.** Hospital RTLS faults are often *silent*: every process is up and every dashboard is
green, but locations are stale, missing or wrong. The detector tracks
**flow-conservation ratios** over a sliding window (broker accepted / gateways published;
engine consumed / broker accepted; DB written / engine produced) and **fixed reference
beacons** at known positions in every zone (sightings per beacon and positioning error in
metres), plus per-zone location staleness.

**Why it may be new.** Reference tags are long established for RTLS *calibration and
positioning* (LANDMARC, Ni et al., IEEE PerCom 2003). Using them continuously as
**health-monitoring signals**, together with Kirchhoff-style conservation across the message
pipeline, may be new as a *monitoring* invention.

**Evidence.** Without the integrity and canary signals, recall on silent faults falls from 100%
to 50% and P1 recall from 100% to 75% (held-out simulation).

**Prior art to check.** LANDMARC and later reference-tag systems; "data completeness" or
"record count reconciliation" monitoring in ETL pipelines; message-queue lag monitoring.

### P4. Clinical-harm-aware guarded self-healing ★★☆

**Idea.** An automatic remediation (reload ACL, reboot gateway, kill blocking transaction, clean
disk, roll back config, restart container) runs **only if**:

1. the expected clinical harm of acting, H_act = CIS_blast · downtime + (1 − p̂)·H_wait,
   is lower than the harm of waiting for a human, H_wait = CIS_now · MTTR_human, where p̂ is a
   Beta posterior updated from *verified* outcomes;
2. the action's blast radius (the CIS of taking that component fully down for its downtime)
   would not by itself cause a P1 outage that is not already happening;
3. **contra-evidence** is absent (for example, a gateway reboot is withheld when the gateway's
   reference-beacon position error is anomalous, because that points to RF interference that a
   reboot cannot fix);
4. the target is itself anomalous in the incident and the root cause is **unambiguous**
   (confidence margin over the runner-up ≥ 0.15);
5. generic, evidence-free actions (restart) wait until the incident has **persisted** (≥ 30 s),
   so transient events are not "healed";
6. rate limits, cooldowns and human-approval playbooks are respected, and every action is
   verified afterwards and recorded in a hash-chained audit log.

**Evidence.** Closed-loop simulation on the held-out seeds (`experiments/results/summary-test.md`):
57 of 110 faults mitigated without a human. 2 of 59 executed actions hit a non-root component,
against 11 of 56 before guards 3–5 were added. Data-changing actions were always escalated. A
live dashboard demonstration (`pdf/5_Dashboard_Walkthrough.pdf`) shows an approved restart being
verified by functional health and the incident resolving.

**Prior art to check.** Auto-remediation and runbook automation patents (search:
*automated remediation confidence threshold blast radius*); safe-RL and "change risk" scoring.
The decision-theoretic framing is textbook; the claimable part is the **clinical blast-radius
gate plus contra-evidence**, applied to hospital infrastructure.

### P5. Topology-aware root-cause ranking with local evidence and local-onset precedence ☆ (publish, don't patent)

A personalised-PageRank walk over the service topology, with direction priors per edge type,
transition weights from *local-evidence* scores (signals that measure the component itself, not
back-pressure symptoms), a self-loop that only competes with neighbours that could *explain*
the anomaly, and a temporal-precedence term based on the onset of each component's **own**
evidence. Random-walk RCA is crowded prior art (MonitorRank, SIGMETRICS 2013; CloudRanger,
CCGrid 2018; MicroRCA, NOMS 2020). This is a solid **paper contribution** (ablations show
+30 points top-1 over score-only ranking and +10 over plain PPR) but a weak patent.

### Not patentable as such
Robust median/MAD + CUSUM detection, Drain log mining, PHI redaction, RBAC, hash-chained audit
logs and Holt forecasting are all well known. They are good engineering and belong in the paper
as system components, not in claims.

### Suggested filing strategy
One provisional application covering **P1 (independent)** with P2, P3 and P4 as dependent
claims or as further independent system claims. That costs much less than four filings and
keeps the priority date. Decide on the complete specification and PCT within 12 months, once
the paper's reviews and the real-hospital evaluation are in.

---

## 2. Publication scope

### 2.1 Contributions a paper can claim
1. **Problem framing:** hospital RTLS outages are clinical-safety events, many are *silent*, and
   classic monitoring both misses them and floods on-call staff.
2. **Silent-failure detection** by data-path integrity (flow conservation, reference beacons,
   staleness) and a signed phantom-tag canary.
3. **Clinical Impact Score and paging gate:** ranking incidents by effect on clinical functions;
   anomaly detection kept statistical, paging made clinical.
4. **TA-PPR root-cause ranking** for mixed data-flow and call topologies.
5. **Clinical-harm-aware self-healing** with blast-radius and contra-evidence guards.
6. **Open digital twin and benchmark:** 11 ground-truth fault types, nuisance events, seeded
   reproducible runs, tune/test split, baselines and ablations. This alone is publishable as a
   dataset/benchmark paper.

### 2.2 Venues (pick by which contribution leads)
| Lead contribution | Venue type | Examples |
|---|---|---|
| Clinical framing, CIS, alarm fatigue | Health-informatics conferences/journals | IEEE ICHI; IEEE Journal of Biomedical and Health Informatics; JAMIA / Applied Clinical Informatics (needs clinician validation); MEDINFO |
| RTLS, reference beacons, canary | Indoor-positioning / IoT | IPIN conference; IEEE Internet of Things Journal; IEEE Sensors Journal; MDPI *Sensors* |
| Detection + RCA + self-healing | Network/service management, dependability | IEEE/IFIP NOMS, CNSM, IM; IEEE/IFIP DSN (industry track); IEEE ISSRE (industry track); Journal of Network and Systems Management |
| Fast first publication | Broad journals | IEEE Access; Elsevier *Future Generation Computer Systems*; Springer *SN Computer Science* |
| Benchmark | Dataset tracks / workshops | AIOps workshops co-located with ICSE/ASE/ICSOC; data-paper journals (e.g. *Data in Brief* for a released trace set) |

Check every venue's current call for papers, deadlines and AI-use policy yourself. Venues and
policies change, and this list only reflects the general landscape.

A realistic plan: **(1)** an IEEE ICHI or IEEE Access paper on the system plus simulation
results now; **(2)** a journal paper (JBHI or IoT Journal) once you have **real-hospital data**
and a **clinician validation** of the use-case weights.

### 2.3 What reviewers will ask for (and what is still missing)
| Gap | Why it matters | How to close it |
|---|---|---|
| Evaluation is simulated only | The biggest threat to validity | Shadow-mode deployment (live mode, remediation `dryrun`) at the internship site or a partner hospital for 4–8 weeks; label incidents with the ops team; report detection, false pages and RCA on real incidents |
| Clinical weights, tolerances and GT priorities were set by the authors | Circular if not validated | Modified-Delphi study with 5–10 clinicians/nurse managers to set criticality and tolerance per use case; report inter-rater agreement (Kendall's W) |
| Baselines | Reviewers expect stronger ones | Already: v3 rules, SLO rules, 3σ, liveness. Add an isolation-forest or LSTM-autoencoder detector and a MicroRCA-style RCA baseline |
| Scale | Six zones is small | Simulator parameters for 50–200 gateways; report latency of one engine tick (exported as `tw_tick_duration_milliseconds`) |
| Ethics | Hospital data | Institutional ethics approval for the shadow deployment even though only infrastructure telemetry is used; the PHI redaction layer helps make this case |

### 2.4 Prior art to cite (verify each reference before citing)
- P. He, J. Zhu, Z. Zheng, M. R. Lyu, "Drain: An online log parsing approach with fixed depth tree", IEEE ICWS 2017.
- M. Du, F. Li, G. Zheng, V. Srikumar, "DeepLog: Anomaly detection and diagnosis from system logs through deep learning", ACM CCS 2017.
- M. Kim, R. Sumbaly, S. Shah, "Root cause detection in a service-oriented architecture", ACM SIGMETRICS 2013 (MonitorRank).
- P. Wang et al., "CloudRanger: Root cause identification for cloud native systems", IEEE/ACM CCGrid 2018.
- L. Wu, J. Tordsson, E. Elmroth, O. Kao, "MicroRCA: Root cause localization of performance issues in microservices", IEEE/IFIP NOMS 2020.
- E. S. Page, "Continuous inspection schemes", Biometrika, 1954 (CUSUM).
- C. C. Holt, "Forecasting seasonals and trends by exponentially weighted moving averages", 1957 (reprinted Int. J. Forecasting 2004).
- L. M. Ni, Y. Liu, Y. C. Lau, A. P. Patil, "LANDMARC: Indoor location sensing using active RFID", IEEE PerCom 2003.
- The Joint Commission, "Medical device alarm safety in hospitals", Sentinel Event Alert #50, 2013.
- Surveys of RTLS in healthcare (search: *real-time location systems hospitals systematic review*) — pick a recent one and read it.

### 2.5 Searches to run before filing or submitting
Google Patents, Espacenet and the Indian Patent Office search (InPASS), with combinations of:
`real-time location system` / `RTLS` / `BLE tag` × `monitoring` / `health` / `fault` ×
`clinical impact` / `patient safety` / `priority`; `synthetic tag` / `test tag` / `canary` ×
`location`; `reference tag` × `fault detection`; `automated remediation` × `blast radius` /
`impact`. Record every hit's number and why it differs. Your attorney will need that list.

---

## 3. Practical next steps (in order)
1. Keep the GitHub repository **private** (Settings → General → Danger zone → Change visibility)
   until step 4 is done.
2. Read the internship agreement; get written permission from the company. Agree on a project
   name for publication.
3. Meet the university IPR cell with this document. Agree on inventors and applicants.
4. File an Indian **provisional** application (or a US provisional if you will file there),
   with P1 as the core and P2–P4 as embodiments.
5. Run the Delphi study and the shadow-mode deployment (see §2.3).
6. Rewrite `paper/main.tex` in your own words, add the real-data results, disclose AI-tool use,
   and submit. Make the repository public at submission time so reviewers can reproduce the
   results (`npm run eval`).
