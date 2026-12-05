'use strict';
/**
 * Streaming PHI / secret redaction applied to every log line *before* it is
 * stored, mined or sent to any client. Patterns target HIPAA identifiers and
 * Indian DPDP-relevant identifiers (Aadhaar, Indian mobile numbers) plus
 * credentials that commonly leak into logs.
 */
const RULES = [
  { type: 'SECRET', re: /\b(pass(word|wd)?|pwd|secret|token|api[_-]?key)\b(\s*[:=]\s*|\s+)(\*{0,3}\s*\(?)[^\s,;)]+\)?/gi,
    rep: (m, k) => `${k}=[REDACTED:SECRET]` },
  { type: 'SECRET', re: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/g, rep: 'Bearer [REDACTED:SECRET]' },
  { type: 'MRN', re: /\b(MRN|UHID|IPNO|patient[_ ]?id)\s*[:#=-]?\s*[A-Z]{0,3}\d{5,12}\b/gi, rep: (m, k) => `${k}:[REDACTED:MRN]` },
  { type: 'AADHAAR', re: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, rep: '[REDACTED:AADHAAR]' },
  { type: 'EMAIL', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, rep: '[REDACTED:EMAIL]' },
  { type: 'PHONE', re: /(?<![\w.])(?:\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?![\w.])/g, rep: '[REDACTED:PHONE]' },
  { type: 'PHONE', re: /(?<![\w.])\+?1?[ -]?\(?\d{3}\)?[ -]\d{3}-\d{4}(?![\w.])/g, rep: '[REDACTED:PHONE]' },
  { type: 'DOB', re: /\b(dob|date of birth|birth[_ ]?date)\s*[:=]?\s*\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/gi, rep: (m, k) => `${k}:[REDACTED:DOB]` },
  { type: 'NAME', re: /\b(patient|pt|nurse|dr|doctor|staff|name)(\s*[:=]\s*|\s+)((?:Mr|Mrs|Ms|Dr)\.?\s+)?[A-Z][a-z]{1,20}(?:\s[A-Z][a-z]{1,20}){1,2}\b/g,
    rep: (m, k, sep) => `${k}${sep}[REDACTED:NAME]` },
];

class Redactor {
  constructor({ enabled = true, redactIps = false } = {}) {
    this.enabled = enabled;
    this.rules = RULES.slice();
    if (redactIps) this.rules.push({ type: 'IP', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, rep: '[REDACTED:IP]' });
    this.counts = {};
  }
  redact(line) {
    if (!this.enabled || typeof line !== 'string') return { text: line, hits: 0 };
    let text = line, hits = 0;
    for (const r of this.rules) {
      text = text.replace(r.re, (...args) => {
        hits++; this.counts[r.type] = (this.counts[r.type] || 0) + 1;
        return typeof r.rep === 'function' ? r.rep(...args) : r.rep;
      });
    }
    return { text, hits };
  }
}

module.exports = { Redactor };
