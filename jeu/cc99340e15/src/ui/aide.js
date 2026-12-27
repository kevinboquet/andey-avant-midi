// Aides de jeu : commandes à l'écran (H ; au doigt, ce sont les boutons de tactile.js), repère du sommet, itinéraire quand on se perd, jauge de souffle près du skieur, bon moment de la conversion à ses pieds.
import { Vector3 } from 'three';
import { T, toAlt } from '../core/constants.js';
import { angDiff, clamp, smooth } from '../core/noise.js';
import { GRIP, KICK } from '../sim/climb.js';
import { atmosUniforms } from '../render/atmosphere.js';
import { TACTILE } from '../core/ecran.js';
import { Tactile } from '../core/tactile.js';

const NB = '\u00a0', PLAQUE = 'rgba(20,28,40,.68)';
export const CSS_AIDE = `
#ui .aides{position:absolute;inset:0;opacity:0;transition:opacity .5s ease;font-weight:600;color:#fff}
#ui.pret .aides{opacity:1}#ui .aides.fini{opacity:0}
#ui:not(.joue) .repere,#ui:not(.joue) .souffle,#ui:not(.joue) .pose{visibility:hidden}
#ui .touches{position:absolute;left:0;right:0;bottom:clamp(14px,2.4vh,30px);display:flex;flex-wrap:wrap;justify-content:center;gap:8px;padding:0 16px;font-size:clamp(14px,1vw,17px);line-height:1;transition:opacity .3s ease}
#ui .touches span{display:flex;align-items:center;gap:8px;padding:6px 12px 6px 6px;border-radius:4px;background:${PLAQUE}}
#ui .touches kbd{font:inherit;box-sizing:border-box;min-width:1.9em;height:1.9em;padding:0 .5em;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;background:rgba(255,255,255,.2);transition:background .12s,color .12s}
#ui .touches kbd+kbd{margin-left:-4px}
#ui .touches .utile kbd{background:#ffc247;color:#18202b}
#ui .touches kbd.bas,#ui .touches .utile kbd.bas{background:#fff;color:#18202b}
#ui .touches .esp.utile kbd.bas{background:#ffc247}
@media (max-width:1179px){#ui .touches .r,#ui .touches .f,#ui .touches .m{display:none}}
#ui .touches.cache span:not(.h){display:none}#ui .touches.cache.loin{opacity:0}
#ui .repere{position:absolute;left:0;top:0;opacity:0;transition:opacity .4s ease;will-change:transform;white-space:nowrap;font-size:clamp(14px,1vw,17px);line-height:1.2}
#ui .repere.vu{opacity:1}
#ui .repere div{position:absolute;bottom:22px;left:0;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:4px;background:${PLAQUE}}
#ui .repere.libre::after{content:'';position:absolute;left:-1px;bottom:0;width:2px;height:22px;background:${PLAQUE}}
#ui .repere svg{width:.85em;height:.85em;fill:currentColor;flex:none}
#ui .repere i{font-style:normal;font-weight:500}#ui .repere i:empty{display:none}
#ui .repere.droite svg{order:3}
#ui .voie div{background:#ffc247;color:#18202b}#ui .voie::after{background:#ffc247}
#ui .souffle{position:absolute;left:0;top:0;opacity:0;transition:opacity .35s ease;will-change:transform}
#ui .souffle.vu{opacity:1}
#ui .souffle svg{position:absolute;left:0;top:-38px;width:26px;height:76px;overflow:visible;fill:none}
#ui .souffle b{position:absolute;left:30px;top:0;transform:translateY(-50%);font-weight:600;font-size:clamp(14px,1vw,17px);line-height:1;padding:6px 9px;border-radius:4px;background:${PLAQUE};opacity:0;transition:opacity .3s ease;white-space:nowrap}
#ui .souffle.nom b{opacity:1}
#ui .pose{position:absolute;left:0;top:0;opacity:0;transition:opacity .16s ease;will-change:transform}
#ui .pose.vu{opacity:1}
#ui .pose>i{position:absolute;left:-80px;top:0;width:160px;height:12px;border-radius:6px;background:${PLAQUE}}
#ui .pose>i>i{position:absolute;top:2px;bottom:2px;border-radius:4px;background:#ffc247}
#ui .pose>i>u{position:absolute;left:-2px;top:-5px;width:4px;height:22px;border-radius:2px;background:#fff;box-shadow:0 0 0 1.5px rgba(20,28,40,.68)}
#ui .pose b{position:absolute;left:0;top:24px;transform:translateX(-50%);font-weight:600;font-size:clamp(14px,1vw,17px);line-height:1;padding:6px 10px;border-radius:4px;background:${PLAQUE};white-space:nowrap}
#ui .pose.la b{background:#ffc247;color:#18202b}
#ui .pose.bon>i>i{background:#7fd99a}#ui .pose.bon b{background:#7fd99a;color:#18202b}
#ui .pose.rate b{background:#ff7a59;color:#18202b}
#ui.tactile .souffle b{white-space:normal;width:max-content;max-width:5.4em;line-height:1.15}
#ui.tactile .souffle.inverse svg{left:-26px;transform:scaleX(-1)}#ui.tactile .souffle.inverse b{left:auto;right:30px;text-align:right}`;

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; parent.append(e); return e; };
const GLYPHE = { haut: 'M6 1 11.5 11H.5Z', bas: 'M6 11 .5 1h11Z', gauche: 'M1 6 11 .5v11Z', droite: 'M11 6 1 11.5V.5Z' };
const FIN = KICK.land + .3;                                         // bout de la jauge de conversion, en secondes : la fenêtre la plus large y tient
const ARC = 'M4 4Q24 38 4 72';                                    // arc à droite du skieur, de haut en bas

export class Aide {
  constructor(ctx) {
    this.ctx = ctx; this.world = ctx.world; this.v = new Vector3(); const r = this.root = el('div', 'aides', ctx.uiRoot); this.k = {}; this.on = true;
    this.tactile = TACTILE ? ctx.tactile = new Tactile(ctx, r) : null; this.place = this.tactile?.cadre;
    if (!TACTILE) this.bar = el('div', 'touches', r);
    if (!TACTILE) for (const [id, caps] of [['tour', ['←', '→']], ['haut', ['↑']], ['bas', ['↓']], ['esp', ['Espace']], ['e', ['E']], ['r', ['R']], ['f', ['F']], ['m', ['M']], ['h', ['H']]]) {
      const s = el('span', id, this.bar), c = caps.map((t) => { const q = el('kbd', '', s); q.textContent = t; return q; }), t = document.createTextNode(''); s.append(t); this.k[id] = { s, c, t };
    }
    if (!TACTILE) { this.mot('r', 'Recommencer'); this.mot('f', 'Film'); this.mot('m', 'Son'); }
    this.but = this._repere(''); this.voie = this._repere('voie');
    this.arc = el('div', 'souffle', r, `<svg viewBox="0 0 26 76" aria-hidden="true"><path d="${ARC}" stroke="rgba(20,28,40,.62)" stroke-width="9" stroke-linecap="round"/><path class="p" d="${ARC}" stroke="#ff7a59" stroke-width="5" pathLength="100"/><path class="v" d="${ARC}" stroke="#fff" stroke-width="5" pathLength="100"/></svg><b>Souffle</b>`);
    this.plein = this.arc.querySelector('.v'); this.perdu = this.arc.querySelector('.p');
    this.geste = el('div', 'pose', r, '<i><i></i><u></u></i><b></b>'); this.zone = this.geste.querySelector('i>i'); this.trait = this.geste.querySelector('u'); this.dit = this.geste.querySelector('b');
    if (!TACTILE) { let c = null; try { c = localStorage.getItem('andey.commandes'); } catch {} this.montrer(c !== 'non'); } this.reset();
  }
  _repere(cls) { const e = el('div', 'repere ' + cls, this.root), d = el('div', '', e, `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${GLYPHE.haut}"/></svg><span></span><i></i>`); return { e, d, g: d.querySelector('path'), n: d.querySelector('span'), i: d.querySelector('i'), x: NaN, y: 0, side: 0 }; }
  reset() { this.vieux = 1; this.plus = 0; this.nom = 0; this.egare = false; this.sec = 0; this.but.x = this.voie.x = NaN; this.leve = false; this.verdict = 0; }
  montrer(v) { this.on = v; this.bar.classList.toggle('cache', !v); this.mot('h', v ? 'Masquer' : 'Commandes'); this.loin = 4; this.bar.classList.remove('loin'); }
  basculer() { if (this.root._fini || TACTILE) return; this.montrer(!this.on); try { localStorage.setItem('andey.commandes', this.on ? 'oui' : 'non'); } catch {} }
  mot(id, t) { const k = this.k[id]; if (k.m !== t) { k.m = t; k.t.data = t; } }
  utile(id, v) { const k = this.k[id]; if (k.u !== v) { k.u = v; k.s.classList.toggle('utile', v); } }
  bas(id, i, v) { const c = this.k[id].c[i]; if (c._b !== v) { c._b = v; c.classList.toggle('bas', v); } }
  classe(e, c, v) { const k = '_' + c; if (e[k] !== v) { e[k] = v; e.classList.toggle(c, v); } }

  update(dt, g, cam) {
    const fin = g.phase === 'end' || g.phase === 'summit', p = g.player; this.classe(this.root, 'fini', fin); this.tactile?.montrer(!fin);   // rien à l'écran pendant les dix secondes de calme au sommet
    if (g.phase !== 'end') { this.commandes(dt, g, p); this.reperes(dt, g, p, cam, fin); this.conversion(dt, p, cam); this.souffle(dt, g, p, cam); }
  }
  commandes(dt, g, p) {
    if (!this.on) { if (this.loin > 0) { this.loin -= dt; if (this.loin <= 0) this.bar.classList.add('loin'); } return; }
    const s = this.ctx.input?.state || {}, desc = g.phase === 'descent', foot = p.mode === 'foot', kick = p.action === 'kick' && !p.kickEasy && p.kickSet === null, pose = kick && p.at >= KICK.land - p.kickWin - .1 && p.at <= KICK.land + p.kickWin;   // le signal arrive un temps de réaction avant la fenêtre
    if (!TACTILE) { this.bas('tour', 0, !!s.left); this.bas('tour', 1, !!s.right); this.bas('haut', 0, !!s.up); this.bas('bas', 0, !!s.down); this.bas('esp', 0, !!s.space); this.bas('e', 0, !!s.e);
      this.mot('tour', 'Tourner'); this.mot('haut', 'Accélérer'); this.mot('bas', desc && !foot ? 'Freiner' : 'Souffler'); this.mot('e', foot ? 'Rechausser' : 'Déchausser'); this.mot('esp', kick ? this.consigne(p, pose) : desc ? 'Sauter' : 'Conversion');
      this.k.esp.s.style.display = foot ? 'none' : ''; }
    // La touche utile sur le moment : souffler, reposer le ski, déchausser sur les cailloux ou quand les peaux ne tiennent plus, rechausser sur une neige qui porte
    const pente = Math.hypot(p.nx, p.nz), sol = p.type === T.GRASS || p.type === T.ROCK, tient = desc || (pente < .8 && p.slope * 57.3 < GRIP[p.type]);
    const e = foot ? !sol && p.type !== T.WATER && tient : desc ? sol && p.speed < 1.5 : p.type === T.ROCK || pente > .95;   // à la montée, les peaux vont plus vite que la marche sur l'herbe
    this.sec = p.action ? 0 : clamp(this.sec + (e ? dt * (!foot && pente > .95 ? 2.5 : 1) : -dt * 2), 0, 3.3);
    const uBas = (!desc || foot) && p.breath < .25 && p.action !== 'rest'; if (TACTILE) return this.tactile.update(desc, foot, kick ? this.consigne(p, pose) : '', pose, uBas, this.sec > 3 && e);
    this.utile('bas', uBas); this.utile('esp', pose); this.utile('e', this.sec > 3 && e);
  }
  // Deux façons de poser le ski : relâcher la barre tenue, ou l'appuyer une seconde fois si elle est déjà relâchée
  consigne(p, pose) { return p.kickHeld ? (pose ? 'Relâcher !' : 'Maintenir') : pose ? 'Appuyer !' : 'Attendre'; }
  // Le trait avance avec le ski qui pivote ; poser le ski quand il est dans la zone jaune. Elle est à l'échelle de la vraie fenêtre : large au calme, étroite à bout de souffle, en forçant ou sur la glace
  conversion(dt, p, cam) {
    const kick = p.action === 'kick' && !p.kickEasy, e = this.geste;
    if (kick) {
      const w = p.kickWin, bon = p.kickSet !== null, at = bon ? p.kickSet : p.at, pose = !bon && at >= KICK.land - w - .1; this.leve = true; this.verdict = 0;
      if (this._w !== w) { this._w = w; this.zone.style.left = `${((KICK.land - w) / FIN * 100).toFixed(1)}%`; this.zone.style.width = `${(2 * w / FIN * 100).toFixed(1)}%`; }
      this.classe(e, 'bon', bon); this.classe(e, 'la', pose); this.classe(e, 'rate', false); this.dire(bon ? 'Bien posé' : this.consigne(p, pose)); this.trait.style.transform = `translateX(${(clamp(at / FIN) * 160).toFixed(1)}px)`;
    } else if (this.leve) { this.leve = false; if (p.action === 'slip') { this.verdict = 1.6; this.classe(e, 'la', false); this.classe(e, 'rate', true); this.dire(p.kickSet !== null && p.kickSet < KICK.land ? 'Trop tôt' : 'Trop tard'); this.trait.style.transform = `translateX(${(clamp((p.kickSet ?? FIN) / FIN) * 160).toFixed(1)}px)`; } }
    this.verdict = Math.max(0, this.verdict - dt); const vu = kick || this.verdict > 0; this.classe(e, 'vu', vu); if (!vu) return;
    const q = this.v.set(p.x, p.y, p.z).project(cam), c = this.place;    // au doigt : entre les deux blocs de boutons, au ras du bas
    this.py = Math.min((.5 - q.y * .5) * innerHeight + 26, innerHeight - (c ? c.b + 60 : 130)); e.style.transform = `translate3d(${clamp((q.x * .5 + .5) * innerWidth, c ? c.mg + 92 : 96, c ? c.md - 92 : innerWidth - 96).toFixed(1)}px,${this.py.toFixed(1)}px,0)`;
  }
  dire(t) { if (this._d !== t) { this._d = t; this.dit.textContent = t; } }
  reperes(dt, g, p, cam, fin) {
    const w = this.world, desc = g.phase === 'descent', b = desc ? w.start : w.summit, nr = w.nearRoute(p.x, p.z), alt = g.alt();
    const d = Math.round((toAlt(w.hf.height(b.x, b.z)) - alt) / 10) * 10, sens = d > 0 || (!d && !desc) ? 'haut' : 'bas', cle = `${desc ? 'Voiture' : 'Andey'}|${d ? `${Math.abs(d)}${NB}m plus ${sens}` : ''}|${innerWidth}`;
    if (this._r !== cle) { this._r = cle; const [n, i] = cle.split('|'); this.but.n.textContent = n; this.but.i.textContent = i; this.but.w = this.but.d.offsetWidth / 2; this.voie.w = 0; }
    const V = w.vierge; if (desc) this.poser(dt, this.but, b.x, w.hf.height(b.x, b.z) + 1.6, b.z, p, cam, sens, !fin); else { this.but.pres = Math.hypot(V.x - p.x, V.z - p.z) < 75; this.poser(dt, this.but, V.x, V.y + V.h + .3, V.z, p, cam, sens, !fin); }   // à la montée, juste au-dessus de la tête de la Vierge
    // Itinéraire : dans le brouillard (tant que l'oeil n'en est pas sorti), ou dès qu'on s'écarte assez pour croiser la plaque à vent (son bord est à 15 u de la trace)
    const fog = smooth(1420, 1460, alt) * (1 - smooth(1560, 1610, alt)) * (1 - atmosUniforms.uTrou.value.y); this.egare = fog > (this.egare ? .25 : .5) || nr.d > (this.egare ? 7 : 12);
    const q = w.onRoute(clamp(nr.s + (desc ? -34 : 26), 0, w.routeLen)); if (!this.voie.w) { this.voie.n.textContent = 'Itinéraire'; this.voie.w = this.voie.d.offsetWidth / 2; }
    this.poser(dt, this.voie, q.x, w.hf.height(q.x, q.z) + 1.2, q.z, p, cam, 'bas', !fin && this.egare);
  }
  // Accroche un repère à un point du monde ; hors champ, il glisse au bord de l'écran du côté où il faut tourner
  poser(dt, m, x, y, z, p, cam, sens, vu) {
    this.classe(m.e, 'vu', vu); if (!vu) { m.x = NaN; return; }
    const W = innerWidth, H = innerHeight, e = cam.matrixWorld.elements, yaw = Math.atan2(-e[8], e[10]), rel = angDiff(Math.atan2(x - cam.position.x, -(z - cam.position.z)), yaw), v = this.v.set(x, y, z).project(cam), devant = Math.abs(rel) < 1.3;
    let side = 0, sx = (v.x * .5 + .5) * W, sy = (.5 - v.y * .5) * H; if (!devant || sx < W * .07 || sx > W * .93) { side = rel < 0 ? -1 : 1; if (m.side === -side && Math.abs(rel) > 2.7) side = m.side; }
    const c = this.place, G = (c ? Math.max(12, c.g) : 18) + m.w, R = W - (c ? Math.max(12, c.d) : 18) - m.w, bas = H * (m === this.voie ? .6 : .34);    // au doigt : hors de l'encoche, sous les petits boutons, au-dessus du bloc de droite
    const haut = m === this.voie ? .3 : .17; const libre = !side && sx > G && sx < R; sx = side ? (side < 0 ? G : R) : clamp(sx, G, R); if (side && !devant) sy = H * .36; const y0 = sy; sy = c ? clamp(sy, Math.max(H * haut, c.mp + 64), Math.max(c.mp + 64, Math.min(bas, c.mh + 16))) : clamp(sy, Math.max(H * haut, 144), bas);
    if (m === this.voie) { const q = v.set(p.x, p.y + 2.1, p.z).project(cam); if (Math.abs((q.x * .5 + .5) * W - sx) < m.w + 40) sy = Math.min(sy, (.5 - q.y * .5) * H - 6); if (Math.abs(this.but.x - sx) < this.but.w + m.w + 12) sy = Math.max(sy, this.but.y + 54); }   // jamais l'un sur l'autre
    if (m === this.but && sens !== 'bas' && m.pres && libre && sy > y0 + 2 && sy < y0 + H * .3) sx += (sx < W / 2 ? 1 : -1) * (m.w + 18);   // de près, si le haut de l'écran le repousse sur la statue, il se range à côté d'elle
    this.classe(m.e, 'libre', libre && Math.abs(sy - y0) < 2);
    if (!(Math.abs(sx - m.x) < W * .3)) { m.x = sx; m.y = sy; } else { const k = 1 - Math.exp(-dt * (side ? 9 : 16)); m.x += (sx - m.x) * k; m.y += (sy - m.y) * k; }
    if (m.side !== side || m.s !== sens) { m.side = side; m.s = sens; m.g.setAttribute('d', GLYPHE[side < 0 ? 'gauche' : side > 0 ? 'droite' : sens]); this.classe(m.e, 'droite', side > 0); }
    m.e.style.transform = `translate3d(${m.x.toFixed(1)}px,${m.y.toFixed(1)}px,0)`;
  }
  souffle(dt, g, p, cam) {
    const b = clamp(p.breath), effort = this.ctx.input?.state.up && g.phase === 'climb'; this.vieux = b >= this.vieux ? b : Math.max(b, this.vieux - dt * .16);   // trace orange de ce qu'on vient de perdre
    this.plus = b < .97 || effort ? 1.2 : Math.max(0, this.plus - dt); const vu = this.plus > 0 && g.phase !== 'summit'; this.classe(this.arc, 'vu', vu);
    if (vu) this.nom += dt; this.classe(this.arc, 'nom', this.nom < 7 || b < .3 || p.action === 'rest');
    const t = p.action === 'rest' ? 'À bout de souffle' : 'Souffle'; if (this._t !== t) { this._t = t; this.arc.lastElementChild.textContent = t; }
    const n = (b * 100).toFixed(1), o = (this.vieux * 100).toFixed(1), col = b < .2 ? '#ff5a3c' : b < .4 ? '#ffc247' : '#fff';
    if (this._n !== n) { this._n = n; this.plein.style.strokeDasharray = `${n} 200`; this.plein.style.strokeDashoffset = n - 100; this.plein.style.visibility = b < .01 ? 'hidden' : ''; } if (this._o !== o) { this._o = o; this.perdu.style.strokeDasharray = `${o} 200`; this.perdu.style.strokeDashoffset = o - 100; this.perdu.style.visibility = this.vieux < .01 ? 'hidden' : ''; } if (this._c !== col) { this._c = col; this.plein.style.stroke = col; }
    if (!vu) return;
    const q = this.v.set(p.x, p.y + .9, p.z), h = innerHeight / (2 * Math.tan(cam.fov * Math.PI / 360) * Math.max(1, cam.position.distanceTo(q))); q.project(cam);   // h : pixels par unité à la distance du skieur
    const c = this.place, y = Math.min((.5 - q.y * .5) * innerHeight - (c ? 14 : 0), this.geste._vu ? this.py - 48 : 1e4), x = (q.x * .5 + .5) * innerWidth, inv = !!c && x + h * .75 + (this.arc._inverse ? 138 : 124) > c.md; if (c) this.classe(this.arc, 'inverse', inv);   // au doigt : à gauche du skieur quand le bloc de droite est trop près
    this.arc.style.transform = `translate3d(${(inv ? x - h * .75 - 10 : x + h * .75 + 10).toFixed(1)}px,${y.toFixed(1)}px,0)`;    // au doigt le skieur est petit : l'arc remonte ; il laisse toujours la jauge de conversion à ses pieds
  }
}
