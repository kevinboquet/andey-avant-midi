import * as THREE from 'three';
import { loadRaw } from './world/heightfield.js';
import { World } from './world/world.js';
import { Snow } from './sim/snow.js';
import { Game } from './sim/game.js';
import { Atmosphere } from './render/atmosphere.js';
import { ChaseCamera } from './render/camera.js';
import { Shadows } from './render/shadows.js';
import { Post } from './render/post.js';
import { CLOCK0, CLOCK_RATE } from './core/constants.js';
import { TACTILE, LEGER, portrait } from './core/ecran.js';
import { Regime } from './render/regime.js';

const Q = new URLSearchParams(location.search), num = (k, d) => (Q.has(k) ? +Q.get(k) : d);
let canvas = document.getElementById('c'); const uiRoot = document.getElementById('ui');
const charg = window.andeyChargement, etape = async (t, v) => { await charg?.etape(t, v); };     // écran de chargement (ui/chargement.js) : une phrase, une part de la barre
etape('Le relief se dessine', .08); const lire = async (f) => { const r = await fetch('./relief/d06d61920a/' + f); if (!r.ok) throw new Error(f); return r.arrayBuffer(); };
const world = new World(await loadRaw((f, poids) => (charg?.lire ? charg.lire('./relief/d06d61920a/' + f, .08, .40, poids) : lire(f))).catch((e) => { charg?.erreur(); throw e; }));
await etape('La neige se pose', .44); const snow = new Snow(world), game = new Game(world, snow);
// L'écran ne reçoit que la dernière passe, un quad : l'anticrénelage et la profondeur du canvas ne servent qu'à ?post=0
const nu = Q.get('post') === '0', NET = [1.25, 1.12, 1, .88, .76].map((v) => Math.min(v, devicePixelRatio)); let net = 0;
// Téléphone : la finesse (points de l'image par point de l'écran) part de 1,5, puis suit ce que la carte tient (render/regime.js)
// Au-delà de 1,27 million de points (1,9 sur un écran de 874 x 402), un grand écran ne montre plus la différence et chaque point pèse 49 octets sur la carte (cibles, anticrénelage, écran)
const regime = LEGER ? new Regime([.8, .9, 1, 1.15, 1.3, 1.5, 1.7, 1.9, 2.1].filter((v) => v <= Math.max(1, devicePixelRatio) && (v <= 1.5 || v * v * screen.width * screen.height <= 1.27e6)), Math.min(5, devicePixelRatio >= 1.5 ? 5 : 2)) : null;
function peintre() { const r = new THREE.WebGLRenderer({ canvas, antialias: nu, depth: nu, powerPreference: 'high-performance' }); canvas.addEventListener('webglcontextlost', perte); r.setPixelRatio(Q.has('dpr') ? num('dpr', 1) : regime ? regime.finesse : NET[net]); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = .92;
  // Chrome demande à la carte, sans attendre, si chaque programme est lié. Une matière de cuisson supprimée avant la réponse lève une erreur 1281, relevée bien plus tard et n'importe où : on ne supprime qu'une fois la réponse venue
  const gl = r.getContext(), ote = gl.deleteProgram, X = gl.getExtension('KHR_parallel_shader_compile'); gl.deleteProgram = (p) => { if (X && !gl.isContextLost() && !gl.getProgramParameter(p, X.COMPLETION_STATUS_KHR)) setTimeout(() => gl.deleteProgram(p), 250); else ote.call(gl, p); };
  return r;
}
let panne = false, charge = false, pertes = 0, renderer = await toile();                 // panne, charge, pertes, toile, perte : voir « contexte WebGL perdu »
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(48, 1, .15, 60000), chase = new ChaseCamera(camera, world, snow);
const atmos = new Atmosphere(scene), ctx = { THREE, scene, camera, renderer, world, snow, game, uiRoot, canvas, query: Q };
ctx.chase = chase; ctx.atmos = atmos; ctx.regime = regime; ctx.shadows = new Shadows(ctx); ctx.post = new Post(ctx);
const cote = new THREE.Vector2(), mods = ctx.mods = {}, apport = {};      // apport : ce que chaque module a posé dans la scène et dans les ombres
const MODULES = [['terrain', './render/terrain.js', 'TerrainView'], ['props', './render/props.js', 'PropsView'], ['chalets', './render/chalets.js', 'ChaletsView'], ['touffes', './render/touffes.js', 'TouffesView'], ['skier', './render/skier.js', 'SkierView'], ['papi', './render/papi.js', 'PapiView'], ['clouds', './render/clouds.js', 'CloudsView'], ['fx', './render/fx.js', 'FxView'], ['input', './core/input.js', 'Input'], ['audio', './audio/audio.js', 'Audio'], ['ui', './ui/ui.js', 'Ui'], ['film', './film/film.js', 'Film']];
async function monter([name, path, cls]) {
  const s = scene.children.length, o = ctx.shadows.casters.length, P = ctx.post, gl = renderer.getContext();
  // Ce qu'un module cuit par ctx.post.draw(matière, cible, n) part en n bandes, une commande chacune. D'un seul tenant l'atlas de la neige qui vole prend 150 ms : sur une machine chargée le système le tue, et le contexte avec
  P.draw = (m, t, n = 48) => { const x = t.texture, mip = x.generateMipmaps; x.generateMipmaps = false; t.scissorTest = true; for (let i = 0; i < n; i++) { const y = Math.round(i * t.height / n); t.scissor.set(0, y, t.width, Math.round((i + 1) * t.height / n) - y); if (i === n - 1) x.generateMipmaps = mip; Post.prototype.draw.call(P, m, t); gl.flush(); } t.scissorTest = false; };
  try { const m = await import(path); mods[name] = ctx[name] = new m[cls](ctx); } catch (e) { console.error(`module ${name} : ${e.stack || e.message}`); }
  delete P.draw; apport[name] = [scene.children.slice(s), ctx.shadows.casters.slice(o)];
}
// Les grosses cuissons d'abord : la carte graphique y travaille pendant que la forêt se plante. Puis on remet l'ordre de la liste, qui est celui des mises à jour
const CUITS = /^(terrain|clouds|fx)$/, ranger = () => { for (const [k] of MODULES) { const m = mods[k]; delete mods[k]; if (m) mods[k] = m; } };
const MOTS = { terrain: ['La montagne prend forme', .50], fx: ['Les nuages s’installent', .62], props: ['La forêt pousse', .70], skier: ['Les skis se chaussent', .88] };
for (const m of [...MODULES.filter((m) => CUITS.test(m[0])), ...MODULES.filter((m) => !CUITS.test(m[0]))]) { if (MOTS[m[0]]) await etape(...MOTS[m[0]]); await monter(m); } ranger();
function resize() { const w = innerWidth, h = innerHeight; if (LEGER) { renderer.getSize(cote); if (cote.x === w && cote.y === h && Math.abs(camera.aspect - w / h) < 1e-6 && ctx.post.main) return; }   // un téléphone annonce plusieurs fois la même taille en pivotant : ne rien refaire
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); ctx.post.resize(w, h); }
addEventListener('resize', resize); resize();

const pilot = Q.has('pilot') ? new (await import('./dev/autopilot.js')).AutoPilot(game, Q.get('pilot')) : null; game.noRecord = !!pilot || ['s', 'x', 'melt', 'phase', 'speed'].some((k) => Q.has(k));
let last = performance.now(), acc = 0, time = 0; const DT = 1 / 120, fr = []; ctx.loop = { paused: false }; let speed = num('speed', 1), frozen = Q.has('freeze');
// Au tout premier lancement, le skieur attend le premier appui (8 s au plus ; au doigt, tant qu'il faut : sans toucher, Safari n'ouvre pas le son) : le temps de voir le panneau et la trace d'hier
let waiting = !pilot && !Q.has('s') && !Q.has('x') ? (TACTILE ? Infinity : 8) : 0; const go = (e) => { if (!e.metaKey && !e.ctrlKey && !portrait()) waiting = 0; }; addEventListener('keydown', go); addEventListener('pointerdown', go);
const keys = { left: false, right: false, up: false, down: false, space: false, e: false };
function restart() { const t = performance.now(); game.reset(); pilot?.reset(); chase.snap(game); for (const m of Object.values(mods)) m.reset?.(game); acc = 0; last = performance.now(); console.info('reprise en ' + (last - t).toFixed(0) + ' ms'); }

// Vues de test : ?s=abscisse sur l'itinéraire | ?x=&z= | ?h=cap en degrés | ?melt=secondes de fonte | ?freeze
if (Q.has('melt')) { const n = num('melt', 0); for (let i = 0; i < n * 30; i++) snow.step(1 / 30, CLOCK0 + i / 30 * CLOCK_RATE); game.time = n; game.clock = CLOCK0 + n * CLOCK_RATE; }
if (Q.has('s') || Q.has('x')) { const p = Q.has('s') ? world.onRoute(num('s', 0)) : { x: num('x', 0), z: num('z', 0), dx: 0, dz: -1 }; game.place(p.x, p.z, Q.has('h') ? num('h', 0) * Math.PI / 180 : Math.atan2(p.dx, -p.dz), Q.get('phase') || 'climb'); }
if (Q.get('genepi') === '1') game.genepi.forcer();
chase.snap(game);

function step(dt) {
  const inp = mods.input ? mods.input.state : keys;
  acc += dt * speed; let n = 0; while (acc >= DT && n < 400) { if (pilot && n % 2 === 0) pilot.press(DT * 2); game.step(DT, inp); acc -= DT; n++; if (inp.consume) inp.consume(); }
  if (n && game.running) snow.step(n * DT, game.clock);
}
// Perdu dans le brouillard loin des piquets : une éclaircie finit par s'ouvrir
let lost = 0, open = 0;
function clearing(dt) {
  const p = game.player, alt = p.y / .3 + 1000, off = game.phase !== 'end' && alt > 1465 && alt < 1600 && world.nearRoute(p.x, p.z).d > 17; lost = off ? lost + dt : Math.max(0, lost - dt * 2);
  open += ((lost > 7 ? 1 : 0) - open) * (1 - Math.exp(-dt * .5)); return open;
}
// Écran à 120 Hz : une image sur deux, donc 60 images/s bien régulières. Machine qui peine : la résolution baisse d'un cran.
const pas = new Float32Array(48); let montre = false, np = 0, avant = 0, vif = false, lent = 0, ecran = 16.7;
function rythme(now) { pas[np++ % 48] = now - avant; avant = now; if (np % 48 === 0) { ecran = pas.slice().sort()[24]; vif = ecran < 11; } return regime?.trente ? now - last > 26 : !vif || now - last > 13.5; }
// Téléphone : la finesse monte et descend, et passe à 30 images/s s'il le faut. Jamais pendant une pause ni pendant le film, qui a ses propres images
function allure(raw) {
  if (Q.has('dpr') || document.hidden) return; if (ctx.loop.paused || frozen) return regime.zero(); if (!regime.voir(raw, ecran / 1000)) return;
  ctx.loop.trente = regime.trente; renderer.setPixelRatio(regime.finesse); ctx.post.resize(); console.info('finesse x' + regime.finesse + (regime.trente ? ', 30 images/s' : ''));
}
function nettete(raw) {
  if (Q.has('dpr') || document.hidden || net >= NET.length - 1) return; lent = raw > .0195 && raw < .2 ? lent + 1 : Math.max(0, lent - .34);
  if (lent > 40) { lent = 0; renderer.setPixelRatio(NET[++net]); resize(); console.info('résolution x' + NET[net]); }
}
function frame(now) {
  requestAnimationFrame(frame); if (!rythme(now) || panne) return; const raw = (now - last) / 1000, dt = Math.min(raw, .05); last = now; fr.push(raw); if (fr.length > 240) fr.shift(); if (!ctx.loop.paused) time += dt; if (time > 3) if (regime) allure(raw); else nettete(raw);
  if (mods.input?.poll) mods.input.poll(); if (mods.input?.pressed?.('restart')) restart(); if (mods.input?.pressed?.('aide')) mods.ui?.aide.basculer();
  if (mods.input?.pressed?.('film')) mods.film?.toggle?.(game); if (ctx.loop.paused) return;   // le film a pris la main et appelle ctx.draw lui-même
  if (waiting > 0) waiting -= dt; else if (!frozen) step(dt);
  mods.film?.record?.(dt * speed, game); atmos.clear = clearing(dt); draw(frozen ? 0 : dt, frozen ? 0 : dt * speed, game); if (!montre) { montre = true; charg?.fini(); }
}
// Met toutes les vues à jour sur l'état g et rend une image. cadre(camera, dt) remplace la caméra de poursuite (film).
function draw(dt, sdt, g = game, cadre = null) {
  if (cadre) cadre(camera, dt); else chase.update(dt, g);
  atmos.update(g.clock, camera, g.player.y, time);
  for (const m of Object.values(mods)) if (m !== mods.film) m.update?.(sdt, g, camera, time);
  ctx.shadows.update(sdt, g, camera); g.events.length = 0; g.snow.dirty.length = 0; ctx.post.render(dt, g);
}
ctx.draw = (dt, sdt, g, cadre) => { time += dt; draw(dt, sdt, g, cadre); };

// ---------- contexte WebGL perdu ----------
// Machine chargée, sortie de veille, pilote relancé : le système reprend la carte graphique avec tout ce qu'elle contenait. La partie, elle, vit en mémoire : on la suspend,
// on prend une toile neuve et on refait ce qui se cuit. three renvoie de lui-même les maillages et les textures de données.
function dire(t) {
  let e = document.getElementById('panne'); if (!e) { e = document.createElement('div'); e.id = 'panne'; e.setAttribute('role', 'status'); e.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#8d949c;transition:opacity .5s ease'; e.append(document.createElement('p')); document.body.append(e); }
  e.firstChild.style.cssText = 'margin:0 24px;max-width:34em;padding:10px 16px;border-radius:4px;background:rgba(20,28,40,.68);color:#fff;text-align:center;font:600 clamp(15px,1.05vw,18px)/1.35 "Avenir Next",Avenir,"Segoe UI",system-ui,sans-serif'; e.firstChild.textContent = t; return e;
}
function lever() { const e = document.getElementById('panne'); if (e) { e.id = ''; e.style.opacity = 0; setTimeout(() => e.remove(), 500); } }
function attendre(ms) { return new Promise((r) => setTimeout(r, ms)); }
// Après deux pertes rapprochées, Chrome refuse tout contexte pendant deux minutes : on redemande, sur une toile d'essai, jusqu'à ce qu'il cède
async function toile() {
  for (let i = 0; ; i++) { if (!i || document.createElement('canvas').getContext('webgl2')) try { return peintre(); } catch (e) { console.warn(e.message); } dire('La carte graphique ne répond plus. Le jeu reprendra dès son retour, d’ici deux minutes.'); await attendre(2000); }
}
function perte(e) {
  e.preventDefault(); if (e.target !== canvas) return; pertes++; if (panne) return; panne = true; dire('La carte graphique a décroché. On reprend là où vous étiez.');
  mods.film?._quitter(true); mods.input?.release(); if (TACTILE) mods.audio?.silence(true); if (charge) retablir();
}
async function retablir() {
  const t = performance.now(); let n; await attendre(60);
  do { // une nouvelle perte pendant la remise en état : on recommence
    n = pertes; const c = canvas.cloneNode(); canvas.replaceWith(c); canvas = ctx.canvas = c; renderer.dispose(); if (n > 1 && net < NET.length - 1) net++; if (n > 1 && regime?.i) regime.i--; renderer = ctx.renderer = await toile();   // dès la deuxième perte, un cran de résolution en moins
    const o = ctx.shadows.casters; ctx.shadows = new Shadows(ctx); ctx.shadows.casters = o; ctx.post = new Post(ctx);
    for (const m of MODULES) if (!mods[m[0]] || CUITS.test(m[0])) { const [s, o] = apport[m[0]]; for (const x of s) scene.remove(x); ctx.shadows.casters = ctx.shadows.casters.filter((x) => !o.includes(x)); await monter(m); await attendre(0); }
    ranger(); try { mods.props?.forest.recuire(renderer); if (mods.ui) mods.ui.fond = new mods.ui.fond.constructor(ctx); resize(); draw(0, 0, game); } catch (e) { console.error(e); } await attendre(30);
  } while (pertes !== n);
  Object.assign(window.andey, ctx); acc = 0; if (!frozen) waiting = Math.max(waiting, 1.5); await attendre(Math.max(0, 1500 - performance.now() + t)); mods.input?.release();
  last = performance.now(); panne = false; if (TACTILE) mods.audio?.silence(portrait()); lever(); console.info('contexte WebGL refait en ' + (last - t).toFixed(0) + ' ms');
}
// Téléphone : la première image se prépare derrière l'écran de chargement (c'est là que Safari traduit les shaders), une commande par passe : d'un seul tenant, elle tiendrait la carte trop longtemps. En mode économie d'énergie, l'écran ne donne que 30 images par seconde : autant le savoir d'emblée
if (regime && !panne) {
  await etape('Dernières traces', .95); const f = renderer.render, gl = renderer.getContext(); renderer.render = (...a) => { f.apply(renderer, a); gl.flush(); }; try { draw(0, 0, game); draw(0, 0, game); } catch (e) { console.error(e); } renderer.render = f; let t0 = 0, plus = 99;
  for (let i = 0; i < 7; i++) await Promise.race([attendre(120), new Promise((ok) => requestAnimationFrame((t) => { if (t0) plus = Math.min(plus, t - t0); t0 = t; ok(); }))]);
  if (plus > 27 && plus < 60) { regime.eco(); ctx.loop.trente = true; }
}
charge = true; if (panne) retablir(); else lever();
// Retour au premier plan (appel, autre onglet) : pas de saut de temps, aucun doigt resté posé
document.addEventListener('visibilitychange', () => { if (!TACTILE) return; last = performance.now(); acc = 0; mods.input?.release(); });
window.andey = { ...ctx, pilot, mods, chase, atmos, restart, keys, ready: true, setSpeed: (v) => (speed = v), freeze: (v) => (frozen = v), fps: () => Math.round(fr.length / fr.reduce((a, b) => a + b, 1e-6)) };
requestAnimationFrame(frame);
