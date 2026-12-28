// Boire un coup au goulot : la main va chercher la flasque dans la poche du sac (ou la banane du papi), l'autre l'ouvre, on la lève, deux gorgées la tête en arrière, et elle retourne dans sa poche.
// Le geste se joue par-dessus la pose du moment : tete() retouche le vecteur de pose avant qu'il soit résolu, bras() reprend ensuite les deux bras. Tout suit p.boire, en secondes, donc le film le rejoue.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../core/noise.js';
import { BOIRE } from '../sim/genepi.js';
import { atmosUniforms } from './atmosphere.js';
import { DEPTH_GLSL, depthUniforms, FX } from './post.js';
import { B, J, L } from './skier-rig.js';
import { K } from './skier-poses.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), HAUT = .092;                      // HAUT : du milieu du poing au goulot
const pal = (a, b, c, d, t) => smooth(a, b, t) * (1 - smooth(c, d, t)), { dur: FIN, bouchon: OUVRE, leve: LEVE, trinque: TIENT, bec: BEC, baisse: BAISSE } = BOIRE;
const t1 = V(), t2 = V(), t3 = V(), t4 = V(), t5 = V(), pole = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4();
const ARM0 = [0, 1].map((i) => V().subVectors(V(...J.elbow[i]), V(...J.shoulder[i])).normalize());
// Main droite, dans le repère du buste (x à droite, y en haut, z derrière) : place du poing, sens des doigts, sens du pouce (le goulot est du côté du pouce)
const P = (h, y, u) => ({ h: V(...h), y: V(...y), u: V(...u) });
const LIEUX = { hanche: P([.40, -.36, -.02], [-.20, -.86, -.10], [-.05, .10, -1]), poche: P([.185, -.40, .19], [-.12, -.90, .42], [0, -.42, -.90]), banane: P([.15, -.42, .16], [-.30, -.80, .45], [0, -.42, -.90]), poitrine: P([.10, -.19, -.31], [-.62, .12, -.78], [-.12, 1, .05]), leve: P([.17, .10, -.46], [-.34, .42, -.84], [-.10, .92, .30]), tend: P([.03, .12, -.50], [-.30, .40, -.86], [-.10, .94, .22]) };      // tend : le papi, vers le joueur
const SIEN = { poche: 'banane', leve: 'tend' };                                  // ce que le papi fait autrement
// [instant, lieu, 1 si l'on ne fait que passer]
const TRAJET = [[0, 'libre'], [.18, 'hanche', 1], [.38, 'poche'], [.44, 'poche'], [.62, 'hanche', 1], [OUVRE - .10, 'poitrine'], [OUVRE + .03, 'poitrine'], [LEVE, 'leve'], [TIENT, 'leve'], [BEC, 'bec'], [BAISSE - .06, 'bec'], [2.51, 'poitrine', 1], [2.62, 'hanche', 1], [2.76, 'poche'], [FIN, 'libre']];

// --- La flasque : inox, un bouchon retenu par une patte
function tour(prof, n = 20) { // sections [hauteur, demi-largeur, demi-épaisseur, sombre] en carré arrondi
  const p = [], a = [], ix = []; prof.forEach(([y, w, e, d = 0]) => { for (let j = 0; j <= n; j++) { const f = j / n * Math.PI * 2, c = Math.cos(f), s = Math.sin(f), k = w > e * 1.3 ? .62 : 1; p.push(Math.sign(c) * Math.abs(c) ** k * w, y, Math.sign(s) * Math.abs(s) ** k * e); a.push(.02, 0, 5, d); } });
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < n; j++) { const b = i * (n + 1) + j; ix.push(b, b + n + 1, b + 1, b + 1, b + n + 1, b + n + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aSki', new THREE.Float32BufferAttribute(a, 4)); g.setAttribute('iSkin', new THREE.BufferAttribute(new Float32Array(p.length / 3).fill(1), 1)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
function flasque(v) {
  const g = new THREE.Group(), corps = new THREE.Mesh(tour([[-.078, 0, 0], [-.078, .036, .0125], [-.072, .042, .0165], [.046, .044, .0170], [.060, .036, .0150], [.068, .016, .0125], [.070, .0115, .0115], [.074, .0112, .0112], [.074, .0135, .0135], [.077, .0135, .0135], [.077, .0108, .0108], [HAUT, .0108, .0108], [HAUT, .007, .007], [HAUT - .01, 0, 0]]), v.skis.material), bouchon = new THREE.Mesh(tour([[-.014, .0145, .0145], [.004, .0145, .0145], [.006, .0125, .0125], [.006, 0, 0]], 14), v.skis.material);
  bouchon.position.set(0, HAUT, .014); bouchon.geometry.translate(0, 0, -.014); for (const m of [corps, bouchon]) { m.frustumCulled = false; g.add(m); }
  // Le soleil sur le métal, un quart de seconde quand la flasque se lève : de la caméra du sommet, elle ne fait que dix points
  const eclat = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, uniforms: { ...depthUniforms, uK: { value: 0 }, uSolCol: atmosUniforms.uSolCol }, vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.); p.xyz*=1.-.10/length(p.xyz); p.xy+=position.xy*.15; gl_Position=projectionMatrix*p; }', fragmentShader: DEPTH_GLSL + 'varying vec2 vP; uniform float uK; uniform vec3 uSolCol; void main(){ vec2 a=abs(vP); float r=length(vP), e=exp(-r*r*60.)+(exp(-a.y*34.)*exp(-a.x*4.5)+exp(-a.x*34.)*exp(-a.y*4.5))*.7; gl_FragColor=vec4(uSolCol*e*uK*2.2*(1.-smoothstep(.75,1.,r))*softZ(.05),1.); }' }));
  eclat.layers.set(FX); eclat.frustumCulled = false; g.add(eclat); g.visible = false; v.root.add(g); return { g, bouchon, eclat };
}

// --- Le geste
export function tete(v, P) {
  const t = v.p.boire; if (!(t > 0 && t < FIN)) { if (v.flasque) v.flasque.g.visible = false; return; }
  const b = pal(BEC - .16, BEC + .16, BAISSE - .12, BAISSE + .16, t), r = pal(.30, 1.15, 2.42, FIN, t), g = v.papi ? Math.sign(v.c.regard) || 1 : 1, or = .05 * BOIRE.gorgees.reduce((n, G) => n + pal(G - .02, G + .08, G + .10, G + .22, t), 0);
  if (t > BEC - .2 && t < BAISSE) v.breathPhase = .41;                               // on ne souffle pas dans la flasque : la buée part juste après
  // Il se tourne vers la Vierge, à sa droite ; le papi, vers le joueur (son regard s'en charge déjà). De dos comme de face, on voit la flasque
  P[K.PW] += (v.papi ? .10 : .34) * g * r; P[K.SY] += (v.papi ? .12 : .56) * g * r; P[K.HY] = lerp(P[K.HY], (v.papi ? 1.2 : 1.12) * g, r * (v.papi ? .5 : 1)); P[K.HP] = lerp(P[K.HP], .50 + or, b); P[K.HR] *= 1 - r; P[K.SP] -= .20 * b; P[K.PP] -= .05 * b; P[K.PF] += .02 * b; P[K.SH] *= 1 - b;
}
// Bras i : poing en h, doigts vers y, pouce vers u (repère du skieur) ; pole : côté du coude
function bras(v, i, h, y, u) {
  const S = v.shP2[i], E = v.elP[i], w = v.handW[i]; u.addScaledVector(y.normalize(), -u.dot(y)).normalize(); w.copy(h).addScaledVector(y, -L.grip); v.ik(S, w, L.uarm, L.farm, pole, E, t4); t4.negate(); v.limb(B.UARM + i, S, E, t4); v.limb(B.FARM + i, E, w, t4); h.copy(w).addScaledVector(y, L.grip);
  const X = t5.crossVectors(y, u); v.bones[B.HAND + i].matrixWorld.makeBasis(X, y, u).setPosition(w); t1.copy(ARM0[i]).applyQuaternion(v.qC); t2.subVectors(E, S).normalize(); q1.setFromUnitVectors(t1, t2).multiply(v.qC); v.bone(B.UTW + i, S, q1); v.bone(B.CLAV + i, S, q2.copy(v.qC).slerp(q1, .30)); v.flex(i, S, E, w); v.grip[i].copy(h);
}
const A = P([0, 0, 0], [0, 1, 0], [0, 1, 0]), Z = P([0, 0, 0], [0, 1, 0], [0, 1, 0]), R = P([0, 0, 0], [0, 1, 0], [0, 1, 0]), N = P([0, 0, 0], [0, 1, 0], [0, 1, 0]), AV = V(), AP = V();
export function boire(v) {
  const t = v.p.boire; if (!(t > 0 && t < FIN)) return; const F = v.flasque || (v.flasque = flasque(v)), H = v.bones[B.HAND + 1].matrixWorld;
  N.y.setFromMatrixColumn(H, 1); N.u.setFromMatrixColumn(H, 2); N.h.setFromMatrixPosition(H).addScaledVector(N.y, L.grip);
  const lieu = (n, o) => { // place d'une étape, dans le repère du skieur
    if (n === 'libre') { o.h.copy(N.h); o.y.copy(N.y); o.u.copy(N.u); return o; }
    if (n === 'bec') { o.u.set(-.06, -.24, 1).normalize().applyQuaternion(v.qH); o.y.set(-.46, .88, .10).applyQuaternion(v.qH); o.h.set(0, .038, -.100).applyQuaternion(v.qH).add(v.pH).addScaledVector(o.u, -HAUT); return o; }
    const s = LIEUX[v.papi && SIEN[n] || n]; o.h.copy(s.h).applyQuaternion(v.qY).add(v.mid); o.y.copy(s.y).applyQuaternion(v.qY); o.u.copy(s.u).applyQuaternion(v.qY); return o; };
  let i = 0; while (i < TRAJET.length - 2 && t > TRAJET[i + 1][0]) i++; const [a, na, pa] = TRAJET[i], [b, nb, pb] = TRAJET[i + 1], d = b - a, x = clamp((t - a) / d), e = smooth(0, 1, x); lieu(na, A); lieu(nb, Z);
  // Vitesse de passage : la corde entre les deux voisins, et l'arrêt aux étapes
  AV.set(0, 0, 0); if (pa) { AV.copy(lieu(TRAJET[i - 1][1], R).h); AV.subVectors(Z.h, AV).multiplyScalar(d / (b - TRAJET[i - 1][0])); } AP.set(0, 0, 0); if (pb) { AP.copy(lieu(TRAJET[i + 2][1], R).h).sub(A.h).multiplyScalar(d / (TRAJET[i + 2][0] - a)); }
  R.h.copy(A.h).lerp(Z.h, e).addScaledVector(AV, x * (1 - x) * (1 - x)).addScaledVector(AP, -x * x * (1 - x)); R.y.copy(A.y).lerp(Z.y, e); R.u.copy(A.u).lerp(Z.u, e);
  const c = pal(TIENT, BEC, BAISSE, 2.5, t); pole.set(lerp(.62, .56, c), lerp(-.70, -.95, c), lerp(.55, -.22, c)).applyQuaternion(v.qY); bras(v, 1, R.h, R.y, R.u);
  F.g.visible = t > .39 && t < 2.75; F.g.matrixAutoUpdate = false; F.g.matrix.makeBasis(R.y, R.u, t3.crossVectors(R.y, R.u)).setPosition(R.h); F.g.matrixWorldNeedsUpdate = true; const ouvert = pal(OUVRE - .03, OUVRE + .07, 2.42, 2.58, t); F.eclat.position.y = t < BEC ? .05 : -.055; F.eclat.visible = !!(F.eclat.material.uniforms.uK.value = Math.max(pal(LEVE - .04, LEVE + .06, LEVE + .10, TIENT, t), .55 * pal(BEC + .02, BEC + .10, BEC + .14, BEC + .34, t))); F.bouchon.rotation.x = 2.3 * ouvert; F.g.updateMatrixWorld(true);
  // L'autre main dévisse ; si elle tient les bâtons, le pouce fait l'affaire et le second bâton passe avec le premier
  const libre = clamp(v.P[K.PARK] * 2 - 1), g = libre * pal(.44, OUVRE - .10, OUVRE + .06, 1.34, t);
  if (g > .001) { const G = v.bones[B.HAND].matrixWorld; Z.y.setFromMatrixColumn(G, 1); Z.u.setFromMatrixColumn(G, 2); Z.h.setFromMatrixPosition(G).addScaledVector(Z.y, L.grip); lieu('poitrine', A); t1.copy(A.u).normalize(); A.h.addScaledVector(t1, HAUT + .028); A.h.add(t2.set(-.028, 0, -.004).applyQuaternion(v.qY)); A.y.set(.80, .22, -.50).applyQuaternion(v.qY); A.u.set(.10, .66, -.74).applyQuaternion(v.qY); Z.h.lerp(A.h, g); Z.y.lerp(A.y, g); Z.u.lerp(A.u, g); pole.set(-.80, -.62, .40).applyQuaternion(v.qY); bras(v, 0, Z.h, Z.y, Z.u); }
  const w = (1 - clamp(v.P[K.PARK] * 2)) * pal(0, .34, 2.66, FIN, t); if (w > .001) { v.poles.getMatrixAt(0, m1); const e0 = m1.elements, a1 = v.poles.instanceMatrix.array, o = 16; t1.set(a1[o + 12], a1[o + 13], a1[o + 14]).lerp(t2.set(e0[12], e0[13], e0[14]).addScaledVector(t3.set(e0[0], e0[1], e0[2]), .035), w); t2.set(a1[o + 4], a1[o + 5], a1[o + 6]).lerp(t3.set(e0[4], e0[5], e0[6]), w).normalize(); t3.set(a1[o], a1[o + 1], a1[o + 2]).addScaledVector(t2, -t3.set(a1[o], a1[o + 1], a1[o + 2]).dot(t2)).normalize(); v.poles.setMatrixAt(1, m1.makeBasis(t3, t2, t5.crossVectors(t3, t2)).setPosition(t1)); }
}
