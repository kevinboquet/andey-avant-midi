// La question du sommet : « Un coup de génépi ? », deux touches (O, N) qui sont aussi deux vrais boutons, à la souris comme au doigt. Une réponse, et elle s'efface ; sans réponse, c'est non.
// Après un oui, le bouton reste allumé jusqu'à ce que la flasque sorte : il finit d'enlever ses peaux, et l'on doit voir que la réponse est prise.
import { Vector3 } from 'three';
import { TACTILE } from '../core/ecran.js';

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; parent.append(e); return e; };
const CSS = `
#ui .genepi{position:absolute;left:0;right:0;bottom:clamp(14px,2.4vh,30px);display:flex;justify-content:center;align-items:center;gap:8px;padding:0 16px;color:#fff;font-weight:600;font-size:clamp(16px,1.15vw,20px);line-height:1;opacity:0;visibility:hidden;transform:translateY(6px);transition:opacity .35s ease,transform .35s ease,visibility 0s .35s}
#ui .genepi.vu{opacity:1;visibility:visible;transform:none;transition:opacity .35s ease,transform .35s ease}
#ui .genepi.pris button{pointer-events:none}#ui .genepi.pris p,#ui .genepi.pris button:not(.choisi){opacity:0}#ui .genepi p,#ui .genepi button{transition:opacity .35s ease,background .12s,color .12s}
#ui .dit.ecarte::after{visibility:hidden}
#ui.film .genepi,.film-joue #ui .genepi{display:none}
#ui .genepi p{margin:0;height:44px;display:flex;align-items:center;padding:0 14px;border-radius:4px;background:rgba(20,28,40,.68)}
#ui .genepi button{font:inherit;height:44px;padding:0 16px 0 8px;display:flex;align-items:center;gap:8px;border-radius:4px;background:rgba(20,28,40,.68);color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.34);pointer-events:none}
#ui .genepi.vu button{pointer-events:auto}
#ui .genepi button:hover{background:rgba(20,28,40,.86)}#ui .genepi button:active,#ui .genepi button.choisi{background:#fff;color:#18202b}#ui .genepi button:focus-visible{outline-color:#fff}
#ui .genepi kbd{font:inherit;box-sizing:border-box;min-width:1.9em;height:1.9em;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;background:rgba(255,255,255,.2)}
#ui .genepi button:active kbd,#ui .genepi button.choisi kbd{background:rgba(24,32,43,.14)}
#ui.tactile .genepi{bottom:max(12px,env(safe-area-inset-bottom,0px));padding:0 max(12px,env(safe-area-inset-right,0px)) 0 max(12px,env(safe-area-inset-left,0px));gap:10px;font-size:17px}
#ui.tactile .genepi p{height:52px}#ui.tactile .genepi button{height:52px;min-width:96px;padding:0 20px;font-size:17px;justify-content:center;touch-action:manipulation}`;

export class Question {
  constructor(ctx) {
    this.ctx = ctx; el('style', '', ctx.uiRoot, CSS); const e = this.e = el('div', 'genepi', ctx.uiRoot, '<p>Un coup de génépi\u202f?</p>'); e.setAttribute('role', 'group'); e.setAttribute('aria-label', 'Un coup de génépi ?'); this.vu = this._pris = false; this.txt = '';
    this.b = [['N', 'Non'], ['O', 'Oui']].map(([t, mot], i) => { const b = el('button', '', e, (TACTILE ? '' : `<kbd>${t}</kbd>`) + mot); b.type = 'button'; b.addEventListener('click', () => { this.repondre(i); b.blur(); }); return b; }); e.append(this.b[0]);   // Oui, puis Non
    addEventListener('keydown', (k) => { const t = (k.key || '').toLowerCase(), i = t === 'o' ? 1 : t === 'n' ? 0 : -1; if (i >= 0 && this.vu && !k.repeat && !k.metaKey && !k.ctrlKey && !k.altKey && !ctx.film?.etape) { k.preventDefault(); this.repondre(i); } });
  }
  repondre(i) { if (!this.vu || !this.ctx.game.genepi.repondre(!!i)) return; this.b[i].classList.add('choisi'); this.montrer(this.ctx.game); }
  montrer(g) { const G = g.genepi, q = G.question && g.player.at < 9.9, oui = G.attend; if (oui) this.b[1].classList.add('choisi'); if (q || oui) this.pris(oui); this.voir(q || oui); }
  pris(v) { if (v === this._pris) return; this._pris = v; this.e.classList.toggle('pris', v); if (v) this.rendre(); }
  voir(v) { if (v === this.vu) return; this.vu = v; this.e.classList.toggle('vu', v); if (v) { if (!this._pris) for (const b of this.b) b.classList.remove('choisi'); } else this.rendre(); }
  rendre() { if (this.e.contains(document.activeElement)) document.activeElement.blur(); }
  update(g) { if (g !== this.ctx.game) return this.voir(false); this.montrer(g); this.bulle(g); }
  // La bulle du papi quand il parle de génépi : à la largeur de son texte, et à côté de la Vierge, jamais dessus
  bulle(g) {
    const d = this.ctx.ui?.dit, b = d?.e.firstChild; if (!b) return; const la = g.genepi.offre && d.reste > 0 && (g.phase === 'summit' || this.txt === d.t.data); if (!la) { if (this.txt && (d.reste > 0 || !g.genepi.offre)) { this.txt = ''; d.place ? d._serrer() : b.style.width = ''; d.l = b.offsetWidth / 2; d.h = b.offsetHeight; d.e.classList.remove('ecarte'); } return; }       // pas avant la suivante : elle s'efface comme elle était
    if (this.txt !== d.t.data) { this.txt = d.t.data; b.style.width = ''; const r = document.createRange(); r.selectNodeContents(b); b.style.width = Math.ceil(r.getBoundingClientRect().width) + 23 + 'px'; d.l = b.offsetWidth / 2; d.h = b.offsetHeight; }
    if (!d._vu) return; const c = this.ctx.camera, V = this.ctx.world.vierge, v = this.v ||= new Vector3(), W = innerWidth, H = innerHeight, m = (x, y, z) => 1 / v.set(x, y, z).distanceTo(c.position) / Math.tan(c.fov * Math.PI / 360) * H / 2, bas = d.y - 22, x0 = d.x, p = g.player;     // m : pixels par mètre, là-bas
    let l = m(V.x, V.y, V.z) * 1.35 + 10, y1 = (.5 - v.project(c).y * .5) * H; const x = (v.x * .5 + .5) * W, y0 = (.5 - v.set(V.x, V.y + V.h, V.z).project(c).y * .5) * H;
    if (Math.abs(d.x - x) < l + d.l && bas > y0 && bas - d.h < y1) d.x = x - l - d.l > 12 + d.l * .1 ? x - l - d.l : x + l + d.l;
    // Ni sur le joueur : elle s'arrête à sa gauche tant que le papi y est
    l = m(p.x, p.y + 1.9, p.z) * .5 + 6; y1 = (.5 - v.project(c).y * .5) * H; const j = (v.x * .5 + .5) * W - l - d.l; if (g.phase === 'summit' && x0 < j + l + d.l && bas > y1 - 4 && d.x > j && j > 12 + d.l) d.x = j;
    if (d.x !== x0) d.e.style.transform = `translate3d(${d.x.toFixed(1)}px,${d.y.toFixed(1)}px,0)`; d.e.classList.toggle('ecarte', Math.abs(d.x - x0) > 3);
  }
}
