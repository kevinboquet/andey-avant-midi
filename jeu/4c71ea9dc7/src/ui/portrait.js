// Tenue du téléphone. On joue à l'horizontale : tenu debout, un voile couvre l'image, le jeu et le son attendent, puis reprennent là où ils en étaient.
// `vu` : vrai tant que le voile est là. Pendant le film, c'est film.js qui attend. Sans doigt (TACTILE faux), rien n'est créé.
import { TACTILE, portrait } from '../core/ecran.js';

const CSS = `
#debout{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;padding:0 24px env(safe-area-inset-bottom);background:rgba(20,28,40,.62);color:#fff;text-align:center;font:600 20px/1.35 "Avenir Next",Avenir,system-ui,sans-serif;-webkit-font-smoothing:antialiased;opacity:0;visibility:hidden;transition:opacity .25s ease,visibility 0s .25s;touch-action:none}
#debout.vu{opacity:1;visibility:visible;transition-delay:0s}html.debout #ui{opacity:0}
#debout svg{width:132px;height:132px;overflow:visible;fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
#debout g{transform-origin:60px 60px}#debout.vu g{animation:pivote 3.2s cubic-bezier(.6,0,.2,1) infinite}
#debout .fleche{opacity:.7}
@keyframes pivote{0%,18%{transform:rotate(0)}48%,82%{transform:rotate(-90deg)}100%{transform:rotate(0)}}
@media (prefers-reduced-motion:reduce){#debout.vu g{animation:none;transform:rotate(-90deg)}}`;

export class Portrait {
  constructor(ctx) {
    this.ctx = ctx; this.vu = false; this.l = this.h = 0; if (!TACTILE) return;
    const s = document.createElement('style'), e = this.e = document.createElement('div'); s.textContent = CSS; e.id = 'debout'; e.setAttribute('role', 'status');
    e.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><path class="fleche" d="M11 31A57 57 0 0 1 60 3M11 31l-1-12M11 31l11-5"/><g><rect x="41" y="25" width="38" height="70" rx="7"/><path d="M55 32h10"/></g></svg><span>Tournez votre téléphone</span>';
    document.head.append(s); document.body.insertBefore(e, document.getElementById('attente'));       // sous l'écran de chargement, par-dessus le jeu
    const non = (x) => { if (x.cancelable) x.preventDefault(); }; for (const k of ['touchmove', 'gesturestart', 'dblclick']) document.addEventListener(k, non, { passive: false });   // ni défilement ni zoom, même là où Safari ignore le style
    const suivre = () => { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.suivre()); };
    addEventListener('resize', suivre); visualViewport?.addEventListener('resize', suivre); addEventListener('pageshow', suivre);
    addEventListener('orientationchange', () => { suivre(); for (const t of [120, 400, 900]) setTimeout(suivre, t); });   // Safari annonce parfois l'ancienne taille, puis se ravise sans le dire
  }
  // À chaque changement de taille, et à chaque image du jeu (dessin : l'image est déjà en route, inutile d'en demander une)
  suivre(dessin = false) {
    if (!TACTILE) return; const { ctx } = this, l = innerWidth, h = innerHeight, v = portrait(), film = !!ctx.film?.etape, neuf = l !== this.l || h !== this.h; if (!window.andey?.ready) return;
    if (neuf) { const c = ctx.camera; this.l = l; this.h = h; if (scrollX || scrollY) scrollTo(0, 0); if (Math.abs(c.aspect - l / h) > .002 && ctx.film?.etape !== 'export') dispatchEvent(new Event('resize')); }
    if (v !== this.vu) { this.vu = v; this.e.classList.toggle('vu', v); document.documentElement.classList.toggle('debout', v); ctx.input?.release?.(); ctx.audio?.silence?.(v); if (!v && !film) ctx.loop.paused = false; }
    if (v && !film) { ctx.loop.paused = true; if (neuf && !dessin) ctx.draw(0, 0, ctx.game); }                    // la toile vient de changer de taille, donc de s'effacer : une image, puis plus rien
  }
}
