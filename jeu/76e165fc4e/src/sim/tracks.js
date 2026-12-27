// Journal des traces : liste de points qui ne fait que grandir. Le rendu dessine les segments, le gameplay les relit.
export const TRACK = { SKIN: 0, SKI: 1, FOOT: 2 };
export class TrackLog {
  constructor(cap = 60000) { this.data = new Float32Array(cap * 6); this.cap = cap; this.n = 0; }  // x, z, cap, type, intensité, rupture (1 = nouveau tronçon)
  push(x, z, heading, kind, k = 1, brk = 0) { if (this.n >= this.cap) return; this.data.set([x, z, heading, kind, k, brk], this.n * 6); this.n++; }
  clear() { this.n = 0; }
}
