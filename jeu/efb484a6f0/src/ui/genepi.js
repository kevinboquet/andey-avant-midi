// La question du sommet : « Un coup de génépi ? », deux touches (O, N) qui sont aussi deux vrais boutons, à la souris comme au doigt. Une réponse, et elle s'efface ; sans réponse, c'est non.
import { TACTILE } from '../core/ecran.js';

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; parent.append(e); return e; };
const CSS = `
#ui .genepi{position:absolute;left:0;right:0;bottom:clamp(14px,2.4vh,30px);display:flex;justify-content:center;align-items:center;gap:8px;padding:0 16px;color:#fff;font-weight:600;font-size:clamp(16px,1.15vw,20px);line-height:1;opacity:0;visibility:hidden;transform:translateY(6px);transition:opacity .35s ease,transform .35s ease,visibility 0s .35s}
#ui .genepi.vu{opacity:1;visibility:visible;transform:none;transition:opacity .35s ease,transform .35s ease}
#ui.film .genepi,.film-joue #ui .genepi{display:none}
#ui .genepi p{margin:0;height:44px;display:flex;align-items:center;padding:0 14px;border-radius:4px;background:rgba(20,28,40,.68)}
#ui .genepi button{font:inherit;height:44px;padding:0 16px 0 8px;display:flex;align-items:center;gap:8px;border-radius:4px;background:rgba(20,28,40,.68);color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);pointer-events:none;transition:background .12s,color .12s}
#ui .genepi.vu button{pointer-events:auto}
#ui .genepi button:hover{background:rgba(20,28,40,.86)}#ui .genepi button:active,#ui .genepi button.dit{background:#fff;color:#18202b}#ui .genepi button:focus-visible{outline-color:#fff}
#ui .genepi kbd{font:inherit;box-sizing:border-box;min-width:1.9em;height:1.9em;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;background:rgba(255,255,255,.2)}
#ui .genepi button:active kbd,#ui .genepi button.dit kbd{background:rgba(24,32,43,.14)}
#ui.tactile .genepi{bottom:max(12px,env(safe-area-inset-bottom,0px));padding:0 max(12px,env(safe-area-inset-right,0px)) 0 max(12px,env(safe-area-inset-left,0px));gap:10px;font-size:17px}
#ui.tactile .genepi p{height:52px}#ui.tactile .genepi button{height:52px;min-width:96px;padding:0 20px;font-size:17px;justify-content:center;touch-action:manipulation}`;

export class Question {
  constructor(ctx) {
    this.ctx = ctx; el('style', '', ctx.uiRoot, CSS); const e = this.e = el('div', 'genepi', ctx.uiRoot, '<p>Un coup de génépi\u202f?</p>'); e.setAttribute('role', 'group'); e.setAttribute('aria-label', 'Un coup de génépi ?'); this.vu = false;
    this.b = [['N', 'Non'], ['O', 'Oui']].map(([t, mot], i) => { const b = el('button', '', e, (TACTILE ? '' : `<kbd>${t}</kbd>`) + mot); b.type = 'button'; b.addEventListener('click', () => { this.repondre(i); b.blur(); }); return b; }); e.append(this.b[0]);   // Oui, puis Non
    addEventListener('keydown', (k) => { const t = (k.key || '').toLowerCase(), i = t === 'o' ? 1 : t === 'n' ? 0 : -1; if (i >= 0 && this.vu && !k.repeat && !k.metaKey && !k.ctrlKey && !k.altKey && !ctx.film?.etape) { k.preventDefault(); this.repondre(i); } });
  }
  repondre(i) { if (!this.vu || !this.ctx.game.genepi.repondre(!!i)) return; this.b[i].classList.add('dit'); this.voir(false); }
  voir(v) { if (v === this.vu) return; this.vu = v; this.e.classList.toggle('vu', v); if (v) for (const b of this.b) b.classList.remove('dit'); else if (this.e.contains(document.activeElement)) document.activeElement.blur(); }
  update(g) { this.voir(g === this.ctx.game && g.genepi.question && g.player.at < 9.9); }
}
