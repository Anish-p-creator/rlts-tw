'use strict';
class EventEmitter {
  constructor() { this._ev = {}; }
  on(e, f) { (this._ev[e] ||= []).push(f); return this; }
  addListener(e, f) { return this.on(e, f); }
  once(e, f) { const w = (...a) => { this.off(e, w); f(...a); }; return this.on(e, w); }
  off(e, f) { this._ev[e] = (this._ev[e] || []).filter((x) => x !== f); return this; }
  removeListener(e, f) { return this.off(e, f); }
  emit(e, ...a) { const l = this._ev[e]; if (!l || !l.length) return false; for (const f of l.slice()) f(...a); return true; }
}
module.exports = { EventEmitter, default: EventEmitter };
