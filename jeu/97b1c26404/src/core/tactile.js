// Commandes au doigt (téléphone en paysage). Les boutons sont l'aide : chacun porte son dessin et son mot.
//   Pouce gauche : gauche | droite, on glisse de l'une à l'autre sans se lever.   Pouce droit : accélérer | souffler (ou freiner), de même, et la conversion (saut à la descente), tenue puis relâchée où que soit le doigt.
//   Déchausser part quand on lève le doigt sur le bouton. Recommencer demande un appui tenu de TENU ms. Film et Son partent au lever.
// Quand rien ne se commande (sommet, compte rendu, film, téléphone debout), tout s'efface et les doigts posés sont relâchés :
//   - sommet, fin : aide.js appelle montrer(false) ; film : la classe `film` du mode film ; téléphone debout : réglé ici ;
//   - pour toute autre pause : `ui.classList.add('repos')` puis `ctx.input.release()`, et `remove('repos')` au retour.
// #ui et <html> portent la classe `tactile`. `cadre` donne la place libre en px (encoche comprise) : g, d, h, b bords sûrs ; mg, md bords intérieurs des deux blocs ; mh, mb hauts des blocs de droite et de gauche ; mp bas des petits boutons.
// Un doigt n'est suivi que tant que le navigateur l'annonce dans `touches` : la liste est relue à chaque évènement, une fin perdue (appel entrant, geste du système) se répare d'elle-même.
import { portrait } from './ecran.js';

const TENU = 500, PLAQUE = 'rgba(20,28,40,.68)';
export const DESSINS = { // 24 x 24, au trait ; le panneau de bois du départ les reprend (props.js)
  gauche: 'M20 20C20 12 16 9 5 9M10 4 5 9l5 5', droite: 'M4 20C4 12 8 9 19 9M14 4l5 5-5 5',
  haut: 'M5 12l7-7 7 7M5 19l7-7 7 7', souffle: 'M2.5 8h9a2.8 2.8 0 1 0-2.7-3.5M2.5 12.5h15a3 3 0 1 0-2.9-3.8M2.5 17h10a2.6 2.6 0 1 1-2.5 3.3', frein: 'M5 5l7 7 7-7M5 12l7 7 7-7',
  conversion: 'M3.5 20.5 19 15 5.5 9.5 16 5M11.5 3.6 16 5l-1.7 4.4', saut: 'M3 15C6 3 15 3 18.5 12M20.8 7.6 18.5 12l-4.7-1.6M3 20.5h18',
  ote: 'M2.5 20H17q4 0 4.5-3.5M11 15.5V4M6.8 8.2 11 4l4.2 4.2', met: 'M2.5 20H17q4 0 4.5-3.5M11 4v11.5M6.8 11.3l4.2 4.2 4.2-4.2',
  encore: 'M19.5 12.5a7.5 7.5 0 1 1-2.2-5.8M18.6 2.6v4.8h-4.8', film: 'M3 5.5h18v13H3zM10 9.2v5.6l4.8-2.8z', son: 'M4 9.5v5h3.4l4.6 4v-13l-4.6 4zM15.3 9.2a4 4 0 0 1 0 5.6M18 6.5a8 8 0 0 1 0 11', muet: 'M4 9.5v5h3.4l4.6 4v-13l-4.6 4zM15.8 9.6l5 4.8M20.8 9.6l-5 4.8',
};
const CSS = `
html.tactile,html.tactile body{touch-action:none;overscroll-behavior:none;-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
#ui .commandes{position:absolute;inset:0;pointer-events:auto;touch-action:none;font-size:13px;line-height:1;transition:opacity .3s ease,visibility 0s}
#ui .commandes.cache,#ui.repos .commandes{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .3s ease,visibility 0s .3s}
@media (orientation:portrait){#ui .commandes{visibility:hidden}}
#ui .commandes>div,#ui .commandes>i{position:absolute}
#ui .commandes>i{left:env(safe-area-inset-left,0px);right:env(safe-area-inset-right,0px);top:env(safe-area-inset-top,0px);bottom:env(safe-area-inset-bottom,0px);visibility:hidden}
#ui .cote{bottom:max(12px,env(safe-area-inset-bottom,0px));display:flex;gap:6px}
#ui .cote.g{left:max(12px,env(safe-area-inset-left,0px))}#ui .cote.d{right:max(12px,env(safe-area-inset-right,0px));align-items:flex-end}
#ui .cote>div{display:flex;flex-direction:column;gap:6px}#ui .cote>div.pas{gap:2px}
#ui .petits{top:max(8px,env(safe-area-inset-top,0px));right:max(12px,env(safe-area-inset-right,0px));display:flex;gap:6px}
#ui .b{position:relative;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;border-radius:8px;background:${PLAQUE};color:#fff;white-space:nowrap;transition:background .1s,color .1s}
#ui .b svg{width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;flex:none}
#ui .b>*{position:relative}
#ui .cote.g .b{width:88px;height:96px}#ui .cote.g .b svg{width:34px;height:34px}
#ui .cote.g{gap:2px}#ui .cote.g .b:first-child{border-radius:8px 2px 2px 8px}#ui .cote.g .b:last-child{border-radius:2px 8px 8px 2px}
#ui .pas .b{width:80px;height:77px}#ui .pas .b:first-child{border-radius:8px 8px 2px 2px}#ui .pas .b:last-child{border-radius:2px 2px 8px 8px}
#ui .b.esp{width:112px;height:102px;font-size:15px;gap:9px}#ui .b.esp svg{width:36px;height:36px}
#ui .b.e{width:112px;height:48px;flex-direction:row;gap:6px}#ui .b.e svg{width:20px;height:20px}
#ui .petits .b{min-width:56px;height:46px;padding:0 8px;gap:4px;font-size:11.5px}#ui .petits .b svg{width:19px;height:19px;stroke-width:2.2}
#ui .b.utile{background:#ffc247;color:#18202b}#ui .b.bas{background:#fff;color:#18202b}#ui .b.utile.bas{background:#ffc247}
#ui .b.non{visibility:hidden}
#ui .petits .tenir{position:absolute;right:calc(100% + 6px);top:0;height:46px;box-sizing:border-box;display:flex;align-items:center;padding:0 14px;border-radius:8px;overflow:hidden;background:${PLAQUE};font-size:14px;white-space:nowrap;opacity:0;transition:opacity .25s ease .7s}
#ui .petits .tenir::after{content:'';position:absolute;left:0;right:0;bottom:0;height:5px;background:#ffc247;transform:scaleX(0);transform-origin:0 50%;transition:transform .15s ease}
#ui .petits .tenir.vu{opacity:1;transition:opacity .08s ease}#ui .petits .tenir.vu::after{transform:scaleX(1);transition:transform ${TENU}ms linear}`;

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; parent.append(e); return e; };
const ACTIONS = ['left', 'right', 'up', 'down', 'space'];

export class Tactile {
  constructor(ctx, parent) {
    this.ctx = ctx; this.doigts = new Map(); this.b = {}; this.vu = true; this.cadre = { g: 0, d: 0, h: 0, b: 0, mg: 0, md: 0, mh: 0, mb: 0, mp: 0 };
    document.documentElement.classList.add('tactile'); ctx.uiRoot.classList.add('tactile'); el('style', '', ctx.uiRoot, CSS); const r = this.r = el('div', 'commandes', parent); this.sonde = el('i', '', r);
    const g = this.gauche = el('div', 'cote g', r), d = this.droit = el('div', 'cote d', r), c1 = el('div', '', d), c2 = el('div', 'pas', d), p = this.petits = el('div', 'petits', r);
    this.bouton('left', g, 'gauche', 'Gauche'); this.bouton('right', g, 'droite', 'Droite'); this.bouton('e', c1, 'ote', 'Déchausser'); this.bouton('space', c1, 'conversion', 'Conversion', 'esp'); this.bouton('up', c2, 'haut', 'Accélérer'); this.bouton('down', c2, 'souffle', 'Souffler');
    this.tenir = el('div', 'tenir', p, 'Maintenir pour recommencer'); this.bouton('restart', p, 'encore', 'Recommencer', 'r'); this.bouton('film', p, 'film', 'Film', 'f'); this.bouton('son', p, 'son', 'Son', 'm');
    // tol : distance (px) à laquelle un doigt posé à côté compte encore ; bords : côtés où la zone va jusqu'au bout de l'écran
    this.zones = [{ e: g, axe: 'x', a: ['left', 'right'], tol: 44, bords: 'gb' }, { e: c2, axe: 'y', a: ['up', 'down'], tol: 26, bords: 'db' }, { e: this.b.space.e, tient: 'space', tol: 14, bords: 'b' }, { e: this.b.e.e, clic: 'e', tol: 5, bords: '' },
      { e: this.b.restart.e, clic: 'restart', long: true, tol: 6, bords: 'h' }, { e: this.b.film.e, clic: 'film', tol: 6, bords: 'h' }, { e: this.b.son.e, clic: 'son', tol: 6, bords: 'hd' }];
    const dur = { passive: false }; for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) r.addEventListener(t, (e) => this._touches(e), dur);
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) r.addEventListener(t, (e) => { if (e.pointerType === 'mouse') this._souris(e); });   // ?tactile=1 à la souris
    r.addEventListener('contextmenu', (e) => e.preventDefault()); for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), dur);   // pas de zoom à deux doigts dans Safari
    if (ctx.input) ctx.input.surRelache = () => this.lacher();
    addEventListener('resize', () => { if (portrait()) this.lacher(); }); new ResizeObserver(() => this.mesurer()).observe(this.sonde); this.mesurer();
  }
  bouton(id, parent, dessin, mot, cls = id) { const e = el('div', 'b ' + cls, parent, `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DESSINS[dessin]}"/></svg><span></span>`); e.setAttribute('role', 'button'); this.b[id] = { e, p: e.querySelector('path'), t: e.lastChild, d: dessin, m: '', c: {} }; this.dire(id, mot); }
  dire(id, mot, dessin) { const b = this.b[id]; if (b.m !== mot) { b.m = mot; b.t.textContent = mot; } if (dessin && b.d !== dessin) { b.d = dessin; b.p.setAttribute('d', DESSINS[dessin]); } }
  classe(id, c, v) { const b = this.b[id]; if (!!b.c[c] !== v) { b.c[c] = v; b.e.classList.toggle(c, v); } }
  mesurer() {
    const W = innerWidth, H = innerHeight, s = this.sonde.getBoundingClientRect(), g = this.gauche.getBoundingClientRect(), d = this.droit.getBoundingClientRect(), p = this.petits.getBoundingClientRect(), c = this.cadre;
    c.g = s.left; c.d = W - s.right; c.h = s.top; c.b = H - s.bottom; c.mg = g.right; c.md = d.left; c.mh = d.top; c.mb = g.top; c.mp = p.bottom;
  }

  // --- Ce que montrent les boutons, à chaque image ------------------------------------------------------------------
  montrer(v) { if (this.vu !== v) { this.vu = v; this.r.classList.toggle('cache', !v); if (!v) this.lacher(); } }
  // esp : consigne de la conversion en cours, ou vide ; uEsp, uBas, uE : le bon moment
  update(desc, foot, esp, uEsp, uBas, uE) {
    if (esp) this.dire('space', esp); else this.dire('space', desc ? 'Sauter' : 'Conversion', desc ? 'saut' : 'conversion'); this.dire('down', desc && !foot ? 'Freiner' : 'Souffler', desc && !foot ? 'frein' : 'souffle'); this.dire('e', foot ? 'Rechausser' : 'Déchausser', foot ? 'met' : 'ote');
    this.classe('space', 'utile', uEsp); this.classe('down', 'utile', uBas); this.classe('e', 'utile', uE); const m = !!this.ctx.audio?.muted; this.dire('son', m ? 'Muet' : 'Son', m ? 'muet' : 'son');
    if (this.b.space.c.non !== foot) { this.classe('space', 'non', foot); if (foot) this.oublier((f) => f.z.tient === 'space'); }                // à pied, pas de conversion
  }

  // --- Doigts -------------------------------------------------------------------------------------------------------
  _touches(e) {
    if (e.cancelable) e.preventDefault(); const ici = e.touches, fin = e.type === 'touchend';
    for (const id of [...this.doigts.keys()]) { let la = id === 'souris'; for (let i = 0; i < ici.length && !la; i++) la = ici[i].identifier === id; if (!la) { let leve = false; if (fin) for (const t of e.changedTouches) if (t.identifier === id) { leve = true; this.suivre(id, t.clientX, t.clientY); } this.lever(id, leve); } }
    if (e.type === 'touchstart') for (const t of e.changedTouches) this.poser(t.identifier, t.clientX, t.clientY); else if (e.type === 'touchmove') for (const t of e.changedTouches) this.suivre(t.identifier, t.clientX, t.clientY);
    this.appliquer();
  }
  _souris(e) { const t = e.type; if (t === 'pointerdown') { this.r.setPointerCapture(e.pointerId); this.poser('souris', e.clientX, e.clientY); } else { this.suivre('souris', e.clientX, e.clientY); if (t !== 'pointermove') this.lever('souris', t === 'pointerup'); } this.appliquer(); }
  distance(z, x, y) { const r = z.e.getBoundingClientRect(), b = z.bords; return Math.hypot(Math.max(b.includes('g') ? 0 : r.left - x, b.includes('d') ? 0 : x - r.right, 0), Math.max(b.includes('h') ? 0 : r.top - y, b.includes('b') ? 0 : y - r.bottom, 0)); }
  poser(id, x, y) {
    if (!this.vu || portrait()) return; let z = null, m = 1e9; for (const q of this.zones) { if (q.tient && this.b[q.tient].c.non) continue; const d = this.distance(q, x, y); if (d <= q.tol && d < m) { m = d; z = q; } } if (!z) return;
    const f = { z, a: z.tient || null, dedans: true, k: 0, to: 0 }; this.doigts.set(id, f);
    if (z.axe) { const r = z.e.getBoundingClientRect(); f.k = z.axe === 'x' ? r.left + r.width / 2 : r.top + r.height / 2; }
    if (z.long) f.to = setTimeout(() => { if (this.doigts.get(id) !== f) return; this.doigts.delete(id); this.appliquer(); this.faire(z.clic); }, TENU);
    this.suivre(id, x, y);
  }
  suivre(id, x, y) {
    const f = this.doigts.get(id); if (!f) return; const z = f.z;
    if (z.axe) { const v = (z.axe === 'x' ? x : y) - f.k; if (!f.a || Math.abs(v) > 4) f.a = z.a[v < 0 ? 0 : 1]; }                                    // 4 px de jeu : pas de battement au milieu
    else if (z.clic) { f.dedans = this.distance(z, x, y) <= 18; if (z.long && !f.dedans) this.lever(id, false); }
  }
  lever(id, bon) { const f = this.doigts.get(id); if (!f) return; this.doigts.delete(id); clearTimeout(f.to); if (bon && f.z.clic && !f.z.long && f.dedans) this.faire(f.z.clic); }
  oublier(si) { for (const [id, f] of [...this.doigts]) if (si(f)) this.lever(id, false); this.appliquer(); }
  // Tout relâcher : les doigts encore posés ne comptent plus, il faut les reposer. Une conversion pas encore posée est abandonnée sans pénalité (téléphone tourné, appel) : le skieur garde son cap
  lacher() { const g = this.ctx.game, p = g?.player; if (p?.action === 'kick' && p.kickSet === null && !p.kickEasy && !this.ctx.film?.etape) { p.action = null; p.actionT = 0; g.stats.kicks--; } this.oublier(() => true); }
  faire(c) { const { input: i, audio: a } = this.ctx; if (c === 'son') a?.mute(!a.muted); else if (c === 'e') { i?.toucher('e', true); i?.toucher('e', false); } else i?.demander(c); }
  // Redit à l'entrée du jeu l'état de chaque commande d'après les doigts vraiment posés
  appliquer() {
    const F = [...this.doigts.values()]; for (const a of ACTIONS) { const v = F.some((f) => f.a === a); this.ctx.input?.toucher(a, v); this.classe(a, 'bas', v); }
    for (const c of ['e', 'film', 'son']) this.classe(c, 'bas', F.some((f) => f.z.clic === c && f.dedans)); const t = F.some((f) => f.z.long); this.classe('restart', 'bas', t); this.tenir.classList.toggle('vu', t);   // la consigne sort à gauche du bouton, le doigt cache le reste
  }
}
