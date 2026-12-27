// Complète une partie trop courte : un pilote reprend une copie de la partie là où elle en est, sans rendu, par petites tranches.
import { mulberry } from '../core/noise.js';
import { SNOW } from '../core/constants.js';
import { Pilot } from '../sim/pilots.js';
import { mobiles } from './lecteur.js';

const DT = 1 / 120, H = SNOW.h, TOUR = 40;                                      // TOUR : la fonte de la copie fait le tour des lignes en 40 s de jeu au lieu de 1,6
// Copie profonde qui garde les classes et les liens internes. vu : ce qui est partagé (monde, tableaux fixes)
function double(v, vu) {
  if (v === null || typeof v !== 'object') return v; if (vu.has(v)) return vu.get(v); let c;
  if (ArrayBuffer.isView(v)) { c = v.slice(); vu.set(v, c); return c; } if (Array.isArray(v)) { c = new Array(v.length); vu.set(v, c); for (let i = 0; i < v.length; i++) c[i] = double(v[i], vu); return c; }
  if (v instanceof Map) { c = new Map(); vu.set(v, c); for (const [a, b] of v) c.set(double(a, vu), double(b, vu)); return c; } if (v instanceof Set) { c = new Set(); vu.set(v, c); for (const a of v) c.add(double(a, vu)); return c; }
  c = Object.create(Object.getPrototypeOf(v)); vu.set(v, c); for (const k of Object.keys(v)) c[k] = k === 'rnd' && typeof v[k] === 'function' ? mulberry(1877) : double(v[k], vu); return c;
}
export function copier(game) {
  const s = game.snow, vu = new Map([[game.world, game.world]]), m = new Set(mobiles(s)); for (const k of Object.keys(s)) if (s[k] && typeof s[k] === 'object' && !m.has(k) && k !== 'release' && k !== 'dirty') vu.set(s[k], s[k]);
  if (game.guide) for (const k of ['up', 'dn']) if (game.guide[k]) vu.set(game.guide[k], game.guide[k]);                          // le papi ne change jamais ses lignes
  const g = double(game, vu); g.noRecord = true; g.events.length = 0; g.snow.dirty = []; return g;
}
// Fonte grossière : même calcul, cinq fois moins souvent. À défaut des rouages attendus, le pas normal
function fondre(s, dt, clock) {
  if (!s._melt || !s._encode || !s._acc) { s.step(dt, clock); s.dirty.length = 0; return; }
  s.clock = clock; for (let j = 0; j < H; j++) s._acc[j] += dt; const a = s._row, b = Math.min(H, a + Math.max(1, Math.ceil(H * dt / TOUR))); s._melt(a, b); s._encode(a, b); s._row = b >= H ? 0 : b; if (s.release && !s.release.done) s._slide(dt); s.dirty.length = 0;
}
// Générateur : rend la main tous les 24 pas. Fini quand la voiture est atteinte (ou au bout de max secondes)
export function* completer(game, journal, style = 'optimal', max = 620) {
  const g = copier(game), pil = new Pilot(g, style), inp = { spaceEdge: false, eEdge: false }, fin = g.time + max; let ps = false, pe = false, dette = 0;
  for (let i = 1; g.time < fin; i++) {
    const vite = g.phase === 'climb' && g.player.action !== 'kick' ? 4 : 2, k = pil.keys(DT * vite); Object.assign(inp, k); inp.spaceEdge = k.space && !ps; inp.eEdge = k.e && !pe; ps = k.space; pe = k.e;
    for (let q = 0; q < vite; q++) { g.step(DT, inp); inp.spaceEdge = inp.eEdge = false; } dette += DT * vite; if (dette > .1) { if (g.running) fondre(g.snow, dette, g.clock); dette = 0; }
    journal.noter(DT * vite, g); g.events.length = 0; if (g.phase === 'end' && journal.apres > 5) break; if (i % 12 === 0) yield g;
  }
  journal.achever(); return g;
}
