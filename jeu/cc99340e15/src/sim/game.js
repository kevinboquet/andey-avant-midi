// État de la partie : phases, actions, collisions, statistiques. Simulation pure, sans rendu, pas fixe de 1/120 s.
import { CLOCK0, CLOCK_RATE, T, NEAR, toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, mulberry, smooth } from '../core/noise.js';
import { langue } from './snow.js';
import { TrackLog, TRACK } from './tracks.js';
import { KICK, kickWindow, stepClimb } from './climb.js';
import { stepDescent } from './descent.js';
import { phraseFor } from './phrases.js';
import { Guide, Plume } from './papi.js';
import { Genepi } from './genepi.js';

const LARGE = .5;                                                   // demi-largeur du skieur contre une paroi : ses skis ne la traversent pas
const DEPART = 2.4;                                                  // en haut du talus du parking (33 degrés) : le premier pas ne glisse pas
const NOON = 12 * 3600, QUALITY = [0, 0, 1, .55, .45, .8, .6, .8, 0];

export class Game {
  constructor(world, snow) {
    this.world = world; this.snow = snow; this.events = []; this.tracks = new TrackLog(); this.player = {}; this.stats = {}; this.profile = []; this._o = {}; this._s = {}; this.plume = new Plume(this.tracks); this.guide = new Guide(this); this.genepi = new Genepi(this); this.reset();
  }
  reset() {
    this.phase = 'climb'; this.running = true; this.time = 0; this.clock = CLOCK0; this.result = null; this.rnd = mulberry(1877); this.events.length = 0; this.tracks.clear(); this.snow.reset(); this.profile.length = 0; this._tr = null; this._pt = 0; this.plume.vider();
    Object.assign(this.stats, { slips: 0, falls: 0, slabs: 0, touches: 0, empties: 0, kicks: 0, kicksOK: 0, trees: 0, footDist: 0, dist: 0, downDist: 0, quality: 0, climbTime: 0, vmax: 0, air: 0 });
    Object.assign(this.player, { mode: 'skins', vx: 0, vy: 0, vz: 0, speed: 0, airborne: false, airT: 0, breath: 1, pace: .3, stride: 0, action: null, actionT: 0, actionDur: 1, kickSide: 1, lean: 0, crouch: 0, brake: 0, tuck: 0, slope: 0, side: 0, damage: 0, stability: 1, type: T.POWDER, depth: .3, wet: .2, nx: 0, ny: 1, nz: 0, turn: 0, slipAcc: 0, slabIn: 0, scrapeAcc: 0, wetSkins: 0, treeT: 0, spaceBuf: 0, eBuf: 0, slipCool: 0, peine: 0, peineY: 0, cale: 0, reel: 0, wantSwap: false, kickWait: 0 });
    for (let s = 1.5; s < 411; s += .7) { // la trace d'hier, à demi effacée, montre le départ et s'arrête au bord du plateau, où le vent a tout repris
      const q = this.world.onRoute(s), w = langue(s) + Math.sin(s * .11) * .9 * smooth(110, 140, s); this.tracks.push(q.x - q.dz * w, q.z + q.dx * w, Math.atan2(q.dx, -q.dz), TRACK.SKIN, .32, s < 2 ? 1 : 0); this.snow.press(q.x - q.dz * w, q.z + q.dx * w, .12); }
    const a = this.world.onRoute(DEPART), b = this.world.onRoute(40); this.place(a.x, a.z, Math.atan2(b.x - a.x, -(b.z - a.z)), 'climb'); this.guide.reset(); this.genepi.reset();
  }
  place(x, z, h, phase) { const p = this.player; this.phase = phase; p.x = x; p.z = z; p.heading = p.travel = h; p.mode = phase === 'descent' ? 'ski' : 'skins'; this.stick(); this.guide.absent(); if (this.guide.vue) this.guide.devant(); }   // placé à la main (vues de test) : pas de papi, sauf ?papi=1
  alt() { const p = this.player; return toAlt(this.world.hf.height(p.x, p.z)); }   // altitude du terrain IGN, sans l'épaisseur de neige
  stick() { const p = this.player; p.y = this.world.hf.height(p.x, p.z) + this.snow.surface(p.x, p.z); }
  emit(type, v = 1) { const p = this.player; this.events.push({ type, x: p.x, y: p.y, z: p.z, v }); }
  start(action, dur) { const p = this.player; p.action = action; p.actionT = 0; p.actionDur = dur; p.at = 0; }

  step(dt, inp) {
    if (this.phase === 'end') { this.guide.step(dt); this.genepi.step(dt); return; } this.time += dt; this.clock = CLOCK0 + this.time * CLOCK_RATE; const p = this.player, x = p.x, z = p.z;
    // Un appui fait pendant une glissade ou un arrêt forcé n'est pas perdu
    p.spaceBuf = Math.max(0, p.spaceBuf - dt); p.eBuf = Math.max(0, p.eBuf - dt); if (p.action && p.action !== 'kick' && p.action !== 'swap') { if (inp.spaceEdge) p.spaceBuf = .6; if (inp.eEdge) p.eBuf = .9; }
    if (this.phase === 'summit') this.stepSummit(dt); else if (this.phase === 'descent' && p.mode === 'ski') { const l = p.lean; stepDescent(this, dt, inp); this.genepi.tituber(dt, l); } else stepClimb(this, dt, inp);
    this.caught();
    const d = Math.hypot(p.x - x, p.z - z), s = this.stats; s.dist += d; if (p.mode === 'foot') s.footDist += d; s.vmax = Math.max(s.vmax, p.speed);
    if (this.phase === 'descent') { s.downDist += d; if (p.mode === 'ski' && !p.airborne) s.quality += d * QUALITY[p.type]; else if (p.airborne) s.quality += d * .8; }
    if (this.time >= this._pt) { this._pt += 1; this.profile.push([this.time, this.alt()]); }
    this.trace(); this.guide.step(dt); this.genepi.step(dt); if (this.phase === 'descent' && !p.airborne && Math.hypot(p.x - this.world.start.x, p.z - this.world.start.z) < 15) this.finish();
  }
  trace() { // journal des traces et tassement
    const p = this.player, t = this._tr, kind = p.mode === 'foot' ? TRACK.FOOT : p.mode === 'ski' ? TRACK.SKI : TRACK.SKIN, on = !p.airborne && p.depth > .04 && this.phase !== 'summit';
    if (!on) { if (t) t.cut = true; return; } const step = kind === TRACK.FOOT ? .68 : kind === TRACK.SKI ? .55 : .7;
    if (!t || Math.hypot(p.x - t.x, p.z - t.z) >= step) { const brk = !t || t.cut || t.kind !== kind || Math.hypot(p.x - t.x, p.z - t.z) > 3; this.plume.push(p.x, p.z, p.heading, kind, clamp(.4 + .6 * Math.abs(p.lean) + p.brake), brk ? 1 : 0); this._tr = { x: p.x, z: p.z, kind, cut: false }; this.snow.press(p.x, p.z, kind === TRACK.FOOT ? .2 : .3); }
  }
  caught() { // rattrapé par la coulée, à ski comme à pied : il faut filer pour en sortir
    const p = this.player, r = this.snow.release; if (!r || r.done || r.t < 1.1 || p.airborne || p.action === 'avalanche' || p.speed >= 9 || this.phase === 'summit') return;
    for (const m of r.move) if ((m.x - p.x) ** 2 + (m.z - p.z) ** 2 < 6) { this.start('avalanche', 6.5); return; }
  }
  // On ne passe pas le bord du vide : le pas est couché le long de lui, puis s'en écarte jusqu'à trouver le sol. Rien si on y était déjà (vue de test)
  auBord(nx, nz, dt) {
    const p = this.player, W = this.world; if (!W.vide(nx, nz) || W.vide(p.x, p.z)) return null; const b = W.bord(nx, nz), dx = nx - p.x, dz = nz - p.z, q = dz * b.nx - dx * b.nz, l = Math.max(Math.abs(q), .6 * dt), tx = q < 0 ? b.nz : -b.nz, tz = q < 0 ? -b.nx : b.nx; b.x = p.x; b.z = p.z;
    for (let a = 0; a < 1.7; a += .28) { const c = Math.cos(a) * l, s = Math.sin(a) * l, x = p.x + tx * c + b.nx * s, z = p.z + tz * c + b.nz * s; if (!W.vide(x, z)) { b.x = x; b.z = z; break; } } return b;
  }
  survole(p) { // en l'air : un puits se saute si l'élan suffit à le franchir, une paroi jamais
    const W = this.world; if (!W.puits.some((T) => Math.hypot(p.x - T.x, p.z - T.z) < T.r + 3)) return false; for (let t = 0; t < 3; t += .04) { const x = p.x + p.vx * t, z = p.z + p.vz * t; if (p.y + p.vy * t - 4.905 * t * t < W.hf.height(x, z)) return false; if (t && !W.vide(x, z)) return true; } return false;
  }
  airTree(p, x, z) { // un tronc arrête aussi en vol, et la Vierge, et le bord du vide (x, z : où l'on était)
    if (this.world.vide(p.x, p.z) && !this.world.vide(x, z) && !this.survole(p)) { const { nx, nz } = this.world.bord(p.x, p.z), q = Math.min(0, p.vx * nx + p.vz * nz); p.x = x; p.z = z; p.vx = (p.vx - q * nx) * .6; p.vz = (p.vz - q * nz) * .6; p.stability -= clamp(-q * .06, 0, .5); }
    const b = this.world.butee(p.x, p.z, LARGE); if (b && p.y < b.haut) { const q = Math.min(0, p.vx * b.nx + p.vz * b.nz); p.x = b.x; p.z = b.z; p.vx = (p.vx - q * b.nx) * .5; p.vz = (p.vz - q * b.nz) * .5; if (q < -2) { p.stability -= .3; this.touch(.04); } return; }
    const t = this.world.treeNear(p.x, p.z, .5); if (!t || p.y > t.y + t.h) return; const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || .01;
    p.x = t.x + dx / d * .53; p.z = t.z + dz / d * .53; this.emit('tree', Math.hypot(p.vx, p.vz)); this.stats.trees++; p.vx *= .3; p.vz *= .3; p.stability -= .45;
  }
  bounds(p) { const m = 26, X = -NEAR.x0 - m, Z = -NEAR.z0 - m; p.x = clamp(p.x, -X, X); p.z = clamp(p.z, -Z, Z); }
  moveGround(vx, vz, dt, fast = false) {
    const p = this.player; let nx = p.x + vx * dt, nz = p.z + vz * dt; const t = this.world.treeNear(nx, nz, .5); p.treeT = Math.max(0, p.treeT - dt);
    if (t) { // on contourne le tronc, avec un choc si on arrive vite
      const dx = nx - t.x, dz = nz - t.z, d = Math.hypot(dx, dz) || .01; const v = Math.hypot(vx, vz), head = -(vx * dx + vz * dz) / (d * (v || 1)), side = vx * dz - vz * dx > 0 ? -1 : 1, tw = side * Math.max(.6, v * .6) * dt / .53, c = Math.cos(tw), s = Math.sin(tw);
      nx = t.x + (dx * c - dz * s) / d * .53; nz = t.z + (dx * s + dz * c) / d * .53;   // on glisse autour du tronc, jamais collé dessus
      if (fast) { const rx = dx / d, rz = dz / d, q = Math.min(0, p.vx * rx + p.vz * rz); p.vx -= q * rx; p.vz -= q * rz; if (head > .35) { const tx = -side * dz / d, tz = side * dx / d; p.vx += tx * .5; p.vz += tz * .5; p.heading += angDiff(Math.atan2(tx, -tz), p.heading) * .22; } }
      if (p.treeT <= 0) { p.treeT = .6; this.emit('tree', v); this.stats.trees++; if (fast && v > 5 && head > .35) { p.stability -= .25 + head * v * .07; p.vx *= .4; p.vz *= .4; } } if (!fast) p.speed *= .8;
    }
    const vide = this.auBord(nx, nz, dt), b = vide || this.world.butee(nx, nz, LARGE);
    if (b) { // socle de la Vierge, croix, mur, bord du vide : on glisse le long, avec un choc à ski
      const v = Math.hypot(vx, vz), head = -(vx * b.nx + vz * b.nz) / (v || 1), sg = vz * b.nx - vx * b.nz > 0 ? 1 : -1, tx = -sg * b.nz, tz = sg * b.nx, e = head > .35 && !vide ? Math.max(.6, v * .6) * dt * head : 0; nx = b.x + tx * e; nz = b.z + tz * e;
      if (fast) { const q = Math.min(0, p.vx * b.nx + p.vz * b.nz); const vif = vide && v < 2.5 ? 0 : 1; p.vx += tx * .5 * vif - q * b.nx; p.vz += tz * .5 * vif - q * b.nz; if (head > .35 && vif) p.heading += angDiff(Math.atan2(tx, -tz), p.heading) * .22; if (p.treeT <= 0) { p.treeT = .6; if (v > 5 && head > .35) { p.stability -= .05 + head * v * .07; p.vx *= .4; p.vz *= .4; if (!vide) this.touch(.04); } } }
    }
    if (this.world.vide(nx, nz) && !this.world.vide(p.x, p.z)) { nx = p.x; nz = p.z; }
    p.x = nx; p.z = nz; this.bounds(p); this.stick();
  }
  touch(dmg) { const p = this.player; p.damage = clamp(p.damage + dmg); p.stability -= .2; this.stats.touches++; this.emit('touch'); }
  scrape(d, dmg) { const p = this.player; p.scrapeAcc += d; if (p.scrapeAcc > 1.1) { p.scrapeAcc = 0; this.touch(dmg); if (p.mode === 'ski') { p.vx *= .93; p.vz *= .93; } } }
  slip(dur, v, cost) { const p = this.player; p.slipCool = dur + .5; this.start('slip', dur); p.slipV = v; p.breath = clamp(p.breath - cost); p.speed = 0; if (!p.peine++) p.peineY = p.y; this.stats.slips++; this.emit('slip'); }
  fall() { const p = this.player; this.start('fall', 2.7); p.breath = clamp(p.breath - .15); p.stability = .7; this.stats.falls++; this.emit('fall', p.speed); }
  triggerSlab() { if (!this.snow.releaseSlab(this.player.x, this.player.z)) return; this.start('avalanche', 9); this.player.slabIn = 0; this.stats.slabs++; this.emit('slab'); }
  startSwap() { this.start('swap', 3); this.player.speed = 0; this.player.vx = this.player.vz = 0; this.emit(this.player.mode === 'foot' ? 'reski' : 'unski'); }
  startKick(up, slope) {
    const p = this.player; let d = angDiff(p.heading, up); if (Math.abs(d) < .3) d = d < 0 ? -1.1 : 1.1; p.kickSide = d > 0 ? -1 : 1; p.kickFrom = p.heading; p.kickTo = p.heading - 2 * d; if (Math.abs(angDiff(p.heading, up)) < .3) p.kickTo = p.heading + angDiff(up - d, p.heading);
    p.kickEasy = slope < 11; p.kickSet = null; p.kickHeld = true; p.kickWait = 0; p.kickWin = kickWindow(p); this.start('kick', KICK.total); p.speed = 0; this.stats.kicks++;
  }
  // Actions en cours. Renvoie vrai tant que l'action occupe le skieur.
  stepAction(dt, inp, o, up, slope) {
    const p = this.player; if (!p.action) return false; p.at += dt; p.actionT = clamp(p.at / p.actionDur); const sx = Math.sin(up), sz = -Math.cos(up), done = p.at >= p.actionDur;
    switch (p.action) {
      case 'kick': {
        p.breath = clamp(p.breath - dt * .012);
        if (p.kickSet === null) {
          const novice = this.stats.kicksOK === 0, early = p.at < KICK.land - p.kickWin; // au premier essai, un geste trop tôt ne compte pas
          let set = false; if (inp.spaceEdge && p.at > .12) set = !(novice && early); if (p.kickHeld && !inp.space) { p.kickHeld = false; if (p.at > .3) set = !(novice && early); }
          if (!set && !p.kickEasy && novice && p.at > KICK.land && p.kickWait < 1.2) { p.kickWait += dt; p.at = KICK.land; p.actionT = p.at / p.actionDur; } // première fois : le ski posé attend le second temps au lieu de punir
          if (set) p.kickSet = p.at; const late = p.at > KICK.land + p.kickWin + .06;
          if (p.kickEasy && p.at > KICK.land) p.kickSet = KICK.land;
          if (p.kickSet !== null || late) { const ok = p.kickSet !== null && (p.kickEasy || Math.abs(p.kickSet - KICK.land) <= p.kickWin); if (ok) { this.stats.kicksOK++; this.emit('kickOK'); } else { this.emit('kickFail'); this.slip(1.5, clamp(slope * .11, 1.2, 4.2), .11); return true; } }
        }
        if (done) { p.heading = p.kickTo; p.action = null; } p.travel = p.kickSet !== null && p.at > KICK.land ? lerp(p.kickFrom, p.kickTo, clamp((p.at - KICK.land) / (KICK.total - KICK.land))) : p.kickFrom; break;
      }
      case 'swap': p.breath = clamp(p.breath + dt * .05); if (done) { p.mode = p.mode === 'foot' ? (this.phase === 'descent' ? 'ski' : 'skins') : 'foot'; p.action = null; p.vx = p.vz = 0; p.stability = 1; } break;
      case 'slip': { p.heading += ((inp.right ? 1 : 0) - (inp.left ? 1 : 0)) * dt * .7; const v = p.slipV * (1 - p.actionT) ** .6; this.moveGround(-sx * v, -sz * v, dt); p.speed = v; if (done) { p.action = null; p.speed = 0; } break; }
      case 'rest': p.pace = 0; p.speed = 0; p.breath = clamp(p.breath + dt * .11); if (done) p.action = null; break;
      case 'fall': { const k = Math.exp(-dt * 1.9); p.vx = p.vx * k - o.gx * 1.6 * dt; p.vz = p.vz * k - o.gz * 1.6 * dt; this.moveGround(p.vx, p.vz, dt, true); p.speed = Math.hypot(p.vx, p.vz); p.lean = 0; if (done) { p.action = null; p.vx = p.vz = 0; p.heading = up + Math.PI + (this.rnd() - .5); p.stability = 1; } break; }
      case 'avalanche': { const run = p.at < p.actionDur * .5, v = run ? Math.min(9, p.at * 7) : 0; p.speed = v; if (v) this.moveGround(-sx * v, -sz * v, dt); p.breath = lerp(p.breath, .18, dt); if (done) { p.action = null; p.speed = 0; p.vx = p.vz = 0; } break; }
    }
    return true;
  }
  reachSummit() { this.phase = 'summit'; this.stats.climbTime = this.time; this.start('peel', 10); const p = this.player; p.speed = 0; p.kickFrom = p.heading; this.emit('summit'); }
  stepSummit(dt) { // dix secondes de calme face au Mont-Blanc, puis on plonge
    const p = this.player; p.at += this.genepi.pause(dt); p.actionT = clamp(p.at / 10); p.breath = clamp(p.breath + dt * .12); p.pace = .1; p.heading += angDiff(2.12, p.heading) * (1 - Math.exp(-dt * .8)); p.travel = p.heading;
    const q = 1 - Math.exp(-dt * 1.4), S = this.world.pied; p.x += (S.x - p.x) * q; p.z += (S.z - p.z) * q; const b = this.world.butee(p.x, p.z, LARGE);
    if (b) { const t = Math.sign((S.z - b.z) * b.nx - (S.x - b.x) * b.nz) * 1.6 * dt; p.x = b.x - t * b.nz; p.z = b.z + t * b.nx; } this.stick();   // les derniers pas, jusqu'aux pieds de la Vierge : on fait le tour du socle s'il le faut
    if (p.at >= 10) { this.phase = 'descent'; p.mode = 'ski'; p.action = null; p.vx = Math.sin(p.heading) * 2.4; p.vz = -Math.cos(p.heading) * 2.4; p.stability = 1; this._tr = null; }
  }
  finish() {
    const s = this.stats, p = this.player; this.phase = 'end'; this.running = false; p.speed = 0; p.vx = p.vz = 0; p.action = null; p.brake = 0; p.tuck = 0; this.profile.push([this.time, this.alt()]);
    const r = this.result = { time: this.time, climbTime: s.climbTime, descentTime: this.time - s.climbTime - 10 - this.genepi.duree, clock: this.clock, portage: s.footDist / Math.max(1, s.dist), touches: s.touches, skiable: s.quality / Math.max(1, s.downDist), slips: s.slips, falls: s.falls, slabs: s.slabs, empties: s.empties, trees: s.trees, damage: p.damage, vmax: s.vmax, beforeNoon: this.clock < NOON, kicks: s.kicks, kicksOK: s.kicksOK, papi: this.guide.retard() };
    let best = null; try { best = +localStorage.getItem('andey.best') || null; if (!this.noRecord && (!best || r.time < best)) localStorage.setItem('andey.best', r.time); } catch {} r.best = best; r.isBest = !best || r.time < best; r.phrase = this.genepi.phrase(r) || phraseFor(r); this.emit('finish');
  }
}
