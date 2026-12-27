// Multiplexeur MP4 : H.264 (avcC) et AAC (esds), index en tête du fichier pour une lecture immédiate, données entrelacées par seconde.
const enc = new TextEncoder(), cat = (l) => { const o = new Uint8Array(l.reduce((s, a) => s + a.length, 0)); let p = 0; for (const a of l) { o.set(a, p); p += a.length; } return o; };
const u8 = (...v) => Uint8Array.from(v), u16 = (...v) => cat(v.map((x) => u8(x >> 8 & 255, x & 255))), u32 = (...v) => cat(v.map((x) => u8(x >>> 24, x >>> 16 & 255, x >>> 8 & 255, x & 255))), u64 = (x) => u32(Math.floor(x / 2 ** 32), x >>> 0);
const boite = (nom, ...p) => { const d = cat(p); return cat([u32(d.length + 8), enc.encode(nom), d]); }, pleine = (nom, v, f, ...p) => boite(nom, u32((v << 24 | f) >>> 0), ...p);
const table = (n, larg, f) => { const o = new Uint8Array(n * larg), v = new DataView(o.buffer); for (let i = 0; i < n; i++) f(v, i * larg, i); return o; };
const MAT = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), MS = 1000;    // matrice identité ; horloge du film en millisecondes
const COUL = { bt709: 1, smpte170m: 6, bt470bg: 5, 'iec61966-2-1': 13, linear: 8, rgb: 0, bt2020: 9, 'bt2020-ncl': 9 };

const desc = (tag, ...p) => { const d = cat(p), n = d.length; return cat([u8(tag, 0x80 | n >> 21 & 127, 0x80 | n >> 14 & 127, 0x80 | n >> 7 & 127, n & 127), d]); };
export const configAac = (hz, voies) => { const i = [96000, 88200, 64000, 48000, 44100, 32000, 24000].indexOf(hz); return u8(2 << 3 | i >> 1, (i & 1) << 7 | voies << 3); };   // AAC-LC

function entree(p) { // description du codage
  if (p.genre === 'video') {
    const c = p.couleur || {}, k = (v, d) => COUL[v] ?? d;
    return boite('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(p.l, p.h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), boite('avcC', p.config), boite('colr', enc.encode('nclx'), u16(k(c.primaries, 1), k(c.transfer, 1), k(c.matrix, 1)), u8(c.fullRange ? 128 : 0)));
  }
  const es = desc(3, u16(2), u8(0), desc(4, u8(0x40, 0x15, 0, 0x18, 0), u32(p.debit, p.debit), desc(5, p.config)), desc(6, u8(2)));
  return boite('mp4a', new Uint8Array(6), u16(1), new Uint8Array(8), u16(p.voies, 16, 0, 0), u32(p.hz * 65536), pleine('esds', 0, 0, es));
}
const paquets = (v) => { const o = []; for (const x of v) { const l = o[o.length - 1]; if (l && l[1] === x) l[0]++; else o.push([1, x]); } return o; };   // valeurs répétées -> [nombre, valeur]

function piste(p, id, grand) {
  const S = p.ech, n = S.length, T = p.horloge, ord = S.map((e) => e.pts).sort((a, b) => a - b), duree = p.duree, ms = Math.round(duree / T * MS);   // ordre de décodage : celui du codeur ; dates de décodage : les dates d'affichage triées
  const dts = p.pas ? S.map((_, i) => ord[0] + i * p.pas) : ord, recul = Math.max(0, ...S.map((e, i) => dts[i] - e.pts)), ct = S.map((e, i) => e.pts - dts[i] + recul), delta = S.map((_, i) => (i + 1 < n ? dts[i + 1] - dts[i] : p.pas || duree - dts[i])), video = p.genre === 'video';
  const saut = recul - Math.min(0, ord[0]) + (p.amorce || 0), stbl = [pleine('stsd', 0, 0, u32(1), entree(p))], st = paquets(delta); stbl.push(pleine('stts', 0, 0, u32(st.length), table(st.length, 8, (v, o, i) => { v.setUint32(o, st[i][0]); v.setUint32(o + 4, st[i][1]); })));
  if (ct.some((c) => c)) { const c = paquets(ct); stbl.push(pleine('ctts', 0, 0, u32(c.length), table(c.length, 8, (v, o, i) => { v.setUint32(o, c[i][0]); v.setUint32(o + 4, c[i][1]); }))); }
  if (video) { const c = S.map((e, i) => (e.cle ? i + 1 : 0)).filter(Boolean); stbl.push(pleine('stss', 0, 0, u32(c.length), table(c.length, 4, (v, o, i) => v.setUint32(o, c[i])))); }
  const B = p.blocs, sc = []; B.forEach((b, i) => { if (!sc.length || sc[sc.length - 1][1] !== b.n) sc.push([i + 1, b.n]); });
  stbl.push(pleine('stsc', 0, 0, u32(sc.length), table(sc.length, 12, (v, o, i) => { v.setUint32(o, sc[i][0]); v.setUint32(o + 4, sc[i][1]); v.setUint32(o + 8, 1); })), pleine('stsz', 0, 0, u32(0, n), table(n, 4, (v, o, i) => v.setUint32(o, S[i].taille))));
  stbl.push(grand ? pleine('co64', 0, 0, u32(B.length), cat(B.map((b) => u64(b.pos)))) : pleine('stco', 0, 0, u32(B.length), table(B.length, 4, (v, o, i) => v.setUint32(o, B[i].pos))));
  return boite('trak', pleine('tkhd', 0, 3, u32(0, 0, id, 0, ms, 0, 0), u16(0, 0, video ? 0 : 0x100, 0), MAT, u32((p.l || 0) * 65536, (p.h || 0) * 65536)),
    boite('edts', pleine('elst', 0, 0, u32(1, ms, saut, 0x10000))),
    boite('mdia', pleine('mdhd', 0, 0, u32(0, 0, T, delta.reduce((a, b) => a + b, 0)), u16(0x55c4, 0)), pleine('hdlr', 0, 0, u32(0), enc.encode(video ? 'vide' : 'soun'), new Uint8Array(12), enc.encode((video ? 'Image' : 'Son') + '\0')),
      boite('minf', video ? pleine('vmhd', 0, 1, new Uint8Array(8)) : pleine('smhd', 0, 0, u32(0)), boite('dinf', pleine('dref', 0, 0, u32(1), pleine('url ', 0, 1))), boite('stbl', ...stbl))));
}

// pistes : [{ genre, horloge, pas (durée d'une image, sinon null), duree, config, ech: [{ pts, taille, cle }], morceaux: [Blob ou tableau, un par échantillon] ou blocs: [{ n, taille, debut, data }] }]
export function mp4(pistes) {
  const L = pistes.filter((p) => p && p.ech.length), suite = L.flatMap((p) => p.blocs).sort((a, b) => a.debut - b.debut), total = suite.reduce((s, b) => s + b.taille, 0), ftyp = boite('ftyp', enc.encode('isom'), u32(512), enc.encode('isomiso2avc1mp41')), grand = total > 4e9;
  const moov = () => boite('moov', pleine('mvhd', 0, 0, u32(0, 0, MS, Math.max(...L.map((p) => Math.round(p.duree / p.horloge * MS))), 0x10000), u16(0x100, 0), u32(0, 0), MAT, new Uint8Array(24), u32(L.length + 1)), ...L.map((p, i) => piste(p, i + 1, grand)));
  for (const b of suite) b.pos = 0; const tete = grand ? 16 : 8; let pos = ftyp.length + moov().length + tete; for (const b of suite) { b.pos = pos; pos += b.taille; }   // la taille de l'index ne dépend pas des positions
  return new Blob([ftyp, moov(), grand ? cat([u32(1), enc.encode('mdat'), u64(total + 16)]) : cat([u32(total + 8), enc.encode('mdat')]), ...suite.map((b) => b.data)], { type: 'video/mp4' });
}
