// Unwind the World: every sound, synthesized with WebAudio. No files, no network.
// Contract (docs/ARCHITECTURE.md): new Sound(), unlock(), setVolume(0..1), setMuted(bool),
// setMusic(bool), handle(events, game), update(dt, game), ui(kind); getters volume, muted, music.
//
// How it works
// - Short percussive sounds (pluck, tick, felt click, pop, thump, needle click) and the pitched
//   instruments (music box, bell, warm chime) are rendered once in JS into AudioBuffers; the
//   pitched ones are cached per midi note. Playing one is BufferSource -> Gain -> Panner.
// - Voices that move (meows, the lion's roar, whooshes, "aww") are small node graphs with
//   scheduled automation: a sawtooth through moving formant filters makes the meow.
// - Two sustained voices live in update(): the yarn whirr while winding (it fades out by itself
//   if update stops being called) and the purr, which grows with the cats you own.
// - The lullaby is a 3/4 music-box waltz at 70 bpm, four 8-bar phrases, scheduled a bar ahead.
// - Every voice ends: a silent sentinel source stops after the voice's tail, and its `onended`
//   disconnects the whole graph. Voices are capped; low-priority sounds drop first.
// - Master: highpass, gentle lowpass, a small "felt room" reverb, a compressor, a soft clipper
//   (never past 0.9), then the volume. Without an AudioContext every method is a silent no-op.

const CAP = 56; // one-shot voices alive at once (priority 2 sounds may go 16 over)
const LEAD = 0.012; // seconds between "now" and the first sample of an event sound
const BPM = 70;
const EIGHTH = 60 / BPM / 2;
const BAR = EIGHTH * 6; // 3/4
const MUSIC_LEVEL = 0.18;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const PENTA = [0, 2, 4, 7, 9];
// Pentatonic degree k (any integer) above root, as a midi note.
const penta = (root, k) => root + 12 * Math.floor(k / 5) + PENTA[((k % 5) + 5) % 5];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- buffer synthesis (pure: Float32Array + sample rate) ----------

const attackK = (i, n) => (i >= n ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * i) / n));

// Normalize to `peak`, raised-cosine attack over `att` s, cosine fade over the last `fade` s.
function finish(d, sr, att, fade, peak = 1) {
  let p = 0;
  for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
  const k = p > 0 ? peak / p : 0;
  const na = Math.max(1, Math.floor(sr * att));
  const nf = Math.min(d.length, Math.max(1, Math.floor(sr * fade)));
  const s = d.length - nf;
  for (let i = 0; i < d.length; i++) {
    let g = k * attackK(i, na);
    if (i >= s) g *= 0.5 + 0.5 * Math.cos((Math.PI * (i - s)) / nf);
    d[i] *= g;
  }
  d[d.length - 1] = 0;
}

// Decaying sine partials: [ratio, amp, tau seconds].
function partials(d, sr, f, parts) {
  for (const [r, a, tau] of parts) {
    const fr = f * r;
    if (fr >= sr * 0.45 || a === 0) continue;
    const w = (2 * Math.PI * fr) / sr;
    const dec = Math.exp(-1 / (sr * tau));
    let env = a; const cw = Math.cos(w); const sw = Math.sin(w); let c = 1; let s = 0;
    for (let i = 0; i < d.length && env > 1e-5; i++) {
      d[i] += env * s;
      const c2 = c * cw - s * sw; s = c * sw + s * cw; c = c2;
      env *= dec;
      if ((i & 4095) === 0) { const n = 1 / Math.hypot(c, s); c *= n; s *= n; }
    }
  }
}

function noiseInto(d, sr, rand, amp, tau, k = 1) {
  let lp = 0; const dec = Math.exp(-1 / (sr * tau)); let env = amp;
  for (let i = 0; i < d.length && env > 1e-5; i++) { lp += k * ((rand() * 2 - 1) - lp); d[i] += env * lp; env *= dec; }
}

// A swept sine (frequency f(t) = lo + (hi - lo) e^(-t/sweep)), envelope e^(-t/tau).
function sweepInto(d, sr, lo, hi, sweep, tau, amp) {
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * (lo + (hi - lo) * Math.exp(-t / sweep))) / sr;
    d[i] += amp * Math.exp(-t / tau) * Math.sin(ph);
  }
}

// Karplus-Strong string. `damp` 0..1: how much the loop lowpass eats (1 = very muffled).
function ksInto(d, sr, f, t60, damp, rand) {
  const N = Math.max(2, Math.round(sr / f));
  const line = new Float32Array(N);
  let lp = 0;
  for (let i = 0; i < N; i++) { lp += 0.5 * ((rand() * 2 - 1) - lp); line[i] = lp; }
  let mean = 0; for (let i = 0; i < N; i++) mean += line[i]; mean /= N;
  for (let i = 0; i < N; i++) line[i] -= mean;
  const rho = 10 ** (-3 / (f * t60));
  let w = 0; let prev = 0; let dx = 0; let dy = 0;
  for (let i = 0; i < d.length; i++) {
    const cur = line[w];
    const y = rho * ((1 - damp * 0.5) * cur + damp * 0.5 * prev);
    prev = cur; line[w] = y; w = (w + 1) % N;
    dy = cur - dx + 0.995 * dy; dx = cur;
    d[i] = dy;
  }
}

const SYNTH = {
  // Music box tine: a pure fundamental, a quiet octave and a fast inharmonic "ping".
  box(d, sr, f, rand) {
    const tau = clamp(0.85 * (523 / f) ** 0.4, 0.32, 1.2);
    partials(d, sr, f, [[1, 1, tau], [2, 0.16, tau * 0.45], [3, 0.04, tau * 0.25], [4.07, 0.07, tau * 0.1]]);
    noiseInto(d, sr, rand, 0.05, 0.0015, 0.6);
  },
  // Little bell: brighter, with the 2.76 bell partial and a slow beat.
  bell(d, sr, f) {
    partials(d, sr, f, [[1, 1, 0.75], [1.0035, 0.45, 0.75], [2, 0.3, 0.35], [2.76, 0.32, 0.16], [5.4, 0.14, 0.06]]);
  },
  // Warm chime: rounder, longer, a soft octave and twelfth.
  chime(d, sr, f) {
    partials(d, sr, f, [[1, 1, 1.2], [1.0025, 0.5, 1.2], [2, 0.24, 0.55], [3, 0.08, 0.3], [0.5, 0.12, 0.9]]);
  },
};
const SYNTH_LEN = { box: (f) => clamp(4.6 * 0.85 * (523 / f) ** 0.4, 1.2, 2.2), bell: () => 2.2, chime: () => 2.8 };
const SYNTH_ATT = { box: 0.0015, bell: 0.002, chime: 0.006 };

// One-shot percussive buffers, rendered once at unlock.
const SHOTS = {
  // Muffled pluck for a tug: a heavily damped string at 220 Hz.
  pluck: [0.45, (d, sr, r) => { ksInto(d, sr, 220, 0.35, 0.95, r); }, 0.002, 0.1],
  // Twang: a brighter, longer string an octave lower.
  twang: [1.2, (d, sr, r) => { ksInto(d, sr, 147, 1.1, 0.35, r); }, 0.001, 0.25],
  // Quarter-turn tick: a tiny high blip.
  tick: [0.03, (d, sr, r) => { sweepInto(d, sr, 2500, 2900, 0.004, 0.004, 1); noiseInto(d, sr, r, 0.25, 0.0012, 0.7); }, 0.0005, 0.008],
  // Felt click for buttons: a soft noise puff and a low knock.
  click: [0.08, (d, sr, r) => { noiseInto(d, sr, r, 0.7, 0.005, 0.18); sweepInto(d, sr, 330, 520, 0.006, 0.018, 0.8); }, 0.0008, 0.02],
  // Felt pop for a purchase: a fast pitch drop and a puff.
  pop: [0.18, (d, sr, r) => { sweepInto(d, sr, 170, 560, 0.016, 0.045, 1); noiseInto(d, sr, r, 0.3, 0.006, 0.3); }, 0.001, 0.05],
  // Soft thump (layer break, errors): a cushioned low drum.
  thump: [0.9, (d, sr, r) => { sweepInto(d, sr, 46, 105, 0.045, 0.2, 1); noiseInto(d, sr, r, 0.35, 0.018, 0.05); }, 0.002, 0.2],
  // Knitting needle click: two tight wooden modes and a breath of noise.
  wood: [0.06, (d, sr, r) => { partials(d, sr, 1850, [[1, 1, 0.011], [1.71, 0.55, 0.006], [2.93, 0.25, 0.003]]); noiseInto(d, sr, r, 0.3, 0.0015, 0.8); }, 0.0004, 0.01],
};

// ---------- the lullaby ----------
// 3/4, 70 bpm, F major. Each bar: chord, melody as "Note:eighths" ("-" is a rest).
const CHORDS = {
  F: [53, 57, 60], Dm: [50, 57, 62], Bb: [46, 62, 65], C: [48, 64, 67], Am: [45, 60, 64], Gm: [43, 58, 62],
};
const PHRASES = [
  ['F', 'C5:4 A4:2', 'Dm', 'D5:4 C5:2', 'Bb', 'D5:2 F5:2 D5:2', 'C', 'C5:6',
    'F', 'A4:2 C5:2 F5:2', 'Dm', 'D5:3 C5:1 A4:2', 'C', 'G4:2 A4:2 G4:2', 'F', 'F4:6'],
  ['Dm', 'A4:2 D5:2 F5:2', 'Bb', 'F5:4 D5:2', 'F', 'C5:2 A4:2 C5:2', 'C', 'G4:6',
    'Dm', 'A4:2 D5:2 F5:2', 'Bb', 'G5:4 F5:2', 'C', 'D5:2 C5:2 A4:2', 'C', 'G4:4 -:2'],
  ['F', 'F5:2 D5:1 C5:1 A4:2', 'Am', 'C5:2 A4:2 G4:2', 'Bb', 'F4:2 G4:2 A4:2', 'F', 'C5:6',
    'Dm', 'D5:2 F5:2 D5:2', 'Gm', 'G5:2 F5:1 D5:1 C5:2', 'C', 'D5:2 C5:2 G4:2', 'F', 'F4:4 -:2'],
  ['F', 'A5:3 C6:3', 'Bb', 'D6:3 C6:3', 'F', 'A5:6', 'C', 'G5:6',
    'F', 'F5:2 A5:2 C6:2', 'Bb', 'D6:4 C6:2', 'C', 'G5:2 A5:2 G5:2', 'F', 'F5:6'],
];
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midiOf(name) {
  const m = /^([A-G])(b|#)?(\d)$/.exec(name);
  if (!m) return null;
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]] + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0);
}
const SONG = PHRASES.flatMap((ph) => {
  const bars = [];
  for (let i = 0; i < ph.length; i += 2) {
    let at = 0;
    const mel = [];
    for (const tok of ph[i + 1].split(' ')) {
      const [n, len] = tok.split(':');
      const m = midiOf(n);
      if (m != null) mel.push([at, m, Number(len)]);
      at += Number(len);
    }
    bars.push({ chord: CHORDS[ph[i]], mel });
  }
  return bars;
});

// ---------- cat voices ----------
// f0 Hz, dur s, fs formant scale, c pitch contour [start, peak, end] x f0, peakAt (fraction of
// dur), att s, nasal (3rd formant), rasp (noise), trill depth, chorus, echo, gain.
const MEOWS = {
  kitten: { f0: 880, dur: 0.34, fs: 1.35, c: [0.92, 1.12, 0.86], peakAt: 0.35, att: 0.03, gain: 0.55 },
  tabby: { f0: 540, dur: 0.58, fs: 1.0, c: [0.9, 1.18, 0.78], peakAt: 0.32, att: 0.045, gain: 0.8 },
  chonk: { f0: 330, dur: 0.9, fs: 0.84, c: [0.95, 1.07, 0.72], peakAt: 0.4, att: 0.12, gain: 0.85 },
  siamese: { f0: 600, dur: 0.82, fs: 1.1, c: [0.85, 1.28, 0.8], peakAt: 0.45, att: 0.05, nasal: 0.9, q2: 11, gain: 1.0 },
  mainecoon: { f0: 380, dur: 0.62, fs: 0.9, c: [0.92, 0.98, 1.4], peakAt: 0.42, att: 0.02, trill: 0.85, gain: 0.85 },
  sphynx: { f0: 470, dur: 0.62, fs: 1.0, c: [0.9, 1.15, 0.8], peakAt: 0.35, att: 0.04, rasp: 0.9, gain: 0.85 },
  lion: { roar: true, gain: 0.8 },
  cosmic: { f0: 640, dur: 0.6, fs: 1.08, c: [0.88, 1.2, 0.85], peakAt: 0.35, att: 0.04, chorus: 14, echo: true, gain: 0.7 },
};

export class Sound {
  // opts (optional, for tests): context (an AudioContext or OfflineAudioContext to use).
  constructor(opts = {}) {
    this._volume = 0.7;
    this._muted = false;
    this._music = true;
    this.ctx = null;
    this._inject = (opts && opts.context) || null;
    this._offline = false;
    this._voices = new Set();
    this._bufs = new Map();
    this._shots = {};
    this._rand = rng(20261218);
    this._warmQ = [];
    this._warned = false;
    this._suspendTimer = null;
    // sustained voices
    this._whirr = null; this._windAt = -10; this._windAcc = 0; this._windRate = 0; this._tickAcc = 0; this._tickAt = -1;
    this._purr = null; this._purrLevel = 0;
    // limiters
    this._meowTimes = []; this._lastMeow = {}; this._last = {};
    // music
    this._bar = 0; this._barT = -1;
    this.stats = { played: 0, dropped: 0, maxVoices: 0, errors: 0 };
  }

  get volume() { return this._volume; }
  get muted() { return this._muted; }
  get music() { return this._music; }
  get supported() { return !!(this._inject || globalThis.AudioContext || globalThis.webkitAudioContext); }
  get activeVoices() { return this._voices.size; }
  get unlocked() { return !!this.ctx; }

  // Create (once) and resume the AudioContext. Call from a user gesture (pointerdown, keydown);
  // safe to call on every gesture.
  unlock() {
    try {
      if (!this.ctx) {
        let ctx = this._inject;
        if (!ctx) {
          const C = globalThis.AudioContext || globalThis.webkitAudioContext;
          if (!C) return false;
          try { ctx = new C({ latencyHint: 'interactive' }); } catch { ctx = new C(); }
        }
        this.ctx = ctx;
        this._offline = typeof ctx.startRendering === 'function';
        this._build();
      }
      if (!this._offline && this.ctx.state !== 'running' && !this._muted) {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
        // iOS: a silent buffer started inside the gesture unlocks output.
        const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        s.connect(this.ctx.destination); s.start(); s.onended = () => s.disconnect();
      }
      return true;
    } catch (e) { this._fail(e); return false; }
  }

  setVolume(v) {
    this._volume = clamp(Number(v) || 0, 0, 1);
    this._applyGain();
  }

  setMuted(m) {
    this._muted = !!m;
    this._applyGain();
    if (!this.ctx || this._offline) return;
    try {
      clearTimeout(this._suspendTimer);
      if (this._muted) {
        // Let the fade finish, then stop the audio thread (no CPU while muted).
        this._suspendTimer = setTimeout(() => { if (this._muted && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }, 300);
      } else if (this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    } catch (e) { this._fail(e); }
  }

  setMusic(on) {
    this._music = !!on;
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const p = this.musicBus.gain;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(this._music ? MUSIC_LEVEL : 0, now, this._music ? 0.4 : 0.12);
      if (this._music) this._barT = -1; // restart on the next bar boundary from now
    } catch (e) { this._fail(e); }
  }

  handle(events, game) {
    if (!this._live() || !events || !events.length) return;
    try { this._handle(events, game || {}); } catch (e) { this._fail(e); }
  }

  update(dt, game) {
    if (!this._live()) return;
    try { this._update(Number(dt) || 0, game || {}); } catch (e) { this._fail(e); }
  }

  // Interface sounds: 'click' | 'hover' | 'error' | 'open' | 'close'.
  ui(kind) {
    if (!this._live()) return;
    try { this._ui(kind); } catch (e) { this._fail(e); }
  }

  // ---------- internals ----------

  _live() {
    const c = this.ctx;
    if (!c || this._muted) return false;
    return this._offline || c.state === 'running';
  }

  _fail(e) {
    this.stats.errors += 1;
    this.lastError = e;
    if (!this._warned && typeof console !== 'undefined') { this._warned = true; console.warn('[sound]', e); }
  }

  _applyGain() {
    if (!this.master || !this.ctx) return;
    try {
      const target = this._muted ? 0 : this._volume ** 1.6;
      const p = this.master.gain; const now = this.ctx.currentTime;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(target, now, 0.04);
    } catch (e) { this._fail(e); }
  }

  _build() {
    const ctx = this.ctx;
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const stereo = (n) => { n.channelCount = 2; n.channelCountMode = 'explicit'; n.channelInterpretation = 'speakers'; return n; };
    this.pre = stereo(g(1));
    const hp = stereo(ctx.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = 32; hp.Q.value = 0.6;
    const lp = stereo(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 9500; lp.Q.value = 0.5;
    const verb = ctx.createConvolver(); verb.buffer = roomImpulse(ctx, 1.6);
    this.send = stereo(g(1));
    const wet = g(0.28);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
    const half = g(0.5);
    const clip = ctx.createWaveShaper(); clip.curve = softClipCurve(); clip.oversample = 'none';
    this.master = g(0);
    this.pre.connect(hp); hp.connect(lp); lp.connect(comp);
    this.send.connect(verb); verb.connect(wet); wet.connect(comp);
    comp.connect(half); half.connect(clip); clip.connect(this.master);
    this.master.connect(ctx.destination);
    this.comp = comp;
    // Buses: effects, ambience (whirr, purr), music. Effects and music also feed the reverb.
    this.sfx = stereo(g(1)); this.sfx.connect(this.pre);
    const sfxSend = g(0.16); this.sfx.connect(sfxSend); sfxSend.connect(this.send);
    this.amb = stereo(g(1)); this.amb.connect(this.pre);
    this.musicBus = stereo(g(this._music ? MUSIC_LEVEL : 0)); this.musicBus.connect(this.pre);
    const musSend = g(0.4); this.musicBus.connect(musSend); musSend.connect(this.send);
    // Shared noise (3 s, white) for whirr, purr, rasp, roars and whooshes.
    const sr = ctx.sampleRate;
    const nb = ctx.createBuffer(1, Math.floor(sr * 3), sr);
    const nd = nb.getChannelData(0); const r = rng(7);
    for (let i = 0; i < nd.length; i++) nd[i] = r() * 2 - 1;
    this.noiseBuf = nb;
    this.silentBuf = ctx.createBuffer(1, 1, sr);
    for (const k of Object.keys(SHOTS)) {
      const [secs, fn, att, fade] = SHOTS[k];
      const b = ctx.createBuffer(1, Math.max(2, Math.floor(sr * secs)), sr);
      const d = b.getChannelData(0); fn(d, sr, rng(k.length * 131 + 5)); finish(d, sr, att, fade);
      this._shots[k] = b;
    }
    // Warm the lullaby's notes a few per frame (they are rendered on demand otherwise).
    const want = new Set();
    for (const bar of SONG) { for (const m of bar.chord) want.add(m); for (const [, m] of bar.mel) want.add(m); }
    this._warmQ = [...want].map((m) => ['box', m]);
    this._applyGain();
  }

  // A pitched buffer (box | bell | chime) for midi note m, rendered once.
  _note(kind, m) {
    const key = `${kind}:${m}`;
    let b = this._bufs.get(key);
    if (b) return b;
    const ctx = this.ctx; const sr = ctx.sampleRate; const f = hz(m);
    b = ctx.createBuffer(1, Math.floor(sr * SYNTH_LEN[kind](f)), sr);
    const d = b.getChannelData(0);
    SYNTH[kind](d, sr, f, rng(m * 17 + kind.length));
    finish(d, sr, SYNTH_ATT[kind], 0.25);
    this._bufs.set(key, b);
    return b;
  }

  // ---- voices ----
  // A voice: an output gain (optionally panned) into a bus, the nodes it owns, and its end time.
  // Returns null when the voice cap says no.
  _begin(bus, prio = 1, pan = 0) {
    const n = this._voices.size;
    if ((n >= CAP && prio < 2) || n >= CAP + 16 || (prio === 0 && n >= CAP * 0.7)) { this.stats.dropped += 1; return null; }
    const ctx = this.ctx;
    const out = ctx.createGain();
    const v = { out, nodes: [out], end: ctx.currentTime, done: false };
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
      out.connect(p); p.connect(bus || this.sfx); v.nodes.push(p);
    } else out.connect(bus || this.sfx);
    return v;
  }

  // Start a source node in voice v from t0 to t1.
  _run(v, node, t0, t1) {
    v.nodes.push(node);
    node.start(Math.max(t0, 0));
    node.stop(Math.max(t1, t0 + 0.001));
    if (t1 > v.end) v.end = t1;
    return node;
  }

  _add(v, node) { v.nodes.push(node); return node; }

  // Seal the voice: a silent sentinel outlives every source by `tail` s, then frees the graph.
  _commit(v, tail = 0.05) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.silentBuf; s.loop = true;
    s.connect(v.out);
    s.start(ctx.currentTime);
    s.stop(v.end + tail);
    s.onended = () => this._free(v, s);
    v.sentinel = s;
    this._voices.add(v);
    this.stats.played += 1;
    if (this._voices.size > this.stats.maxVoices) this.stats.maxVoices = this._voices.size;
    return v;
  }

  _free(v, s) {
    if (v.done) return;
    v.done = true;
    for (const x of [s, v.sentinel]) {
      if (!x) continue;
      if (x !== s) { try { x.stop(); } catch { /* ended */ } }
      try { x.disconnect(); } catch { /* already */ }
    }
    for (const n of v.nodes) { try { n.disconnect(); } catch { /* already */ } }
    v.nodes.length = 0;
    this._voices.delete(v);
  }

  _osc(v, type, f, t0, t1) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    return this._run(v, o, t0, t1);
  }

  _noise(v, t0, t1) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    v.nodes.push(s);
    s.start(Math.max(t0, 0), this._rand() * 2.5);
    s.stop(t1);
    if (t1 > v.end) v.end = t1;
    return s;
  }

  _filter(v, type, f, q = 0.7) {
    const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q;
    return this._add(v, b);
  }

  _gain(v, val) { const n = this.ctx.createGain(); n.gain.value = val; return this._add(v, n); }

  // Play a buffer as a one-shot. opts: gain, rate (playbackRate), pan, bus, prio, bend [from, to, secs].
  _buf(buf, t, opts = {}) {
    if (!buf) return null;
    const v = this._begin(opts.bus || this.sfx, opts.prio ?? 1, opts.pan || 0);
    if (!v) return null;
    const s = this.ctx.createBufferSource(); s.buffer = buf;
    const rate = opts.rate || 1;
    s.playbackRate.value = rate;
    if (opts.bend) {
      const [a, b, secs] = opts.bend;
      s.playbackRate.setValueAtTime(a, t);
      s.playbackRate.exponentialRampToValueAtTime(b, t + secs);
    }
    v.out.gain.value = opts.gain ?? 0.3;
    s.connect(v.out);
    const len = buf.duration / Math.min(rate, opts.bend ? Math.min(opts.bend[0], opts.bend[1]) : rate);
    this._run(v, s, t, t + len + 0.01);
    return this._commit(v);
  }

  _tone(kind, m, t, gain, opts = {}) { return this._buf(this._note(kind, m), t, { ...opts, gain }); }

  // At most `n` per `secs` for key k (returns true when allowed and records it).
  _limit(k, secs, now) {
    const last = this._last[k] ?? -1e9;
    if (now - last < secs) return false;
    this._last[k] = now;
    return true;
  }

  // ---- events ----

  _handle(events, game) {
    const now = this.ctx.currentTime; const t = now + LEAD;
    const r = this._rand;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (!e) continue;
      switch (e.type) {
        case 'wind': {
          // A tug also emits a wind event right before its tap: the tap has its own sound.
          if (events[i + 1] && events[i + 1].type === 'tap') break;
          const turns = Math.abs(Number(e.turns) || 0);
          this._windAt = now;
          this._windAcc += turns;
          this._tickAcc += turns;
          let k = 0;
          while (this._tickAcc >= 0.25) {
            this._tickAcc -= 0.25;
            if (k++ < 2 && now - this._tickAt > 0.06) {
              this._tickAt = now;
              const m = clamp(Number(game.momentum) || 0, 0, 1);
              this._buf(this._shots.tick, t, { gain: 0.045 + 0.02 * m, rate: 0.92 + 0.3 * m + r() * 0.06, pan: (r() - 0.5) * 0.3, prio: 0 });
            }
          }
          break;
        }
        case 'tap':
          if (this._limit('tap', 0.035, now)) this._buf(this._shots.pluck, t, { gain: 0.55, rate: 0.88 + r() * 0.26, pan: (r() - 0.5) * 0.2 });
          break;
        case 'buyCat': this._buyCat(e, t, now); break;
        case 'project': this._project(e, t, now); break;
        case 'reveal':
          if (this._limit('reveal', 0.7, now)) {
            this._tone('bell', 88, t, 0.15, { pan: -0.15 });
            this._tone('bell', 93, t + 0.14, 0.13, { pan: 0.15 });
          }
          break;
        case 'knotSpawn': this._knotBell(e, t, game); break;
        case 'untie': this._untie(e, t, game); break;
        case 'knotGone': this._aww(t); break;
        case 'frenzyEnd': this._windDown(t); break;
        case 'layer': this._layer(e, t); break;
        case 'worldDone': this._fanfare(t); break;
        case 'reknit': this._reknit(t); break;
        default: break;
      }
    }
  }

  _buyCat(e, t, now) {
    const r = this._rand;
    if (this._limit('pop', 0.045, now)) this._buf(this._shots.pop, t, { gain: 0.32, rate: 0.9 + r() * 0.2, pan: (r() - 0.5) * 0.3 });
    // Meows: at most 3 a second, and not the same cat twice within 0.3 s.
    this._meowTimes = this._meowTimes.filter((x) => now - x < 1);
    const id = MEOWS[e.id] ? e.id : 'tabby';
    if (this._meowTimes.length < 3 && now - (this._lastMeow[id] ?? -9) > 0.3) {
      this._meowTimes.push(now); this._lastMeow[id] = now;
      this._meow(id, t + 0.04, (r() - 0.5) * 0.6, e.first ? 1.1 : 1);
    }
    const n = Number(e.n) || 1;
    if (n > 1 && this._limit('cascade', 0.15, now)) {
      const count = clamp(2 + Math.round(Math.log2(n)), 3, 7);
      const root = 79 + Math.floor(r() * 3) * 2;
      for (let i = 0; i < count; i++) this._tone('box', penta(root, i), t + 0.07 + i * 0.045, 0.1 - i * 0.006, { pan: -0.3 + (0.6 * i) / count, prio: 0 });
    }
  }

  _project(e, t, now) {
    if (!this._limit('project', 0.25, now)) return;
    const r = this._rand;
    const clicks = 2 + Math.floor(r() * 3);
    for (let i = 0; i < clicks; i++) {
      this._buf(this._shots.wood, t + i * 0.085 + r() * 0.012, { gain: 0.22, rate: i % 2 ? 1.12 : 0.97 + r() * 0.04, pan: i % 2 ? 0.2 : -0.2 });
    }
    const tc = t + clicks * 0.085 + 0.06;
    this._tone('chime', 79, tc, 0.2, { pan: -0.1 });
    this._tone('chime', 84, tc + 0.16, 0.2, { pan: 0.1, prio: 2 });
    // The cat that wears it says thanks (if the meow budget allows).
    if (e.wear && MEOWS[e.wear]) {
      this._meowTimes = this._meowTimes.filter((x) => now - x < 1);
      if (this._meowTimes.length < 3) { this._meowTimes.push(now); this._meow(e.wear, tc + 0.35, 0, 0.6); }
    }
  }

  _knotBell(e, t, game) {
    const pan = game.knot && Number.isFinite(game.knot.u) ? clamp(game.knot.u * 0.5, -0.5, 0.5) : 0;
    if (e.kind === 'frenzy') {
      this._tone('bell', 88, t, 0.15, { pan, prio: 2 });
      this._tone('bell', 95, t + 0.09, 0.1, { pan });
      for (let i = 0; i < 4; i++) this._tone('box', penta(96, i * 2 + 1), t + 0.2 + i * 0.05, 0.05, { pan: pan + (i - 1.5) * 0.1, prio: 0 });
    } else {
      this._tone('bell', 81, t, 0.15, { pan, prio: 2 });
      this._tone('bell', 81, t + 0.22, 0.07, { pan });
    }
  }

  _untie(e, t, game) {
    const pan = game.knot && Number.isFinite(game.knot.u) ? clamp(game.knot.u * 0.5, -0.5, 0.5) : 0;
    this._buf(this._shots.twang, t, { gain: 0.38, bend: [1.22, 1.0, 0.12], pan, prio: 2 });
    const spark = [84, 88, 91, 96];
    for (let i = 0; i < spark.length; i++) this._tone('box', spark[i], t + 0.06 + i * 0.045, 0.085, { pan: pan + (i - 1.5) * 0.12 });
    if (e.kind === 'frenzy') {
      // A playful rising run, left to right.
      const n = 8;
      for (let i = 0; i < n; i++) this._tone('box', penta(72, i), t + 0.3 + i * 0.065, 0.12 + i * 0.006, { pan: -0.5 + i / (n - 1), prio: 1 });
      this._tone('bell', penta(72, n), t + 0.3 + n * 0.065, 0.12, { prio: 2 });
    }
  }

  // A soft descending "aww" blip.
  _aww(t) {
    const v = this._begin(this.sfx, 1, 0);
    if (!v) return;
    const o = this._osc(v, 'triangle', 700, t, t + 0.62);
    o.frequency.setValueAtTime(700, t);
    o.frequency.exponentialRampToValueAtTime(560, t + 0.18);
    o.frequency.exponentialRampToValueAtTime(390, t + 0.6);
    const vib = this._osc(v, 'sine', 6, t, t + 0.62); const vd = this._gain(v, 9); vib.connect(vd); vd.connect(o.frequency);
    const lp = this._filter(v, 'lowpass', 1400, 0.5);
    const env = this._gain(v, 0);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.03);
    env.gain.setTargetAtTime(0.55, t + 0.06, 0.08);
    env.gain.setTargetAtTime(0, t + 0.38, 0.06);
    o.connect(lp); lp.connect(env); env.connect(v.out);
    v.out.gain.value = 0.12;
    this._commit(v);
  }

  _windDown(t) {
    [79, 76, 72, 67].forEach((m, i) => this._tone('box', m, t + i * 0.14, 0.11 - i * 0.015));
    const v = this._begin(this.sfx, 1, 0);
    if (!v) return;
    const o = this._osc(v, 'sine', 620, t, t + 0.7);
    o.frequency.setValueAtTime(620, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.65);
    const env = this._gain(v, 0);
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(1, t + 0.05); env.gain.setTargetAtTime(0, t + 0.2, 0.12);
    o.connect(env); env.connect(v.out); v.out.gain.value = 0.06;
    this._commit(v);
  }

  _layer(e, t) {
    const idx = clamp(Number(e.index) || 1, 0, 9);
    const root = 60 + 2 * idx; // each layer a step higher
    this._buf(this._shots.thump, t, { gain: 0.6, prio: 2 });
    const n = 9;
    for (let i = 0; i < n; i++) this._tone('box', penta(root + 12, i), t + 0.05 + i * 0.075, 0.15, { pan: -0.4 + (0.8 * i) / (n - 1), prio: 2 });
    const tc = t + 0.05 + n * 0.075 + 0.05;
    for (const [k, m] of [[0, root], [1, root + 7], [2, root + 16], [3, root + 24]]) this._tone('chime', m, tc + k * 0.03, 0.12, { prio: 2 });
  }

  _fanfare(t) {
    const C = 72;
    const seq = [
      [0, 60, 0.2, 'chime'], [0, 67, 0.15], [0.15, 72, 0.15], [0.3, 76, 0.15], [0.45, 79, 0.17],
      [0.7, 76, 0.15], [0.85, 79, 0.16], [1.0, C + 12, 0.18],
      [1.3, 53, 0.18, 'chime'], [1.3, 81, 0.16], [1.45, 84, 0.16], [1.6, 86, 0.16], [1.75, 88, 0.18],
      [2.1, 55, 0.18, 'chime'], [2.1, 86, 0.16], [2.25, 84, 0.15], [2.4, 86, 0.16], [2.6, 79, 0.15],
      [2.95, 48, 0.22, 'chime'], [2.95, 72, 0.14], [2.99, 76, 0.14], [3.03, 79, 0.14], [3.07, 84, 0.16], [3.11, 88, 0.16],
      [3.3, 96, 0.06], [3.42, 100, 0.05], [3.54, 103, 0.05], [3.66, 108, 0.04],
    ];
    this._buf(this._shots.thump, t, { gain: 0.45, prio: 2 });
    this._buf(this._shots.thump, t + 2.95, { gain: 0.5, prio: 2 });
    for (const [dt, m, gain, kind] of seq) this._tone(kind || 'box', m, t + dt, gain, { prio: 2, pan: kind ? 0 : clamp((m - 80) / 30, -0.4, 0.4) });
  }

  _reknit(t) {
    this._whoosh(t, 500, 2200, 0.5, 0.12);
    [[0.1, 76], [0.32, 72], [0.54, 79], [0.8, 84]].forEach(([dt, m], i) => this._tone('chime', m, t + dt, 0.15 + i * 0.01, { prio: 2, pan: (i - 1.5) * 0.15 }));
  }

  // Bandpassed noise sweeping from f0 to f1: a page turn, a gust.
  _whoosh(t, f0, f1, dur, gain) {
    const v = this._begin(this.sfx, 1, 0);
    if (!v) return;
    const s = this._noise(v, t, t + dur + 0.05);
    const bp = this._filter(v, 'bandpass', f0, 1.4);
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const env = this._gain(v, 0);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + dur * 0.35);
    env.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(bp); bp.connect(env); env.connect(v.out);
    v.out.gain.value = gain;
    this._commit(v);
  }

  // ---- meows ----

  _meow(id, t, pan = 0, loud = 1) {
    const P = MEOWS[id] || MEOWS.tabby;
    if (P.roar) return this._roar(t, pan, loud * P.gain);
    const r = this._rand;
    const f0 = P.f0 * (1 + (r() - 0.5) * 0.08);
    const dur = P.dur * (1 + (r() - 0.5) * 0.14);
    const fs = P.fs;
    const t1 = t + dur;
    const v = this._begin(this.sfx, 2, pan);
    if (!v) return;
    // Source: sawtooth(s) with the "mi-aow" pitch contour and a little vibrato.
    const src = this._gain(v, 0.5);
    const voices = P.chorus ? [0, P.chorus, -P.chorus] : [0];
    const freqs = [];
    for (const det of voices) {
      const o = this._osc(v, 'sawtooth', f0 * P.c[0], t, t1 + 0.02);
      o.detune.value = det;
      o.frequency.setValueAtTime(f0 * P.c[0], t);
      o.frequency.exponentialRampToValueAtTime(f0 * P.c[1], t + dur * P.peakAt);
      o.frequency.exponentialRampToValueAtTime(f0 * P.c[2], t1);
      const og = this._gain(v, 1 / voices.length);
      o.connect(og); og.connect(src);
      freqs.push(o.frequency);
    }
    const vib = this._osc(v, 'sine', 5.2 + r(), t, t1 + 0.02);
    const vd = this._gain(v, f0 * 0.012);
    vib.connect(vd); for (const f of freqs) vd.connect(f);
    if (P.rasp) {
      // Jitter: slow noise wobbling the pitch; breath noise through the same mouth.
      const jn = this._noise(v, t, t1 + 0.02);
      const jl = this._filter(v, 'lowpass', 45, 0.5);
      const jd = this._gain(v, f0 * 0.25 * P.rasp);
      jn.connect(jl); jl.connect(jd); for (const f of freqs) jd.connect(f);
      const bn = this._noise(v, t, t1 + 0.02);
      const bg = this._gain(v, 0.55 * P.rasp);
      bn.connect(bg); bg.connect(src);
    }
    // "m": a closed mouth (lowpass) that opens.
    const mouth = this._filter(v, 'lowpass', 450, 0.6);
    mouth.frequency.setValueAtTime(450 * fs, t);
    mouth.frequency.exponentialRampToValueAtTime(5500 * fs, t + Math.min(0.08, dur * 0.2));
    mouth.frequency.setTargetAtTime(1600 * fs, t + dur * 0.6, dur * 0.2);
    src.connect(mouth);
    // Formants: i -> a -> ow.
    const env = this._gain(v, 0);
    const F = [
      [[380, 950, 520], 5, 1.0],
      [[2300, 1500, 850], P.q2 || 7, 0.65],
    ];
    if (P.nasal) F.push([[2900, 2900, 2700], 12, 0.5 * P.nasal]);
    for (const [[a, b, c], q, amp] of F) {
      const bp = this._filter(v, 'bandpass', a * fs, q);
      bp.frequency.setValueAtTime(a * fs, t);
      bp.frequency.linearRampToValueAtTime(b * fs, t + dur * 0.38);
      bp.frequency.linearRampToValueAtTime(c * fs, t1);
      const g = this._gain(v, amp * (1 + q * 0.18));
      mouth.connect(bp); bp.connect(g); g.connect(env);
    }
    // Envelope: swell, hold, fall.
    const peak = 1;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + P.att);
    env.gain.linearRampToValueAtTime(peak * 0.85, t + dur * 0.62);
    env.gain.exponentialRampToValueAtTime(0.001, t1);
    env.gain.linearRampToValueAtTime(0, t1 + 0.015);
    let last = env;
    if (P.trill) {
      // Maine Coon: "brrrr-ip": a 26 Hz trill that fades as the chirp rises.
      const tr = this._gain(v, 1 - P.trill * 0.5);
      const lfo = this._osc(v, 'sine', 26, t, t1 + 0.02);
      const depth = this._gain(v, P.trill * 0.5);
      depth.gain.setValueAtTime(P.trill * 0.5, t);
      depth.gain.linearRampToValueAtTime(0, t + dur * 0.5);
      tr.gain.setValueAtTime(1 - P.trill * 0.5, t);
      tr.gain.linearRampToValueAtTime(1, t + dur * 0.5);
      lfo.connect(depth); depth.connect(tr.gain);
      env.connect(tr); last = tr;
    }
    const out = this._gain(v, P.gain * loud);
    last.connect(out); out.connect(v.out);
    if (P.echo) {
      // Cosmic: echoes drifting off into space, darker each time, plus a shimmer.
      const hp = this._filter(v, 'highpass', 500, 0.5);
      out.connect(hp);
      [[0.17, 0.4, -0.5], [0.34, 0.22, 0.5], [0.51, 0.12, -0.3]].forEach(([d, g]) => {
        const dl = this._add(v, this.ctx.createDelay(1)); dl.delayTime.value = d;
        const dg = this._gain(v, g);
        hp.connect(dl); dl.connect(dg); dg.connect(v.out);
      });
      v.end = Math.max(v.end, t1 + 0.6);
      [96, 100, 103, 108].forEach((m, i) => this._tone('box', m, t + dur * 0.5 + i * 0.07, 0.035, { prio: 0, pan: (i - 1.5) * 0.25 }));
    }
    this._commit(v, P.echo ? 0.1 : 0.05);
  }

  // The lion: a soft little roar (breathy low noise and a purring growl), more yawn than threat.
  _roar(t, pan, gain) {
    const r = this._rand;
    const dur = 1.15 * (1 + (r() - 0.5) * 0.1);
    const t1 = t + dur;
    const v = this._begin(this.sfx, 2, pan);
    if (!v) return;
    const env = this._gain(v, 0);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.22);
    env.gain.linearRampToValueAtTime(0.8, t + dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.001, t1);
    env.gain.linearRampToValueAtTime(0, t1 + 0.015);
    // Breath.
    const n = this._noise(v, t, t1 + 0.02);
    const lp = this._filter(v, 'lowpass', 260, 1.8);
    lp.frequency.setValueAtTime(260, t);
    lp.frequency.exponentialRampToValueAtTime(950, t + dur * 0.35);
    lp.frequency.exponentialRampToValueAtTime(300, t1);
    const ng = this._gain(v, 0.9);
    n.connect(lp); lp.connect(ng); ng.connect(env);
    // Growl: a low saw with a 23 Hz flutter, through an "aaow" formant.
    const o = this._osc(v, 'sawtooth', 82, t, t1 + 0.02);
    o.frequency.setValueAtTime(78, t);
    o.frequency.exponentialRampToValueAtTime(98, t + dur * 0.35);
    o.frequency.exponentialRampToValueAtTime(64, t1);
    const am = this._gain(v, 0.55);
    const lfo = this._osc(v, 'sine', 23, t, t1 + 0.02); const ld = this._gain(v, 0.45);
    lfo.connect(ld); ld.connect(am.gain);
    const f1 = this._filter(v, 'bandpass', 420, 2.5);
    f1.frequency.setValueAtTime(420, t); f1.frequency.linearRampToValueAtTime(700, t + dur * 0.35); f1.frequency.linearRampToValueAtTime(380, t1);
    const glp = this._filter(v, 'lowpass', 900, 0.5);
    const gg = this._gain(v, 2.2);
    o.connect(am); am.connect(glp); glp.connect(gg); gg.connect(env);
    am.connect(f1); f1.connect(env);
    const out = this._gain(v, gain);
    env.connect(out); out.connect(v.out);
    this._commit(v);
  }

  // ---- interface ----

  _ui(kind) {
    const now = this.ctx.currentTime; const t = now + 0.005; const r = this._rand;
    switch (kind) {
      case 'click': if (this._limit('ui-click', 0.03, now)) this._buf(this._shots.click, t, { gain: 0.3, rate: 0.95 + r() * 0.1 }); break;
      case 'hover': if (this._limit('ui-hover', 0.07, now)) this._buf(this._shots.click, t, { gain: 0.07, rate: 1.5 + r() * 0.1, prio: 0 }); break;
      case 'error':
        if (this._limit('ui-error', 0.12, now)) {
          this._buf(this._shots.thump, t, { gain: 0.26, rate: 2.2 });
          this._buf(this._shots.thump, t + 0.085, { gain: 0.18, rate: 1.9 });
        }
        break;
      case 'open': if (this._limit('ui-page', 0.1, now)) this._whoosh(t, 700, 2600, 0.26, 0.32); break;
      case 'close': if (this._limit('ui-page', 0.1, now)) this._whoosh(t, 2400, 650, 0.24, 0.28); break;
      default: break;
    }
  }

  // ---- sustained voices and music ----

  _update(dt, game) {
    const ctx = this.ctx; const now = ctx.currentTime;
    // Render a couple of lullaby notes per frame until all are cached.
    for (let i = 0; i < 2 && this._warmQ.length; i++) { const [k, m] = this._warmQ.pop(); this._note(k, m); }
    this._updateWhirr(dt, game, now);
    this._updatePurr(game, now);
    if (this._music) this._schedule(now);
  }

  _updateWhirr(dt, game, now) {
    // Turns per second, smoothed.
    const inst = dt > 0 ? this._windAcc / Math.max(dt, 1 / 120) : 0;
    this._windAcc = 0;
    this._windRate += (Math.min(inst, 8) - this._windRate) * clamp(dt * 6, 0, 1);
    const active = now - this._windAt < 0.15;
    const m = clamp(Number(game.momentum) || 0, 0, 1);
    if (active && !this._whirr) this._whirr = this._makeWhirr(now);
    let w = this._whirr;
    if (w && w.v.done) { this._whirr = w = active ? this._makeWhirr(now) : null; }
    if (!w) return;
    if (active) w.idle = now;
    if (!active && now - w.idle > 1.5) {
      // Silent for a while: let the graph go (the sentinel frees it).
      for (const s of w.srcs) { try { s.stop(now + 0.05); } catch { /* stopped */ } }
      this._retire(w.v, now + 0.1);
      this._whirr = null;
      return;
    }
    this._keepAlive(w, now, 3);
    const speed = clamp(this._windRate, 0, 4);
    const lvl = active ? 0.05 + 0.08 * m + 0.03 * (speed / 4) : 0;
    const set = (p, v, tau) => { p.cancelScheduledValues(now); p.setTargetAtTime(v, now, tau); };
    set(w.bp.frequency, 650 + 1500 * m + 220 * speed, 0.08);
    set(w.hum.frequency, 92 + 120 * m + 12 * speed, 0.1);
    set(w.flutter.frequency, 8 + 5 * speed, 0.1);
    // Dead man's fade: if update stops (hidden tab), the whirr dies away by itself.
    const g = w.level.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(lvl, now, active ? 0.045 : 0.1);
    g.setTargetAtTime(0, now + 0.25, 0.08);
  }

  _makeWhirr(now) {
    const v = this._begin(this.amb, 2, 0);
    if (!v) return null;
    const far = now + 3;
    const n = this._noise(v, now, far);
    const bp = this._filter(v, 'bandpass', 900, 1.1);
    const lp = this._filter(v, 'lowpass', 4200, 0.5);
    const flutterG = this._gain(v, 0.72);
    const flutter = this._osc(v, 'sine', 10, now, far);
    const fd = this._gain(v, 0.28); flutter.connect(fd); fd.connect(flutterG.gain);
    const hum = this._osc(v, 'triangle', 100, now, far);
    const hl = this._filter(v, 'lowpass', 520, 0.6);
    const hg = this._gain(v, 0.22);
    const level = this._gain(v, 0);
    n.connect(bp); bp.connect(lp); lp.connect(flutterG); flutterG.connect(level);
    hum.connect(hl); hl.connect(hg); hg.connect(level);
    level.connect(v.out);
    v.out.gain.value = 1.4;
    this._commit(v, 0.05);
    return { v, bp, hum, flutter, level, srcs: [n, flutter, hum], idle: now, pushed: now };
  }

  // Move a committed voice's end to `at`: its sentinel stops then and frees the graph.
  _retire(v, at) {
    if (v.done) return;
    v.end = at;
    try { v.sentinel.stop(at); return; } catch { /* engines that allow only one stop() */ }
    const s = this.ctx.createBufferSource(); s.buffer = this.silentBuf; s.loop = true;
    s.connect(v.out); s.start(this.ctx.currentTime); s.stop(at);
    s.onended = () => this._free(v, s);
  }

  _updatePurr(game, now) {
    let cats = 0;
    if (game.cats && typeof game.cats === 'object') for (const k in game.cats) cats += Number(game.cats[k]) || 0;
    const frenzy = Number(game.frenzy) > 0;
    // Rises with the log of the cats you own; capped so it never dominates.
    let lvl = cats > 0 ? Math.min(0.075, 0.02 + 0.009 * Math.log(1 + cats)) : 0;
    if (frenzy) lvl = Math.min(0.12, lvl * 1.7);
    if (lvl > 0 && !this._purr) this._purr = this._makePurr(now);
    const p = this._purr;
    if (!p) return;
    if (p.v.done) { this._purr = null; return; }
    if (lvl > 0) p.idle = now;
    if (lvl === 0 && now - p.idle > 2) {
      for (const s of p.srcs) { try { s.stop(now + 0.05); } catch { /* stopped */ } }
      this._retire(p.v, now + 0.1);
      this._purr = null;
      return;
    }
    // Faster, rougher purr in a frenzy.
    const set = (q, v, tau) => { q.cancelScheduledValues(now); q.setTargetAtTime(v, now, tau); };
    set(p.lfo.frequency, frenzy ? 28 : 24, 0.5);
    this._keepAlive(p, now, 4);
    const g = p.level.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(lvl, now, 0.6);
    g.setTargetAtTime(0, now + 1.5, 0.4);
  }

  // Sustained voices only live a few seconds ahead: each update pushes their end further, so
  // when update stops (hidden tab, page gone) they end and free themselves.
  _keepAlive(w, now, secs) {
    if (now - w.pushed < 0.5) return;
    w.pushed = now;
    for (const s of w.srcs) { try { s.stop(now + secs); } catch { /* engines that allow one stop() */ } }
    this._retire(w.v, now + secs + 0.05);
  }

  _makePurr(now) {
    const v = this._begin(this.amb, 2, 0);
    if (!v) return null;
    const end = now + 4;
    const n = this._noise(v, now, end);
    const lp = this._filter(v, 'lowpass', 170, 0.8);
    const bp = this._filter(v, 'bandpass', 330, 1.6);
    const bpg = this._gain(v, 0.7);
    const am = this._gain(v, 0.5);
    const lfo = this._osc(v, 'sine', 24, now, end);
    const ld = this._gain(v, 0.5); lfo.connect(ld); ld.connect(am.gain);
    // Breathing: in and out every ~2.7 s.
    const breath = this._gain(v, 0.75);
    const blfo = this._osc(v, 'sine', 0.37, now, end);
    const bd = this._gain(v, 0.25); blfo.connect(bd); bd.connect(breath.gain);
    const level = this._gain(v, 0);
    n.connect(lp); lp.connect(am); n.connect(bp); bp.connect(bpg); bpg.connect(am);
    am.connect(breath); breath.connect(level); level.connect(v.out);
    v.out.gain.value = 6;
    this._commit(v, 0.05);
    return { v, lfo, level, srcs: [n, lfo, blfo], idle: now, pushed: now };
  }

  // Lookahead scheduler: one bar at a time, up to 0.6 s ahead.
  _schedule(now) {
    if (this._barT < 0 || this._barT < now - 0.25) this._barT = now + (this._barT < 0 ? 1.2 : 0.1);
    let guard = 0;
    while (this._barT < now + 0.6 && guard++ < 2) {
      this._playBar(SONG[this._bar % SONG.length], this._barT);
      this._bar = (this._bar + 1) % SONG.length;
      this._barT += BAR;
    }
  }

  _playBar(bar, t0) {
    const r = this._rand;
    const hum = () => (r() - 0.5) * 0.012;
    const bus = this.musicBus;
    const [bass, a, b] = bar.chord;
    this._tone('box', bass, t0 + hum(), 0.42, { bus, prio: 2, pan: -0.15 });
    for (const e of [2, 4]) {
      this._tone('box', a, t0 + e * EIGHTH + hum(), 0.2 * (0.9 + r() * 0.2), { bus, prio: 2, pan: -0.25 });
      this._tone('box', b, t0 + e * EIGHTH + hum() + 0.012, 0.18 * (0.9 + r() * 0.2), { bus, prio: 2, pan: 0.05 });
    }
    for (const [at, m, len] of bar.mel) {
      this._tone('box', m, t0 + at * EIGHTH + hum(), (len >= 4 ? 0.5 : 0.44) * (0.9 + r() * 0.2), { bus, prio: 2, pan: 0.2 });
    }
  }
}

// A small soft room: stereo decorrelated noise, exponential decay, darkening as it decays.
function roomImpulse(ctx, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  const pre = Math.floor(sr * 0.01); const fadeIn = Math.floor(sr * 0.008);
  const tau = seconds / 6.9;
  for (let ch = 0; ch < 2; ch++) {
    const r = rng(4321 + ch * 99);
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr;
      const k = 0.7 - 0.62 * Math.min(1, t / seconds);
      lp += k * ((r() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t / tau) * attackK(i - pre, fadeIn) * (i > n - sr * 0.05 ? (n - i) / (sr * 0.05) : 1);
    }
  }
  return buf;
}

// Soft clipper: linear to 0.6, then a tanh knee that never passes 0.9. The signal arrives at half
// level, so the curve spans inputs up to 2.0.
function softClipCurve() {
  const n = 4096; const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(u);
    c[i] = Math.sign(u) * (a < 0.6 ? a : 0.6 + 0.3 * Math.tanh((a - 0.6) / 0.3));
  }
  return c;
}
