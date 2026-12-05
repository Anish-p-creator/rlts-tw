'use strict';
const ERR = /\b(error|exception|severe|fatal|failed|failure|denied|refused|oom|panic|crash(ed)?|no space left|timed? ?out|unreachable|deadlock)\b/i;
const WARN = /\b(warn(ing)?|retry(ing)?|slow|degraded|deprecated|high|exceeded|backlog|dropp?ed)\b/i;
function classify(line, stream) {
  if (ERR.test(line)) return 'err';
  if (WARN.test(line)) return 'warn';
  return stream === 'stderr' ? 'warn' : 'ok';
}
module.exports = { classify };
