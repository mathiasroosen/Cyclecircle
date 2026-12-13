// Vrij rondrijden: wegennet met kruispunten, keuze bij elke afslag
import { makePath } from './route.js';

export class FreeRide {
  // d = data met nodes/edges, ground(x,z) = hoogte, startNode = index
  constructor(d, startNode, ground, coords) {
    this.d = d; this.ground = ground;
    this.E = d.edges.map((e, i) => ({ ...e, i, pts: coords ? coords[i] : e.p.map(q => [q[0], q[1]]), len: 0 }));
    for (const e of this.E) { let L = 0; for (let k = 1; k < e.pts.length; k++) L += Math.hypot(e.pts[k][0] - e.pts[k - 1][0], e.pts[k][1] - e.pts[k - 1][1]); e.len = L; }
    this.adj = d.nodes.map(() => []);
    this.E.forEach(e => { this.adj[e.a].push({ e, dir: 1 }); this.adj[e.b].push({ e, dir: -1 }); });
    // start: langste weg vanaf het startpunt
    const opts = this.adj[startNode].slice().sort((a, b) => b.e.len - a.e.len);
    this.segs = [opts[0]];
    this.choice = null; // gekozen vervolg bij het volgende kruispunt
    this.extend();
    this.rebuild();
  }
  endNode(s) { return s.dir > 0 ? s.e.b : s.e.a; }
  segPts(s) { return s.dir > 0 ? s.e.pts : s.e.pts.slice().reverse(); }
  heading(pts, fromEnd) {
    const n = pts.length; if (n < 2) return 0;
    let a, b;
    if (fromEnd) { b = pts[n - 1]; a = pts[Math.max(0, n - 5)]; } else { a = pts[0]; b = pts[Math.min(n - 1, 4)]; }
    return Math.atan2(b[0] - a[0], b[1] - a[1]);
  }
  // mogelijke afslagen aan het einde van segment s, met hoek t.o.v. rijrichting
  options(s) {
    const node = this.endNode(s), hin = this.heading(this.segPts(s), true);
    let list = this.adj[node].filter(o => !(o.e === s.e && o.dir === -s.dir));
    if (!list.length) list = [{ e: s.e, dir: -s.dir }]; // doodlopend: keren
    return list.map(o => {
      let d = this.heading(this.segPts(o), false) - hin; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      return { ...o, ang: d, name: o.e.n };
    }).sort((a, b) => a.ang - b.ang);
  }
  straightest(s) { return this.options(s).reduce((m, o) => Math.abs(o.ang) < Math.abs(m.ang) ? o : m); }
  // zorg dat er altijd minstens 250 m weg voor de renner ligt
  extend() {
    let ahead = 0; for (let k = 1; k < this.segs.length; k++) ahead += this.segs[k].e.len;
    while (this.segs.length < 2 || ahead < 250) { const n = this.straightest(this.segs[this.segs.length - 1]); this.segs.push(n); ahead += n.e.len; if (this.segs.length > 40) break; }
  }
  rebuild() {
    const pts = [], names = [];
    this.segs.forEach((s, k) => { const p = this.segPts(s); (k ? p.slice(1) : p).forEach(q => { pts.push([q[0], q[1]]); names.push(s.e.n); }); });
    const h = pts.map(p => this.ground(p[0], p[1]));
    for (let it = 0; it < 3; it++) for (let i = 1; i < h.length - 1; i++) h[i] = (h[i - 1] + 2 * h[i] + h[i + 1]) / 4;
    this.route = makePath(pts, h, names, this.d);
    // afstand tot einde van het eerste segment
    this.segEnd = []; let acc = 0; this.segs.forEach((s, k) => { acc += s.e.len; this.segEnd.push(acc); });
  }
  // Na elke frame: oude stukken wegknippen. Geeft het aantal meter terug dat van dist af moet.
  update(dist) {
    let shift = 0;
    // huidig segment = eerste segment waarvan het einde voorbij dist ligt
    while (this.segs.length > 2 && dist - shift > this.segEnd[0] + 60) {
      const s = this.segs.shift(); shift += s.e.len; this.segEnd = this.segEnd.slice(1).map(v => v - s.e.len);
    }
    const before = this.segs.length; this.extend();
    if (shift || this.segs.length !== before) this.rebuild();
    return shift;
  }
  // het eerstvolgende kruispunt voor de renner
  next(dist) {
    let k = this.segEnd.findIndex(v => v > dist); if (k < 0) k = this.segs.length - 1;
    if (k >= this.segs.length - 1) return null;
    return { k, at: this.segEnd[k] - dist, opts: this.options(this.segs[k]), chosen: this.segs[k + 1] };
  }
  choose(k, opt) {
    this.segs = this.segs.slice(0, k + 1); this.segs.push({ e: opt.e, dir: opt.dir });
    this.extend(); this.rebuild();
  }
}
