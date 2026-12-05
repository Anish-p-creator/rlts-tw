'use strict';
/** Fixed-capacity ring buffer with array snapshot. */
class Ring {
  constructor(cap) { this.cap = cap; this.buf = new Array(cap); this.n = 0; this.i = 0; }
  push(x) { this.buf[this.i] = x; this.i = (this.i + 1) % this.cap; if (this.n < this.cap) this.n++; }
  get length() { return this.n; }
  last(k = 1) { // k-th most recent (1 = newest)
    if (k > this.n) return undefined;
    return this.buf[(this.i - k + this.cap * 2) % this.cap];
  }
  /** Oldest → newest. Optionally only the window [from, to) counted from newest offsets. */
  toArray() {
    const out = new Array(this.n);
    const start = (this.i - this.n + this.cap) % this.cap;
    for (let k = 0; k < this.n; k++) out[k] = this.buf[(start + k) % this.cap];
    return out;
  }
  /** Elements excluding the newest `skip` ones, at most `count` of them (oldest→newest). */
  slice(skip, count) {
    const avail = Math.max(0, this.n - skip);
    const m = Math.min(avail, count);
    const out = new Array(m);
    for (let k = 0; k < m; k++) out[m - 1 - k] = this.last(skip + 1 + k);
    return out;
  }
  clear() { this.n = 0; this.i = 0; }
}
module.exports = { Ring };
