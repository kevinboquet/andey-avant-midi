// Export du film en MP4 : image par image, sans dépendre du temps réel. L'encodeur du navigateur (WebCodecs) fait le H.264 et l'AAC.
import { configAac, mp4 } from './mp4.js';

const H264 = ['avc1.64002a', 'avc1.640032', 'avc1.4d002a', 'avc1.640028', 'avc1.42002a'], SON = 192000, FILE = 4;
export const debit = ({ l, h, ips }) => Math.round(20e6 * (l * h * ips / 124416000) ** .75);   // bits par seconde : 20 millions en 1080p à 60 images/s, 6,5 en 720p à 30
export class Refus extends Error {}                                             // message destiné au joueur
export const ANNULE = 'annulé';
const canal = new MessageChannel(), attente = []; canal.port1.onmessage = () => attente.shift()?.();
export const souffler = () => new Promise((ok) => { attente.push(ok); canal.port2.postMessage(0); });   // rend la main sans l'attente d'une image : marche aussi onglet caché

async function choisir(l, h, ips) {
  const non = new Refus('Ce navigateur ne sait pas fabriquer de vidéo. Ouvrez le jeu dans une version récente de Chrome, d’Edge ou de Safari.'); if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') throw non;
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) for (const codec of H264) { const c = { codec, width: l, height: h, bitrate: debit({ l, h, ips }), framerate: ips, hardwareAcceleration, latencyMode: 'quality', avc: { format: 'avc' } }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch {} } throw non;
}
// Réunit les échantillons d'une seconde dans un Blob : la mémoire de la page reste petite, même pour 150 Mo
class Bobine {
  constructor(horloge) { this.T = horloge; this.ech = []; this.blocs = []; this.b = null; this.config = null; this.meta = null; }
  ajouter(c, m) { const d = new Uint8Array(c.byteLength); c.copyTo(d); const pts = Math.round(c.timestamp * this.T / 1e6), s = Math.floor(c.timestamp / 1e6); if (m?.decoderConfig) { this.meta = m.decoderConfig; if (m.decoderConfig.description) this.config = new Uint8Array(ArrayBuffer.isView(m.decoderConfig.description) ? m.decoderConfig.description.buffer.slice(m.decoderConfig.description.byteOffset, m.decoderConfig.description.byteOffset + m.decoderConfig.description.byteLength) : m.decoderConfig.description.slice(0)); }
    if (!this.b || this.b.s !== s && c.type === 'key') { this.clore(); this.b = { s, debut: c.timestamp, n: 0, taille: 0, l: [] }; } this.b.n++; this.b.taille += d.length; this.b.l.push(d); this.ech.push({ pts, taille: d.length, cle: c.type === 'key' }); }
  clore() { const b = this.b; if (b) { b.data = new Blob(b.l); b.l = null; this.blocs.push(b); this.b = null; } }
}
// Un codeur AAC ajoute du silence en tête, d'une longueur propre à chaque système : on la mesure avec un clic pour caler le son sur l'image
async function amorce(c) {
  const V = c.numberOfChannels, hz = c.sampleRate, n = 16384, O = 6000, x = new Float32Array(n * V), P = []; for (let v = 0; v < V; v++) for (let i = 0; i < 24; i++) x[v * n + O + i] = Math.sin(i / 24 * Math.PI) * .9;
  try {
    let m = null, pic = 0, ou = O, vu = 0; const e = new AudioEncoder({ output: (k, d) => { P.push(k); if (d?.decoderConfig) m = d.decoderConfig; }, error: () => {} }); e.configure(c); const a = new AudioData({ format: 'f32-planar', sampleRate: hz, numberOfFrames: n, numberOfChannels: V, timestamp: 0, data: x }); e.encode(a); a.close(); await e.flush(); e.close();
    const d = new AudioDecoder({ output: (b) => { const y = new Float32Array(b.numberOfFrames); b.copyTo(y, { planeIndex: 0, format: 'f32-planar' }); for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > pic) { pic = Math.abs(y[i]); ou = vu + i; } vu += y.length; b.close(); }, error: () => {} }); d.configure({ codec: c.codec, sampleRate: hz, numberOfChannels: V, description: m?.description || configAac(hz, V) }); for (const k of P) d.decode(k); await d.flush(); d.close(); const r = ou - O - 12; return pic > .2 && r > 0 && r < 5000 ? r : 0;
  } catch { return 0; }
}
async function encoderSon(buf, stop) {
  if (!buf || typeof AudioEncoder === 'undefined') return null; const c = { codec: 'mp4a.40.2', sampleRate: buf.sampleRate, numberOfChannels: Math.min(2, buf.numberOfChannels), bitrate: SON }; try { if (!(await AudioEncoder.isConfigSupported(c)).supported) return null; } catch { return null; }
  const avance = await amorce(c), B = new Bobine(buf.sampleRate), n = buf.length, V = c.numberOfChannels; let err = null; const e = new AudioEncoder({ output: (k, m) => B.ajouter(k, m), error: (x) => (err = x) }); e.configure(c);
  for (let i = 0; i < n && !err; i += 4800) { if (stop()) { e.close(); throw new Error(ANNULE); } const l = Math.min(4800, n - i), d = new Float32Array(l * V); for (let v = 0; v < V; v++) d.set(buf.getChannelData(v).subarray(i, i + l), v * l); const a = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: l, numberOfChannels: V, timestamp: Math.round(i / buf.sampleRate * 1e6), data: d }); e.encode(a); a.close(); if (e.encodeQueueSize > 40) await souffler(); }
  if (err) { console.warn('son du film : ' + err.message); return null; } await e.flush(); e.close(); B.clore(); B.ech.forEach((x, i) => { x.pts = i * 1024; }); return { genre: 'son', horloge: buf.sampleRate, pas: 1024, duree: n, config: B.config || configAac(buf.sampleRate, V), ech: B.ech, blocs: B.blocs, voies: V, hz: buf.sampleRate, debit: SON, amorce: avance };
}
// o : { canvas, l, h, ips, debut, duree, image(i) dessine l'image i, son() -> promesse d'AudioBuffer ou null, progres(0..1), stop() }
export async function exporter(o) {
  const { l, h, ips } = o, n = Math.round(o.duree * ips), conf = await choisir(l, h, ips), son = await encoderSon(await o.son?.(), o.stop); if (o.stop()) throw new Error(ANNULE); const B = new Bobine(ips * 1000); let err = null; const e = new VideoEncoder({ output: (k, m) => B.ajouter(k, m), error: (x) => (err = x) }); e.configure(conf);
  try {
    for (let i = 0; i < n; i++) {
      if (o.stop()) throw new Error(ANNULE); if (err) throw err; o.image(i); const f = new VideoFrame(o.canvas, { timestamp: Math.round(i * 1e6 / ips), duration: Math.round(1e6 / ips) }); e.encode(f, { keyFrame: i % ips === 0 }); f.close(); o.progres((i + 1) / n);
      do await souffler(); while (e.encodeQueueSize > FILE && !err && !o.stop());
    }
    await e.flush(); if (err) throw err;
  } finally { if (e.state !== 'closed') e.close(); }
  B.clore(); return mp4([{ genre: 'video', horloge: B.T, pas: 1000, duree: n * 1000, config: B.config, couleur: B.meta?.colorSpace, l, h, ech: B.ech, blocs: B.blocs }, son]);
}
