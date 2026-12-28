// Au doigt, l'écran est petit : chaque aide choisit entre quelques places celle qui ne couvre rien. Une boîte est [gauche, haut, droite, bas] en px.
import { Vector3 } from 'three';

const v = new Vector3(), PTS = []; for (let i = 0; i < 8; i++) PTS.push([Math.cos(i * Math.PI / 4) * .85, 0, Math.sin(i * Math.PI / 4) * .85]); for (const [x, z] of [[.4, 0], [-.4, 0], [0, .4], [0, -.4]]) PTS.push([x, 1.1, z], [x * .6, 1.95, z * .6]);   // les skis tournent pendant la conversion : un rond de leur longueur
// Boîte des points [x, y, z] posés en (o.x, o.y, o.z). null : derrière l'objectif ou hors de l'image
export function boite(P, o, cam) {
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y, z] of P) { v.set(o.x + x, o.y + y, o.z + z).project(cam); if (v.z > 1) return null; const X = (v.x * .5 + .5) * innerWidth, Y = (.5 - v.y * .5) * innerHeight; a = Math.min(a, X); c = Math.max(c, X); b = Math.min(b, Y); d = Math.max(d, Y); }
  return c > 0 && a < innerWidth && d > 0 && b < innerHeight ? [a, b, c, d] : null;
}
export const corps = (q, cam) => boite(PTS, q, cam);
const couvre = (a, b, m) => Math.max(0, Math.min(a[2], b[2] + m) - Math.max(a[0], b[0] - m)) * Math.max(0, Math.min(a[3], b[3] + m) - Math.max(a[1], b[1] - m));
// Une aide qui change de place s'éteint là où elle était et reparaît à la nouvelle, sans traverser le skieur
function paraitre(e) { e.style.transition = 'none'; e.style.opacity = 0; e.offsetWidth; e.style.transition = e.style.opacity = ''; }
// Une aide tient à sa place : elle n'en change que si une autre reste franchement meilleure (gain, en px) un instant, d'autant plus court qu'elle gêne. Du même côté et tout près, elle y glisse ; ailleurs, elle reparaît
const ATTEND = .45, REPOS = .9;   // REPOS : entre deux disparitions, pour ne jamais clignoter
export class Siege {
  constructor(e, gain) { this.e = e; this.gain = gain; this.lever(); }
  lever() { this.i = -1; this.t = this.dx = this.dy = this.part = this.repos = 0; }           // elle s'efface : la prochaine fois, elle choisira librement
  // places : [x, y, boîte, prix en px, côté] ; genes : [boîte, poids]. Rend [x, y, boîte, côté] tels qu'à l'écran
  asseoir(places, genes, dt) {
    const gene = (q) => { let c = 0; for (const [b, w] of genes) c += couvre(q, b, 3) * w * .1; return c; }, C = places.map((p) => p[3] + gene(p[2])), f = Math.exp(-dt * 8), a = places[this.i]; let k = 0; C.forEach((c, i) => { if (c < C[k]) k = i; }); this.dx *= f; this.dy *= f; this.repos -= dt;
    if (!a) this.i = k; else if (k === this.i) this.t = 0; else {
      const b = places[k], x = a[0] + this.dx - b[0], y = a[1] + this.dy - b[1], pres = a[4] === b[4] && Math.hypot(x, y) < 80, g = C[this.i] - C[k]; this.t = g > (pres ? 30 : this.gain) ? this.t + dt * Math.min(10, Math.max(1, g / 80)) : 0;
      if (this.t > ATTEND && (pres || this.repos <= 0)) { this.i = k; this.t = 0; this.dx = pres ? x : 0; this.dy = pres ? y : 0; this.part = 1e9; if (!pres) { this.repos = REPOS; paraitre(this.e); } }
    }
    const [x, y, b, , d] = places[this.i], { dx, dy } = this, q = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
    const ici = gene(q); if (this.part === 1e9) this.part = ici;   // part : gêne au départ d'un glissement, qu'on lui pardonne
    if (Math.abs(dx) + Math.abs(dy) > 2 && ici > Math.max(gene(b), this.part) + 200) { this.dx = this.dy = 0; if (this.repos <= 0) { this.repos = REPOS; paraitre(this.e); } return [x, y, b, d]; }     // en glissant elle passerait sur quelqu'un : elle y va tout de suite
    return [x + dx, y + dy, q, d];
  }
}
