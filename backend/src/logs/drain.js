'use strict';
/**
 * Online log template mining after Drain (He et al., ICWS 2017):
 * a fixed-depth parse tree keyed by token count and leading tokens, with
 * token-similarity clustering at the leaves. Variable fields are masked first.
 */
const MASKS = [
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>'],
  [/\b(?:[0-9A-F]{2}:){5}[0-9A-F]{2}\b/gi, '<MAC>'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '<IP>'],
  [/\b0x[0-9a-f]+\b/gi, '<HEX>'],
  [/\[REDACTED:[A-Z_]+\]/g, '<PHI>'],
  [/\b\d+(?:\.\d+)?(?:ms|s|MB|KB|GB|%|m)?\b/g, '<NUM>'],
];

function preprocess(line) {
  let s = line;
  for (const [re, rep] of MASKS) s = s.replace(re, rep);
  return s.trim().split(/\s+/).filter(Boolean);
}

class Drain {
  constructor({ depth = 4, st = 0.5, maxChildren = 100 } = {}) {
    this.depth = Math.max(3, depth);
    this.st = st;
    this.maxChildren = maxChildren;
    this.root = new Map();
    this.clusters = [];
  }

  _sim(tpl, toks) {
    let same = 0, params = 0;
    for (let i = 0; i < tpl.length; i++) {
      if (tpl[i] === '<*>') { params++; continue; }
      if (tpl[i] === toks[i]) same++;
    }
    return { sim: same / tpl.length, params };
  }

  /** Returns {id, template, isNew, size}. */
  add(line) {
    const toks = preprocess(line);
    if (!toks.length) return null;
    let node = this.root;
    const lenKey = 'L' + toks.length;
    if (!node.has(lenKey)) node.set(lenKey, new Map());
    node = node.get(lenKey);
    const lim = Math.min(this.depth - 2, toks.length);
    for (let d = 0; d < lim; d++) {
      let key = /\d/.test(toks[d]) ? '<*>' : toks[d];
      if (!node.has(key)) {
        if (node.size >= this.maxChildren) key = '<*>';
        if (!node.has(key)) node.set(key, d === lim - 1 ? [] : new Map());
      }
      node = node.get(key);
    }
    const leaf = Array.isArray(node) ? node : (node.__leaf ||= []);
    let best = null, bestSim = -1, bestParams = -1;
    for (const c of leaf) {
      const { sim, params } = this._sim(c.tokens, toks);
      if (sim > bestSim || (sim === bestSim && params > bestParams)) { best = c; bestSim = sim; bestParams = params; }
    }
    if (best && bestSim >= this.st) {
      for (let i = 0; i < toks.length; i++) if (best.tokens[i] !== toks[i]) best.tokens[i] = '<*>';
      best.size++;
      return { id: best.id, template: best.tokens.join(' '), isNew: false, size: best.size };
    }
    const c = { id: this.clusters.length + 1, tokens: toks.slice(), size: 1 };
    leaf.push(c); this.clusters.push(c);
    return { id: c.id, template: c.tokens.join(' '), isNew: true, size: 1 };
  }

  templates() { return this.clusters.map((c) => ({ id: c.id, template: c.tokens.join(' '), size: c.size })); }
}

module.exports = { Drain, preprocess };
