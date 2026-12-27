// Montée : peaux de phoque ou à pied. Puissance limitée, souffle, accroche des peaux, conversions.
import { T, NEAR } from '../core/constants.js';
import { angDiff, clamp, lerp, smooth } from '../core/noise.js';

const DEG = 180 / Math.PI;
// Angle de trace maximal tenu par les peaux, surcroît d'effort et vitesse relative par type de neige
export const GRIP = [19.5, 14, 25, 21, 15, 24, 23.5, 23, 13], LOAD = [.18, .4, .18, .05, .1, 0, .2, 0, .35], PACE = [.62, .42, .94, 1, .95, 1.03, .86, 1.03, .5];
export const KICK = { land: .66, total: 1.2 };

// Qui glisse et reglisse sans rien gagner finit par s'appliquer : à partir du troisième décrochage de suite, ses peaux tiennent un peu mieux, puis de mieux en mieux. Deux mètres et demi de montée, et on n'en parle plus
const applique = (p) => clamp(p.peine - 2, 0, 5);
export function kickWindow(p) { // demi-largeur de la fenêtre de conversion, en secondes
  return Math.min(.25, .2 - (p.type === T.ICE ? .05 : 0) - (p.breath < .3 ? .06 : 0) + (p.pace < .35 ? .05 : 0) - (p.pace > .7 ? .07 : 0) + .03 * applique(p));
}

export function stepClimb(g, dt, inp) {
  const p = g.player, { hf } = g.world, o = hf.sample(p.x, p.z, g._o), sn = g.snow.sample(p.x, p.z, g._s), foot = p.mode === 'foot';
  p.type = sn.type; p.depth = sn.eff; p.wet = sn.wet; p.racle = sn.route > .3;
  const tanS = Math.hypot(o.gx, o.gz), slope = Math.atan(tanS) * DEG, up = Math.atan2(o.gx, -o.gz);
  if (g.stepAction(dt, inp, o, up, slope)) return;

  // Allure : croisière par défaut, haut = forcer, bas = ralentir jusqu'à l'arrêt
  const want = inp.down ? 0 : inp.up ? 1 : .5; p.pace += clamp(want - p.pace, -dt * 1.5, dt * 1.1); if (want === 0 && p.pace < .03) p.pace = 0;
  // Angle de la trace
  const turn = (inp.right ? 1 : 0) - (inp.left ? 1 : 0); p.turn = lerp(p.turn || 0, turn, 1 - Math.exp(-dt * 7));
  p.heading += p.turn * dt * (foot ? 2.3 : lerp(1.35, .95, clamp(slope / 35)));
  const sx = Math.sin(p.heading), sz = -Math.cos(p.heading), along = o.gx * sx + o.gz * sz, a = Math.atan(along) * DEG, sinA = Math.sin(a / DEG);
  p.slope = a / DEG; p.side = Math.atan(o.gx * Math.cos(p.heading) + o.gz * Math.sin(p.heading)); p.nx = -o.gx; p.ny = 1; p.nz = -o.gz;

  if ((inp.spaceEdge || p.spaceBuf > 0) && !foot) { p.spaceBuf = 0; g.startKick(up, slope); return; }
  if (inp.eEdge || p.eBuf > 0) { p.eBuf = 0; g.startSwap(); return; }

  // Puissance : 1 = croisière tenable. Vitesse limitée par la pente et le frottement.
  const m = p.pace <= .5 ? p.pace * 2 : 1 + (p.pace - .5) * .9, tr = clamp(sn.track * 1.4), deep = foot ? smooth(.12, .5, sn.eff) * (sn.type === T.ICE ? 0 : sn.type === T.CRUST || sn.type === T.WIND || sn.type === T.SLAB ? .3 : sn.type === T.HEAVY ? .62 : 1) : 0;
  let v, load;
  if (foot) {
    v = Math.min(3.1, Math.min(2.3, 1.12 / (Math.max(0, sinA) + .36)) * m * (a < -6 ? 1.15 : 1)) * lerp(1, .45, deep) * (sn.type === T.WATER ? .7 : 1);
    load = m ** 1.5 * (.72 + .8 * Math.max(0, (a - 16) / 20) + .5 * deep);
  } else {
    v = Math.min(5.3, 1.92 / (Math.max(0, sinA) + .13)) * m * lerp(PACE[sn.type], 1.05, tr * (sn.type >= T.POWDER ? 1 : 0)) * (1 - .12 * p.damage);
    if (a < -6) v = Math.min(v * 1.15, 5.2);
    load = m ** 1.7 * (.86 + 1.75 * Math.max(0, (a - 13.5) / 14) ** 1.25 + LOAD[sn.type] * (1 - .8 * tr));
  }
  // Paroi à pied : escalade lente mais régulière, sans se vider
  if (foot && slope > 53 && a > 8) { v *= .38; load = Math.min(load, 1); }
  const branches = g.world.canopy(p.x, p.z) > 2.5 ? .84 : 1; v *= branches; p.load = load;
  p.breath = clamp(p.breath + dt * (load > 1 ? -(load - 1) * .038 : (1 - load) * .115));
  if (p.breath <= .001) { g.start('rest', 5); g.emit('empty'); g.stats.empties++; return; }

  if (!foot) {
    // Les peaux décrochent au-delà de l'angle tenu par la neige
    p.wetSkins = Math.max(0, (p.wetSkins || 0) - dt); if (sn.type === T.WATER) p.wetSkins = 5; p.slipCool = Math.max(0, (p.slipCool || 0) - dt);
    const hold = GRIP[sn.type] + 3 * tr - 5 * Math.max(0, p.pace - .5) - 3 * p.damage - (p.wetSkins > 0 ? 1.5 : 0) + 2 * applique(p); p.hold = hold; if (p.peine && p.y > p.peineY + 2.5) p.peine = 0;
    if (a > hold && p.pace > .05 && p.slipCool <= 0) { p.slipAcc = (p.slipAcc || 0) + dt * (a - hold) / 3.2; if (p.slipAcc > 1) { p.slipAcc = 0; g.slip(.85, 1.3 + (a - hold) * .08, .05); return; } } else p.slipAcc = Math.max(0, (p.slipAcc || 0) - dt);
    // Dévers en glace : on dérape doucement vers l'aval
    if (sn.type === T.ICE && slope > 24) { const c = (slope - 24) * .035 * dt, x = p.x - o.gx / tanS * c, z = p.z - o.gz / tanS * c; if (!g.world.vide(x, z)) { p.x = x; p.z = z; } }
  }
  if (!foot && slope > 44 && a > 8) { v *= .12; if (p.pace > .05 && p.slipCool <= 0) { g.slip(1, 2.2, .08); return; } }
  p.speed = lerp(p.speed, v, 1 - Math.exp(-dt * 5)); p.travel += angDiff(p.heading, p.travel) * (1 - Math.exp(-dt * 6));
  const px = p.x, pz = p.z; g.moveGround(sx * p.speed * Math.cos(a / DEG), sz * p.speed * Math.cos(a / DEG), dt); const real = Math.hypot(p.x - px, p.z - pz);
  if (!foot) { if (sn.type === T.ROCK) g.scrape(real, .011); else if (sn.type === T.GRASS) p.damage = clamp(p.damage + real * .0009); }
  p.stride += dt * p.speed / (foot ? 1.35 : Math.max(2.5, 1.6 + .62 * p.speed)); p.stability = 1; p.crouch = 0; p.lean = 0; p.brake = 0; p.tuck = 0;
  if (sn.slab > .5) { p.slabIn = (p.slabIn || 0) + real; if (p.slabIn > 2.2) g.triggerSlab(); } else p.slabIn = 0;
  if (g.phase === 'climb') { const S = g.world.summit, V = g.world.vierge; if (Math.hypot(p.x - S.x, p.z - S.z) < 2.6 || (p.y > V.y - 2.5 && Math.hypot(p.x - V.x, p.z - V.z) < 4.6)) g.reachSummit(); }   // au pied de la Vierge, par n'importe quel côté : derrière elle, l'échancrure
}
