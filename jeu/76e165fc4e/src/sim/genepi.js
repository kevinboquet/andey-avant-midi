// Le génépi du sommet : la question, la gorgée, puis la descente un peu de travers.
// Rien ici ne touche au hasard de la partie, et qui dit non (ou ne dit rien) joue exactement la même partie qu'avant.
// game.ivresse 0..1 est la seule valeur que lisent la vision, la caméra et le son ; player.boire et papi.boire : secondes écoulées du geste (0 = rien), rejouées par le film.
import { angDiff, clamp, lerp, smooth } from '../core/noise.js';
import { PAPI } from './phrases.js';

export const BOIRE = { dur: 3, bouchon: .90, leve: 1.12, trinque: 1.44, bec: 1.70, gorgees: [1.79, 2.11], baisse: 2.38 };      // le geste, en secondes : flasque ouverte, levée, tenue haut vers l'autre, au bec, reposée
const VUE = 1.5, MONTE = 5, BAS = .4;                                            // secondes de vue pure avant la question ; durée de la montée ; ce qui reste au parking
// Où le papi vient trinquer : à gauche du joueur vu de la caméra (CAP : FACE de camera.js), [droite, devant] en mètres depuis world.pied, en passant au large de lui et de ses bâtons
const CAP = 2.058, PLACE = [-1.95, -.55], DETOUR = [-1.9, 2.3], PAS = 3.1;
Object.assign(PAPI, {
  genepi: ['Génépi de 84. Comme la combinaison.', 'Le thermos est vide. La flasque, non.', 'J’ai du génépi dans la banane. Il voyage bien.', 'Quarante brins, quarante sucres, quarante jours.'],
  tchin: ['Si tu vois deux papis, suis celui de gauche.', 'La pente n’a pas changé. Toi, si.', 'Si tu vois quatre skis, prends ceux du milieu.', 'Ça va tanguer un peu. C’est compris dedans.'],
  ivre: ['C’est pas la pente qui tourne.', 'Ta trace, on dirait ma signature.', 'Le sapin, lui, il a rien bu.', 'Tu skies entre les deux pistes, là.'],
});
// Au sommet, temps de la caméra : elle finit son mouvement pendant qu'il boit, puis tient son cadre jusqu'à ce que l'horloge la rattrape
export const tempsVue = (p) => p.actionT * 10 + (p.boire || 0) * clamp((8.5 - p.actionT * 10) / 3.58);

export class Genepi {
  constructor(game) { this.g = game; this.auto = false; this.reset(); }
  reset() { this.g.ivresse = 0; this.reponse = null; this.bu = this.fait = this.offre = this.propose = this.salue = this.tourne = this.la = this.mene = false; this.cap = this.lieu = null; this.v = 0; this.avant = {}; this.duree = 0; this.n = this.dits = this.t = 0; this.apres = 1.5; this.g.player.boire = this.g.guide.p.boire = 0; }
  // Vues de test et pilotes (genepi=1) : il dit toujours oui ; posé en pleine descente, il a déjà bu
  forcer() { this.auto = true; if (this.g.phase === 'descent') { this.avaler(); this.fait = true; this.g.ivresse = this.cible(); } }

  get question() { const g = this.g; return g.phase === 'summit' && this.reponse === null && g.player.at >= VUE; }
  get attend() { return this.g.phase === 'summit' && this.reponse === true && !this.bu; }                       // il a dit oui, et finit d'enlever ses peaux
  repondre(oui) { if (!this.question) return false; this.reponse = !!oui; return true; }
  avaler() { this.bu = true; const { trees, falls, touches } = this.g.stats; this.avant = { trees, falls, touches }; }     // ce qui s'est passé avant ne compte pas pour le génépi

  // Horloge du sommet : dt, ou 0 pendant qu'il boit. Il attend d'avoir les skis aux pieds et les mains libres, et le papi s'il trinque avec lui
  pause(dt) {
    const g = this.g, p = g.player; if (!this.reponse || this.fait) return dt;
    if (!this.bu) { const a = p.at, q = this.offre && a < 7.3 && g.papi?.phase === 'summit' ? g.papi : null; if (q && (q.mode !== 'ski' || this.reste(q) > .8) || !(a >= 4.92 && a < 4.94 || a >= 5.3 && a < 8.4 || a >= 9.45)) return dt; this.avaler(); if (this.offre && g.papi?.phase === 'summit' && g.papi.mode === 'ski') g.papi.boire = 1e-3; g.emit('genepi'); }
    this.duree += dt; p.boire = Math.min(BOIRE.dur, p.boire + dt); if (p.boire > BOIRE.dur - 1e-6) this.fait = true; return 0;
  }
  // Le papi vient à côté du joueur, sur ses skis. Point visé, puis temps qu'il lui faut encore
  coin(c) { const P = this.g.world.pied, s = Math.sin(CAP), k = Math.cos(CAP); return [P.x + c[0] * k + c[1] * s, P.z + c[0] * s - c[1] * k]; }
  reste(q) { const [x, z] = this.coin(PLACE), [X, Z] = this.coin(DETOUR); return this.la ? 0 : (this.tourne ? Math.hypot(x - q.x, z - q.z) : Math.hypot(X - q.x, Z - q.z) + Math.hypot(x - X, z - Z)) / PAS; }
  venir(dt, q) {
    const G = this.g.guide, L = G.up, n = L.n - 1; this.cap ??= q.heading; const l = this.lieu ??= { x: q.x, z: q.z };       // lieu : le point qui le mène, que poser() (papi.js) lui fait suivre avec son élan
    const [X, Z] = this.coin(this.tourne ? PLACE : DETOUR), dx = X - l.x, dz = Z - l.z, d = Math.hypot(dx, dz); if (!this.tourne && d < 1.1) this.tourne = true; if (this.tourne && d < .08) this.la = true;
    // Il tourne et glisse d'un même mouvement, puis se tourne vers le joueur, de trois quarts face à la caméra
    const e = angDiff(this.la ? CAP + 2.3 : Math.atan2(dx, -dz), this.cap), w = 1 - Math.exp(-dt * (this.la ? 4.5 : 7)); this.cap += clamp(e * w, -4.2 * dt, 4.2 * dt);
    const but = this.la ? 0 : Math.min(PAS * smooth(-.2, .8, Math.cos(e)), this.tourne ? Math.sqrt(7 * d) : 9); this.v += clamp(but - this.v, -9 * dt, 5 * dt); const m = Math.min(this.la ? 0 : this.v * dt, d) / (d || 1); this.mene = true;
    l.x += dx * m; l.z += dz * m; G.ex = l.x - L.x[n]; G.ez = l.z - L.z[n]; if (!this.salue) { q.heading = this.cap; q.regard = G.versJoueur(); }            // mene : contempler() (papi.js) ne le ramène plus à sa place et n'évite plus rien, le détour passe déjà au large
  }
  // Ce qu'il en reste : net tant qu'on est haut, moins de la moitié au parking
  cible() { const w = this.g.world, a = w.start.y, b = w.summit.y; return lerp(BAS, 1, smooth(-.06, .62, (this.g.player.y - a) / (b - a))); }

  step(dt) {
    const g = this.g, G = g.guide, p = g.player, q = g.papi; if (q?.boire > 0) { q.boire += dt; if (q.boire >= BOIRE.dur) q.boire = 0; }
    if (g.phase === 'summit') {
      if (this.auto && p.at > VUE + .8) this.repondre(true);
      if (this.question && !this.offre && p.at < 4.5 && q && G.etape === 'sommet' && G.D < 14 && G.muet < 10.6) { this.offre = this.propose = true; this.dire('genepi'); }         // le papi est là, et sa dernière bulle est effacée : c'est lui qui propose
      if (this.attend && !this.offre && q && G.etape === 'sommet' && G.D < 14) this.offre = true;                                                                    // on a dit oui avant qu'il en ait parlé : il vient quand même
      if (this.offre) for (let i = g.events.length - 1; i >= 0; i--) if (g.events[i].type === 'papi' && !g.events[i].g) { g.events.splice(i, 1); G.ne = Math.min(G.ne, i); if (this.salue) G.muet = 6; }   // à la place de ce qu'il aurait dit là-haut, jamais en plus
      if (this.offre && this.reponse && q && G.etape === 'sommet' && q.mode === 'ski') {
        this.venir(dt, q);
        if (this.bu && !q.boire && !this.salue && p.boire > BOIRE.dur - .1) { this.salue = true; this.dire('tchin'); G.muet = 7; }                                     // la flasque rangée, un mot avant de filer
      }
      return;
    }
    if (!this.bu) return; if (g.phase === 'end') { g.ivresse = Math.max(0, g.ivresse - dt / .8); return; }
    p.boire = 0; this.t += dt; g.ivresse += clamp(this.cible() - g.ivresse, -dt / 4, dt / MONTE);
    if (this.n < 3 && this.t > [7, 24, 47][this.n] && !p.action && !p.airborne) { this.n++; g.emit('hoquet', g.ivresse); }
    if (q && this.dits < 2 && this.t > this.apres && G.muet <= .05 && (G.audible(p) || q.phase === 'end' && G.D < 42)) { this.dire('ivre', this.dits++); this.apres = this.t + 25; G.muet = 14; }                    // deux fois au plus : quand il passe à portée, ou de la voiture, d'où il le regarde arriver
  }
  // Une phrase du papi, sans toucher à son tirage : dire non doit laisser toute la suite inchangée
  dire(cle, k = 0) { const L = PAPI[cle], q = this.g.papi; this.g.events.push({ type: 'papi', x: q.x, y: q.y, z: q.z, v: 1, text: L[(this.g.guide.partie * 5 + Math.floor(this.g.stats.climbTime) + cle.length + k) % L.length], cle, g: true }); }

  // Commandes un peu molles et cap qui flotte, par vagues lentes. Une touche fait toujours ce qu'elle dit, un peu plus tard. l : inclinaison avant ce pas
  tituber(dt, l) {
    const g = this.g, p = g.player, I = g.ivresse; if (!I || p.action || p.airborne) return; const t = this.t, v = smooth(1.5, 6, p.speed);
    p.lean = l + (p.lean - l) * (1 - I * (.36 + .24 * Math.sin(t * .9))); p.heading += I * v * dt * (.20 * Math.sin(t * .83 + .6) + .11 * Math.sin(t * 1.37));
  }
  // Mot de la fin, quand il a bu. Une coulée n'a rien de drôle : elle garde ses phrases. arbres, chutes, cailloux : ceux de la descente seulement
  phrase(r) {
    if (!this.bu) return null; r.genepi = true; if (r.slabs) return null; const n = (l) => l[Math.floor(r.time * 7.3) % l.length], de = (k) => r[k] - (this.avant[k] || 0), arbres = de('trees'), chutes = de('falls');
    const vus = []; if (arbres > 4) vus.push('Des sapins en double, et tu as touché les vrais.', 'Tu as évité tous les sapins qui n’existaient pas.', 'Les sapins, eux, n’avaient pas bougé.');
    if (chutes > 2) vus.push(`Tombé ${chutes} fois. Le génépi, lui, n’a pas été renversé.`, 'La neige tanguait. Tu es descendu vérifier.', 'Debout, tu voyais double. Couché, moins.');
    if (de('touches') > 15) vus.push('Tu as compté deux fois les cailloux. Tes semelles aussi.', 'Un caillou sur deux n’existait pas. Tu as trouvé l’autre.'); if (vus.length) return n(vus);
    if (r.papi < 0) return n([this.propose ? 'Devant le papi, avec son génépi. Il a rangé la flasque.' : 'Devant le papi, au génépi. Il demande à voir la flasque.', 'Tu as battu les deux papis.']);
    if (!r.beforeNoon) return 'Midi, tu l’as vu deux fois. Les deux fois, trop tard.';
    if (!chutes && !arbres) return n(['Une trace bien droite, dans une montagne qui penchait.', 'Tu as skié les deux pistes en même temps, et proprement.']);
    return n(['Deux traces à l’arrivée. Tu étais pourtant parti seul.', 'Tu as visé le parking du milieu. C’était le bon.', 'La montagne tanguait. Toi, tu tenais la barre.']);
  }
}
