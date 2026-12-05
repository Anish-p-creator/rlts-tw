'use strict';
const fs = require('fs');
const path = require('path');

class Topology {
  constructor(def) {
    this.nodes = def.nodes.map((n) => ({ ...n }));
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.edges = def.edges.map(([from, to, type]) => ({ from, to, type }));
    this.adj = new Map(this.nodes.map((n) => [n.id, []]));
    for (const e of this.edges) {
      this.adj.get(e.from).push({ id: e.to, type: e.type, dir: 'out' });
      this.adj.get(e.to).push({ id: e.from, type: e.type, dir: 'in' });
    }
  }
  static load(file) {
    const f = file || path.join(__dirname, '../../config/topology.json');
    return new Topology(JSON.parse(fs.readFileSync(f, 'utf8')));
  }
  ids() { return this.nodes.map((n) => n.id); }
  neighbors(id) { return this.adj.get(id) || []; }
  gateways() { return this.nodes.filter((n) => n.type === 'gateway'); }
  containers() { return this.nodes.filter((n) => n.container); }
  zoneOf(id) { return this.byId.get(id)?.zone; }
}
module.exports = { Topology };
