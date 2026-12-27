// Vue du papi en collant : la même mécanique que le skieur, dans l'état de game.papi. ?papi=1 le montre dans les vues de test.
import { SkierView } from './skier.js';

const LOIN = 280;                                                              // au-delà, il ne fait plus deux pixels
export class PapiView {
  constructor(ctx) {
    this.etat = { papi: null, player: ctx.game.player, phase: 'climb' }; if (ctx.query?.has('papi')) ctx.game.guide.vue = true;
    this.vue = new SkierView(ctx, { tenue: 'papi', de: (g) => g.papi });
  }
  // Les peaux et les poses dépendent de sa phase à lui, pas de celle du joueur : on passe un état réduit
  update(dt, game, camera, time) {
    const p = game.papi, c = camera.position, e = this.etat; e.papi = p && Math.hypot(p.x - c.x, p.z - c.z) < LOIN ? p : null; e.player = game.player; e.phase = p ? p.phase : 'climb'; e.clock = game.clock; e.time = game.time; this.vue.update(dt, e, camera, time);
  }
  reset(game) { const e = this.etat; e.papi = null; e.player = game.player; e.phase = 'climb'; this.vue.reset(e); this.vue.update(0, e); }
}
