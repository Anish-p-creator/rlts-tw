# legacy/v3 — original internship code (sanitised)

This folder preserves the v3 dashboard (`trackerwave_dashboard.html`) and v1 backend
(`server.js`) exactly as they were at the end of the internship, **except** for the
following redactions made before publishing:

| Original content | Replaced with |
|---|---|
| Public IP of the deployment VM | `203.0.113.10` (RFC 5737 documentation address) |
| Real staff / monitoring e-mail addresses | `ops@example.org`, `rtls-monitor@example.org` |
| Real production domain | `rtls.hospital.example.org` |
| MQTT username and its plaintext password | `rtls-user` / `[REDACTED]` |

The original `.env` file (database host/user/password, Prometheus URL) is **not** included.
If any of those credentials were ever real, rotate them — they were present in the files
shared for this project. `backend/.env.example` documents the variables without values.

The code here is kept only as the *baseline* that the v4 evaluation compares against
(baselines B1 "liveness" and B2 "static rules" in `experiments/`). Do not deploy it.
