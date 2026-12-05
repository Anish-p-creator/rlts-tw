# Security and privacy

## Issues found in v3 and how v4 fixes them

| # | v3 (legacy/v3) | Risk | v4 |
|---|---|---|---|
| 1 | REST API and WebSocket had **no authentication**; server bound to `0.0.0.0` | Anyone who can reach port 3000 sees infrastructure state and the live log stream | Token RBAC (viewer / operator / admin). Tokens are SHA-256 hashed in memory and compared in constant time. If no tokens are configured, a random admin token is generated (secure by default). WebSocket auth goes through the `Sec-WebSocket-Protocol` header, not the URL |
| 2 | `app.use(cors())`, which allows any origin | Any website a staff member visits can read the API from their browser | CORS off by default (same-origin); explicit allow-list through `CORS_ORIGINS` |
| 3 | Every WebSocket client spawned one `docker logs -f` **per container** | Resource exhaustion: N clients × 5 processes | One shared collector whose output is broadcast to all clients. WebSocket origin check, 4 KB max payload, heartbeat that drops dead clients; per-IP REST rate limit |
| 4 | Raw container logs streamed to the browser | Patient identifiers, credentials and tokens in logs reach every viewer (HIPAA / India DPDP Act 2023 exposure) | Streaming redaction **before** logs are stored, mined or sent: passwords/tokens/API keys, Bearer tokens, MRN/UHID, Aadhaar, Indian and US phone numbers, e-mail, date of birth, names after role words (patient/nurse/dr). Optional IP redaction. Redaction counts are exported as metrics |
| 5 | Dashboard source contained a production IP, staff e-mail addresses, an MQTT username and its **plaintext password**, and a production domain | Credential disclosure | Removed from `legacy/v3` (see `legacy/v3/SANITIZATION.md`). **Rotate that password** if it was real. v4 keeps no credentials in code; `.env` is git-ignored and `.env.example` has no values |
| 6 | Mosquitto runbook used an open listener / plaintext MQTT | Anyone on the network can publish fake sightings | `deploy/mosquitto/`: TLS listener, no anonymous access, per-gateway ACL (a gateway can only publish its own topic) |
| 7 | Simulated values (random numbers) shown next to real ones in the dashboard | Operators cannot tell demo data from real data | Mode is explicit (`MODE=sim` or `live`) and shown in the header; the simulator is a separate, seeded digital twin |
| 8 | No audit trail | Remediation and acknowledgements not attributable | Append-only JSONL audit log with a SHA-256 **hash chain** (`AuditLog.verify` finds the first tampered line). Covers server start, incident open/resolve/acknowledge, remediation approve/reject/execute/verify, and fault injection/clearing |
| 9 | No security headers | Clickjacking, script injection | Strict CSP (`script-src 'self'`, no inline scripts, `frame-ancestors 'none'`), `X-Content-Type-Options`, `Referrer-Policy`. The dashboard HTML-escapes every data value (`esc()`) before it goes into a template |

## Self-healing safety
- Default mode is `dryrun`. `approve` needs an admin to approve each action. `auto` runs only
  actions that pass every guardrail (see `docs/ALGORITHMS.md` §6).
- Executors are allow-listed (`backend/src/collectors/executors.js`). Container names come
  from configuration and are passed as argv, never through a shell.
- Playbooks that change data (`kill-blocking-tx`) always need human approval.

## Phantom-tag canaries
Canary sightings are HMAC-SHA256 signed with `CANARY_SECRET`. Consumers must verify the
signature and **drop verified canaries** from clinical views, alarms and history. Use a long
random secret in production; the default exists only for the simulator.

## Data protection notes (India DPDP Act 2023 / HIPAA)
Sentinel needs infrastructure telemetry only: metrics, flow counts, reference-beacon statistics
and logs. It does not need patient identity. Redaction is a safety net for identifiers that leak
into logs; it is not a licence to send PHI to the monitor. For research use of hospital
telemetry, get institutional ethics approval and a data-processing agreement with the hospital.

## Reporting a vulnerability
Open a private security advisory on the repository (GitHub → Security → Advisories), or contact
the maintainers directly. Please do not file public issues for vulnerabilities.
