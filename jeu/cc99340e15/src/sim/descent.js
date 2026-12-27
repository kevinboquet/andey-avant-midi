// Descente : point matériel sur le relief, skis orientables, carres, dérapage, sauts, stabilité.
import { T } from '../core/constants.js';
import { angDiff, clamp, lerp, smooth } from '../core/noise.js';

const G = 9.81, DEG = 180 / Math.PI;
//            herbe caill. poudre croûte glace  vent  lourde plaque ruiss.
const MU    = [.29, .42, .046, .038, .020, .040, .060, .045, .45];
const EDGE  = [6.0, 5.0, 10.5, 9.0, 4.6, 10.0, 8.0, 10.0, 5];       // tenue latérale (m/s²)
const SAFE  = [9.0, 5.0, 19.0, 13.0, 11.5, 15.0, 14.6, 17.0, 6];    // vitesse sûre
const DRAG  = [0, 0, .0022, .0006, 0, .0006, .0042, .0006, .01];
export const safeSpeed = (type, damage = 0) => SAFE[type] * (1 - .32 * damage);

export function stepDescent(g, dt, inp) {
  const p = g.player, { hf } = g.world, o = hf.sample(p.x, p.z, g._o), sn = g.snow.sample(p.x, p.z, g._s);
  p.type = sn.type; p.depth = sn.eff; p.wet = sn.wet;
  const tanS = Math.hypot(o.gx, o.gz), slope = Math.atan(tanS) * DEG, up = Math.atan2(o.gx, -o.gz), ground = o.y + g.snow.surface(p.x, p.z);
  if (!p.airborne && g.stepAction(dt, inp, o, up, slope)) return;
  // E : on freine d'abord, on déchausse une fois presque arrêté. Tourner ou accélérer annule.
  if (inp.eEdge || p.eBuf > 0) { p.eBuf = 0; p.wantSwap = true; } else if (inp.left || inp.right || inp.up) p.wantSwap = false;
  if (p.wantSwap && !p.airborne && p.speed < 1.8) { p.wantSwap = false; g.startSwap(); return; }
  const braking = inp.down || p.wantSwap;
  const turn = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), h0 = p.speed;
  p.lean += (turn - p.lean) * (1 - Math.exp(-dt * (p.airborne ? 3 : 6.5))); p.brake += ((braking ? 1 : 0) - p.brake) * (1 - Math.exp(-dt * 7)); p.tuck += ((inp.up && !turn && !braking ? 1 : 0) - p.tuck) * (1 - Math.exp(-dt * 4));
  p.pace = clamp(p.speed / 12, .2, 1); p.slope = Math.atan(o.gx * Math.sin(p.heading) - o.gz * Math.cos(p.heading)); p.side = Math.atan(o.gx * Math.cos(p.heading) + o.gz * Math.sin(p.heading)); p.nx = -o.gx; p.ny = 1; p.nz = -o.gz;
  const wr = lerp(2.75, 1.5, clamp(h0 / 18)) * (1 - .35 * p.tuck) * (p.breath < .2 ? .75 : 1);
  p.heading += p.lean * wr * dt * (p.airborne ? .7 : 1);

  if (p.airborne) {
    const x = p.x, z = p.z; p.vy -= G * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt; p.airT = (p.airT || 0) + dt; g.airTree(p, x, z); g.stats.air = Math.max(g.stats.air, p.airT); g.bounds(p);
    const q = hf.sample(p.x, p.z, g._o), gy = q.y + g.snow.surface(p.x, p.z);
    if (p.y <= gy) {
      const n = 1 / Math.hypot(q.gx, 1, q.gz), vn = -(p.vx * -q.gx + p.vy + p.vz * -q.gz) * n; const real = p.airT > .12 && vn > .6; p.y = gy; p.airborne = false; p.airT = 0;
      const soft = sn.type === T.POWDER || sn.type === T.HEAVY ? 1.25 : 1, mis = Math.abs(angDiff(p.heading, Math.atan2(p.vx, -p.vz)));
      p.stability -= Math.max(0, vn / soft - 3.6) * .17 + (mis > .6 && h0 > 5 ? .55 : 0); if (real) { p.crouch = clamp(vn / 7); g.emit('land', vn); }
      if (vn > 1) { p.vx *= .97; p.vz *= .97; }
      if (sn.type === T.ROCK) g.touch(.06);
    }
    p.speed = Math.hypot(p.vx, p.vy, p.vz); p.travel = Math.atan2(p.vx, -p.vz); return;
  }
  p.crouch = Math.max(0, p.crouch - dt * 2.4);

  const c2 = 1 / (1 + tanS * tanS), cos = Math.sqrt(c2), fx = Math.sin(p.heading), fz = -Math.cos(p.heading), rx = -fz, rz = fx;
  p.vx -= G * o.gx * c2 * dt; p.vz -= G * o.gz * c2 * dt;
  let vf = p.vx * fx + p.vz * fz, vs = p.vx * rx + p.vz * rz; const sp = Math.hypot(vf, vs), ang = Math.atan2(Math.abs(vs), Math.abs(vf) + .3);
  // Les carres annulent la vitesse latérale ; en virage propre l'énergie est rendue vers l'avant
  const hold = EDGE[sn.type] * (1 - .3 * p.damage) * (.45 + .55 * Math.abs(p.lean) + .3 * p.brake) * dt * 1.5, nv = Math.abs(vs) <= hold ? 0 : vs - Math.sign(vs) * hold;
  const keep = .9 * (1 - smooth(.18, .75, ang)) * (1 - p.brake), vf2 = Math.sign(vf || 1) * Math.sqrt(Math.max(0, vf * vf + (vs * vs - nv * nv) * keep)); vs = nv; vf = vf2;
  // Frottements
  let mu = MU[sn.type] + .06 * p.damage * (sn.type >= T.POWDER ? 1 : .3) + sn.debris * .1; const dr = lerp(.0112, .0066, p.tuck) + DRAG[sn.type] * clamp(sn.eff * 2.5), v = Math.hypot(vf, vs);
  if (sn.track > .4 && sn.type >= T.POWDER) mu *= .85; mu += .07 * sn.route; p.racle = sn.route > .3;   // les carres raclent le goudron
  let dec = mu * G * cos + dr * v * v + p.brake * (2.2 + EDGE[sn.type] * .42) * clamp(v / 2); dec = Math.min(dec * dt, v); if (v > 1e-4) { vf -= vf / v * dec; vs -= vs / v * dec; }
  // Pousser sur les bâtons à petite vitesse ; calé au fond d'un creux plus d'une seconde, flèche haut fait sortir en canard, quelques pas à la fois
  p.cale = inp.up && !braking ? clamp(p.cale + (p.reel < .5 ? dt : -dt * .5), 0, 3) : 0; const canard = p.cale > 1 ? 5 : 1;
  const downhill = -(o.gx * fx + o.gz * fz); if (vf < 3.4 && !braking && p.speed < 3.4) { const push = (sn.type >= T.POWDER && sn.type !== T.WATER ? 2.1 : 3.9) * (inp.up ? 1.25 : .8) * (downhill < -.12 ? .55 : 1) * canard; const lim = canard > 1 ? 1.2 : sn.type >= T.POWDER ? 3 : 1.1; if (vf < lim) vf += push * dt; p.stride += dt * .9; }
  p.vx = fx * vf + rx * vs; p.vz = fz * vf + rz * vs; const sh = Math.hypot(p.vx, p.vz);
  p.travel = sh > .4 ? Math.atan2(p.vx, -p.vz) : p.heading; if (sh > 1) p.heading += angDiff(p.travel, p.heading) * (1 - Math.exp(-dt * 1.6 * (1 - Math.abs(p.lean)) * (1 - p.brake)));

  // Presque à l'arrêt, les spatules retombent vers l'aval
  if (sh < 1.6 && !braking && !turn && slope > 5) { const dn = angDiff(up + Math.PI, p.heading); if (Math.abs(dn) > .9) p.heading += Math.sign(dn) * dt * .9; }

  // Stabilité : vitesse de trop pour la neige, dérapage, semelles abîmées
  const safe = safeSpeed(sn.type, p.damage) * (1 - .22 * Math.abs(p.lean)) * (1 + .08 * p.brake), over = sh / safe; let ds = .42;
  if (over > 1) ds = -(over * over - 1) * 1.35; if (ang > .6 && sh > 6 && p.brake < .5) ds -= .5; if (sn.debris > .4 && sh > 6) ds -= .7;
  p.stability = clamp(p.stability + ds * dt, -1, 1); p.breath = clamp(p.breath + dt * (.028 - .03 * Math.abs(p.lean) * clamp(sh / 10) - .022 * p.tuck));
  if (sn.type === T.ROCK) g.scrape(sh * dt, .02); else if (sn.eff < .15 && sn.rock > .45) g.scrape(sh * dt * .16, .035); else if (sn.type === T.GRASS) p.damage = clamp(p.damage + sh * dt * .0012);
  if (p.stability <= 0) { g.fall(); return; }

  // Déplacement, décollage naturel ou saut
  const vy = o.gx * p.vx + o.gz * p.vz, px = p.x, pz = p.z; p.speed = Math.hypot(p.vx, vy, p.vz);
  if (inp.spaceEdge && sh > 1.5) { p.vy = vy + 3.5; p.airborne = true; p.y += .03; g.emit('jump'); return; }
  const top = (t) => hf.height(p.x + p.vx * t, p.z + p.vz * t) + g.snow.surface(p.x + p.vx * t, p.z + p.vz * t), la = .16, t0 = .03;
  if (sh > 6) { const vs1 = (top(0) - top(-t0)) / t0; if (p.y + vs1 * la - .5 * G * la * la > top(la) + .1 && p.y + vs1 * t0 - .5 * G * t0 * t0 > top(t0)) { p.vy = vs1; p.airborne = true; p.airT = 0; return; } }
  g.moveGround(p.vx, p.vz, dt, true);
  const real = Math.hypot(p.x - px, p.z - pz); p.reel += (real / dt - p.reel) * .05; if (sn.slab > .5) { p.slabIn = (p.slabIn || 0) + real; if (p.slabIn > 2.2 && g.snow.releaseSlab(p.x, p.z)) { p.slabIn = 0; g.emit('slab'); g.stats.slabs++; } } else p.slabIn = 0;
  p.mode = 'ski'; void ground;
}
