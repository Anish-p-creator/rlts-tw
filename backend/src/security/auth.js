'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROLE_RANK = { viewer: 1, operator: 2, admin: 3 };

/**
 * Token-based RBAC. Tokens come from API_TOKENS ("tok:role,…"). If none are
 * configured (and auth is not explicitly disabled) a random admin token is
 * generated at start-up and printed once – secure by default.
 */
class Auth {
  constructor({ apiTokens = '', authDisabled = false, log = console } = {}) {
    this.disabled = authDisabled;
    this.tokens = new Map();
    for (const pair of apiTokens.split(',').map((s) => s.trim()).filter(Boolean)) {
      const i = pair.lastIndexOf(':');
      const tok = pair.slice(0, i); const role = pair.slice(i + 1);
      if (!ROLE_RANK[role] || tok.length < 16) { log.warn(`[auth] ignoring token entry with role "${role}" (tokens must be ≥16 chars, roles viewer|operator|admin)`); continue; }
      this.tokens.set(this._h(tok), { role, name: `${role}-${this._h(tok).slice(0, 6)}` });
    }
    if (!this.disabled && this.tokens.size === 0) {
      const tok = crypto.randomBytes(24).toString('base64url');
      this.tokens.set(this._h(tok), { role: 'admin', name: 'bootstrap-admin' });
      this.bootstrapToken = tok;
    }
  }
  _h(t) { return crypto.createHash('sha256').update(String(t)).digest('hex'); }

  identify(token) {
    if (this.disabled) return { role: 'admin', name: 'anonymous (auth disabled)' };
    if (!token) return null;
    const h = this._h(token);
    for (const [k, v] of this.tokens) {
      if (crypto.timingSafeEqual(Buffer.from(k), Buffer.from(h))) return v;
    }
    return null;
  }

  tokenFromReq(req) {
    const hdr = req.headers.authorization || '';
    if (hdr.startsWith('Bearer ')) return hdr.slice(7).trim();
    const proto = req.headers['sec-websocket-protocol'];
    if (proto) { const p = proto.split(',').map((s) => s.trim()).find((s) => s.startsWith('bearer.')); if (p) return p.slice(7); }
    try { const u = new URL(req.url, 'http://x'); return u.searchParams.get('token'); } catch { return null; }
  }

  /** Express middleware factory. */
  require(minRole = 'viewer') {
    return (req, res, next) => {
      const who = this.identify(this.tokenFromReq(req));
      if (!who) return res.status(401).json({ error: 'authentication required (Bearer token)' });
      if (ROLE_RANK[who.role] < ROLE_RANK[minRole]) return res.status(403).json({ error: `requires role ${minRole}` });
      req.user = who; next();
    };
  }
}

/** Append-only JSONL audit trail with a hash chain (tamper evidence). */
class AuditLog {
  constructor(dir) {
    this.file = dir ? path.join(dir, 'audit.jsonl') : null;
    this.mem = []; this.prev = '0'.repeat(64);
    if (this.file) {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(this.file)) {
        const lines = fs.readFileSync(this.file, 'utf8').trim().split('\n').filter(Boolean);
        const last = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
        if (last) this.prev = last.hash;
        this.mem = lines.slice(-500).map((l) => JSON.parse(l));
      }
    }
  }
  write(entry) {
    const rec = { ts: new Date().toISOString(), ...entry, prev: this.prev };
    rec.hash = crypto.createHash('sha256').update(JSON.stringify(rec)).digest('hex');
    this.prev = rec.hash;
    this.mem.push(rec); if (this.mem.length > 500) this.mem.shift();
    if (this.file) fs.appendFileSync(this.file, JSON.stringify(rec) + '\n'); // sync: preserves chain order
    return rec;
  }
  recent(n = 100) { return this.mem.slice(-n).reverse(); }
  /** Verify the hash chain of the on-disk log. */
  static verify(file) {
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
    let prev = '0'.repeat(64);
    for (let i = 0; i < lines.length; i++) {
      const rec = JSON.parse(lines[i]); const { hash, ...rest } = rec;
      if (rest.prev !== prev) return { ok: false, line: i + 1 };
      if (crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex') !== hash) return { ok: false, line: i + 1 };
      prev = hash;
    }
    return { ok: true, entries: lines.length };
  }
}

/** Fixed-window per-IP rate limiter. */
function rateLimit(perMin) {
  const hits = new Map();
  setInterval(() => hits.clear(), 60000).unref();
  return (req, res, next) => {
    const k = req.ip || req.socket.remoteAddress;
    const n = (hits.get(k) || 0) + 1; hits.set(k, n);
    if (n > perMin) return res.status(429).json({ error: 'rate limit exceeded' });
    next();
  };
}

module.exports = { Auth, AuditLog, rateLimit, ROLE_RANK };
