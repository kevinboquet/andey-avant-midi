// Clavier : l'état est lu par la simulation (120 pas/s), un appui très bref survit jusqu'au pas suivant.
// Touches repérées par leur place (event.code) : ZQSD sur AZERTY et WASD sur QWERTY sont les mêmes touches physiques.
// KeyZ et KeyQ sont acceptées en plus : elles couvrent qui suit les lettres gravées plutôt que la place.
// Le doigt (tactile.js) passe par la même porte : toucher(action, vrai|faux) vaut une touche enfoncée ou levée, demander(action) un appui sur R, F ou H.
const MAP = {
  ArrowLeft: 'left', KeyA: 'left', KeyQ: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', KeyZ: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'space', KeyE: 'e', KeyR: 'restart', KeyF: 'film', KeyH: 'aide',
};
const AXES = ['left', 'right', 'up', 'down', 'space', 'e'];
// Événements synthétiques sans code : on retombe sur key
const codeOf = (e) => e.code || (e.key === ' ' ? 'Space' : /^[a-z]$/i.test(e.key) ? 'Key' + e.key.toUpperCase() : e.key);

export class Input {
  constructor() {
    this.held = new Set();                                                        // codes enfoncés
    this.count = { left: 0, right: 0, up: 0, down: 0, space: 0, e: 0 };           // touches enfoncées par action
    this.tap = { left: false, right: false, up: false, down: false, space: false, e: false };
    this.queue = { restart: 0, film: 0, aide: 0 }; this.pending = false;
    this.state = { left: false, right: false, up: false, down: false, space: false, e: false, spaceEdge: false, eEdge: false, consume: () => this._consume() };
    this._on = { keydown: (e) => this._down(e), keyup: (e) => this._up(e), blur: () => this.release() };
    for (const k in this._on) addEventListener(k, this._on[k]);
    this._vis = () => { if (document.hidden) this.release(); }; document.addEventListener('visibilitychange', this._vis);
  }
  _down(e) {
    if (e.key === 'Meta') return this.release();                                  // macOS n'envoie plus les keyup tant que Cmd est tenue
    if (e.metaKey || e.ctrlKey || e.altKey) return;                               // Cmd+R reste un rechargement de page
    const code = codeOf(e), a = MAP[code]; if (!a) return;
    if (code === 'Space' && e.target?.closest?.('button,a,input')) return;        // un bouton de la carte de fin garde sa barre d'espace
    e.preventDefault();                                                           // défilement, recherche rapide ; et Chrome sans fenêtre se met en veille sur une lettre non traitée
    if (this.held.has(code)) return; this.held.add(code);
    if (a in this.queue) { if (!e.repeat) this.queue[a]++; return; }
    this._presse(a, e.repeat);
  }
  _presse(a, repete) {
    this.count[a]++; this.state[a] = true;
    if (repete) return;                                                           // touche déjà tenue au retour du focus : pas de front
    this.tap[a] = true; this.pending = true;
    if (a === 'space') this.state.spaceEdge = true; else if (a === 'e') this.state.eEdge = true;
  }
  _up(e) { const code = codeOf(e), a = MAP[code]; if (!a || !this.held.delete(code) || a in this.queue) return; this._leve(a); }
  _leve(a) { this.count[a]--; this.state[a] = this.count[a] > 0 || this.tap[a]; }
  // Doigt posé sur une commande (left right up down space e) ou levé. Répéter le même état ne fait rien : l'appelant peut tout redire à chaque évènement
  toucher(a, v) { const code = 'doigt ' + a; if (!(a in this.count) || !!v === this.held.has(code)) return; if (v) { this.held.add(code); this._presse(a); } else { this.held.delete(code); this._leve(a); } }
  demander(a) { if (a in this.queue) this.queue[a]++; }                             // 'restart', 'film', 'aide'
  _consume() { // après un pas de simulation
    if (!this.pending) return; this.pending = false; const s = this.state; s.spaceEdge = s.eEdge = false;
    for (let i = 0; i < 6; i++) { const a = AXES[i]; this.tap[a] = false; s[a] = this.count[a] > 0; }
  }
  // Vrai une fois par appui : 'restart' (R), 'film' (F), 'aide' (H)
  pressed(a) { if (!this.queue[a]) return false; this.queue[a] = 0; return true; }
  release() { this.held.clear(); for (const a of AXES) this.count[a] = 0; this.queue.restart = this.queue.film = this.queue.aide = 0; this.pending = true; this._consume(); this.surRelache?.(); }   // surRelache : les doigts encore posés sont oubliés eux aussi
  reset() { this.pending = true; this._consume(); }                               // les directions tenues restent tenues, les fronts tombent
  dispose() { for (const k in this._on) removeEventListener(k, this._on[k]); document.removeEventListener('visibilitychange', this._vis); this.release(); }
}
