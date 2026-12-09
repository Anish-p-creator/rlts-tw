::: {custom-style="Title"}
Sentinel: Silent-Failure Detection, Topology-Aware Root-Cause Ranking and Clinical-Impact Triage for Hospital Real-Time Location Systems
:::

::: {custom-style="Author"}
Anish P^1^, Syamasudha Veeragandham^2^
:::

::: {custom-style="Affiliation"}
^1,2^School of Computer Science and Engineering, Vellore Institute of Technology, Vellore, Tamil Nadu, India – 632014
:::

::: {custom-style="Affiliation"}
Email: ^1^<anish.p2024@vitstudent.ac.in>, ^2^<syamasudha.v@vit.ac.in>
:::

::: {custom-style="Affiliation"}
^2^ Corresponding author
:::

# Abstract

::: {custom-style="Abstract Text"}
Hospital real-time location systems (RTLS) support life-safety functions such as infant-abduction protection, code-blue responder location and wander prevention for at-risk patients. Their failures are often silent: every process is running and every infrastructure dashboard is green, while location data are stale, missing or wrong. Conventional liveness checks and static thresholds miss such faults, and purely statistical anomaly detection pages on-call staff so often that alarms stop being acted upon. The present work develops Sentinel, a monitoring and guarded self-healing framework for Bluetooth Low Energy (BLE) based hospital RTLS that is comprised of four coupled stages. The first stage detects silent failures through data-path integrity signals (flow conservation across pipeline stages, fixed reference beacons and zone-level staleness) and an HMAC-signed phantom-tag canary with per-stage loss attribution. The second stage ranks root causes with a topology-aware personalised PageRank (TA-PPR) that uses local evidence, edge-direction priors and local-onset temporal precedence. The third stage prioritises incidents with a Clinical Impact Score (CIS) that maps infrastructure anomalies to location-dependent clinical functions, weighted by tolerance time and live zone occupancy, and gates paging on sustained functional impairment. The fourth stage executes remediation only when its expected clinical harm is lower than that of waiting for a human, and verifies the outcome by functional health. On a held-out benchmark of 330 faulty and 60 fault-free runs from a digital twin of a production RTLS stack, Sentinel detected 96.4% of faults, including 100% of silent faults, with 0.42 false pages per hour; it ranked the true root cause first in 94.7% of detected incidents and recovered all ground-truth P1 incidents (Spearman ρ = 0.93 between predicted and ground-truth priority). The rule-based monitoring it replaces detected 22.7% of faults and none of the silent ones, while a per-signal Gaussian 3σ detector reached full recall at 61.1 false pages per hour, showing that the proposed integrity-plus-clinical-gating approach can improve RTLS fault management under the evaluated conditions.
:::

**Keywords:** Real-time location systems; healthcare Internet of Things; AIOps; silent failure; anomaly detection; root-cause analysis; personalised PageRank; alarm fatigue; clinical impact; self-healing systems

# 1. Introduction

Hospitals increasingly depend on real-time location systems to locate staff, patients and equipment. In a typical BLE deployment, battery-powered tags broadcast advertisements that zone gateways receive and publish to a message broker; a positioning engine converts these sightings into locations, which are stored in time-series and relational databases and served to clinical applications through a web tier (Kamel Boulos & Berry, 2012; Zafari et al., 2019). Several of these applications are safety-critical. An infant-protection zone that stops reporting, a code-blue workflow that cannot locate the nearest responder, or a wander-prevention zone that no longer sees a patient's tag is a patient-safety event, not merely an information-technology ticket.

Operating teams usually monitor such stacks with container liveness checks and static thresholds on host metrics. Two problems follow. First, many RTLS faults are silent, a category closely related to the gray failures described for cloud systems (Huang et al., 2017). A broker access-control change that rejects gateway publishes, a stalled consumer thread in the positioning engine, a gateway that keeps its process alive but stops scanning, or a new radio-frequency (RF) source that shifts positions by metres does not trip a liveness or CPU alarm. The system appears healthy while the clinical function it supports has stopped. Second, adding statistical anomaly detection to every metric floods on-call staff with pages. Alarm fatigue is well documented for clinical alarms and has been linked to missed critical events (The Joint Commission, 2013; Cvach, 2012); the same mechanism applies to the engineers who keep clinical systems running.

To resolve these issues, this study introduces Sentinel, a monitoring framework that separates two decisions which conventional tools merge. Detection remains statistical and sensitive: every (component, signal) pair has its own robust detector. Paging, however, is decided clinically: an anomaly becomes a page only when it causes sustained functional impairment or when there is hard evidence of failure, and the priority of the resulting incident is derived from the clinical functions that are actually at risk in the affected zones at that time. The same clinical quantity governs automated remediation, which is executed only when its expected harm is lower than waiting for an operator.

These considerations motivate a design in which silent-failure evidence, root-cause localisation and clinical triage are treated as distinct quantities rather than one anomaly score. The study therefore reports detection, localisation, triage and closed-loop remediation results separately, on a held-out split of a digital twin whose parameters were frozen before evaluation, and compares them with the rule-based monitoring that was deployed in the original system and with a statistical baseline.

The system contribution of Sentinel lies not in a new anomaly detector or a new random-walk ranking individually, but in integrating RTLS-specific data-path integrity signals and a signed canary with topology-aware root-cause ranking, a clinical impact model and a guarded remediation engine within a single, reproducible evaluation framework. The held-out comparison shows that removing the integrity and canary signals reduces silent-fault recall from 100% to 50% and P1 recall from 100% to 75%, while removing the clinical gate raises the false-page rate from 0.42 to 24.26 per hour. These differences are limited to the modelled conditions and are not interpreted as evidence of field performance.

The present study should therefore be interpreted as a fixed-protocol assessment of a research prototype rather than validation of a clinical product. The simulator, the clinical parameters and the ground-truth priorities were set by the authors; a shadow deployment in a hospital and a clinician-led calibration of the clinical model are required before any operational claim, and are described as future work.

The research objectives of Sentinel are to:

1. Detect silent RTLS failures, in which all processes remain alive, through data-path integrity signals and an authenticated synthetic canary.
2. Localise the root cause of an incident on a mixed topology of data-flow, call and shared-host dependencies.
3. Prioritise incidents by their clinical impact rather than by infrastructure severity, and page on-call staff only on sustained functional impairment.
4. Execute remediation only when it lowers the expected clinical harm, under explicit safety guards, verification and an auditable record.
5. Provide an open, reproducible benchmark with ground-truth faults, nuisance events, baselines and ablations.

# 2. Related Work

Automated fault management for distributed systems, often grouped under the term AIOps, combines anomaly detection, log analytics, root-cause analysis and automated remediation (Dang et al., 2019; Soldani & Brogi, 2022). Early work relied on hand-written rules and static thresholds, which are transparent but brittle under changing load. Statistical and learning-based detectors adapt to load but raise the number of alerts, which shifts the bottleneck from detection to human attention (Chandola et al., 2009). The literature relevant to Sentinel falls into four groups: log and metric anomaly detection, root-cause analysis on dependency graphs, RTLS engineering and clinical alarm safety, and self-healing systems.

## 2.1. Log and Metric Anomaly Detection

Drain parses streaming logs online with a fixed-depth parse tree and is widely used to turn raw log lines into templates (He et al., 2017). DeepLog models sequences of log templates with long short-term memory networks and flags deviations from learned execution paths (Du et al., 2017). For metrics, robust statistics such as the median absolute deviation (MAD) provide outlier scores that are insensitive to the outliers themselves (Rousseeuw & Croux, 1993), and the cumulative-sum (CUSUM) procedure detects small persistent shifts (Page, 1954). Holt's linear-trend exponential smoothing remains a practical method for short-horizon forecasting of resource exhaustion (Holt, 2004). Sentinel uses Drain for template novelty, MAD with CUSUM for metrics and Holt forecasting for memory and disk, but it lets logs contribute to paging only through error evidence, because template novelty alone is common after benign deployments.

## 2.2. Root-Cause Analysis on Dependency Graphs

Random-walk ranking over service dependency graphs was introduced for service-oriented architectures by MonitorRank (Kim et al., 2013) and developed further for cloud-native and microservice systems by CloudRanger (Wang et al., 2018), AutoMAP (Ma et al., 2020) and MicroRCA (Wu et al., 2020). These methods build on PageRank and its personalised variants (Page et al., 1999; Haveliwala, 2002), weighting transitions by metric correlation and node anomaly. They target request/response call graphs. An RTLS adds data-flow edges along which faults propagate in both directions: a stalled consumer causes back-pressure upstream (the broker queue grows) and starvation downstream (the database receives no writes). Without explicit handling, upstream symptoms attract the random walker and the blame moves away from the true root.

## 2.3. RTLS Engineering and Clinical Alarm Safety

Indoor positioning technologies and their accuracy limits have been surveyed extensively (Zafari et al., 2019), and the clinical uses of RTLS, including asset tracking, patient flow and infant protection, are summarised by Kamel Boulos and Berry (2012). Reference tags placed at known positions were introduced by LANDMARC to improve positioning accuracy (Ni et al., 2003). On the clinical side, The Joint Commission (2013) identified alarm fatigue as a national patient-safety concern, and integrative reviews describe how excessive non-actionable alarms reduce response to critical ones (Cvach, 2012). These works motivate measuring the health of the location pipeline itself and limiting pages to actionable events, but they do not provide a monitoring method for the RTLS infrastructure.

## 2.4. Positioning of Sentinel Relative to Prior Work

Relative to the cited systems, Sentinel is evaluated as an integrated pipeline: integrity signals and the canary supply silent-failure evidence, TA-PPR supplies root-cause rankings, the Clinical Impact Score supplies priorities, and the remediation engine supplies guarded actions. Reference beacons, which LANDMARC used to improve positioning, are used here continuously as health signals. Detection, localisation, triage and remediation metrics are reported separately, so they are interpreted as complementary rather than interchangeable with results reported on microservice benchmarks (Kim et al., 2013; Wang et al., 2018; Wu et al., 2020). The key methodological differences are summarised in Table 1.

Accordingly, Sentinel is presented as a system-integration and evaluation contribution for a safety-relevant domain rather than as a new general-purpose detector or ranking algorithm. Its clinical model is deliberately simple and interpretable so that clinicians can review and calibrate it.

Table: Table 1: Representative prior works and their relationship to Sentinel.

| Study | Domain / scale | Method | Reported focus and relevance to Sentinel |
|:-------------|:----------------|:--------------------|:--------------------------|
| He et al. (2017) | Production system logs | Drain: online fixed-depth tree log parsing | Template extraction; used in Sentinel for log novelty and error-burst evidence. |
| Du et al. (2017) | System logs (HDFS, OpenStack) | DeepLog: LSTM model of log-key sequences | Log anomaly detection; does not address silent data-path loss or clinical priority. |
| Kim et al. (2013) | Service-oriented architecture | MonitorRank: random walk on call graph | Root-cause ranking on call edges; no data-flow edges or local-evidence weighting. |
| Wang et al. (2018) | Cloud-native systems | CloudRanger: dynamic causal graph + random walk | Root-cause identification; relies on call-graph correlation. |
| Wu et al. (2020) | Microservices (Kubernetes) | MicroRCA: attributed graph + personalised PageRank | Closest ranking method; Sentinel adds direction priors, local evidence and local-onset precedence. |
| Ni et al. (2003) | Indoor RFID positioning | LANDMARC: reference tags for location estimation | Reference tags for accuracy; Sentinel uses reference beacons as continuous health signals. |
| The Joint Commission (2013) | US hospitals | Sentinel Event Alert 50 on alarm safety | Motivates paging only on actionable, clinically relevant events. |

# 3. Materials and Methods

This section presents the complete Sentinel methodology, beginning with the target RTLS stack and its digital twin, followed by per-signal detection, clinical gating, data-path integrity and canary signals, root-cause ranking, clinical impact scoring, guarded remediation, security controls and the evaluation protocol.

![Fig. 1. Sentinel workflow from RTLS telemetry to clinically gated paging and guarded self-healing.](figs/workflow.png){width=6.5in}

Figure 1 presents the overall Sentinel workflow. Every tick (1 s), Sentinel receives one sample containing per-component metrics, RTLS flow counts and gateway statistics, new log lines and canary stage observations. Log lines are redacted for protected health information (PHI) and secrets before any other processing. Each (component, signal) pair is scored by its own detector, the scores are fused per component, and a clinical gate decides whether an anomaly becomes a paging alarm or remains a silent observation. Alarms are grouped into incidents; for each open incident the integrity signals and canary provide silent-failure evidence, TA-PPR ranks root-cause candidates, and the Clinical Impact Score sets the priority. The remediation engine then evaluates the incident and either acts, waits, or escalates to a human.

**The structural contributions of Sentinel are summarised as follows:**

- **Data-path integrity and signed canary:** Flow-conservation ratios, reference-beacon health, zone staleness and an HMAC-signed phantom tag with per-stage loss attribution expose silent failures in which every process remains alive.
- **Statistical detection with clinical paging:** Robust per-signal detection is combined with a gate on severity-weighted functional impairment, so that statistically surprising but harmless deviations do not page.
- **Topology-aware root-cause ranking (TA-PPR):** Personalised PageRank on a mixed data-flow/call/host topology with local evidence, direction priors and local-onset precedence.
- **Clinical Impact Score:** Infrastructure anomalies are mapped to clinical use cases with criticality, tolerance time and live zone occupancy, giving interpretable P1–P4 priorities.
- **Guarded self-healing:** Actions run only when expected harm is lower than waiting, under contra-evidence, ambiguity, blast-radius and rate-limit guards, with functional verification and a hash-chained audit log.
- **Reproducible benchmark:** A seeded digital twin with 11 ground-truth fault types, nuisance events, a frozen tune/test split, three baseline families and ablations.

## 3.1. Target RTLS Stack and Digital Twin

The target system is a containerised BLE RTLS deployed in a hospital setting during the authors' industry internship. It consists of six zone gateways (ICU, NICU, Emergency, operating theatre, Ward-B and Pharmacy), an MQTT broker (Mosquitto), a positioning engine, a time-series store (ClickHouse), a relational store (MySQL), a web/API tier (Tomcat) behind a reverse proxy (Nginx), and the shared host. Figure 2 shows the dependency topology used by Sentinel. Edges are typed as data-flow (the BLE data path), call (request/response dependency) or host (shared CPU, memory and disk). Table 2 lists the components and the signals monitored for each.

![Fig. 2. Dependency topology of the RTLS stack: data-flow edges (solid), call edges (dashed) and the stages at which the canary is observed.](figs/arch.png){width=6.5in}

Because faults cannot be injected into a live hospital system, the evaluation uses a digital twin that reproduces the stack's telemetry. The twin generates diurnal load with shift-change surges, per-component metrics, flow counts at each pipeline stage, gateway statistics, reference-beacon sightings and position error, zone staleness, realistic log lines (including Drain-parsable templates and PHI-like content to exercise redaction) and canary observations. Faults are injected with a ground-truth root component and a ground-truth priority. Benign nuisance events, namely scheduled backups, deployments, short Wi-Fi blips at a gateway, garbage-collection pauses and traffic spikes, are added to test false-alarm behaviour. The twin is seeded, so every run is reproducible.

Table: Table 2: Components of the modelled RTLS stack and their monitored signals.

| Component | Role | Monitored signals |
|:-----------|:--------------------|:-----------------------------|
| gw-icu … gw-pharmacy (6) | BLE zone gateways | liveness, BLE message rate, reference-beacon sightings, reference-beacon position error, zone staleness (p95) |
| mosquitto | MQTT broker | liveness, restarts, CPU, memory, queue depth, broker accept ratio, canary stage latency/loss |
| rtls-engine | Positioning engine | liveness, restarts, CPU, memory, throughput, engine consume ratio, canary stage latency/loss |
| clickhouse | Time-series store | liveness, CPU, memory, latency, error ratio, database write ratio, canary stage latency/loss |
| mysql | Relational store | liveness, CPU, memory, latency, error ratio |
| tomcat | Web / API tier | liveness, CPU, memory (heap), latency, error ratio, throughput |
| nginx | Reverse proxy | liveness, latency, error ratio (5xx) |
| host | Shared host | CPU, memory, disk; hospital-wide median staleness |

Eleven fault types were implemented (Table 3). Four of them are silent in the sense that every container remains up: broker ACL corruption, positioning-engine consumer stall, a gateway radio stall and RF interference in the Emergency department. Ground-truth priorities follow the clinical consequence of each fault in the modelled hospital.

Table: Table 3: Fault catalogue of the digital twin with ground-truth root and priority.

| Fault | Root | GT priority | Silent | Manifestation |
|:----------------|:-----------|:-----:|:-----:|:-----------------------------|
| mysql-deadlock | mysql | P2 | No | Lock waits pile up; queries slow and fail; application layer degrades. |
| tomcat-memleak | tomcat | P2 | No | Heap grows linearly, GC thrash, eventual out-of-memory error and crash. |
| nginx-misconfig | nginx | P2 | No | A configuration push breaks upstream routing; staff UIs and API return 502. |
| mosquitto-acl | mosquitto | P1 | Yes | Broker is up but rejects gateway publishes; BLE data silently stop. |
| mosquitto-crashloop | mosquitto | P1 | No | Broker repeatedly crashes and restarts, dropping in-flight data. |
| engine-stall | rtls-engine | P1 | Yes | Positioning consumer deadlocks; container up, CPU drops, no positions. |
| clickhouse-oom | clickhouse | P3 | No | Inserts fail with memory-limit errors; history lags, real time unaffected. |
| disk-pressure | host | P2 | No | A log flood fills the disk; database writes fail. |
| cpu-saturation | host | P3 | No | A co-located workload starves CPU; latencies rise everywhere. |
| gateway-silent | gw-nicu | P1 | Yes | Gateway heartbeat continues but BLE scanning stops; NICU tags vanish. |
| rf-interference | gw-ed | P2 | Yes | A new RF source degrades RSSI; positions still flow but are metres off. |

## 3.2. Lagged Robust Per-Signal Detection

Each metric signal $x_t$ is scored by a lagged robust detector. The baseline is computed over a window of $W = 180$ samples that ends $L = 30$ samples in the past, so that the onset of a fault does not contaminate its own baseline. With median $m$ and median absolute deviation MAD of that window, the robust scale is

$$\sigma = \max\left(1.4826\,\text{MAD},\ \sigma_{\text{abs}},\ \sigma_{\text{rel}}\,|m|\right)$$

where the floors $\sigma_{\text{abs}}$ and $\sigma_{\text{rel}}$ prevent the scale from collapsing on very flat signals. A three-sample median $\tilde{x}_t$ suppresses single-sample spikes, and the directional z-score is $z_t = d\,(\tilde{x}_t - m)/\sigma$, where $d \in \{+1,-1\}$ encodes the harmful direction of the signal (for example, latency is harmful upwards and throughput downwards). The robust score maps $z_t$ to the unit interval:

$$s^{\text{rob}}_t = \text{clip}\!\left(\frac{z_t - z_{\min}}{z_{\max} - z_{\min}},\,0,\,1\right),\qquad z_{\min}=4,\ z_{\max}=10$$

Slow drifts that never produce a large z-score are captured by a one-sided CUSUM statistic on the same standardised residual $e_t$:

$$S_t = \max\left(0,\ S_{t-1} + e_t - k\right),\qquad s_t = \max\!\left(s^{\text{rob}}_t,\ \text{clip}\!\left(S_t/h - 1,\,0,\,1\right)\right)$$

with $k = 1.5$ and $h = 20$. While $s^{\text{rob}}_t \geq 0.4$ the baseline is frozen and ingests $m$ instead of $x_t$, for at most 400 samples, so that a long outage is not gradually learned as normal. Liveness, restart counters and canary loss use dedicated detectors: a dead process scores 1 immediately, a restart raises the score to 0.9 with exponential decay, and canary loss scores 0.45 for one lost canary and 1 for two or more within a four-canary window.

## 3.3. Fusion, Clinical Gate and Anticipation

The component score is a noisy-OR over the two strongest signal scores, $a_c = 1 - (1 - s_{(1)})(1 - s_{(2)})$. A component enters the alarm state when $a_c \geq 0.5$ for three consecutive ticks and the clinical gate is open; it clears when $a_c < 0.25$ for 15 ticks. Anomalies that persist but never pass the gate are kept as non-paging observations, visible on the dashboard but not sent to on-call staff.

The clinical gate separates statistical surprise from functional harm. Each signal has a severity function $\text{sev}_j(x) \in [0,1]$ that normalises its value against a service-level objective independent of the detector, for example $\text{sev}(\text{latency}) = \text{clip}((x - 200\,\text{ms})/1800\,\text{ms})$, so that latencies below 200 ms are harmless for any clinical workflow and 2 s is an outage. The impairment of component $c$ is

$$I_c(t) = \max_j\, s_j(t)\,\text{sev}_j\!\left(x_j(t)\right),\qquad \bar{I}_c(t) = (1-\alpha)\,\bar{I}_c(t-1) + \alpha\,I_c(t)$$

with $\alpha = 0.25$. The gate opens when $\bar{I}_c \geq 0.15$, or immediately on hard evidence: a dead process, a restart, or a log error burst with evidence of at least 0.6. For memory and disk, a Holt linear-trend forecast ($\alpha = 0.15$, $\beta = 0.03$) estimates the time to 95% utilisation; when it falls below 600 s, impairment is raised in proportion to the remaining time so that exhaustion is paged before it happens. The detector and gate parameters are summarised in Table 4.

Table: Table 4: Detector, fusion and gate parameters (tuned on seeds 1–10 and frozen).

| Parameter | Symbol | Value | Purpose |
|:---------------------|:-------:|:-------:|:------------------------------|
| Baseline window / lag | $W$, $L$ | 180 / 30 samples | Robust baseline that excludes the onset of a fault |
| Robust score range | $z_{\min}$, $z_{\max}$ | 4 / 10 | Maps directional z-score to [0, 1] |
| CUSUM slack / threshold | $k$, $h$ | 1.5 / 20 | Detects slow persistent drifts |
| Baseline freeze | – | $s^{\text{rob}} \geq 0.4$, ≤ 400 samples | Prevents long outages becoming normal |
| Alarm on / off | $\theta_{\text{on}}$, $\theta_{\text{off}}$ | 0.5 / 0.25 | Hysteresis on the fused component score |
| Persistence / clear | $k_p$ | 3 / 15 ticks | Suppresses transients |
| Impairment EWMA / gate | $\alpha$, $I_{\min}$ | 0.25 / 0.15 | Clinical paging gate |
| Anticipation horizon | – | 600 s | Holt time-to-exhaustion for memory and disk |
| Canary interval / timeout | – | 5 s / 12 s | Synthetic end-to-end probe |

## 3.4. Data-Path Integrity Signals and Phantom-Tag Canary

Silent faults do not change liveness and often do not change resource metrics, but they always break the flow of location data. Sentinel therefore measures that flow directly (Table 5). Over a sliding 10 s window, three conservation ratios are tracked:

$$\rho_{\text{acc}} = \frac{\sum \text{accepted}}{\sum \text{published}},\qquad \rho_{\text{con}} = \frac{\sum \text{consumed}}{\sum \text{accepted}},\qquad \rho_{\text{wr}} = \frac{\sum \text{written}}{\sum \text{positions}}$$

at the broker, the positioning engine and the store respectively. A healthy stage conserves flow ($\rho \approx 1$); a broker that rejects publishes drives $\rho_{\text{acc}}$ towards 0 while every process stays up. At the sensing layer, each gateway reports its BLE message rate, the number of sightings of fixed reference beacons and the position error of those beacons in metres, and the 95th-percentile staleness of location fixes in its zone. A gateway radio stall removes reference-beacon sightings even though the gateway heartbeat continues; RF interference leaves the message rate intact but raises the reference-beacon position error.

The canary closes the remaining gap. Every 5 s a synthetic sighting of a phantom tag is injected at the ingress of the pipeline. Its payload carries an HMAC (Krawczyk et al., 1997) computed with a secret shared with the pipeline consumers. Each stage (broker, engine, database) reports the time at which it observed the canary. Per-stage latency is attributed to the stage's component; if the canary is not observed end to end within 12 s, the loss is charged to the first stage that never saw it. Consumers verify the HMAC and quarantine canaries from clinical displays, alarms and storage, so that the probe can never appear as a real patient or asset, and a forged canary cannot be used to mask a real outage.

Table: Table 5: Data-path integrity signals.

| Signal | Definition | Healthy value | Faults revealed |
|:-------------------|:--------------------------|:--------:|:-------------------|
| Broker accept ratio $\rho_{\text{acc}}$ | Accepted / published messages at the broker (10 s) | ≈ 1 | ACL corruption, broker overload |
| Engine consume ratio $\rho_{\text{con}}$ | Consumed / accepted messages at the engine | ≈ 1 | Consumer stall, engine back-pressure |
| Store write ratio $\rho_{\text{wr}}$ | Written / produced positions at the store | ≈ 1 | Database write failure, disk pressure |
| BLE message rate | Messages per second per gateway | Diurnal baseline | Gateway outage, broker rejection |
| Reference-beacon sightings | Sightings of fixed beacons per gateway | Constant | Gateway radio stall |
| Reference-beacon error | Position error of fixed beacons (m) | Baseline (< 1 m) | RF interference, calibration drift |
| Zone staleness (p95) | Age of the latest fix per tag in a zone | A few seconds | Any loss on the zone's data path |
| Canary stage latency / loss | Per-stage observation time of the HMAC phantom tag | Low / none | First stage that drops or delays data |

## 3.5. Topology-Aware Root-Cause Ranking (TA-PPR)

On the topology $G$ with edge types {data-flow, call, host}, Sentinel ranks root-cause candidates with a personalised PageRank whose transition weights encode where evidence is likely to originate. The walker moves from node $i$ to neighbour $j$ with weight

$$w_{ij} = \pi_{\text{type,dir}}\,\left(\epsilon_c + |r(h_i, h_j)|\right)\left(\epsilon_a + \hat{a}_j\right)$$

where $\hat{a}_j$ is the local-evidence score of $j$, $r(h_i, h_j)$ is the Pearson correlation of the recent score histories of $i$ and $j$, $\epsilon_c = 0.15$ and $\epsilon_a = 0.05$. Local evidence uses only signals that measure the component itself, not the back-pressure or starvation symptoms it shows because of a neighbour: a growing broker queue during an engine stall is a symptom, while a falling broker accept ratio is local evidence. The direction prior $\pi$ reflects how faults propagate: on call edges the walker moves caller-to-callee with weight 1.0 and back with 0.3; on host edges container-to-host with 1.0 and back with 0.5; data-flow edges are traversed in both directions. A self-loop

$$w_{ii} = \lambda\,\max\!\left(0,\ \hat{a}_i - \max_{j \in E(i)} \hat{a}_j\right)$$

with $\lambda = 2$ keeps the walker on nodes whose evidence is not explained by a neighbour $j \in E(i)$ that could cause it (callees, host and data-flow peers). The restart vector is proportional to $\hat{a}_i^2 + \kappa a_i^2$ with $\kappa = 0.1$, and the restart probability is 0.15. The stationary distribution $\pi_i$ is combined with temporal precedence:

$$\text{score}_i = \pi_i\left(1 + \beta\, e^{-(t_i - t_{\min})/\tau}\right),\qquad \beta = 0.6,\ \tau = 15\,\text{s}$$

where $t_i$ is the onset of node $i$'s own local evidence and $t_{\min}$ the earliest such onset in the incident. Using the local onset rather than the alarm onset matters for data-flow stalls: after about two minutes of an engine stall, the broker queue fills and the broker begins to show local symptoms of its own; an alarm-onset precedence would then move the blame upstream.

## 3.6. Clinical Impact Score

Each clinical use case $u$ has a criticality $\kappa_u \in \{1, \ldots, 5\}$, a tolerance time $T_u$, a set of served zones $Z_u$ and a list of capability-scoped dependencies $(c, w, \text{cap})$. For example, infant protection depends on the NICU gateway's sensing capability and on the broker, engine and web tier, but not on the time-series store. With $a_{c,\text{cap}}$ the anomaly of component $c$ restricted to the signals of capability cap and $D$ the time since incident onset,

$$p_u = 1 - \prod_{(c,w,\text{cap})}\left(1 - w\,a_{c,\text{cap}}\right),\qquad f_u = 1 - e^{-D/T_u}$$

$$e_u = \text{clip}\!\left(\frac{\text{occ}(Z_u)}{\text{base}(Z_u)},\ 0.2,\ 1.5\right),\qquad \text{CIS} = 100\left(1 - \prod_u\left(1 - \frac{\kappa_u}{5}\,p_u\,f_u\,e_u\right)\right)$$

Here $p_u$ is the probability that use case $u$ is impaired, $f_u$ grows with the outage duration relative to how long the use case can tolerate it, and $e_u$ scales the impact with the live occupancy of the served zones relative to their baseline. Thresholds of 60, 30 and 10 map the CIS to P1, P2 and P3; scores below 10 are P4. Because the score is a product of interpretable factors, the dashboard can show, for every incident, which use cases are at risk, with their impairment, urgency, exposure and driving components. Table 6 lists the use-case catalogue. Its parameters were set by the authors and must be validated with clinicians before operational use.

Table: Table 6: Clinical use-case catalogue used by the Clinical Impact Score.

| Use case | $\kappa_u$ | $T_u$ | Zones | Key dependencies |
|:------------------------|:---:|:-------:|:-------------|:--------------------------|
| Infant abduction protection | 5 | 5 s | NICU | gw-nicu, mosquitto, rtls-engine, tomcat, host |
| Code-blue responder location | 5 | 10 s | ICU, Emergency | gw-icu, gw-ed, mosquitto, rtls-engine, tomcat, nginx, mysql |
| Wander / elopement prevention | 4 | 20 s | Ward-B (night factor 1.4) | gw-wardb, mosquitto, rtls-engine, tomcat |
| Vaccine / blood cold chain | 4 | 300 s | Pharmacy | gw-pharmacy, mosquitto, rtls-engine, clickhouse, tomcat |
| Operating-theatre workflow | 3 | 60 s | OT | gw-ot, mosquitto, rtls-engine, mysql, tomcat, nginx |
| Equipment location | 3 | 120 s | All zones | All gateways and services |
| Hand-hygiene analytics | 2 | 1 h | ICU, Ward-B | clickhouse, rtls-engine, mosquitto |
| Contact tracing | 2 | 6 h | – | clickhouse, mysql, tomcat |

## 3.7. Guarded Self-Healing

For the top-ranked root cause of an incident, the remediation engine searches a playbook catalogue (Table 7). A playbook is applicable when its supporting evidence is present on the target and no contra-evidence is: for example, a gateway is not rebooted while the reference-beacon position error is high, because that pattern indicates RF interference, which a reboot cannot fix. Generic restarts additionally wait 30 s (watchful waiting), because many transients resolve on their own.

The decision compares the expected harm of acting with that of waiting for a human. With $\text{CIS}_{\text{now}}$ the current impact, MTTR the expected human time to repair (600 s), $d$ the action's expected downtime, $\text{CIS}_{\text{blast}}$ the impact of taking the target down, and $\hat{p}$ the posterior mean of a Beta prior on the playbook's success that is updated from verified outcomes,

$$H_{\text{wait}} = \text{CIS}_{\text{now}}\cdot\text{MTTR},\qquad H_{\text{act}} = \text{CIS}_{\text{blast}}\cdot d + (1 - \hat{p})\,H_{\text{wait}}$$

The action runs only if $H_{\text{act}} < H_{\text{wait}}$; its blast radius would not by itself create a new P1 outage; the target is a member of the incident and the root cause is unambiguous (the confidence margin over the second candidate is at least 0.15); rate limits allow it (two actions per component per 30 minutes, six per hour, 120 s cooldown); and the playbook does not require approval. Data-changing actions, such as killing a blocking database transaction, always require operator approval. After execution, the outcome is verified over a 45 s window by functional health, meaning the absence of an alarm and an impairment below 0.15 on the target, rather than by raw metrics, so that a transient CPU peak while a restarted engine drains its backlog is not mistaken for failure. Every decision, including blocked ones and their reasons, is written to a hash-chained audit log.

Table: Table 7: Remediation playbooks and their guards.

| Playbook | Action | Downtime | Approval | Specific guard |
|:------------------|:----------------|:------:|:------:|:------------------------------|
| reload-broker-acl | Reload broker configuration | 0 s | No | Evidence of falling broker accept ratio |
| reboot-gateway | Reboot BLE gateway | 20 s | No | Blocked when reference-beacon error is anomalous (RF interference) |
| kill-blocking-tx | Kill blocking DB transaction | 0 s | Yes | Data-changing; always escalated to an operator |
| disk-cleanup | Rotate and compress logs | 0 s | No | Disk impairment or exhaustion forecast on host |
| config-rollback | Roll back last configuration | 0 s | No | Configuration-change evidence in logs |
| restart-container | Restart container | 8 s | No | Generic; 30 s watchful waiting and ambiguity margin ≥ 0.15 |

## 3.8. Security, Privacy and Auditability

A monitoring system for clinical infrastructure processes sensitive data and can change production systems, so it is itself a security-relevant component. Every log line passes a streaming redactor before parsing, storage or display; rules remove patient identifiers, names in known fields, e-mail addresses, tokens and passwords, and optionally IP addresses. The API uses token-based role-based access control with three roles (viewer, operator, admin); tokens are stored only as hashes and must be at least 16 characters long. Approving a remediation requires the operator role. All remediation decisions and operator actions are appended to an audit log in which each entry contains the hash of the previous entry, so that deletion or modification of an entry is detectable. The canary secret is configured per deployment and never logged.

## 3.9. Experimental Environment and Implementation Stack

Sentinel is implemented in Node.js (CommonJS) with Express and WebSocket for the API and live dashboard; the dashboard is a dependency-free single-page application that complies with a strict content-security policy. The same engine runs either on the digital twin or on live collectors (Docker statistics, MQTT and log tails). The main configuration is consolidated in Table 8. The experiment harness runs all methods on identical seeded simulator traces and writes machine-readable results and summary tables. A suite of 37 automated tests covers the detectors, ranking, clinical score, remediation guards, audit chain and API, and runs in continuous integration.

Table: Table 8: Consolidated experimental environment and configuration.

| Component | Configuration |
|:----------------------|:----------------------------------------|
| Runtime | Node.js 22, Express 4, ws 8; dashboard without third-party scripts |
| Simulation | Seeded digital twin, 1 s tick, 6 zones, 13 components, diurnal load, shift-change surges |
| Faults | 11 types (4 silent); onset at 300–360 s, intensity drawn uniformly from 0.3–1.0; ground-truth root and priority |
| Nuisance events | Backups (60–120 s), deployments (12 s), Wi-Fi blips (2–5 s), GC pauses, traffic spikes |
| Tuning split | Seeds 1–10; parameters frozen after tuning |
| Held-out test split | Seeds 101–130: 330 faulty runs and 60 fault-free runs (half with a shift-change surge), 11 minutes each |
| Root-cause snapshot | Ranking taken 10 s after detection |
| Priority snapshot | Priority taken 60 s after detection |
| Closed loop | Remediation mode "auto", simulator applies actions; 10 runs per fault (110 runs) |
| Implementation tests | 37 automated tests; continuous integration on every push |

## 3.10. Evaluation Metrics

Detection is evaluated per run. A faulty run is detected if a paging alarm is raised on any component after injection; detection delay is the time from injection to the first paging alarm. False alarms are paging alarms raised after the 120 s detector warm-up and before fault onset (or anywhere in a fault-free run), normalised per hour of the corresponding monitored time. Root-cause accuracy is the fraction of detected incidents whose ground-truth root is ranked first (top-1) or within the first three (top-3). Clinical triage is evaluated by exact priority agreement, P1 recall, over-triage (a ground-truth P3 incident raised to P1) and Spearman's rank correlation $\rho$ between predicted and ground-truth priority. Closed-loop remediation is evaluated by the fraction of faults mitigated without a human, time to mitigation, the number of executed actions that targeted a non-root component, and induced downtime (Table 9).

Table: Table 9: Evaluation metrics.

| Metric | Definition |
|:----------------------|:----------------------------------------|
| Recall | Detected faulty runs / faulty runs (also reported for silent and loud faults separately) |
| Detection delay | Seconds from fault injection to the first paging alarm (mean with 95% bootstrap CI, and median) |
| False alarms per hour (FA/h) | Paging alarms not caused by an injected fault, per monitored hour |
| Top-1 / Top-3 | Detected incidents with the ground-truth root ranked first / within the first three |
| Exact priority | Incidents whose predicted priority equals the ground-truth priority |
| P1 recall | Ground-truth P1 incidents predicted as P1 |
| Spearman $\rho$ | Rank correlation between predicted and ground-truth priority |
| Auto-mitigated | Faults resolved by verified automatic actions without a human |
| Wrong-target actions | Executed actions whose target was not the ground-truth root |

## 3.11. Baselines and Ablations

Three baseline families represent common practice. B1 (liveness) raises a P1 alarm when a container is not running, which corresponds to the backend of the system that Sentinel replaces. B2 (static rules) reproduces the alert rules of the replaced dashboard with their hold durations: service down (30 s), CPU above 85% (120 s), memory above 85% (120 s), disk above 90% (300 s) and a crash-loop rule (more than three restarts in 15 minutes, held for 60 s). B2+ adds two service-level-objective rules, error ratio above 5% and latency above 500 ms (each held for 60 s), representing a well-configured threshold system. Rule-based baselines rank the component whose rule fired first and map critical rules to P1 and warning rules to P2. B3 applies a non-robust per-signal Gaussian detector on raw metrics, alarming when $|x_t - \mu| > 3\sigma$ over a trailing 180-sample window for three consecutive ticks; it ranks components by their maximum z-score and assigns P1, P2 or P3 when three or more, two, or one component are in alarm. In addition, ablations of Sentinel remove one mechanism at a time: integrity signals, the canary, both, log evidence, the clinical gate, anticipation, persistence (set to 1), the TA-PPR enhancements (plain PPR) and the random walk altogether (score-only ranking).

## 3.12. Pre-Evaluation Freezing Protocol

All parameters in Tables 4 to 7 were tuned on seeds 1–10 only. They were then frozen and the held-out seeds 101–130 were run once for all methods with identical traces. No parameter was changed after the held-out results were inspected. The per-run raw results, summaries for both splits and the scripts that produce them are part of the released artefacts, so that every number in Section 4 can be regenerated.

# 4. Experimental Results and Discussion

## 4.1. Overall Detection Performance

Table 10 reports detection on the held-out split. Sentinel detected 96.4% of faults with a mean delay of 20.7 s (median 8.5 s) and 0.42 false alarms per hour; only 1.7% of fault-free runs contained any false page. The liveness baseline B1 detected 9.1% of faults, and the static rules of the replaced dashboard (B2) detected 22.7% with a mean delay of 160 s. Adding SLO rules (B2+) raised recall to 57.6% but still missed three of the four silent fault types. The Gaussian 3σ detector reached 100% recall with the shortest delay, but raised 61.1 false alarms per hour and paged in every fault-free run.

Table: Table 10: Detection on the held-out test split (330 faulty and 60 fault-free runs; simulated).

| Method | Recall | Recall (silent) | Recall (loud) | Mean delay s [95% CI] | Median delay s | FA/h | Fault-free runs with ≥ 1 FA |
|:-------------------------|:-----:|:-----:|:-----:|:-------------:|:-----:|:-----:|:-----:|
| **Sentinel (full)** | **96.4%** | **100.0%** | 94.3% | 20.7 [17.3, 24.3] | 8.5 | **0.42** | 1.7% |
| B1 liveness (v3 backend) | 9.1% | 0.0% | 14.3% | 0.0 | 0.0 | 0.00 | 0.0% |
| B2 static rules (v3 dashboard) | 22.7% | 0.0% | 35.7% | 160.0 [148.9, 172.8] | 136.0 | 0.00 | 0.0% |
| B2+ static rules + SLO | 57.6% | 25.0% | 76.2% | 97.9 [92.7, 103.3] | 104.0 | 0.00 | 0.0% |
| B3 Gaussian 3σ | 100.0% | 100.0% | 100.0% | 17.3 [13.8, 21.3] | 2.0 | 61.10 | 100.0% |

Figure 3 places these results on a recall-versus-paging plane. Only Sentinel combines high recall with a paging rate that on-call staff can sustain. The faults that Sentinel did not page are minor CPU saturations with ground-truth priority P3, which the clinical gate deliberately treats as observations because they do not impair any clinical function.

![Fig. 3. Fault recall versus false pages per hour on the held-out split. Methods with zero false pages are plotted at 0.1.](figs/tradeoff.png){width=6.2in}

## 4.2. Silent-Fault Detection and Detection Delay

The difference between the methods is largest for silent faults. B1 and B2 missed every silent fault, and B2+ detected only broker ACL corruption, through its error-ratio and latency rules. Sentinel detected all four silent fault types in every run. Figure 4 compares the mean detection delay per fault type with B2+. Faults that break the data path were detected within seconds: nginx misconfiguration in 2.2 s, broker ACL corruption in 2.5 s and the engine stall in 4.4 s; the broker crash loop was detected at once through liveness. The NICU gateway radio stall took 9.8 s, because the reference-beacon sightings must fall below their baseline for three ticks. RF interference (34.7 s) and the Tomcat memory leak (100 s) were the slowest: the former changes positions gradually, and the latter is paged when the Holt forecast predicts exhaustion within the anticipation horizon, before the process actually fails.

![Fig. 4. Mean detection delay per fault type for Sentinel and the B2+ rule baseline ("missed" = not detected in any run). The broker crash loop (0 s for both) is omitted.](figs/delay.png){width=6.2in}

## 4.3. Root-Cause Localisation

Table 11 and Figure 5 report root-cause accuracy, measured on the ranking 10 s after detection. Sentinel ranked the true root first in 94.7% of detected incidents and within the top three in all of them. Ranking components by their anomaly score alone gave 65.4% top-1, and plain personalised PageRank without local evidence, direction priors and local-onset precedence gave 84.3%. The rule-based baselines achieve 100% top-1 on the few faults they detect, because a rule fires on the faulty component itself, but over all faulty runs their top-1 rate is only 9.1% (B1) and 22.7% (B2). The Gaussian baseline reached 52.4% top-1, because data-flow faults raise anomalies on many components at once.

Table: Table 11: Root-cause localisation (ranking 10 s after detection).

| Method | Top-1 (detected) | Top-3 (detected) | Top-1 over all faulty runs |
|:-------------------------|:-----:|:-----:|:-----:|
| **Sentinel TA-PPR** | **94.7%** | **100.0%** | **91.2%** |
| Plain PPR (ablation) | 84.3% | 99.7% | 81.2% |
| Score-only ranking (ablation) | 65.4% | 78.3% | 63.0% |
| B1 liveness | 100.0% | 100.0% | 9.1% |
| B2 static rules | 100.0% | 100.0% | 22.7% |
| B2+ static rules + SLO | 84.2% | 84.2% | 48.5% |
| B3 Gaussian 3σ | 52.4% | 54.2% | 52.4% |

![Fig. 5. Root-cause accuracy by ranking method on detected incidents of the held-out split.](figs/rca.png){width=6.2in}

The engine stall illustrates why the enhancements matter. The Gaussian baseline never ranked the engine first (0% top-1), because the growing broker queue and the falling database write rate are larger deviations than the engine's own CPU drop. Sentinel ranked it first in 96.7% of runs: the engine's consume ratio and canary loss are local evidence, the broker queue is classified as back-pressure, and the local onset of the engine precedes the later local symptoms of the broker.

## 4.4. Clinical Triage

Table 12 compares the predicted priority, 60 s after detection, with the ground-truth priority. Sentinel recovered all ground-truth P1 incidents, never raised a P3 incident to P1, and reached a Spearman correlation of 0.93 with the ground truth. Exact priority agreement was 64.8%; most disagreements are one level too high for faults whose impact grows with duration, such as the database deadlock and nginx misconfiguration, which reached P1 because code-blue location depends on the web tier and the relational store. The baselines, whose priorities follow infrastructure severity, achieved negative or weak rank correlation; B3 recovered only 3.3% of P1 incidents, because its priority depends on how many components are in alarm and, at the time of detection, usually only one is.

Table: Table 12: Clinical triage (priority 60 s after detection versus ground-truth priority).

| Method | Exact priority | P1 recall | Over-triage (GT P3 → P1) | Spearman ρ |
|:-------------------------|:-----:|:-----:|:-----:|:-----:|
| **Sentinel (full)** | **64.8%** | **100.0%** | **0.0%** | **0.93** |
| Sentinel w/o integrity & canary | 50.0% | 75.0% | 0.0% | 0.53 |
| Sentinel w/o anticipation | 51.5% | 100.0% | 5.0% | 0.87 |
| B1 liveness | 9.1% | 25.0% | 0.0% | 0.38 |
| B2 static rules | 10.6% | 25.0% | 0.0% | −0.12 |
| B2+ static rules + SLO | 18.2% | 50.0% | 50.0% | −0.07 |
| B3 Gaussian 3σ | 20.3% | 3.3% | 1.7% | −0.04 |

## 4.5. Ablation Studies

Table 13 summarises the effect of removing each mechanism. The integrity signals are the single most important addition: without them, silent-fault recall falls from 100% to 50%, P1 recall from 100% to 75% and the priority correlation from 0.93 to 0.54. On the modelled faults the canary is largely redundant with the integrity ratios for detection, but it slightly improves triage (ρ 0.93 versus 0.91) and provides per-stage attribution that operators can act on directly. Removing log evidence did not reduce recall and removed the residual false alarms, which indicates that the error-burst evidence should be tuned further on real logs. Removing the clinical gate shortened the mean delay by 5 s but raised false alarms to 24.26 per hour, with at least one false page in 93.3% of fault-free runs. Removing anticipation reduced recall on loud faults from 94.3% to 80.0%, because the Tomcat memory leak was then not paged in any run within the 11-minute observation window: without the exhaustion forecast, its slowly growing heap never passed the clinical gate before the run ended.

Table: Table 13: Ablation of Sentinel components on the held-out split.

| Configuration | Recall | Recall (silent) | Mean delay s | FA/h | Top-1 | P1 recall | ρ |
|:----------------------------|:-----:|:-----:|:-----:|:-----:|:-----:|:-----:|:-----:|
| Full system | 96.4% | 100.0% | 20.7 | 0.42 | 94.7% | 100.0% | 0.93 |
| w/o integrity signals | 78.2% | 50.0% | 20.4 | 0.42 | 93.4% | 75.0% | 0.54 |
| w/o canary | 96.4% | 100.0% | 20.7 | 0.42 | 94.7% | 100.0% | 0.91 |
| w/o integrity and canary | 78.2% | 50.0% | 20.4 | 0.42 | 92.6% | 75.0% | 0.53 |
| w/o log evidence | 96.4% | 100.0% | 21.0 | 0.00 | 94.3% | 100.0% | 0.93 |
| w/o clinical gate | 100.0% | 100.0% | 15.7 | 24.26 | 87.0% | 100.0% | 0.91 |
| w/o anticipation | 87.3% | 100.0% | 22.4 | 0.42 | 95.1% | 100.0% | 0.87 |
| Persistence = 1 tick | 96.4% | 100.0% | 19.7 | 0.42 | 94.0% | 100.0% | 0.93 |

## 4.6. Per-Fault Analysis

Table 14 breaks the results down by fault type. Sentinel detected every run of ten of the eleven fault types; cpu-saturation was detected in 60% of runs, and the remaining runs were correctly classified as non-paging P4 observations. Top-1 accuracy was at least 86.7% for every fault type. The modal predicted priority matched the ground truth for seven of the eleven types; the four mismatches were one level too high (mysql-deadlock, nginx-misconfig and disk-pressure at P1 instead of P2) or one level too low (cpu-saturation at P4 instead of P3). For B3, every detected fault received P3, which is why its triage correlation is close to zero despite full recall.

Table: Table 14: Per-fault results for Sentinel and the baselines (recall / mean delay s / top-1 / modal priority).

| Fault | GT | Silent | Sentinel | B2+ rules + SLO | B3 Gaussian 3σ |
|:--------------|:---:|:----:|:------------------|:------------------|:------------------|
| mysql-deadlock | P2 | | 100% / 6.8 / 96.7% / P1 | 100% / 64.1 / 100% / P1 | 100% / 2.5 / 93.3% / P3 |
| tomcat-memleak | P2 | | 100% / 100.0 / 90.0% / P2 | missed | 100% / 34.9 / 60.0% / P3 |
| nginx-misconfig | P2 | | 100% / 2.2 / 86.7% / P1 | 100% / 59.0 / 100% / P1 | 100% / 3.4 / 23.3% / P3 |
| mosquitto-acl | P1 | Yes | 100% / 2.5 / 96.7% / P1 | 100% / 59.0 / 100% / P1 | 100% / 1.8 / 96.7% / P3 |
| mosquitto-crashloop | P1 | | 100% / 0.0 / 96.7% / P1 | 100% / 125.0 / 100% / P1 | 100% / 1.9 / 100% / P3 |
| engine-stall | P1 | Yes | 100% / 4.4 / 96.7% / P1 | missed | 100% / 2.0 / 0.0% / P3 |
| clickhouse-oom | P3 | | 100% / 18.5 / 93.3% / P3 | 100% / 118.8 / 100% / P1 | 100% / 3.8 / 93.3% / P3 |
| disk-pressure | P2 | | 100% / 20.3 / 100% / P1 | 100% / 149.0 / 0.0% / P1 | 100% / 1.9 / 90.0% / P3 |
| cpu-saturation | P3 | | 60% / 34.5 / 100% / P4 | 33.3% / 135.3 / 100% / missed | 100% / 4.3 / 20.0% / P3 |
| gateway-silent | P1 | Yes | 100% / 9.8 / 96.7% / P1 | missed | 100% / 65.8 / 0.0% / P3 |
| rf-interference | P2 | Yes | 100% / 34.7 / 90.0% / P2 | missed | 100% / 67.6 / 0.0% / P3 |

## 4.7. Closed-Loop Guarded Self-Healing

Table 15 reports closed-loop runs in which the remediation engine operated in automatic mode and the simulator applied its actions. Of 110 faults, 57 were mitigated without a human. Broker ACL corruption and disk pressure were mitigated in every run, in 2.6 s and 14.8 s on average. Of 59 executed actions, 2 targeted a non-root component; both occurred in nginx-misconfiguration runs, the fault type with the lowest top-1 accuracy (86.7%), and the mean induced downtime for that fault type was 1.6 s. The guards behaved as intended for the remaining faults: the database deadlock playbook is data-changing and was always left for operator approval; the NICU gateway reboot was blocked as ambiguous when the ranking margin over the second candidate was below 0.15; and RF interference triggered no action because the reference-beacon error is contra-evidence for a gateway reboot. CPU saturation has no applicable playbook and was left to humans.

Table: Table 15: Closed-loop self-healing (automatic mode, 10 runs per fault).

| Fault | Mitigated | Time to mitigate (s) | Actions per run | Wrong target | Downtime (s) | Reason when not executed |
|:-----------------|:--------:|:---------:|:--------:|:--------:|:---------:|:------------------|
| mosquitto-acl | 100% | 2.6 | 1.00 | 0 | 0.0 | – |
| tomcat-memleak | 70% | 101.9 | 0.70 | 0 | 5.6 | – |
| nginx-misconfig | 60% | 2.2 | 0.80 | 2 | 1.6 | – |
| mysql-deadlock | 0% | – | 0.00 | 0 | 0.0 | Playbook requires human approval |
| mosquitto-crashloop | 80% | 30.0 | 0.80 | 0 | 2.4 | – |
| engine-stall | 80% | 33.0 | 0.80 | 0 | 6.4 | – |
| clickhouse-oom | 80% | 43.9 | 0.80 | 0 | 8.0 | – |
| disk-pressure | 100% | 14.8 | 1.00 | 0 | 0.0 | – |
| cpu-saturation | 0% | – | 0.00 | 0 | 0.0 | No applicable playbook |
| gateway-silent | 0% | – | 0.00 | 0 | 0.0 | Root cause ambiguous (margin < 0.15) |
| rf-interference | 0% | – | 0.00 | 0 | 0.0 | Contra-evidence (reference-beacon error) |

## 4.8. Operator Dashboard and Live Demonstration

Sentinel's dashboard presents the system state in clinical terms. Figure 6 shows the overview during an injected silent positioning-engine stall in which every process remained alive. The banner shows a P1 incident with a Clinical Impact Score of 100; the live topology marks paging alarms and the probable root cause; median tag freshness has degraded to 48 s; 23% of recent canaries are lost; and the pipeline-flow tile shows messages accepted by the broker but none consumed or written. The incident view lists the TA-PPR ranking with per-candidate evidence, the incident timeline and the clinical functions at risk with their impairment, urgency, exposure and driving components. Figure 7 shows the data-path integrity view used to diagnose the stall.

![Fig. 6. Operator dashboard during an injected silent positioning-engine stall: overview with P1 banner and live topology (top), and incident view with TA-PPR ranking and clinical functions at risk (bottom).](figs/dash-incident.png){width=6.3in}

![Fig. 7. Data-path integrity view during the engine stall: canary end-to-end latency with lost canaries attributed to the engine (left), flow conservation across pipeline stages with writes falling to zero while the broker still accepts messages (right), and the sensing-layer table of gateways, reference beacons and zone staleness (bottom).](figs/integrity.png){width=6.3in}

In the live demonstration, the stall was detected about 4 s after injection and the root cause was ranked at 83–84% confidence. The engine proposed a container restart, with an expected harm of acting of 30,752 against 60,000 for waiting; an operator approved it in "approve" mode (Figure 8). The action was executed and verified by functional health: a transient CPU peak while the engine drained its backlog was correctly not treated as a failed verification, and the incident was resolved. Each step appeared in the hash-chained audit log.

![Fig. 8. Forecast and self-healing view after the approved restart: Holt time-to-exhaustion forecasts (left), Beta success posteriors of the playbooks (right), and the remediation history with the expected harm of acting versus waiting and the verified outcome (bottom).](figs/self-healing.png){width=6.3in}

## 4.9. Detection-Level and Clinical-Level Metric Boundary

The results above distinguish three levels that are often reported as one. Detection-level metrics describe whether and when an anomaly is paged. Localisation metrics describe whether the operator is directed to the right component. Clinical-level metrics describe whether the urgency of the response matches the risk to patients. The ablations show that these levels can move independently: removing the clinical gate improves detection-level recall and delay but worsens the paging load and the localisation accuracy (top-1 falls from 94.7% to 87.0%, plausibly because ungated alarms on symptomatic neighbours enter the incident), while removing the integrity signals leaves loud-fault recall unchanged but halves silent-fault recall and degrades triage. A single anomaly-detection score would hide these trade-offs.

## 4.10. Prior-Work Benchmark Contextualisation

Table 16 places Sentinel's results next to the capabilities of representative prior systems. The comparison is qualitative: the prior works were evaluated on different systems and datasets, and none of them reports results on hospital RTLS. It shows which problem dimensions each approach covers rather than which one is numerically better.

Table: Table 16: Capability-level comparison between prior approaches and Sentinel.

| Approach | Silent data-path faults | Root-cause ranking | Clinical priority | Guarded remediation | Evaluation in this work |
|:---------------------|:-------------|:-------------|:-------------|:-------------|:--------------------|
| Liveness / static rules (B1, B2) | No | Rule location only | No | No | 9.1–22.7% recall, 0% silent |
| Rules + SLO (B2+) | Partly (message rate) | Rule location only | Severity only | No | 57.6% recall, 25% silent |
| Gaussian 3σ (B3) | Yes, with high noise | Anomaly score | No | No | 100% recall at 61.1 FA/h; 52.4% top-1 |
| Log anomaly detection (He et al., 2017; Du et al., 2017) | Only if logged | No | No | No | Not evaluated (logs used as evidence) |
| Random-walk RCA (Kim et al., 2013; Wu et al., 2020) | No (call graphs) | Yes | No | No | Plain PPR: 84.3% top-1 |
| **Sentinel** | **Yes (integrity + canary)** | **TA-PPR** | **CIS, gated paging** | **Yes, with guards** | **96.4% recall, 100% silent, 0.42 FA/h, 94.7% top-1** |

# 5. Limitations and Future Work

One inherent limitation of this study is that all quantitative results come from a digital twin built by the authors. The fault models, nuisance events and noise levels reflect the authors' understanding of the production system, and the twin may be easier, or harder, than reality in ways that are not known. The results therefore show behaviour under the modelled assumptions, not field performance. A multi-week shadow deployment in a hospital, with remediation in dry-run mode and incidents labelled by the operations team, is the necessary next step.

A further limitation concerns the clinical model. The use-case catalogue, criticalities, tolerance times and ground-truth priorities were set by the authors. Because the same authors defined the ground truth and the clinical model, the triage results partly measure internal consistency. A modified-Delphi study with clinicians, nurses and biomedical engineers is planned to set these parameters independently, after which triage should be re-evaluated against clinician-assigned priorities. The main limitations and the corresponding future directions are summarised in Table 17.

Table: Table 17: Limitations and future work directions.

| Limitation | Cause | Effect | Future direction |
|:-----------------|:-----------------|:-----------------|:-----------------|
| Simulated evaluation | Faults cannot be injected into a live hospital RTLS | Results may not transfer to field conditions | Shadow deployment with dry-run remediation and operator-labelled incidents |
| Author-set clinical parameters | No clinician panel in this phase | Triage partly measures internal consistency | Modified-Delphi calibration with clinical staff |
| Single faults only | Benchmark injects one fault per run | Behaviour under concurrent faults unknown | Concurrent and cascading fault scenarios |
| One topology (13 components) | Modelled on one deployment | Scalability of TA-PPR and CIS untested | Larger multi-site topologies and synthetic graph scaling |
| Hand-written playbooks | Remediation catalogue is small | Some faults have no automatic action | Learned playbook selection with safety constraints |
| Log evidence tuned on synthetic logs | No large corpus of real RTLS logs | Residual false alarms from error bursts | Calibration on de-identified production logs |

Other limitations are methodological. The ranking snapshot at 10 s and the priority snapshot at 60 s after detection are fixed choices; different operational policies may prefer other horizons. The canary shares a secret with the pipeline consumers, which must be managed like any other credential. Finally, the remediation engine's success posteriors start from priors set by the authors and have only been updated in simulation.

# 6. Conclusion

This study investigates Sentinel as an integrated silent-failure detection, root-cause ranking, clinical triage and guarded self-healing framework for hospital real-time location systems. Sentinel measures the location data path directly through flow-conservation ratios, reference beacons, zone staleness and an HMAC-signed canary; ranks root causes with a topology-aware personalised PageRank; prioritises incidents by a Clinical Impact Score; and acts automatically only when the expected clinical harm of acting is lower than that of waiting.

On the held-out split of the digital twin, Sentinel detected 96.4% of faults and 100% of silent faults with 0.42 false pages per hour, ranked the true root cause first in 94.7% of detected incidents, recovered every ground-truth P1 incident with a priority correlation of 0.93, and mitigated 57 of 110 faults automatically with 2 wrong-target actions out of 59. The rule-based monitoring it replaces detected 22.7% of faults and no silent faults, and a statistical detector with full recall paged 61 times per hour.

The data-path integrity signals were the most important single mechanism, and the clinical gate was the mechanism that kept the paging load sustainable. These findings suggest that, for safety-relevant cyber-physical systems, detection should remain statistical while paging and remediation are decided on clinical impact. Sentinel is therefore presented as a reproducible research prototype and benchmark rather than a validated clinical product; field validation through shadow deployment and clinician calibration of the impact model are required before operational use.

# CRediT authorship contribution statement

**Anish P:** Conceptualization, Methodology, Software, Validation, Formal analysis, Investigation, Data curation, Visualization, Writing – original draft. **Syamasudha Veeragandham:** Conceptualization, Supervision, Methodology, Writing – review & editing, Project administration.

# Funding Statement

This research did not receive any specific grant from funding agencies in the public, commercial, or not-for-profit sectors. [Edit if applicable.]

# Declaration of competing interest

The authors declare that they have no known competing financial interests or personal relationships that could have appeared to influence the work reported in this paper. [Declare any relationship with the internship host organisation and any pending patent application, if applicable.]

# Declaration of generative AI use

During the preparation of this work the authors used [name of AI tool] to assist with software development, drafting and editing. After using this tool, the authors reviewed and edited the content as needed and take full responsibility for the content of the publication.

# Data Availability

The source code of Sentinel, the digital twin, the experiment harness, the raw per-run results and the summary tables for both the tuning and the held-out split are available in the project repository at <https://github.com/Anish-p-creator/rlts-tw>. No patient data were used; all telemetry was generated by the simulator. Configuration details of the original production deployment have been removed or replaced with placeholders.

# References

::: {custom-style="Reference"}
Chandola, V., Banerjee, A., & Kumar, V. (2009). Anomaly detection: A survey. ACM Computing Surveys, 41(3), Article 15. <https://doi.org/10.1145/1541880.1541882>

Cvach, M. (2012). Monitor alarm fatigue: An integrative review. Biomedical Instrumentation & Technology, 46(4), 268–277. <https://doi.org/10.2345/0899-8205-46.4.268>

Dang, Y., Lin, Q., & Huang, P. (2019). AIOps: Real-world challenges and research innovations. Proceedings of the IEEE/ACM 41st International Conference on Software Engineering: Companion Proceedings (ICSE-Companion), 4–5. <https://doi.org/10.1109/ICSE-Companion.2019.00023>

Du, M., Li, F., Zheng, G., & Srikumar, V. (2017). DeepLog: Anomaly detection and diagnosis from system logs through deep learning. Proceedings of the 2017 ACM SIGSAC Conference on Computer and Communications Security (CCS), 1285–1298. <https://doi.org/10.1145/3133956.3134015>

Haveliwala, T. H. (2002). Topic-sensitive PageRank. Proceedings of the 11th International Conference on World Wide Web (WWW), 517–526. <https://doi.org/10.1145/511446.511513>

He, P., Zhu, J., Zheng, Z., & Lyu, M. R. (2017). Drain: An online log parsing approach with fixed depth tree. Proceedings of the IEEE International Conference on Web Services (ICWS), 33–40. <https://doi.org/10.1109/ICWS.2017.13>

Holt, C. C. (2004). Forecasting seasonals and trends by exponentially weighted moving averages. International Journal of Forecasting, 20(1), 5–10. <https://doi.org/10.1016/j.ijforecast.2003.09.015>

Huang, P., Guo, C., Zhou, L., Lorch, J. R., Dang, Y., Chintalapati, M., & Yao, R. (2017). Gray failure: The Achilles' heel of cloud-scale systems. Proceedings of the 16th Workshop on Hot Topics in Operating Systems (HotOS), 150–155. <https://doi.org/10.1145/3102980.3103005>

Kamel Boulos, M. N., & Berry, G. (2012). Real-time locating systems (RTLS) in healthcare: A condensed primer. International Journal of Health Geographics, 11, Article 25. <https://doi.org/10.1186/1476-072X-11-25>

Kim, M., Sumbaly, R., & Shah, S. (2013). Root cause detection in a service-oriented architecture. Proceedings of the ACM SIGMETRICS International Conference on Measurement and Modeling of Computer Systems, 93–104. <https://doi.org/10.1145/2465529.2465753>

Krawczyk, H., Bellare, M., & Canetti, R. (1997). HMAC: Keyed-hashing for message authentication (RFC 2104). Internet Engineering Task Force. <https://doi.org/10.17487/RFC2104>

Ma, M., Xu, J., Wang, Y., Chen, P., Zhang, Z., & Wang, P. (2020). AutoMAP: Diagnose your microservice-based web applications automatically. Proceedings of The Web Conference 2020 (WWW), 246–258. <https://doi.org/10.1145/3366423.3380111>

Ni, L. M., Liu, Y., Lau, Y. C., & Patil, A. P. (2003). LANDMARC: Indoor location sensing using active RFID. Proceedings of the First IEEE International Conference on Pervasive Computing and Communications (PerCom), 407–415. <https://doi.org/10.1109/PERCOM.2003.1192765>

Page, E. S. (1954). Continuous inspection schemes. Biometrika, 41(1/2), 100–115. <https://doi.org/10.2307/2333009>

Page, L., Brin, S., Motwani, R., & Winograd, T. (1999). The PageRank citation ranking: Bringing order to the web (Technical Report 1999-66). Stanford InfoLab.

Rousseeuw, P. J., & Croux, C. (1993). Alternatives to the median absolute deviation. Journal of the American Statistical Association, 88(424), 1273–1283. <https://doi.org/10.1080/01621459.1993.10476408>

Soldani, J., & Brogi, A. (2022). Anomaly detection and failure root cause analysis in (micro)service-based cloud applications: A survey. ACM Computing Surveys, 55(3), Article 59. <https://doi.org/10.1145/3501297>

The Joint Commission. (2013). Medical device alarm safety in hospitals (Sentinel Event Alert, Issue 50). The Joint Commission.

Wang, P., Xu, J., Ma, M., Lin, W., Pan, D., Wang, Y., & Chen, P. (2018). CloudRanger: Root cause identification for cloud native systems. Proceedings of the 18th IEEE/ACM International Symposium on Cluster, Cloud and Grid Computing (CCGRID), 492–502. <https://doi.org/10.1109/CCGRID.2018.00076>

Wu, L., Tordsson, J., Elmroth, E., & Kao, O. (2020). MicroRCA: Root cause localization of performance issues in microservices. Proceedings of the IEEE/IFIP Network Operations and Management Symposium (NOMS), 1–9. <https://doi.org/10.1109/NOMS47738.2020.9110353>

Zafari, F., Gkelias, A., & Leung, K. K. (2019). A survey of indoor localization systems and technologies. IEEE Communications Surveys & Tutorials, 21(3), 2568–2599. <https://doi.org/10.1109/COMST.2019.2911558>
:::
