// The stage: a knitted-felt diorama drawn in code at full device resolution.
// A yarn-ball world sits on a felt hill under an indigo felt sky; felt applique cats
// bat at it, a loose strand trails down to a basket that fills as you unwind.
// It only draws: main.js hands it the game's state and events.
//
// API (see docs/ARCHITECTURE.md):
//   new Scene(canvas, opts?)   opts.cover = true: the itch.io cover layout (ball lower, room for a title)
//   resize()                   call after the canvas's CSS size or devicePixelRatio changes
//   handle(events, game)       the drained events of this frame
//   update(dt, game)           animation step (dt in seconds)
//   draw(game)                 render a frame
//   ball() -> {x, y, r}        the ball in CSS px (relative to the canvas)
//   knotAt(x, y, game) -> id | null,  knotScreen(game) -> {x, y, r} | null
//   spin(turns)                the ball turns visibly (positive = clockwise on screen)
//   pointer(x, y)              optional: where the player's pointer is, so winding floaters rise from it
import { RULES, LAYERS, CATS, PROJECTS, THEME } from './data.js';
import { fmt } from './logic.js';

const TAU = Math.PI * 2;
const FONT = '"Fuzzy Bubbles", "Quicksand", sans-serif';
// Outer radius of each layer (fraction of the biggest ball); last = the core's end. The core stays a
// clearly grabbable ball: 40% of the biggest size when you break into it, 26% at the very end.
const RADII = [1, 0.86, 0.72, 0.56, 0.4, 0.26];
const MAX_FLOATERS = 8;
const FLOAT_EVERY = 0.34; // seconds between winding floaters (about 3 a second)
const MAX_PARTICLES = 420;
const INK = THEME.ink;
const CREAM = '#fbf3e4';
const PINK = '#f2a2b4';
const NOSE = '#e9879b';
const RASP = THEME.accent;
const TEAL = THEME.accent2;
const GOLD = THEME.gold;

// The felt diorama around each planet: sky glow, hills, grass and flowers, clouds.
// Keyed by WORLDS[].id (the sky colors themselves come from worldInfo().sky).
const LOOKS = {
  earth: { glow: [150, 130, 230], hills: ['#2a3f4f', '#283b4c'], hillStitch: 'rgba(140,170,190,0.35)', front: ['#3d6a4b', '#355f43'], frontStitch: ['rgba(190,225,170,0.55)', 'rgba(170,210,150,0.4)'], grass: 'rgba(170,215,140,0.55)', flowers: [PINK, '#fff1c4', '#c8b6ff'], cloud: ['#5b4f93', 'rgba(160,150,220,0.35)', 'rgba(230,222,255,0.55)'] },
  candy: { glow: [255, 140, 200], hills: ['#5c2c63', '#532a5e'], hillStitch: 'rgba(255,190,230,0.35)', front: ['#4f9a83', '#468a75'], frontStitch: ['rgba(215,255,235,0.6)', 'rgba(200,245,225,0.45)'], grass: 'rgba(205,255,230,0.5)', flowers: ['#ff9ec7', '#fff1a8', '#9fe0ff', '#ffffff'], cloud: ['#8c4a8c', 'rgba(255,190,235,0.35)', 'rgba(255,225,245,0.6)'] },
  moon: { glow: [150, 180, 255], hills: ['#252a48', '#22273f'], hillStitch: 'rgba(170,180,220,0.3)', front: ['#5a5d78', '#4f526b'], frontStitch: ['rgba(215,215,240,0.5)', 'rgba(200,200,230,0.38)'], grass: null, flowers: ['#e8e6f5', '#c8c4e0', '#fff6d0'], cloud: ['#3a4272', 'rgba(150,165,220,0.25)', 'rgba(210,220,255,0.4)'], craters: true },
  sun: { glow: [255, 170, 90], hills: ['#5a2238', '#4f1f35'], hillStitch: 'rgba(255,170,150,0.32)', front: ['#8a4636', '#7a3c30'], frontStitch: ['rgba(255,205,160,0.55)', 'rgba(255,190,150,0.4)'], grass: 'rgba(255,190,120,0.5)', flowers: ['#ffd84a', '#ff9a6b', '#fff0c0'], cloud: ['#7a3352', 'rgba(255,160,150,0.3)', 'rgba(255,215,200,0.5)'] },
};

// ---------- small helpers ----------
function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hexRgb(h) { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(a, b, t) {
  const A = hexRgb(a); const B = hexRgb(b);
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
function rgba(h, a) { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; }
const darken = (h, t) => mix(h, '#1d1030', t);
const lighten = (h, t) => mix(h, '#ffffff', t);
function elastic(t) { if (t <= 0) return 0; if (t >= 1) return 1; return 1 + 2 ** (-9 * t) * Math.sin((t - 0.1) * 5 * Math.PI) * 0.9; }

function roundPoly(x, pts, rad) {
  const n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const s = mid(pts[n - 1], pts[0]);
  x.beginPath(); x.moveTo(s[0], s[1]);
  for (let k = 0; k < n; k++) { const p = pts[k]; const m = mid(p, pts[(k + 1) % n]); x.arcTo(p[0], p[1], m[0], m[1], rad); }
  x.closePath();
}
function insetPts(pts, i) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length; const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([px, py]) => { const d = Math.hypot(cx - px, cy - py) || 1; const k = Math.min(0.45, (i * 1.6) / d); return [px + (cx - px) * k, py + (cy - py) * k]; });
}
// Path builders: (ctx, inset) => builds a path, shrunk by `inset` (for stitch lines).
const E = (cx, cy, rx, ry, rot = 0) => (x, i) => { x.beginPath(); x.ellipse(cx, cy, Math.max(0.001, rx - i), Math.max(0.001, ry - i), rot, 0, TAU); };
const POLY = (pts, rad = 0.02) => (x, i) => roundPoly(x, i ? insetPts(pts, i) : pts, rad);
const BLOB = (cx, cy, rx, ry, fn, n = 96) => (x, i) => {
  x.beginPath();
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * TAU; const m = fn(a);
    const px = cx + Math.cos(a) * Math.max(0.001, rx * m - i); const py = cy + Math.sin(a) * Math.max(0.001, ry * m - i);
    if (k) x.lineTo(px, py); else x.moveTo(px, py);
  }
  x.closePath();
};
const fluffy = (n, amp) => (a) => 1 + amp * (Math.abs(Math.sin((a * n) / 2)) - 0.6);

// A felt tile: random short fibres, light and dark. Laid over everything at 1:1 device pixels.
function feltTile(size, seed, light = 0.07, dark = 0.08) {
  const c = makeCanvas(size, size); const x = c.getContext('2d'); const R = rngOf(seed);
  x.lineCap = 'round';
  const count = Math.floor((size * size) / 11);
  for (let i = 0; i < count; i++) {
    const px = R() * size; const py = R() * size; const a = R() * TAU; const l = 1.2 + R() * 4.5;
    x.strokeStyle = R() < 0.5 ? `rgba(255,255,255,${light * (0.4 + R())})` : `rgba(0,0,0,${dark * (0.4 + R())})`;
    x.lineWidth = 0.5 + R() * 0.8;
    const ox = [0]; const oy = [0];
    if (px < 6) ox.push(size); if (px > size - 6) ox.push(-size);
    if (py < 6) oy.push(size); if (py > size - 6) oy.push(-size);
    for (const dx of ox) for (const dy of oy) {
      x.beginPath(); x.moveTo(px + dx, py + dy); x.quadraticCurveTo(px + dx + Math.cos(a + 1) * l * 0.5, py + dy + Math.sin(a + 1) * l * 0.5, px + dx + Math.cos(a) * l, py + dy + Math.sin(a) * l); x.stroke();
    }
  }
  return c;
}
// Knit stitches (rows of little Vs), for knitted gear.
function knitTile(px) {
  const w = Math.max(4, Math.round(5 * px)); const h = Math.max(4, Math.round(5 * px));
  const c = makeCanvas(w, h); const x = c.getContext('2d');
  x.lineCap = 'round'; x.lineWidth = Math.max(1, px * 1.1);
  x.strokeStyle = 'rgba(0,0,0,0.22)';
  x.beginPath(); x.moveTo(w * 0.1, h * 0.15); x.lineTo(w * 0.5, h * 0.9); x.lineTo(w * 0.9, h * 0.15); x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.16)';
  x.beginPath(); x.moveTo(w * 0.2, h * 0.05); x.lineTo(w * 0.5, h * 0.62); x.stroke();
  return c;
}
function herringTile(sz) {
  const c = makeCanvas(sz, sz); const x = c.getContext('2d');
  x.lineCap = 'round'; x.lineWidth = Math.max(1, sz / 9);
  const h = sz / 2;
  for (let row = -1; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const x0 = col * h; const y0 = row * h * 0.5;
      x.strokeStyle = col ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)';
      x.beginPath();
      if (col) { x.moveTo(x0, y0 + h * 0.5); x.lineTo(x0 + h, y0); } else { x.moveTo(x0, y0); x.lineTo(x0 + h, y0 + h * 0.5); }
      x.stroke();
    }
  }
  return c;
}

// ---------- 3D bits for the ball ----------
function axisMatrix(k, a) {
  const [x, y, z] = k; const c = Math.cos(a); const s = Math.sin(a); const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
const mul = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function randUnit(R) { const z = R() * 2 - 1; const a = R() * TAU; const s = Math.sqrt(1 - z * z); return [Math.cos(a) * s, Math.sin(a) * s, z]; }
function tangentBasis(q, R) {
  const t = Math.abs(q[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let e1 = norm(cross(t, q)); let e2 = cross(q, e1);
  const a = R() * TAU; const c = Math.cos(a); const s = Math.sin(a);
  const f1 = [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s];
  e2 = cross(q, f1); e1 = f1;
  return [e1, e2];
}
// Adds the front-facing part of the circle {p : p.n = d} on a sphere of radius r to the path.
function addRing(x, cx, cy, r, n, d) {
  const rho = Math.sqrt(Math.max(0, 1 - d * d));
  const L = Math.hypot(n[0], n[1]);
  if (L < 1e-4 || rho < 1e-3) return;
  const ax = -n[1] / L; const ay = n[0] / L;
  const s0 = (-d * n[2]) / (rho * L);
  if (s0 >= 1) return;
  let t0 = 0; let t1 = TAU;
  if (s0 > -1) { const a = Math.asin(s0); t0 = a; t1 = Math.PI - a; }
  const ex = cx + r * d * n[0]; const ey = cy + r * d * n[1];
  const rx = rho * r; const ry = rho * r * Math.abs(n[2]);
  const rot = Math.atan2(ay, ax);
  const flip = n[2] < 0;
  const a0 = flip ? -t0 : t0; const a1 = flip ? -t1 : t1;
  const cr = Math.cos(rot); const sr = Math.sin(rot);
  const sx = ex + rx * Math.cos(a0) * cr - ry * Math.sin(a0) * sr; const sy = ey + rx * Math.cos(a0) * sr + ry * Math.sin(a0) * cr;
  x.moveTo(sx, sy);
  x.ellipse(ex, ey, rx, Math.max(0.01, ry), rot, a0, a1, flip);
}

// ---------- cats ----------
// Each kind in cat units: 1 = cat height, origin at the feet, facing right (+x looks at the ball).
const KINDS = {
  kitten: { size: 0.6, body: [-0.03, -0.27, 0.28, 0.26], haunch: [-0.14, -0.15, 0.16], head: [0.07, -0.66, 0.33, 0.29], ear: [0.15, 0.2], eye: 0.2, tailLen: 0.75, tailW: 0.1 },
  tabby: { size: 0.82, body: [-0.06, -0.3, 0.29, 0.3], haunch: [-0.17, -0.17, 0.19], head: [0.1, -0.71, 0.27, 0.235], ear: [0.13, 0.18], eye: 0.17, tailLen: 1, tailW: 0.085, stripes: true },
  chonk: { size: 0.9, body: [-0.06, -0.34, 0.46, 0.34], haunch: [-0.27, -0.19, 0.23], head: [0.16, -0.69, 0.27, 0.22], ear: [0.11, 0.12], eye: 0.17, sleepy: true, tailLen: 0.8, tailW: 0.11 },
  siamese: { size: 0.86, body: [-0.05, -0.31, 0.25, 0.31], haunch: [-0.15, -0.17, 0.17], head: [0.1, -0.74, 0.23, 0.21], ear: [0.14, 0.21], eye: 0.18, points: true, tailLen: 1.05, tailW: 0.065 },
  mainecoon: { size: 1.1, body: [-0.06, -0.31, 0.32, 0.31], haunch: [-0.19, -0.17, 0.2], head: [0.1, -0.71, 0.27, 0.24], ear: [0.14, 0.21], eye: 0.16, fluffy: true, tufts: true, tailLen: 1.05, tailW: 0.17, stripes: true },
  sphynx: { size: 0.84, body: [-0.05, -0.3, 0.26, 0.3], haunch: [-0.15, -0.17, 0.18], head: [0.1, -0.72, 0.25, 0.22], ear: [0.18, 0.28], eye: 0.17, wrinkles: true, tailLen: 1, tailW: 0.045 },
  lion: { size: 1.2, body: [-0.06, -0.3, 0.32, 0.3], haunch: [-0.19, -0.17, 0.2], head: [0.11, -0.71, 0.24, 0.215], ear: [0.08, 0.08], eye: 0.16, mane: true, tailLen: 1.1, tailW: 0.05, tuft: true },
  cosmic: { size: 1, body: [-0.06, -0.31, 0.3, 0.31], haunch: [-0.17, -0.17, 0.19], head: [0.1, -0.72, 0.26, 0.235], ear: [0.14, 0.2], eye: 0.18, cosmic: true, tailLen: 1.05, tailW: 0.075 },
};
const COAT = Object.fromEntries(CATS.map((c) => [c.id, c.coat]));
const SPR = { x0: -0.95, y0: -1.42, w: 1.9, h: 1.6 }; // sprite bounds in cat units

function faceOf(K) {
  const [hx, hy, rx, ry] = K.head;
  const fx = hx + rx * 0.26;
  const er = rx * K.eye;
  return { fx, eyeY: hy - ry * 0.04, e1: fx - rx * 0.36, e2: fx + rx * 0.36, er, muzY: hy + ry * 0.4 };
}
function earPts(K, near) {
  const [hx, hy, rx, ry] = K.head; const [w, h] = K.ear;
  if (near) {
    const b1 = [hx + rx * 0.12, hy - ry * 0.92]; const b2 = [hx + rx * 0.9, hy - ry * 0.35];
    return [b1, [hx + rx * 0.72 + w * 0.15, hy - ry * 0.7 - h], b2];
  }
  const b1 = [hx - rx * 0.88, hy - ry * 0.35]; const b2 = [hx - rx * 0.08, hy - ry * 0.93];
  return [b1, [hx - rx * 0.66 - w * 0.12, hy - ry * 0.68 - h], b2];
}

function drawCatSprite(x, kind, gear, px, sh, tiles) {
  const K = KINDS[kind]; const [main, dark, light] = COAT[kind];
  const has = (g) => gear.includes(g);
  const stitchOn = (c) => rgba(darken(c, 0.45), 0.75);
  const lightStitch = 'rgba(255,248,235,0.7)';
  const piece = (path, fill, stitch = stitchOn(typeof fill === 'string' ? fill : main), inset = 2.3, shadow = true) => {
    x.save();
    if (shadow) { x.shadowColor = 'rgba(22,10,34,0.38)'; x.shadowBlur = 2.2 * sh; x.shadowOffsetX = 0.6 * sh; x.shadowOffsetY = 1.5 * sh; }
    path(x, 0); x.fillStyle = fill; x.fill();
    x.restore();
    if (stitch) {
      x.save(); x.setLineDash([2.6 * px, 2.1 * px]); x.lineWidth = 1 * px; x.lineCap = 'round'; x.strokeStyle = stitch;
      path(x, inset * px); x.stroke(); x.restore();
    }
  };
  const knitFill = (path, col, stitch) => {
    piece(path, col, stitch);
    x.save(); path(x, 0); x.clip();
    const p = x.createPattern(tiles.knit, 'repeat'); p.setTransform(new DOMMatrix().scale(1 / (tiles.knitScale)));
    x.fillStyle = p; x.fillRect(-2, -2, 4, 4); x.restore();
  };
  const stroke = (col, w, fn, cap = 'round') => { x.save(); x.strokeStyle = col; x.lineWidth = w; x.lineCap = cap; x.beginPath(); fn(); x.stroke(); x.restore(); };
  const [bx, by, brx, bry] = K.body; const [hx, hy, hrx, hry] = K.head; const [qx, qy, qr] = K.haunch;
  const F = faceOf(K);
  const pointCol = K.points ? dark : main;
  const isDark = kind === 'cosmic';
  const stitchMain = isDark ? 'rgba(200,185,255,0.55)' : stitchOn(main);

  // cape (behind everything)
  if (has('cape')) {
    piece(POLY([[hx - 0.2, hy + hry * 0.75], [bx - brx * 1.45, -0.02], [bx + brx * 0.5, -0.01], [hx + 0.1, hy + hry * 0.8]], 0.05), '#b8324f', 'rgba(242,196,67,0.9)', 2.6);
  }
  // lion mane behind the head
  if (K.mane) {
    piece(BLOB(hx - 0.02, hy + 0.01, hrx * 1.75, hry * 1.85, fluffy(14, 0.16)), dark, stitchOn(dark), 3);
    piece(BLOB(hx - 0.01, hy + 0.01, hrx * 1.42, hry * 1.5, fluffy(12, 0.14)), mix(main, dark, 0.45), stitchOn(dark), 2.5);
  }
  // body
  const bodyPath = K.fluffy ? BLOB(bx, by, brx, bry, fluffy(16, 0.07)) : E(bx, by, brx, bry);
  piece(bodyPath, main, stitchMain);
  // chest bib
  if (!K.wrinkles) piece(K.fluffy ? BLOB(bx + brx * 0.45, by - bry * 0.05, brx * 0.42, bry * 0.62, fluffy(10, 0.15)) : E(bx + brx * 0.45, by - bry * 0.08, brx * 0.4, bry * 0.6), light, stitchOn(light), 2, false);
  // sweater-like body gear
  if (has('sweater')) {
    knitFill(E(bx + 0.01, by - 0.01, brx * 1.02, bry * 0.98), TEAL, lightStitch);
    piece(E(bx + 0.01, by + bry * 0.72, brx * 0.86, bry * 0.22), mix(TEAL, '#ffffff', 0.25), lightStitch, 2, false);
    // a heart motif
    const hxm = bx + brx * 0.35; const hym = by - bry * 0.15; const s = 0.05;
    x.save(); x.fillStyle = RASP; x.beginPath(); x.moveTo(hxm, hym + s); x.bezierCurveTo(hxm - s * 1.6, hym - s * 0.3, hxm - s * 0.6, hym - s * 1.4, hxm, hym - s * 0.5); x.bezierCurveTo(hxm + s * 0.6, hym - s * 1.4, hxm + s * 1.6, hym - s * 0.3, hxm, hym + s); x.fill(); x.restore();
  }
  if (has('turtleneck')) {
    knitFill(E(bx + 0.01, by - 0.01, brx * 1.02, bry * 0.98), GOLD, 'rgba(120,80,10,0.6)');
    piece(E(bx + 0.01, by + bry * 0.75, brx * 0.84, bry * 0.2), lighten(GOLD, 0.2), 'rgba(120,80,10,0.6)', 2, false);
  }
  if (has('bodysuit')) {
    x.save(); E(bx, by, brx * 1.02, bry * 1.01)(x, 0); x.clip();
    for (let k = 0; k < 9; k++) { x.fillStyle = k % 2 ? GOLD : TEAL; x.fillRect(bx - brx * 1.2, by - bry * 1.1 + k * bry * 0.26, brx * 2.4, bry * 0.27); }
    const p = x.createPattern(tiles.knit, 'repeat'); p.setTransform(new DOMMatrix().scale(1 / tiles.knitScale)); x.fillStyle = p; x.fillRect(-2, -2, 4, 4);
    x.restore();
    x.save(); x.setLineDash([2.6 * px, 2.1 * px]); x.lineWidth = px; x.strokeStyle = lightStitch; E(bx, by, brx, bry)(x, 2.3 * px); x.stroke(); x.restore();
  }
  // haunch (back thigh)
  const sameSuit = has('bodysuit');
  piece(K.fluffy ? BLOB(qx, qy, qr, qr * 0.92, fluffy(12, 0.08)) : E(qx, qy, qr, qr * 0.9), sameSuit ? TEAL : main, sameSuit ? lightStitch : stitchMain);
  if (sameSuit) { x.save(); E(qx, qy, qr, qr * 0.9)(x, 0); x.clip(); for (let k = 0; k < 5; k++) { x.fillStyle = k % 2 ? GOLD : TEAL; x.fillRect(qx - qr, qy - qr + k * qr * 0.42, qr * 2, qr * 0.21); } x.restore(); }
  // back front-paw (the near one is drawn live so it can swipe)
  const bpx = bx + brx * 0.32; const bpy = -0.035;
  if (has('legwarmers')) {
    x.save(); x.beginPath(); x.rect(bpx - 0.06, bpy - 0.16, 0.12, 0.13); x.clip();
    for (let k = 0; k < 5; k++) { x.fillStyle = k % 2 ? CREAM : TEAL; x.fillRect(bpx - 0.06, bpy - 0.16 + k * 0.028, 0.12, 0.028); }
    x.restore();
  }
  if (has('mittens')) piece(E(bpx, bpy, 0.085, 0.058), RASP, lightStitch, 2);
  else piece(E(bpx, bpy, 0.07, 0.048), K.points ? dark : light, stitchOn(light), 1.8);

  // markings
  if (K.stripes && !has('sweater')) {
    const sc = rgba(dark, 0.85);
    for (let k = 0; k < 3; k++) {
      const a = -2.2 + k * 0.42;
      stroke(sc, 0.032, () => { x.arc(bx, by, brx * 0.98, a, a + 0.5); });
    }
    stroke(sc, 0.03, () => { x.arc(qx, qy, qr * 0.75, -2.6, -1.6); });
    stroke(sc, 0.03, () => { x.arc(qx, qy, qr * 0.45, -2.6, -1.4); });
  }
  if (K.wrinkles && !has('bodysuit')) {
    for (let k = 0; k < 3; k++) stroke(rgba(dark, 0.7), 0.012, () => { x.arc(bx + brx * 0.2, by - bry * 0.55 + k * 0.05, brx * 0.35, 0.35 * Math.PI, 0.65 * Math.PI); });
  }
  if (K.cosmic) {
    const R = rngOf(99);
    for (let k = 0; k < 16; k++) {
      const a = R() * TAU; const d = Math.sqrt(R()) * 0.85;
      const sx = bx + Math.cos(a) * brx * d; const sy = by + Math.sin(a) * bry * d; const s = 0.012 + R() * 0.012;
      stroke(k % 3 ? 'rgba(220,210,255,0.85)' : 'rgba(255,240,170,0.95)', 0.008, () => { x.moveTo(sx - s, sy - s); x.lineTo(sx + s, sy + s); x.moveTo(sx + s, sy - s); x.lineTo(sx - s, sy + s); });
    }
  }
  if (K.fluffy && !has('poncho')) piece(BLOB(bx + brx * 0.48, by - bry * 0.45, brx * 0.42, bry * 0.38, fluffy(9, 0.22)), light, stitchOn(light), 2, false);

  // drapes
  if (has('blanket')) {
    const pts = [[bx - brx * 1.08, by + bry * 0.4], [bx - brx * 0.55, by - bry * 1.08], [bx + brx * 0.25, by - bry * 1.05], [bx + brx * 0.38, by + bry * 0.15], [bx - brx * 0.35, by + bry * 0.62]];
    piece(POLY(pts, 0.05), CREAM, 'rgba(160,60,90,0.6)');
    x.save(); POLY(pts, 0.05)(x, 0); x.clip();
    for (let k = -6; k < 8; k++) { x.fillStyle = rgba(RASP, 0.55); x.fillRect(bx - brx * 1.2 + k * 0.09, by - bry * 1.2, 0.03, bry * 2.4); x.fillStyle = rgba(TEAL, 0.45); x.fillRect(bx - brx * 1.2, by - bry * 1.2 + k * 0.09, brx * 2.6, 0.025); }
    x.restore();
    for (let k = 0; k < 7; k++) { const t = k / 6; const p0 = [lerp(pts[0][0], pts[4][0], t), lerp(pts[0][1], pts[4][1], t)]; stroke(CREAM, 0.012, () => { x.moveTo(p0[0], p0[1]); x.lineTo(p0[0] - 0.01, p0[1] + 0.05); }); }
  }
  if (has('poncho')) {
    const pts = [[hx - 0.1, hy + hry * 0.85], [hx + 0.12, hy + hry * 0.85], [bx + brx * 1.08, by + bry * 0.45], [bx, by + bry * 0.82], [bx - brx * 1.1, by + bry * 0.4]];
    piece(POLY(pts, 0.04), CREAM, 'rgba(120,60,30,0.6)');
    x.save(); POLY(pts, 0.04)(x, 0); x.clip();
    const cols = [RASP, GOLD, TEAL, RASP, GOLD];
    for (let k = 0; k < 5; k++) {
      x.strokeStyle = cols[k]; x.lineWidth = 0.035; x.beginPath();
      const yy = hy + hry * 1.3 + k * 0.075;
      for (let j = 0; j <= 14; j++) { const xx = bx - brx * 1.2 + j * brx * 0.18; const y2 = yy + (j % 2 ? -0.025 : 0.025); if (j) x.lineTo(xx, y2); else x.moveTo(xx, y2); }
      x.stroke();
    }
    x.restore();
    for (let k = 0; k < 12; k++) { const t = k / 11; const a = t < 0.5 ? pts[4] : pts[3]; const b = t < 0.5 ? pts[3] : pts[2]; const tt = t < 0.5 ? t * 2 : t * 2 - 1; const p0 = [lerp(a[0], b[0], tt), lerp(a[1], b[1], tt)]; stroke(GOLD, 0.01, () => { x.moveTo(p0[0], p0[1]); x.lineTo(p0[0], p0[1] + 0.045); }); }
  }
  if (has('shawl')) {
    const pts = [[bx - brx * 1.05, by - bry * 0.05], [hx - hrx * 0.6, hy + hry * 0.65], [hx + hrx * 0.7, hy + hry * 0.75], [bx + brx * 0.95, by - bry * 0.1], [bx - brx * 0.05, by + bry * 0.55]];
    x.save(); x.shadowColor = 'rgba(22,10,34,0.4)'; x.shadowBlur = 2 * sh; x.shadowOffsetY = 1.5 * sh;
    const g = x.createLinearGradient(bx - brx, by - bry, bx + brx, by + bry * 0.5); g.addColorStop(0, '#22266e'); g.addColorStop(0.55, '#6a3fb8'); g.addColorStop(1, '#e27ab6');
    POLY(pts, 0.05)(x, 0); x.fillStyle = g; x.fill(); x.restore();
    x.save(); POLY(pts, 0.05)(x, 0); x.clip(); const R = rngOf(5);
    for (let k = 0; k < 26; k++) { x.fillStyle = k % 4 ? 'rgba(255,255,255,0.8)' : GOLD; x.beginPath(); x.arc(bx - brx + R() * brx * 2, by - bry + R() * bry * 1.6, 0.006 + R() * 0.008, 0, TAU); x.fill(); }
    x.restore();
    x.save(); x.setLineDash([2.6 * px, 2.1 * px]); x.lineWidth = px; x.strokeStyle = 'rgba(255,230,160,0.8)'; POLY(pts, 0.05)(x, 2.3 * px); x.stroke(); x.restore();
  }
  // neck pieces under the head
  const scarfCols = has('starscarf') ? ['#2f3a7a', '#3e4c9a'] : [RASP, CREAM];
  const scarfOn = has('scarf') || has('starscarf');
  if (scarfOn) piece(E(hx - 0.02, hy + hry * 0.98, hrx * 1.0, 0.07, -0.08), scarfCols[0], has('starscarf') ? 'rgba(242,196,67,0.8)' : lightStitch);
  if (has('turtleneck')) piece(E(hx - 0.01, hy + hry * 1.0, hrx * 0.95, 0.085), lighten(GOLD, 0.1), 'rgba(120,80,10,0.6)');
  if (has('cape')) {
    piece(BLOB(hx - 0.02, hy + hry * 0.98, hrx * 1.05, 0.075, fluffy(10, 0.18)), CREAM, 'rgba(120,100,80,0.5)');
    for (let k = 0; k < 4; k++) { x.fillStyle = INK; x.beginPath(); x.ellipse(hx - hrx * 0.8 + k * hrx * 0.5, hy + hry * 0.98 + (k % 2 ? 0.02 : -0.01), 0.008, 0.016, 0, 0, TAU); x.fill(); }
  }
  // hood back
  if (has('hood')) {
    piece(E(hx - 0.02, hy - 0.03, hrx * 1.32, hry * 1.34), RASP, lightStitch);
    piece(POLY([[hx - hrx * 0.9, hy - hry * 0.9], [hx - hrx * 0.7, hy - hry * 1.75], [hx - hrx * 0.25, hy - hry * 1.15]], 0.02), RASP, lightStitch, 1.8);
    piece(POLY([[hx + hrx * 0.25, hy - hry * 1.15], [hx + hrx * 0.75, hy - hry * 1.75], [hx + hrx * 0.95, hy - hry * 0.85]], 0.02), RASP, lightStitch, 1.8);
  }
  // ears
  const earCol = K.points ? dark : main;
  const inner = K.cosmic ? '#d78ae0' : K.points ? '#8a6a60' : PINK;
  if (!has('hood')) {
    for (const near of [false, true]) {
      const pts = earPts(K, near);
      piece(POLY(pts, K.mane ? 0.04 : 0.025), earCol, isDark ? 'rgba(200,185,255,0.55)' : stitchOn(earCol), 2);
      const c = [(pts[0][0] + pts[1][0] + pts[2][0]) / 3, (pts[0][1] + pts[1][1] + pts[2][1]) / 3];
      const ip = pts.map(([a, b]) => [lerp(a, c[0], 0.38), lerp(b, c[1], 0.38) + 0.012]);
      piece(POLY(ip, 0.015), inner, null, 0, false);
      if (K.tufts) { const t = pts[1]; piece(POLY([[t[0] - 0.03, t[1] + 0.03], [t[0] + 0.012, t[1] - 0.05], [t[0] + 0.03, t[1] + 0.03]], 0.008), dark, null, 0, false); }
    }
  }
  // head
  const headPath = K.fluffy ? BLOB(hx, hy, hrx, hry, (a) => 1 + (Math.sin(a) > 0.1 ? 0.07 * (Math.abs(Math.sin(a * 7)) - 0.4) : 0)) : E(hx, hy, hrx, hry);
  piece(headPath, main, stitchMain);
  if (K.stripes) {
    const sc = rgba(dark, 0.85);
    for (let k = -1; k <= 1; k++) stroke(sc, 0.026, () => { x.moveTo(F.fx - 0.02 + k * 0.05, hy - hry * 0.92); x.lineTo(F.fx - 0.02 + k * 0.045, hy - hry * 0.6 + Math.abs(k) * 0.02); });
    stroke(sc, 0.022, () => { x.moveTo(hx - hrx * 0.98, hy - 0.01); x.lineTo(hx - hrx * 0.72, hy + 0.005); x.moveTo(hx - hrx * 0.96, hy + 0.05); x.lineTo(hx - hrx * 0.7, hy + 0.05); });
  }
  if (K.wrinkles) for (let k = 0; k < 3; k++) stroke(rgba(dark, 0.75), 0.012, () => { x.arc(F.fx - 0.02, hy - hry * 0.2 + k * 0.035, hrx * 0.42, 1.2 * Math.PI, 1.8 * Math.PI); });
  if (K.points) piece(E(F.fx + 0.005, hy + hry * 0.18, hrx * 0.68, hry * 0.62), rgba(dark, 0.9), null, 0, false);
  if (K.cosmic) {
    const R = rngOf(7);
    for (let k = 0; k < 7; k++) { const a = R() * TAU; const d = 0.4 + R() * 0.5; x.fillStyle = 'rgba(230,220,255,0.85)'; x.beginPath(); x.arc(hx + Math.cos(a) * hrx * d, hy + Math.sin(a) * hry * d * 0.7 - 0.03, 0.007, 0, TAU); x.fill(); }
  }
  // muzzle, cheeks
  const muz = K.points ? mix(dark, light, 0.25) : light;
  piece(E(F.fx + 0.01, F.muzY, hrx * 0.4, hry * 0.27), muz, null, 0, false);
  if (!K.points && !K.cosmic) { x.fillStyle = rgba('#f08aa0', 0.45); x.beginPath(); x.ellipse(F.e1 - 0.02, F.eyeY + F.er * 2.1, F.er * 1.05, F.er * 0.65, 0, 0, TAU); x.ellipse(F.e2 + 0.03, F.eyeY + F.er * 2.1, F.er * 1.05, F.er * 0.65, 0, 0, TAU); x.fill(); }
  // eyes
  for (const ex of [F.e1, F.e2]) {
    if (K.sleepy) {
      stroke(INK, 0.022, () => { x.arc(ex, F.eyeY - F.er * 0.3, F.er * 0.85, 0.15 * Math.PI, 0.85 * Math.PI); });
      continue;
    }
    const ec = K.cosmic ? '#b9a6ff' : K.points ? '#3a66b0' : '#2b1e2a';
    x.save(); x.shadowColor = K.cosmic ? 'rgba(185,166,255,0.9)' : 'rgba(0,0,0,0.35)'; x.shadowBlur = (K.cosmic ? 6 : 1.5) * sh; x.shadowOffsetY = K.cosmic ? 0 : 0.8 * sh;
    x.fillStyle = ec; x.beginPath(); x.arc(ex, F.eyeY, F.er, 0, TAU); x.fill(); x.restore();
    x.save(); x.setLineDash([1.6 * px, 1.4 * px]); x.lineWidth = 0.8 * px; x.strokeStyle = 'rgba(255,255,255,0.28)'; x.beginPath(); x.arc(ex, F.eyeY, F.er * 0.78, 0, TAU); x.stroke(); x.restore();
    // two button holes with a thread
    const hc = K.cosmic ? '#5b4aa8' : lighten(ec, 0.35);
    x.fillStyle = hc; x.beginPath(); x.arc(ex - F.er * 0.3, F.eyeY + F.er * 0.05, F.er * 0.15, 0, TAU); x.arc(ex + F.er * 0.3, F.eyeY + F.er * 0.05, F.er * 0.15, 0, TAU); x.fill();
    stroke(rgba(CREAM, 0.75), F.er * 0.12, () => { x.moveTo(ex - F.er * 0.3, F.eyeY + F.er * 0.05); x.lineTo(ex + F.er * 0.3, F.eyeY + F.er * 0.05); }, 'butt');
    x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.ellipse(ex - F.er * 0.35, F.eyeY - F.er * 0.45, F.er * 0.22, F.er * 0.15, -0.5, 0, TAU); x.fill();
  }
  // nose and mouth
  const ny = F.muzY - hry * 0.16; const nx = F.fx + 0.015; const ns = hrx * 0.12;
  x.fillStyle = K.points ? '#4a3430' : NOSE; roundPoly(x, [[nx - ns, ny - ns * 0.5], [nx + ns, ny - ns * 0.5], [nx, ny + ns * 0.6]], ns * 0.35); x.fill();
  stroke(rgba(K.points || isDark ? '#f0e0d0' : INK, 0.75), 0.011, () => { x.moveTo(nx, ny + ns * 0.5); x.lineTo(nx, ny + ns * 1.1); x.arc(nx - ns * 0.55, ny + ns * 1.1, ns * 0.55, 0, Math.PI * 0.85); x.moveTo(nx, ny + ns * 1.1); x.arc(nx + ns * 0.55, ny + ns * 1.1, ns * 0.55, Math.PI, Math.PI * 0.15, true); });
  // whiskers
  if (!K.wrinkles) {
    const wc = isDark || K.points ? 'rgba(245,235,255,0.75)' : rgba(INK, 0.55);
    for (let k = -1; k <= 1; k++) {
      stroke(wc, 0.008, () => { x.moveTo(nx + hrx * 0.3, ny + ns * 0.7 + k * 0.015); x.quadraticCurveTo(nx + hrx * 0.7, ny + k * 0.035, nx + hrx * 1.05, ny + k * 0.05 - 0.005); });
      stroke(wc, 0.008, () => { x.moveTo(nx - hrx * 0.3, ny + ns * 0.7 + k * 0.015); x.quadraticCurveTo(nx - hrx * 0.62, ny + k * 0.035, nx - hrx * 0.88, ny + k * 0.05 - 0.005); });
    }
  }
  // head gear
  if (has('hood')) {
    x.save(); x.lineWidth = 0.05; x.strokeStyle = lighten(RASP, 0.12); x.lineCap = 'round'; x.beginPath(); x.ellipse(hx, hy, hrx * 1.05, hry * 1.05, 0, Math.PI * 0.78, Math.PI * 2.22); x.stroke();
    x.setLineDash([1.6 * px, 2.6 * px]); x.lineWidth = 0.035; x.strokeStyle = 'rgba(0,0,0,0.18)'; x.stroke(); x.restore();
  }
  if (has('earmuffs')) {
    stroke(TEAL, 0.03, () => { x.ellipse(hx, hy - hry * 0.1, hrx * 1.04, hry * 1.05, 0, Math.PI * 1.08, Math.PI * 1.92); });
    piece(BLOB(hx - hrx * 0.92, hy - hry * 0.3, 0.075, 0.075, fluffy(9, 0.25)), '#f6a9c4', 'rgba(160,60,100,0.5)', 1.8);
    piece(BLOB(hx + hrx * 0.88, hy - hry * 0.35, 0.075, 0.075, fluffy(9, 0.25)), '#f6a9c4', 'rgba(160,60,100,0.5)', 1.8);
  }
  if (has('pompom')) {
    knitFill((c, i) => { c.beginPath(); c.ellipse(hx, hy - hry * 0.3, Math.max(0.001, hrx * 0.98 - i), Math.max(0.001, hry * 0.92 - i), 0, Math.PI, TAU); c.closePath(); }, TEAL, lightStitch);
    piece(POLY([[hx - hrx * 1.04, hy - hry * 0.42], [hx + hrx * 1.04, hy - hry * 0.42], [hx + hrx * 1.02, hy - hry * 0.12], [hx - hrx * 1.02, hy - hry * 0.12]], 0.03), CREAM, 'rgba(80,120,115,0.6)', 2);
    for (let k = 0; k < 9; k++) stroke('rgba(80,120,115,0.35)', 0.008, () => { const xx = hx - hrx * 0.92 + k * hrx * 0.23; x.moveTo(xx, hy - hry * 0.38); x.lineTo(xx, hy - hry * 0.16); });
    piece(BLOB(hx + 0.01, hy - hry * 1.28, 0.075, 0.075, fluffy(11, 0.25)), CREAM, 'rgba(120,100,80,0.5)', 1.8);
  }
  if (has('beret')) {
    piece(E(hx + hrx * 0.08, hy - hry * 0.78, hrx * 1.0, hry * 0.36, -0.2), RASP, lightStitch);
    piece(E(hx + hrx * 0.12, hy - hry * 1.12, 0.018, 0.03, -0.2), darken(RASP, 0.2), null, 0, false);
  }
  if (has('crown')) {
    const by0 = hy - hry * 0.66; const w = hrx * 0.62; const ch = 0.12;
    const pts = [[hx - w, by0], [hx - w, by0 - ch * 0.55], [hx - w * 0.6, by0 - ch * 0.25], [hx - w * 0.3, by0 - ch], [hx, by0 - ch * 0.35], [hx + w * 0.3, by0 - ch], [hx + w * 0.6, by0 - ch * 0.25], [hx + w, by0 - ch * 0.55], [hx + w, by0]];
    piece(POLY(pts, 0.012), GOLD, 'rgba(140,90,10,0.7)', 1.6);
    const jc = [RASP, TEAL, RASP];
    for (let k = 0; k < 3; k++) { x.fillStyle = jc[k]; x.beginPath(); x.arc(hx - w * 0.55 + k * w * 0.55, by0 - ch * 0.18, 0.016, 0, TAU); x.fill(); }
  }
  // scarf tail over the chest
  if (scarfOn) {
    const sx = hx - 0.06; const sy = hy + hry * 1.0;
    const pts = [[sx - 0.05, sy], [sx + 0.06, sy], [sx + 0.03, sy + 0.32], [sx - 0.08, sy + 0.3]];
    piece(POLY(pts, 0.02), scarfCols[0], has('starscarf') ? 'rgba(242,196,67,0.8)' : lightStitch, 2);
    x.save(); POLY(pts, 0.02)(x, 0); x.clip();
    if (has('starscarf')) {
      for (let k = 0; k < 4; k++) { const yy = sy + 0.05 + k * 0.07; const xx = sx - 0.01 - k * 0.008; stroke(GOLD, 0.01, () => { for (let a = 0; a < 4; a++) { const an = (a * Math.PI) / 4; x.moveTo(xx - Math.cos(an) * 0.02, yy - Math.sin(an) * 0.02); x.lineTo(xx + Math.cos(an) * 0.02, yy + Math.sin(an) * 0.02); } }); }
    } else {
      for (let k = 0; k < 5; k++) { x.fillStyle = scarfCols[1]; x.fillRect(sx - 0.1, sy + 0.03 + k * 0.065, 0.2, 0.03); }
    }
    x.restore();
    for (let k = 0; k < 5; k++) stroke(scarfCols[has('starscarf') ? 0 : 0], 0.012, () => { const t = k / 4; const xx = lerp(pts[3][0], pts[2][0], t); const yy = lerp(pts[3][1], pts[2][1], t); x.moveTo(xx, yy); x.lineTo(xx - 0.005, yy + 0.04); });
  }
}

// Live parts drawn every frame in cat units: the tail (behind), the near front leg (in front).
function tailPath(K, sway) {
  const [bx, , brx] = K.body; const L = K.tailLen;
  const r = [bx - brx * 0.8, -0.09];
  return [r, [r[0] - 0.22 * L, r[1] + 0.04], [r[0] - 0.36 * L + sway * 0.08, r[1] - 0.3 * L], [r[0] - 0.16 * L + sway * 0.16, r[1] - 0.56 * L]];
}

// ---------- the scene ----------
export class Scene {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts;
    this.t = 0;
    this.theta = 0.6;           // ball rotation (radians around a tilted axis)
    this.spinQ = 0;             // queued spin from winding
    this.axis = norm([0.3, -0.42, 0.86]);
    this.parts = [];
    this.floaters = [];
    this.shake = 0;
    this.flash = 0;
    this.rings = [];
    this.yarnAcc = 0; this.wiggle = 0; this.pileBump = 0; this.squish = 0;
    this.ptr = null; this.ptrT = -9;
    this.ballPop = 1;           // grows back in after a reknit
    this.cats = new Map();      // instance key -> animation state
    this.firstSync = true;
    this.sprites = new Map();
    this.lastKnot = null;
    this.knotAppear = 1;
    this.confetti = 0;
    this.prevLayer = 0;
    this.layerDecals = [];
    this.quality = opts.quality ?? 2; // 2 full, 1 lighter, 0 lightest; drops by itself if frames run long
    this.slow = 0; this.slowT = 0;
    this.floatT = 0;            // winding floaters wait for this (throttle)
    this.badges = [];           // milestone rosettes over a cat kind
    this.world = 0; this.wid = 'earth'; this.look = LOOKS.earth; this.sky = THEME.space; this.layersInfo = LAYERS;
    this.resize();
  }

  // ---------- worlds ----------
  // Each world is a different planet: its layer colors (game.layerInfo), its sky and its felt hills.
  // Everything cached per layer is cached per world too and rebuilt when the world changes.
  setWorld(game) {
    if (!game || game.world === this.world) return;
    const info = game.worldInfo();
    this.world = game.world; this.wid = info.id;
    this.look = LOOKS[info.id] || LOOKS.earth;
    this.sky = info.sky || THEME.space;
    this.layersInfo = LAYERS.map((_, i) => game.layerInfo(i));
    this._bands = null; this.decals = new Map(); this.fuzz = new Map();
    if (this.w) { this.buildBackground(); this.buildClouds(); }
  }
  L(i) { return this.layersInfo[clamp(i | 0, 0, LAYERS.length - 1)]; }

  // ---------- sizing ----------
  resize() {
    const cssW = Math.max(1, this.canvas.clientWidth || this.canvas.width);
    const cssH = Math.max(1, this.canvas.clientHeight || this.canvas.height);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = Math.round(cssW); const H = Math.round(cssH);
    if (W === this.w && H === this.h && dpr === this.dpr) return;
    this.w = W; this.h = H; this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
    const cover = !!this.opts.cover;
    this.groundY = H * (cover ? 0.8 : 0.72);
    this.maxR = Math.max(30, Math.min(W * 0.25, this.groundY * (cover ? 0.33 : 0.41), H * 0.29));
    this.S = this.maxR / 170;
    this.cx = W / 2;
    this.sprites.clear();
    this.tex = feltTile(Math.round(160 * Math.min(2, dpr)), 11);
    this.texSoft = feltTile(128, 5, 0.05, 0.06);
    this.knit = knitTile(this.dpr * 1.1);
    this.herring = herringTile(Math.max(8, Math.round(10 * this.S * dpr)));
    this.buildBackground();
    this.buildClouds();
    this.buildStars();
    this.fuzz = new Map();
    this.decals = new Map();
  }

  groundAt(x) { const d = (x - this.cx) / (this.w * 0.5); return this.groundY + this.h * 0.075 * d * d; }

  buildBackground() {
    const { w: W, h: H, dpr } = this;
    const c = makeCanvas(W * dpr, H * dpr); const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = x.createLinearGradient(0, 0, 0, H);
    const sky = this.sky; const look = this.look; const [gr, gg, gb] = look.glow;
    g.addColorStop(0, sky[2]); g.addColorStop(0.45, sky[0]); g.addColorStop(0.85, sky[1]);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // a soft glow behind where the ball sits
    const gl = x.createRadialGradient(this.cx, this.groundY - this.maxR, 0, this.cx, this.groundY - this.maxR, this.maxR * 2.2);
    gl.addColorStop(0, `rgba(${gr},${gg},${gb},0.30)`); gl.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
    x.fillStyle = gl; x.fillRect(0, 0, W, H);
    const S = this.S;
    const felt = (path, fill, stitch, inset = 5) => {
      x.save(); x.shadowColor = 'rgba(10,5,25,0.5)'; x.shadowBlur = 8 * dpr; x.shadowOffsetY = -2 * dpr;
      path(0); x.fillStyle = fill; x.fill(); x.restore();
      x.save(); x.setLineDash([6 * S + 2, 5 * S + 2]); x.lineWidth = Math.max(1, 1.6 * S); x.strokeStyle = stitch; x.lineCap = 'round'; path(inset * S, true); x.stroke(); x.restore();
    };
    // back hills
    const hill = (x0, peakY, spread, inset, open) => {
      x.beginPath();
      for (let k = 0; k <= 60; k++) { const xx = x0 - spread + (k / 60) * spread * 2; const t = (xx - x0) / spread; const yy = peakY + inset + (H * 0.42) * t * t; if (k) x.lineTo(xx, yy); else x.moveTo(xx, yy); }
      if (!open) { x.lineTo(x0 + spread, H + 10); x.lineTo(x0 - spread, H + 10); x.closePath(); }
    };
    felt((i, open) => hill(W * 0.13, this.groundY - H * 0.13, W * 0.42, i, open), look.hills[0], look.hillStitch);
    felt((i, open) => hill(W * 0.9, this.groundY - H * 0.16, W * 0.45, i, open), look.hills[1], look.hillStitch);
    // front hill
    const front = (i, open) => {
      x.beginPath();
      for (let k = 0; k <= 80; k++) { const xx = -10 + (k / 80) * (W + 20); const yy = this.groundAt(xx) - H * 0.035 + i; if (k) x.lineTo(xx, yy); else x.moveTo(xx, yy); }
      if (!open) { x.lineTo(W + 10, H + 10); x.lineTo(-10, H + 10); x.closePath(); }
    };
    felt(front, look.front[0], look.frontStitch[0], 6);
    // a darker felt band lower down
    const front2 = (i, open) => {
      x.beginPath();
      for (let k = 0; k <= 80; k++) { const xx = -10 + (k / 80) * (W + 20); const yy = this.groundAt(xx) + H * 0.12 + Math.sin(xx * 0.02) * H * 0.012 + i; if (k) x.lineTo(xx, yy); else x.moveTo(xx, yy); }
      if (!open) { x.lineTo(W + 10, H + 10); x.lineTo(-10, H + 10); x.closePath(); }
    };
    felt(front2, look.front[1], look.frontStitch[1], 5);
    // grass tufts (moon: little stitched craters) and little cross-stitch flowers
    const R = rngOf(42);
    for (let k = 0; k < 26; k++) {
      const xx = R() * W; const yy = this.groundAt(xx) - H * 0.02 + R() * H * 0.25;
      if (yy > H - 6) continue;
      const s = (4 + R() * 4) * S;
      if (look.craters) {
        x.fillStyle = 'rgba(30,30,55,0.35)'; x.beginPath(); x.ellipse(xx, yy, s * 1.3, s * 0.5, 0, 0, TAU); x.fill();
        x.setLineDash([2.5 * S + 1, 2 * S + 1]); x.strokeStyle = 'rgba(225,225,245,0.45)'; x.lineWidth = Math.max(1, 1.2 * S);
        x.beginPath(); x.ellipse(xx, yy - s * 0.08, s * 1.3, s * 0.5, 0, Math.PI * 0.05, Math.PI * 0.95); x.stroke(); x.setLineDash([]);
        continue;
      }
      x.strokeStyle = look.grass; x.lineWidth = Math.max(1, 1.4 * S); x.lineCap = 'round';
      x.beginPath(); x.moveTo(xx - s * 0.6, yy - s); x.lineTo(xx, yy); x.lineTo(xx + s * 0.6, yy - s); x.moveTo(xx, yy); x.lineTo(xx, yy - s * 1.1); x.stroke();
    }
    for (let k = 0; k < 18; k++) {
      const xx = R() * W; const yy = this.groundAt(xx) - H * 0.015 + R() * H * 0.26;
      if (yy > H - 6) continue;
      const s = (2.5 + R() * 2) * S; const col = look.flowers[k % look.flowers.length];
      x.strokeStyle = col; x.lineWidth = Math.max(1, 1.5 * S);
      x.beginPath(); x.moveTo(xx - s, yy - s); x.lineTo(xx + s, yy + s); x.moveTo(xx + s, yy - s); x.lineTo(xx - s, yy + s); x.stroke();
    }
    // felt texture over everything, at 1:1 device pixels
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = x.createPattern(this.tex, 'repeat'); x.fillRect(0, 0, c.width, c.height);
    // a running stitch around the panel
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.setLineDash([7, 6]); x.lineWidth = 1.6; x.strokeStyle = 'rgba(244,233,216,0.28)';
    x.strokeRect(7, 7, W - 14, H - 14);
    this.bg = c;
  }

  buildClouds() {
    const R = rngOf(3); const S = this.S; const dpr = this.dpr;
    this.clouds = [];
    for (let k = 0; k < 4; k++) {
      const w = (90 + R() * 70) * S; const h = w * 0.42;
      const c = makeCanvas((w + 20) * dpr, (h + 20) * dpr); const x = c.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 10 * dpr, 10 * dpr);
      const bumps = [];
      const n = 4 + Math.floor(R() * 2);
      for (let i = 0; i < n; i++) { const t = i / (n - 1); bumps.push([w * (0.15 + t * 0.7), h * (0.55 - Math.sin(t * Math.PI) * 0.2 + (R() - 0.5) * 0.1), h * (0.28 + Math.sin(t * Math.PI) * 0.2 + R() * 0.06)]); }
      const path = (i) => { x.beginPath(); for (const [bx, by, br] of bumps) { x.moveTo(bx + br - i, by); x.arc(bx, by, Math.max(1, br - i), 0, TAU); } x.moveTo(w * 0.1, h * 0.75 - i); x.rect(w * 0.12 + i, h * 0.55, w * 0.76 - i * 2, h * 0.25 - i); };
      const cc = this.look.cloud;
      x.save(); x.shadowColor = 'rgba(10,5,30,0.45)'; x.shadowBlur = 6 * dpr; x.shadowOffsetY = 3 * dpr; path(0); x.fillStyle = cc[0]; x.fill('nonzero'); x.restore();
      x.save(); path(0); x.clip(); x.fillStyle = cc[1]; x.beginPath(); for (const [bx, by, br] of bumps) { x.moveTo(bx + br, by - br * 0.3); x.arc(bx - br * 0.15, by - br * 0.3, br * 0.8, 0, TAU); } x.fill(); x.restore();
      // stitches along the outer top edge of each bump
      x.save(); x.setLineDash([4 * S + 1, 3.5 * S + 1]); x.lineWidth = Math.max(1, 1.3 * S); x.strokeStyle = cc[2]; x.lineCap = 'round';
      for (const [bx, by, br] of bumps) { x.beginPath(); x.arc(bx, by, Math.max(1, br - 4 * S), Math.PI * 1.05, Math.PI * 1.95); x.stroke(); }
      x.restore();
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = x.createPattern(this.texSoft, 'repeat'); x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = 'source-over';
      this.clouds.push({ img: c, w: w + 20, h: h + 20, x: R() * (this.w + w) - w, y: this.h * (0.06 + k * 0.1 + R() * 0.06), v: (4 + R() * 6) * S * (k % 2 ? 1 : 0.7) });
    }
  }

  buildStars() {
    const R = rngOf(17); this.stars = [];
    const n = Math.round(18 + (this.w * this.h) / 11000);
    for (let k = 0; k < n; k++) {
      const x = 14 + R() * (this.w - 28); const y = 14 + R() * (this.groundY - this.h * 0.12);
      this.stars.push({ x, y, s: (1.8 + R() * 2.8) * Math.max(0.8, this.S), ph: R() * TAU, sp: 0.6 + R() * 1.6, col: R() < 0.2 ? '#ffe39a' : R() < 0.3 ? '#ffc4d4' : '#f4ecff', big: R() < 0.12 });
    }
  }

  // Strands for a layer: bands of parallel yarn around random great circles.
  bands(i) {
    if (!this._bands) this._bands = [];
    if (this._bands[i]) return this._bands[i];
    const R = rngOf(100 + i * 31 + (this.world % 4) * 977); const out = [];
    const nb = 15;
    for (let b = 0; b < nb; b++) {
      const n = randUnit(R); const k = 4 + Math.floor(R() * 3); const sp = 0.07 + R() * 0.015; const off = (R() - 0.5) * 0.5;
      const ds = []; for (let j = 0; j < k; j++) ds.push(off + (j - (k - 1) / 2) * sp);
      out.push({ n, ds, col: R() < 0.15 ? 2 : R() < 0.3 ? 1 : 0 });
    }
    this._bands[i] = out;
    return out;
  }

  // Felt decorations stitched onto a layer's surface (continents, waves, stones, lava, sparkles).
  // Earth has continents with trees and sheep, ocean waves and fish, stones, lava and sparkles; the
  // other planets have their own outer layers (candy, craters, flames) and share the inner fibers.
  decalSet(i) {
    if (this.decals.has(i)) return this.decals.get(i);
    const L = this.L(i); const R = rngOf(500 + i * 13 + (this.world % 4) * 7919); const list = [];
    const size = 170;
    const mk = (draw) => { const c = makeCanvas(size, size); const x = c.getContext('2d'); x.translate(size / 2, size / 2); draw(x, rngOf(Math.floor(R() * 1e6))); return c; };
    const stitch = (x, path, col, w = 1.6) => { x.save(); x.setLineDash([5, 4]); x.lineWidth = w; x.strokeStyle = col; x.lineCap = 'round'; path(); x.stroke(); x.restore(); };
    const blobPath = (x, r0, rr, inset = 0, ph = [0, 0, 0]) => { x.beginPath(); for (let k = 0; k <= 64; k++) { const a = (k / 64) * TAU; const m = r0 * (1 + 0.18 * Math.sin(3 * a + ph[0]) + 0.1 * Math.sin(5 * a + ph[1]) + 0.06 * Math.sin(7 * a + ph[2])) - inset; const px = Math.cos(a) * m; const py = Math.sin(a) * m * rr; if (k) x.lineTo(px, py); else x.moveTo(px, py); } x.closePath(); };
    const shadowed = (x, fn) => { x.save(); x.shadowColor = 'rgba(15,10,30,0.6)'; x.shadowBlur = 5; x.shadowOffsetX = 2; x.shadowOffsetY = 5; fn(); x.restore(); };
    const tree = (x, tx, ty, s, R2) => {
      shadowed(x, () => { x.fillStyle = '#7a5232'; x.fillRect(tx - s * 0.12, ty - s * 0.2, s * 0.24, s * 0.55); });
      const round = R2() < 0.5;
      shadowed(x, () => { x.fillStyle = round ? '#3f7d3c' : '#2f6b3a'; x.beginPath(); if (round) x.arc(tx, ty - s * 0.55, s * 0.5, 0, TAU); else { x.moveTo(tx, ty - s * 1.4); x.lineTo(tx + s * 0.55, ty - s * 0.1); x.lineTo(tx - s * 0.55, ty - s * 0.1); x.closePath(); } x.fill(); });
      stitch(x, () => { x.beginPath(); if (round) x.arc(tx, ty - s * 0.55, s * 0.36, 0, TAU); else { x.moveTo(tx, ty - s * 1.15); x.lineTo(tx + s * 0.38, ty - s * 0.2); x.lineTo(tx - s * 0.38, ty - s * 0.2); x.closePath(); } }, 'rgba(200,235,170,0.6)', 1.2);
    };
    const sheep = (x, sx, sy, s) => {
      shadowed(x, () => { x.fillStyle = '#fbf6ea'; x.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; x.moveTo(sx + Math.cos(a) * s * 0.38 + s * 0.3, sy + Math.sin(a) * s * 0.22); x.arc(sx + Math.cos(a) * s * 0.38, sy + Math.sin(a) * s * 0.22, s * 0.3, 0, TAU); } x.fill(); });
      x.fillStyle = '#3a3036'; x.fillRect(sx - s * 0.3, sy + s * 0.3, s * 0.1, s * 0.25); x.fillRect(sx + s * 0.2, sy + s * 0.3, s * 0.1, s * 0.25);
      x.beginPath(); x.ellipse(sx + s * 0.62, sy - s * 0.08, s * 0.2, s * 0.15, 0.3, 0, TAU); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); x.arc(sx + s * 0.68, sy - s * 0.12, s * 0.04, 0, TAU); x.fill();
    };
    const add = (canvas, scale, count, opts = {}) => {
      for (let k = 0; k < count; k++) {
        const q = randUnit(R); const [e1, e2] = tangentBasis(q, R);
        list.push({ q, e1, e2, img: canvas, s: scale * (0.85 + R() * 0.3), rank: R(), ...opts });
      }
    };
    const earthy = this.wid === 'earth';

    // ---------- the other planets ----------
    const decor = `${this.wid}:${i}`;
    const dot = (x, px, py, rr, col) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, rr, 0, TAU); x.fill(); };
    const sprinkle = (x, px, py, a, col, len = 9) => { const w = Math.max(4.4, len * 0.32); x.save(); x.translate(px, py); x.rotate(a); x.shadowColor = 'rgba(40,10,40,0.45)'; x.shadowBlur = 2; x.shadowOffsetY = 1.5; x.fillStyle = col; x.beginPath(); x.roundRect(-len / 2, -w / 2, len, w, w / 2); x.fill(); x.restore(); };
    const SPRINKLES = ['#ff5c8a', '#ffe27a', '#7fd6f0', '#9be08a', '#ffffff', '#c39bff'];
    const lollipop = (x, tx, ty, s, cols) => {
      shadowed(x, () => { x.fillStyle = '#fff8ee'; x.fillRect(tx - s * 0.07, ty - s * 0.55, s * 0.14, s * 0.95); });
      shadowed(x, () => { x.fillStyle = cols[0]; x.beginPath(); x.arc(tx, ty - s * 0.85, s * 0.48, 0, TAU); x.fill(); });
      x.save(); x.beginPath(); x.arc(tx, ty - s * 0.85, s * 0.48, 0, TAU); x.clip();
      x.strokeStyle = cols[1]; x.lineWidth = s * 0.15; x.lineCap = 'round'; x.beginPath();
      for (let k = 0; k <= 40; k++) { const a = k * 0.42; const rr = (k / 40) * s * 0.46; const px = tx + Math.cos(a) * rr; const py = ty - s * 0.85 + Math.sin(a) * rr; if (k) x.lineTo(px, py); else x.moveTo(px, py); }
      x.stroke(); x.restore();
      stitch(x, () => { x.beginPath(); x.arc(tx, ty - s * 0.85, s * 0.36, 0, TAU); }, 'rgba(255,255,255,0.75)', 1.2);
    };
    const peppermint = () => mk((x) => {
      shadowed(x, () => { x.fillStyle = '#fffaf4'; x.beginPath(); x.arc(0, 0, 44, 0, TAU); x.fill(); });
      x.save(); x.beginPath(); x.arc(0, 0, 44, 0, TAU); x.clip(); x.fillStyle = '#ef4f78';
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(Math.cos(a + 0.9) * 30, Math.sin(a + 0.9) * 30, Math.cos(a + 0.35) * 48, Math.sin(a + 0.35) * 48); x.arc(0, 0, 48, a + 0.35, a + 0.75); x.quadraticCurveTo(Math.cos(a + 1.25) * 30, Math.sin(a + 1.25) * 30, 0, 0); x.fill(); }
      x.restore();
      stitch(x, () => { x.beginPath(); x.arc(0, 0, 38, 0, TAU); }, 'rgba(200,40,80,0.7)', 1.8);
    });
    const sprinkles = () => mk((x, R2) => { for (let j = 0; j < 12; j++) sprinkle(x, (R2() - 0.5) * 130, (R2() - 0.5) * 130, R2() * TAU, SPRINKLES[j % SPRINKLES.length], 20 + R2() * 6); });
    // a felt crater: a lighter rim, a dented middle (shadowed at the top left, lit at the bottom right)
    const crater = (x, cx, cy, rr, base) => {
      shadowed(x, () => { x.fillStyle = lighten(base, 0.1); x.beginPath(); x.ellipse(cx, cy, rr * 1.1, rr, 0, 0, TAU); x.fill(); });
      x.save(); x.beginPath(); x.ellipse(cx, cy, rr * 0.86, rr * 0.78, 0, 0, TAU); x.clip();
      x.fillStyle = darken(base, 0.32); x.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
      x.fillStyle = darken(base, 0.1); x.beginPath(); x.ellipse(cx + rr * 0.22, cy + rr * 0.24, rr * 0.86, rr * 0.78, 0, 0, TAU); x.fill();
      x.restore();
      stitch(x, () => { x.beginPath(); x.ellipse(cx, cy, rr * 0.98, rr * 0.89, 0, 0, TAU); }, rgba(darken(base, 0.45), 0.7), 1.5);
    };
    // a swirl of flame tongues round a hot middle (reads the same at any angle on the ball)
    const flameSwirl = (x, n, R0, outer, inner) => {
      const tongue = (a, r0, r1, w, twist) => {
        const p = (ang, rr) => [Math.cos(ang) * rr, Math.sin(ang) * rr];
        const b1 = p(a - w, r0); const b2 = p(a + w, r0); const tip = p(a + twist, r1);
        const c1 = p(a - w * 0.6 + twist * 0.3, (r0 + r1) * 0.55); const c2 = p(a + w * 1.4 + twist * 0.6, (r0 + r1) * 0.5);
        x.beginPath(); x.moveTo(b1[0], b1[1]); x.quadraticCurveTo(c1[0], c1[1], tip[0], tip[1]); x.quadraticCurveTo(c2[0], c2[1], b2[0], b2[1]); x.closePath();
      };
      x.save(); x.shadowColor = rgba(inner, 0.9); x.shadowBlur = 12; x.fillStyle = outer;
      for (let k = 0; k < n; k++) { tongue((k / n) * TAU, R0 * 0.25, R0, 0.42, 0.7); x.fill(); }
      x.restore();
      x.fillStyle = inner; for (let k = 0; k < n; k++) { tongue((k / n) * TAU + 0.12, R0 * 0.22, R0 * 0.66, 0.26, 0.5); x.fill(); }
      x.fillStyle = lighten(inner, 0.4); x.beginPath(); x.arc(0, 0, R0 * 0.3, 0, TAU); x.fill();
      stitch(x, () => { x.beginPath(); for (let k = 0; k < 30; k++) { const a = k * 0.42; const rr = 1 + k * R0 * 0.0085; if (k) x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else x.moveTo(rr, 0); } }, 'rgba(200,80,30,0.7)', 1.6);
    };
    if (decor === 'candy:0') {
      for (let k = 0; k < 6; k++) {
        const c = mk((x, R2) => {
          const ph = [R2() * 6, R2() * 6, R2() * 6]; const fill = ['#fff0f6', '#c3f0e0', '#ffe9a8', '#e6d4ff'][k % 4];
          shadowed(x, () => { blobPath(x, 54, 0.78, 0, ph); x.fillStyle = fill; x.fill(); });
          stitch(x, () => blobPath(x, 54, 0.78, 6, ph), 'rgba(224,86,122,0.6)', 1.8);
          const pops = [['#ff5c8a', '#fff8ee'], ['#4fb0a5', '#fff8ee'], ['#ffd34a', '#ff7a9c'], ['#a27bff', '#fff3b0']];
          const things = 2 + Math.floor(R2() * 2);
          for (let j = 0; j < things; j++) lollipop(x, (j - (things - 1) / 2) * 34 + (R2() - 0.5) * 10, (R2() - 0.5) * 16 + 24, 24 + R2() * 6, pops[(k + j) % pops.length]);
          for (let j = 0; j < 6; j++) sprinkle(x, (R2() - 0.5) * 80, (R2() - 0.5) * 50, R2() * TAU, SPRINKLES[j % SPRINKLES.length], 13);
        });
        add(c, 0.8, 2);
      }
      add(peppermint(), 0.36, 6); add(sprinkles(), 0.5, 10);
    } else if (decor === 'candy:1') {
      const wheel = mk(() => {}); const wx = wheel.getContext('2d');
      stitch(wx, () => { wx.beginPath(); for (let k = 0; k < 70; k++) { const a = k * 0.27; const rr = 3 + k * 0.62; const px = Math.cos(a) * rr; const py = Math.sin(a) * rr; if (k) wx.lineTo(px, py); else wx.moveTo(px, py); } }, '#2a1530', 9);
      stitch(wx, () => { wx.beginPath(); for (let k = 0; k < 70; k++) { const a = k * 0.27; const rr = 3 + k * 0.62; const px = Math.cos(a) * rr; const py = Math.sin(a) * rr; if (k) wx.lineTo(px, py); else wx.moveTo(px, py); } }, 'rgba(210,170,230,0.7)', 2);
      dot(wx, 0, 0, 7, '#ff5c8a');
      const gum = (col) => mk((x, R2) => {
        shadowed(x, () => { x.fillStyle = col; x.beginPath(); x.ellipse(0, 6, 34, 26, 0, Math.PI, TAU); x.ellipse(0, 6, 34, 9, 0, 0, Math.PI); x.fill(); });
        x.fillStyle = 'rgba(255,255,255,0.3)'; x.beginPath(); x.ellipse(-10, -8, 10, 6, -0.4, 0, TAU); x.fill();
        for (let j = 0; j < 14; j++) dot(x, (R2() - 0.5) * 50, -R2() * 22 + 2, 1.6, 'rgba(255,255,255,0.85)');
        stitch(x, () => { x.beginPath(); x.ellipse(0, 6, 28, 20, 0, Math.PI, TAU); }, 'rgba(255,255,255,0.7)', 1.5);
      });
      add(wheel, 0.5, 6);
      ['#ff5c8a', '#7fd6b9', '#ffd34a', '#9fd0ff'].forEach((col) => add(gum(col), 0.32, 2));
      add(sprinkles(), 0.5, 5);
    } else if (decor === 'moon:0' || decor === 'moon:1') {
      const big = decor === 'moon:1';
      for (let k = 0; k < 4; k++) {
        const c = mk((x, R2) => { crater(x, k % 2 ? -8 : 0, k % 2 ? 8 : 0, 50 + R2() * 12, L.colors[0]); if (k % 2) crater(x, 54, -48, 16, L.colors[0]); });
        add(c, big ? 0.62 : 0.5, big ? 4 : 3);
      }
      const small = mk((x, R2) => { for (let j = 0; j < 4; j++) crater(x, (R2() - 0.5) * 100, (R2() - 0.5) * 100, 14 + R2() * 10, L.colors[0]); });
      add(small, 0.6, big ? 6 : 8);
      if (!big) {
        const flag = mk((x) => {
          shadowed(x, () => { x.strokeStyle = '#e8e4f2'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.moveTo(-18, 46); x.lineTo(-18, -46); x.stroke(); });
          shadowed(x, () => { x.fillStyle = RASP; x.beginPath(); x.moveTo(-16, -44); x.quadraticCurveTo(12, -50, 40, -40); x.lineTo(40, -6); x.quadraticCurveTo(12, -16, -16, -10); x.closePath(); x.fill(); });
          x.fillStyle = CREAM; x.beginPath(); x.arc(10, -26, 7, 0, TAU); x.fill();
          x.fillStyle = RASP; x.beginPath(); x.arc(13, -28, 6, 0, TAU); x.fill();
          stitch(x, () => { x.beginPath(); x.moveTo(-12, -39); x.quadraticCurveTo(12, -44, 35, -36); x.lineTo(35, -10); x.quadraticCurveTo(12, -19, -12, -15); x.closePath(); }, 'rgba(255,235,240,0.8)', 1.3);
          x.fillStyle = 'rgba(30,30,55,0.35)'; x.beginPath(); x.ellipse(-18, 48, 16, 5, 0, 0, TAU); x.fill();
        });
        add(flag, 0.42, 1, { rank: 0.01 });
        const steps = mk((x) => { for (let j = 0; j < 5; j++) { const px = -50 + j * 25; const py = (j % 2 ? 9 : -9); x.fillStyle = rgba(darken(L.colors[0], 0.3), 0.55); x.beginPath(); x.ellipse(px, py, 8, 5, 0.2, 0, TAU); x.fill(); } });
        add(steps, 0.5, 2);
      }
    } else if (decor === 'moon:2') {
      const wave = mk((x) => { for (let j = 0; j < 3; j++) { const y0 = -22 + j * 22; const x0 = j % 2 ? -12 : 0; stitch(x, () => { x.beginPath(); for (let k = 0; k < 4; k++) { x.moveTo(x0 - 54 + k * 28, y0); x.arc(x0 - 40 + k * 28, y0, 14, Math.PI, 0, false); } }, 'rgba(225,235,255,0.9)', 4); } });
      add(wave, 0.55, 12);
      const spark = mk((x) => { x.save(); x.shadowColor = '#e8f0ff'; x.shadowBlur = 10; x.fillStyle = '#f4f8ff'; x.beginPath(); for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU - Math.PI / 2; const rr = k % 2 ? 8 : 34; x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); x.fill(); x.restore(); });
      add(spark, 0.24, 5, { twinkle: true });
    } else if (decor === 'sun:0' || decor === 'sun:1') {
      const flares = decor === 'sun:1';
      for (let k = 0; k < 3; k++) {
        const c = mk((x) => flameSwirl(x, 5 + k, 70, ['#ff5a32', '#f0402a', '#ff7a2c'][k], '#ffd84a'));
        add(c, 0.55, flares ? 3 : 4, { glow: true });
      }
      const spot = mk((x, R2) => {
        const ph = [R2() * 6, R2() * 6, R2() * 6];
        shadowed(x, () => { blobPath(x, 42, 0.85, 0, ph); x.fillStyle = darken(L.colors[1], 0.18); x.fill(); });
        blobPath(x, 42, 0.85, 12, ph); x.fillStyle = darken(L.colors[1], 0.4); x.fill();
        stitch(x, () => { x.beginPath(); for (let k = 0; k < 46; k++) { const a = k * 0.32; const rr = 2 + k * 0.72; const px = Math.cos(a) * rr; const py = Math.sin(a) * rr * 0.85; if (k) x.lineTo(px, py); else x.moveTo(px, py); } }, 'rgba(255,215,140,0.85)', 2);
      });
      add(spot, 0.45, flares ? 4 : 6);
      if (flares) {
        const loop = mk((x) => {
          x.save(); x.shadowColor = '#ffd36b'; x.shadowBlur = 12; x.lineCap = 'round';
          x.strokeStyle = '#ff8a3c'; x.lineWidth = 12; x.beginPath(); x.arc(0, 30, 50, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
          x.strokeStyle = '#ffe27a'; x.lineWidth = 5; x.beginPath(); x.arc(0, 30, 50, Math.PI * 1.08, Math.PI * 1.92); x.stroke(); x.restore();
          stitch(x, () => { x.beginPath(); x.arc(0, 30, 50, Math.PI * 1.1, Math.PI * 1.9); }, 'rgba(255,250,225,0.8)', 1.3);
        });
        add(loop, 0.6, 7, { glow: true });
      }
    } else if (L.fiber === 'wool' && earthy) {
      for (let k = 0; k < 6; k++) {
        const c = mk((x, R2) => {
          const ph = [R2() * 6, R2() * 6, R2() * 6]; const fill = ['#a9d17c', '#94c46a', '#b8d98a', '#d5c58a'][k % 4];
          shadowed(x, () => { blobPath(x, 58, 0.78, 0, ph); x.fillStyle = fill; x.fill(); });
          stitch(x, () => blobPath(x, 58, 0.78, 6, ph), 'rgba(250,255,230,0.85)', 1.8);
          // little fields
          const things = 2 + Math.floor(R2() * 2);
          for (let j = 0; j < things; j++) {
            const tx = (R2() - 0.5) * 60; const ty = (R2() - 0.5) * 36;
            if (j === 0 && k % 2 === 0) sheep(x, tx, ty, 16); else tree(x, tx, ty + 8, 13 + R2() * 5, R2);
          }
          for (let j = 0; j < 4; j++) { const fx = (R2() - 0.5) * 70; const fy = (R2() - 0.5) * 40; x.strokeStyle = j % 2 ? '#f6a3c0' : '#fff3a6'; x.lineWidth = 1.8; x.beginPath(); x.moveTo(fx - 3, fy - 3); x.lineTo(fx + 3, fy + 3); x.moveTo(fx + 3, fy - 3); x.lineTo(fx - 3, fy + 3); x.stroke(); }
        });
        add(c, 0.8, 2);
      }
    } else if (L.fiber === 'cotton' && earthy) {
      const wave = mk((x) => { for (let j = 0; j < 3; j++) { const y0 = -22 + j * 22; const x0 = j % 2 ? -12 : 0; x.save(); x.shadowColor = 'rgba(10,30,60,0.5)'; x.shadowOffsetY = 2; x.shadowBlur = 2; stitch(x, () => { x.beginPath(); for (let k = 0; k < 4; k++) { x.moveTo(x0 - 54 + k * 28, y0); x.arc(x0 - 40 + k * 28, y0, 14, Math.PI, 0, false); } }, 'rgba(240,250,255,0.95)', 4.5); x.restore(); } });
      const fish = mk((x) => {
        shadowed(x, () => { x.fillStyle = '#f08a4b'; x.beginPath(); x.ellipse(0, 0, 34, 20, 0, 0, TAU); x.moveTo(28, 0); x.lineTo(54, -18); x.lineTo(54, 18); x.closePath(); x.fill(); });
        stitch(x, () => { x.beginPath(); x.ellipse(0, 0, 28, 14, 0, 0, TAU); }, 'rgba(255,230,200,0.85)');
        x.fillStyle = '#2b1e2a'; x.beginPath(); x.arc(-18, -4, 5, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(-19.5, -5.5, 1.6, 0, TAU); x.fill();
        x.strokeStyle = 'rgba(160,60,20,0.6)'; x.lineWidth = 2; x.beginPath(); x.arc(-4, 0, 12, -0.9, 0.9); x.arc(6, 0, 12, -0.9, 0.9); x.stroke();
      });
      const island = mk((x, R2) => {
        const ph = [R2() * 6, R2() * 6, R2() * 6];
        shadowed(x, () => { blobPath(x, 40, 0.7, 0, ph); x.fillStyle = '#e8d29a'; x.fill(); });
        stitch(x, () => blobPath(x, 40, 0.7, 5, ph), 'rgba(255,250,230,0.85)');
        shadowed(x, () => { x.strokeStyle = '#7a5232'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.moveTo(0, 8); x.quadraticCurveTo(4, -10, -2, -26); x.stroke(); });
        x.fillStyle = '#3f8f4a'; for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.6; x.beginPath(); x.ellipse(-2 + Math.cos(a) * 14, -26 + Math.sin(a) * 8, 15, 5, a, 0, TAU); x.fill(); }
      });
      add(wave, 0.55, 12); add(fish, 0.4, 3); add(island, 0.6, 3);
    } else if (L.fiber === 'tweed') {
      for (let k = 0; k < 4; k++) {
        const c = mk((x, R2) => {
          const ph = [R2() * 6, R2() * 6, R2() * 6]; const col = (earthy ? ['#a59a8c', '#7d746a', '#c2b8a9', '#938776'] : [L.colors[2], mix(L.colors[0], L.colors[1], 0.5), lighten(L.colors[0], 0.2), L.colors[1]])[k];
          shadowed(x, () => { blobPath(x, 34, 0.75, 0, ph); x.fillStyle = col; x.fill(); });
          x.fillStyle = 'rgba(255,255,255,0.18)'; x.beginPath(); x.ellipse(-8, -8, 16, 8, -0.3, 0, TAU); x.fill();
          stitch(x, () => blobPath(x, 34, 0.75, 5, ph), 'rgba(250,240,225,0.75)');
        });
        add(c, 0.4, 2);
      }
      const fleck = mk((x, R2) => { for (let j = 0; j < 18; j++) { x.fillStyle = ['#c2553a', '#3f7fb0', '#f2e6c8', '#6b8f4a'][j % 4]; x.beginPath(); x.arc((R2() - 0.5) * 140, (R2() - 0.5) * 140, 2.5 + R2() * 2, 0, TAU); x.fill(); } });
      add(fleck, 0.9, 6);
    } else if (L.fiber === 'mohair') {
      for (let k = 0; k < 3; k++) {
        const c = mk((x, R2) => {
          const ph = [R2() * 6, R2() * 6, R2() * 6];
          x.save(); x.shadowColor = earthy ? '#ffd36b' : lighten(L.colors[2], 0.3); x.shadowBlur = 16; blobPath(x, 40, 0.7, 0, ph); x.fillStyle = earthy ? '#ffa057' : L.colors[2]; x.fill(); x.restore();
          blobPath(x, 40, 0.7, 12, ph); x.fillStyle = earthy ? '#ffe08a' : lighten(L.colors[2], 0.5); x.fill();
          stitch(x, () => blobPath(x, 40, 0.7, 5, ph), 'rgba(255,250,210,0.9)');
        });
        add(c, 0.45, 2, { glow: true });
      }
      const crack = mk((x, R2) => { x.save(); x.shadowColor = earthy ? '#ffcf5a' : lighten(L.colors[2], 0.3); x.shadowBlur = 10; x.strokeStyle = earthy ? '#ffd36b' : lighten(L.colors[2], 0.4); x.lineWidth = 4; x.lineCap = 'round'; x.beginPath(); let px = -60; let py = 0; x.moveTo(px, py); for (let j = 0; j < 6; j++) { px += 20; py = (R2() - 0.5) * 34; x.lineTo(px, py); } x.stroke(); x.restore(); });
      add(crack, 0.6, 6, { glow: true });
    } else {
      const spark = mk((x) => { x.save(); x.shadowColor = '#fff6c8'; x.shadowBlur = 14; x.fillStyle = '#fffbe6'; x.beginPath(); for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU - Math.PI / 2; const rr = k % 2 ? 9 : 44; x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); x.fill(); x.restore(); });
      add(spark, 0.32, 10, { twinkle: true });
      const swirl = mk((x) => { stitch(x, () => { x.beginPath(); for (let k = 0; k < 60; k++) { const a = k * 0.25; const rr = 4 + k * 0.9; if (k) x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else x.moveTo(rr, 0); } }, 'rgba(255,250,215,0.8)', 2.2); });
      add(swirl, 0.55, 5);
    }
    this.decals.set(i, list);
    return list;
  }

  // The fuzzy halo of loose fibres around the ball, rendered once per layer at the biggest size.
  fuzzImg(i) {
    if (this.fuzz.has(i)) return this.fuzz.get(i);
    const L = this.L(i); const mohair = L.fiber === 'mohair' || this.wid === 'sun'; const silk = L.fiber === 'silk' && this.wid !== 'sun';
    const [gr, gg, gb] = hexRgb(this.wid === 'sun' ? '#ffb040' : mohair ? (this.wid === 'earth' ? '#ff8c3c' : L.colors[2]) : (this.wid === 'earth' ? '#ffe68c' : L.colors[2]));
    const R0 = this.maxR; const pad = R0 * (mohair ? 0.32 : 0.12); const dpr = this.dpr;
    const size = (R0 + pad) * 2;
    const c = makeCanvas(size * dpr, size * dpr); const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, size * dpr / 2, size * dpr / 2);
    if (mohair) { const g = x.createRadialGradient(0, 0, R0 * 0.9, 0, 0, R0 + pad); g.addColorStop(0, `rgba(${gr},${gg},${gb},0.55)`); g.addColorStop(1, `rgba(${gr},${gg},${gb},0)`); x.fillStyle = g; x.beginPath(); x.arc(0, 0, R0 + pad, 0, TAU); x.fill(); }
    if (silk) { const g = x.createRadialGradient(0, 0, R0 * 0.9, 0, 0, R0 + pad); g.addColorStop(0, `rgba(${gr},${gg},${gb},0.45)`); g.addColorStop(1, `rgba(${gr},${gg},${gb},0)`); x.fillStyle = g; x.beginPath(); x.arc(0, 0, R0 + pad, 0, TAU); x.fill(); }
    const R = rngOf(900 + i); const n = mohair ? 1300 : silk ? 160 : 520; x.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      const a = R() * TAU; const r0 = R0 * (0.93 + R() * 0.06); const len = (mohair ? 8 + R() * 26 : 3 + R() * 8) * this.S;
      const da = (R() - 0.5) * 1.4; const bend = (R() - 0.5) * 0.8;
      const sx = Math.cos(a) * r0; const sy = Math.sin(a) * r0;
      const ex = sx + Math.cos(a + da) * len; const ey = sy + Math.sin(a + da) * len;
      const fc = this.wid === 'sun' ? ['#ffd84a', '#ff8a3c', L.colors[2]][Math.floor(R() * 3)] : L.colors[R() < 0.5 ? 2 : 0];
      x.strokeStyle = rgba(fc, mohair ? 0.35 + R() * 0.4 : 0.35 + R() * 0.35);
      x.lineWidth = (mohair ? 0.7 + R() * 0.9 : 0.6 + R() * 0.7) * Math.max(0.8, this.S);
      x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(sx + Math.cos(a + da + bend) * len * 0.6, sy + Math.sin(a + da + bend) * len * 0.6, ex, ey); x.stroke();
    }
    const out = { img: c, size };
    this.fuzz.set(i, out);
    return out;
  }

  // ---------- the API ----------
  ball() { return { x: this.bx ?? this.cx, y: this.by ?? this.groundY - this.maxR, r: this.br ?? this.maxR }; }
  spin(turns) { if (Number.isFinite(turns)) this.spinQ += turns * TAU; }
  pointer(x, y) { this.ptr = { x, y }; this.ptrT = this.t; }

  knotScreen(game) {
    if (!game || !game.knot || game.done) return null;
    const k = game.knot; const r = this.br ?? this.maxR; const x = this.bx ?? this.cx; const y = this.by ?? this.groundY - this.maxR;
    return { x: x + k.u * r * 0.8, y: y + k.v * r * 0.8, r: Math.max(17, r * 0.2) };
  }
  // Also called on every pointer move while winding (winding across a knot unties it): generous and cheap.
  knotAt(x, y, game) {
    const k = game && game.knot; if (!k || game.done) return null;
    const r = this.br ?? this.maxR; const kx = (this.bx ?? this.cx) + k.u * r * 0.8; const ky = (this.by ?? this.groundY - this.maxR) + k.v * r * 0.8;
    const hit = Math.max(34, Math.max(17, r * 0.2) * 1.5); const dx = x - kx; const dy = y - ky;
    return dx * dx + dy * dy <= hit * hit ? k.id : null;
  }

  // ---------- events ----------
  handle(events, game) {
    if (!events || !events.length) return;
    this.setWorld(game);
    const b = this.ball();
    for (const e of events) {
      switch (e.type) {
        case 'wind': this.yarnAcc = (this.yarnAcc || 0) + (e.yarn || 0); this.wiggle = Math.min(1.4, this.wiggle + 0.25); this.pileBump = Math.min(1, this.pileBump + 0.15); break;
        case 'tap': {
          // the tug's own wind event (just before) already added its Yarn: show it now if the throttle allows
          if (this.floatT <= 0) this.flushYarn(game);
          const p = this.floatSpot();
          this.squish = 1; this.wiggle = Math.min(1.4, this.wiggle + 0.5); this.pileBump = 1;
          this.burst(p.x, p.y, 5, 'fluff', this.L(game ? game.layer : 0).colors, 90);
          break;
        }
        case 'buyCat': {
          const st = this.cats.get(`${e.id}#0`); if (st) st.hop = 1;
          for (let i = 1; i < 3; i++) { const s2 = this.cats.get(`${e.id}#${i}`); if (s2) s2.hop = 1 - i * 0.15; }
          break;
        }
        case 'milestone': {
          // a cat kind doubled its pull: everyone of that kind jumps, the first wears a stitched x2 rosette
          for (const st of this.cats.values()) if (st.kind === e.id) { st.jump = 1; st.jumpWait = st.i * 0.12; }
          this.badges = this.badges.filter((bd) => bd.kind !== e.id);
          this.badges.push({ kind: e.id, text: `x${fmt(e.x || 2)}`, t: 0, max: 2.6 });
          const st = this.cats.get(`${e.id}#0`);
          if (st) this.burst(st.x, st.y - st.h * 0.9, 14, 'spark', [GOLD, CREAM, PINK], 170);
          break;
        }
        case 'heirloom': {
          // a soft golden sparkle around the ball
          this.rings.push({ x: b.x, y: b.y, r0: b.r * 0.9, r1: b.r * 1.5, t: 0, max: 1.1, col: GOLD, w: 10 });
          this.rings.push({ x: b.x, y: b.y, r0: b.r * 1.05, r1: b.r * 1.3, t: -0.25, max: 1, col: '#fff3b0', w: 6 });
          for (let i = 0; i < 34; i++) {
            const a = (i / 28) * TAU; const rr = b.r * (1.05 + Math.random() * 0.12); const sp = 30 + Math.random() * 30;
            this.part({ type: 'spark', x: b.x + Math.cos(a) * rr, y: b.y + Math.sin(a) * rr, vx: -Math.sin(a) * sp + Math.cos(a) * 12, vy: Math.cos(a) * sp + Math.sin(a) * 12 - 12, life: 1 + Math.random() * 0.8, size: (3.5 + Math.random() * 4) * Math.max(0.8, this.S), col: i % 3 ? GOLD : '#fff3b0', rot: 0, vr: 2, g: -18 });
          }
          break;
        }
        case 'project': {
          if (e.wear) for (let i = 0; i < 3; i++) { const s = this.cats.get(`${e.wear}#${i}`); if (s) { s.hop = 1; this.burst(s.x, s.y - s.h * 0.7, 10, 'spark', [GOLD, CREAM, PINK], 120); } }
          else this.burst(b.x, b.y - b.r, 10, 'spark', [GOLD, CREAM, TEAL], 140);
          break;
        }
        case 'knotSpawn': this.knotAppear = 0; break;
        case 'knotGone': if (this.lastKnot) this.burst(this.lastKnot.x, this.lastKnot.y, 10, 'fluff', [this.lastKnot.kind === 'frenzy' ? GOLD : RASP, CREAM], 70); break;
        case 'untie': {
          const k = this.lastKnot || { x: b.x, y: b.y, r: 20, kind: e.kind };
          const col = e.kind === 'frenzy' ? GOLD : RASP;
          for (let i = 0; i < 18; i++) { const a = i * 0.7; const sp = 60 + i * 14; this.part({ type: 'curl', x: k.x, y: k.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.9, size: 6 + i * 0.4, col: i % 3 ? col : CREAM, rot: a, vr: 6, g: 60 }); }
          this.burst(k.x, k.y, 16, 'spark', [GOLD, CREAM, col], 240);
          this.rings.push({ x: k.x, y: k.y, r0: k.r, r1: k.r * 4, t: 0, max: 0.5, col });
          if (e.kind === 'frenzy') this.floater(`Frenzy! x${fmt(e.mult || RULES.frenzyMult)}`, k.x, k.y - 20, 26, GOLD, { life: 1.7, big: true });
          else this.floater(`+${fmt(e.yarn || 0)} Yarn`, k.x, k.y - 20, 28, GOLD, { life: 1.7, big: true });
          break;
        }
        case 'layer': {
          const old = this.L((e.index || 1) - 1).colors; const nw = this.L(e.index || 0).colors;
          this.shake = 1; this.flash = 1; this.squish = 1;
          this.rings.push({ x: b.x, y: b.y, r0: b.r, r1: b.r * 2.1, t: 0, max: 0.8, col: nw[2], w: 12 });
          this.rings.push({ x: b.x, y: b.y, r0: b.r * 0.8, r1: b.r * 1.6, t: -0.12, max: 0.7, col: CREAM, w: 6 });
          for (let i = 0; i < 46; i++) { const a = Math.random() * TAU; const sp = 120 + Math.random() * 260; this.part({ type: i % 4 ? 'curl' : 'fluff', x: b.x + Math.cos(a) * b.r * 0.9, y: b.y + Math.sin(a) * b.r * 0.9, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, life: 1.1 + Math.random() * 0.6, size: 5 + Math.random() * 7, col: old[i % 3], rot: a, vr: (Math.random() - 0.5) * 10, g: 260 }); }
          this.burst(b.x, b.y, 18, 'spark', [nw[2], CREAM, GOLD], 300);
          break;
        }
        case 'worldDone': {
          this.shake = 1.2; this.flash = 1; this.confetti = 6;
          for (let i = 0; i < 60; i++) { const a = Math.random() * TAU; const sp = 140 + Math.random() * 300; this.part({ type: 'curl', x: b.x, y: b.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100, life: 1.4, size: 6 + Math.random() * 8, col: this.L(i % 5).colors[i % 3], rot: a, vr: 8, g: 260 }); }
          this.rings.push({ x: b.x, y: b.y, r0: 10, r1: this.maxR * 2.2, t: 0, max: 1, col: this.L(4).colors[0], w: 14 });
          break;
        }
        case 'reknit': {
          // the new planet pops in, in its own colors (setWorld above already switched the sky)
          this.ballPop = 0; this.confetti = 0; this.yarnAcc = 0; this.floaters = []; this.badges = [];
          const c0 = this.L(0).colors;
          this.burst(this.cx, this.groundY - this.maxR, 24, 'spark', [c0[2], c0[0], GOLD, CREAM], 260);
          this.rings.push({ x: this.cx, y: this.groundY - 0.9 * this.maxR, r0: this.maxR * 0.3, r1: this.maxR * 1.5, t: 0.1, max: 0.9, col: c0[2], w: 10 });
          break;
        }
        case 'frenzyEnd': break;
        default: break;
      }
    }
  }

  // Where a winding floater starts and which way it drifts: from the pointer when it is off the
  // ball's face, otherwise from the rim (above the ball), always outward, so the ball stays visible.
  floatSpot() {
    const b = this.ball(); const S = Math.max(0.8, this.S);
    let a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
    if (this.ptr && this.t - this.ptrT < 0.6) {
      const dx = this.ptr.x - b.x; const dy = this.ptr.y - b.y; const d = Math.hypot(dx, dy);
      a = Math.atan2(dy, dx);
      if (d > b.r * 1.08 && dy < b.r * 0.3) return { x: this.ptr.x, y: this.ptr.y - 10 * S, a };
    }
    if (Math.sin(a) > -0.15) a = -Math.PI / 2 + Math.sign(Math.cos(a) || 1) * (0.9 + Math.random() * 0.5); // keep to the upper rim
    const rr = b.r + 16 * S;
    return { x: b.x + Math.cos(a) * rr, y: b.y + Math.sin(a) * rr, a };
  }
  flushYarn(game) {
    const y = this.yarnAcc || 0; this.yarnAcc = 0;
    if (!(y > 0)) return;
    const p = this.floatSpot();
    const frenzy = game && game.frenzy > 0;
    this.floater(`+${fmt(y)}`, p.x, p.y, frenzy ? 16 : 14, frenzy ? GOLD : CREAM, { glyph: this.L(game ? game.layer : 0).colors, a: p.a, life: 0.85 });
    this.floatT = FLOAT_EVERY;
  }
  // opts: life, big (knot rewards: never pushed out by the cap), glyph (a yarn-ball after the number), a (drift angle)
  floater(text, x, y, size, col, opts = {}) {
    if (typeof opts === 'number') opts = { life: opts };
    const life = opts.life ?? 1.2;
    while (this.floaters.length >= MAX_FLOATERS) {
      const k = this.floaters.findIndex((f) => !f.big);
      this.floaters.splice(k < 0 ? 0 : k, 1);
    }
    const a = opts.a ?? -Math.PI / 2;
    let dx = Math.cos(a); let dy = Math.sin(a) - 0.9; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const sp = (opts.big ? 46 : 58) * Math.max(0.8, this.S);
    this.floaters.push({ text, x, y, size: size * Math.max(0.8, Math.min(1.2, this.S)), col, life, max: life, vx: opts.big ? (Math.random() - 0.5) * 16 : dx * sp, vy: opts.big ? -sp : dy * sp, big: !!opts.big, glyph: opts.glyph || null });
  }
  part(p) { if (this.parts.length >= MAX_PARTICLES) this.parts.shift(); p.max = p.life; this.parts.push(p); }
  burst(x, y, n, type, cols, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU; const sp = speed * (0.35 + Math.random() * 0.75);
      this.part({ type, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.25, life: 0.6 + Math.random() * 0.6, size: (type === 'spark' ? 4 + Math.random() * 5 : 3 + Math.random() * 4) * Math.max(0.8, this.S), col: cols[i % cols.length], rot: a, vr: (Math.random() - 0.5) * 8, g: type === 'spark' ? 40 : 200 });
    }
  }

  // ---------- update ----------
  sync(game, dt) {
    const S = this.S; const H = this.h; const W = this.w;
    // ball size from progress
    let f = 0;
    if (!game.done) { const i = Math.min(game.layer, 4); f = lerp(RADII[i], RADII[i + 1], clamp(game.layerProgress(), 0, 1)); }
    const pop = elastic(this.ballPop);
    this.bf = f;
    this.br = this.maxR * f * pop * (1 + 0.04 * Math.sin(this.squish * Math.PI) * this.squish);
    this.bx = this.cx; this.by = this.groundY - 0.9 * this.maxR * f;
    // pile
    this.pileR = S * clamp(15 + 6.2 * Math.log10(1 + (game.worldYarn || 0)), 15, 66);
    this.pileX = this.cx; this.pileY = H * 0.975;
    // the cats to show: up to 3 of each kind, big ones to the back row
    const list = [];
    for (const c of CATS) { const n = game.cats[c.id] || 0; for (let i = 0; i < Math.min(3, n); i++) list.push({ kind: c.id, i, n }); }
    list.sort((a, b) => KINDS[b.kind].size - KINDS[a.kind].size || a.i - b.i);
    const effR = game.done ? this.maxR * 0.78 : this.maxR * f;
    const unit = 96 * S;
    const clear = Math.max(44 * S, this.pileR * 1.05) + 10 * S;
    // a big ball lets the back row tuck in against its lower sides; a small one keeps the cats
    // clear of its face (the core must stay easy to see and to grab)
    const roomy = smooth(0.35, 0.75, f);
    const rows = [
      { off: -H * 0.008, sc: 0.84, gap: effR * lerp(1.12, 0.74, roomy) + lerp(18, 8, roomy) * S, items: [] },
      { off: H * 0.085, sc: 0.95, gap: Math.max(clear * 0.85, effR * lerp(1.2, 0.5, roomy) + lerp(10, 0, roomy) * S), items: [] },
      { off: H * 0.172, sc: 1.05, gap: clear, items: [] },
    ];
    if (this.opts.cover) { rows[1].off = H * 0.07; rows[2].off = H * 0.135; }
    const width = (it, row) => unit * KINDS[it.kind].size * row.sc * 0.78;
    // each cat keeps its side of the ball (so nobody slides across the front of it when the family grows)
    for (const row of rows) { row.cap = Math.max(0, W / 2 - row.gap - 10 * S); row.used = [0, 0]; row.sides = [[], []]; }
    const kindIdx = Object.fromEntries(CATS.map((c, k) => [c.id, k]));
    for (const it of list) {
      const pref = (kindIdx[it.kind] + it.i) % 2;
      let row = null; let side = pref;
      for (const sd of [pref, 1 - pref]) { row = rows.find((r) => r.used[sd] + width(it, r) <= r.cap); if (row) { side = sd; break; } }
      if (!row) { side = pref; row = rows.reduce((a, r) => (a.used[side] / Math.max(1, a.cap) <= r.used[side] / Math.max(1, r.cap) ? a : r)); }
      row.used[side] += width(it, row); row.sides[side].push(it); row.items.push(it);
    }
    const targets = new Map();
    // on the world-done screen the first cats perch on the big pile
    let perch = [];
    if (game.done) {
      const R = this.maxR * 0.72; const top = this.groundY - R * 1.0;
      const spots = [[-0.42, 0.32], [0.05, 0.02], [0.46, 0.36]];
      const seenK = new Set(); perch = [...list].reverse().filter((it) => !seenK.has(it.kind) && seenK.add(it.kind)).slice(0, 3);
      perch.forEach((it, k) => { const [sx, sy] = spots[k]; targets.set(`${it.kind}#${it.i}`, { x: this.cx + sx * R, y: top + sy * R + 10 * S, h: unit * KINDS[it.kind].size * 0.78, face: sx < 0 ? 1 : -1, row: 0 }); });
      for (const row of rows) { row.items = row.items.filter((it) => !perch.includes(it)); row.sides = row.sides.map((sd) => sd.filter((it) => !perch.includes(it))); }
    }
    rows.forEach((row, ri) => {
      row.sides.forEach((items, s) => {
        const avail = Math.max(1, W / 2 - row.gap - 8 * S - unit * 0.3);
        const total = items.reduce((a, it) => a + width(it, row), 0);
        const k = total > avail ? avail / total : 1;
        let cur = row.gap;
        for (const it of items) {
          const w = width(it, row) * k; const dir = s === 0 ? -1 : 1;
          const x = this.cx + dir * (cur + w * 0.5);
          cur += w + 2 * S;
          targets.set(`${it.kind}#${it.i}`, { x, y: this.groundAt(x) + row.off, h: unit * KINDS[it.kind].size * row.sc, face: -dir, row: ri });
        }
      });
    });
    // move the animation states toward their targets
    const R = Math.random;
    for (const [key, tg] of targets) {
      let st = this.cats.get(key);
      if (!st) {
        st = { key, kind: key.split('#')[0], i: Number(key.split('#')[1]), x: tg.x, y: tg.y, h: tg.h, face: tg.face, ph: R() * TAU, swipe: -1, swipeNext: 1 + R() * 4, blink: -1, blinkNext: 1 + R() * 5, hop: 0, pop: this.firstSync ? 1 : 0 };
        this.cats.set(key, st);
        if (!this.firstSync) this.burst(tg.x, tg.y - tg.h * 0.6, 12, 'spark', [GOLD, CREAM, PINK], 150);
        if (!this.firstSync) this.part({ type: 'plus', x: tg.x + tg.face * tg.h * 0.4, y: tg.y - tg.h * 1.1, vx: 0, vy: -40, life: 1, size: 9 * S, col: GOLD, rot: 0, vr: 0, g: 0 });
      }
      const k = Math.min(1, dt * 5);
      st.x += (tg.x - st.x) * k; st.y += (tg.y - st.y) * k; st.h += (tg.h - st.h) * k; st.face = tg.face; st.row = tg.row; st.alive = true;
      st.n = game.cats[st.kind] || 0;
    }
    for (const [key, st] of this.cats) { if (!targets.has(key)) this.cats.delete(key); }
    this.firstSync = false;
  }

  update(dt, game) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    this.t += dt;
    // auto quality: if most frames over two seconds take longer than ~1/45 s, draw a lighter ball
    if (dt > 0 && dt < 0.1 && this.quality > 0) {
      this.slowT += dt; if (dt > 1 / 45) this.slow += dt;
      if (this.slowT >= 2) { if (this.slow / this.slowT > 0.7) this.quality -= 1; this.slow = 0; this.slowT = 0; }
    }
    // follow the canvas's CSS size (main.js may also call resize() itself)
    const cw = this.canvas.clientWidth; const ch = this.canvas.clientHeight;
    if (cw && ch && (Math.round(cw) !== this.w || Math.round(ch) !== this.h || Math.min(3, window.devicePixelRatio || 1) !== this.dpr)) this.resize();
    for (const cl of this.clouds) { cl.x += cl.v * dt; if (cl.x > this.w + 20) cl.x = -cl.w - 20; }
    if (!game) return;
    this.setWorld(game);
    const frenzy = game.frenzy > 0;
    // spin: cats turn the ball slowly, winding turns it fast
    const catSpin = game.done ? 0 : Math.min(1.4, 0.12 + 0.09 * Math.log10(1 + game.rate())) * (frenzy ? 2.2 : 1);
    const take = this.spinQ * Math.min(1, dt * 10);
    this.spinQ -= take;
    this.theta += take + catSpin * dt;
    // timers
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.flash = Math.max(0, this.flash - dt * 1.6);
    this.squish = Math.max(0, this.squish - dt * 4);
    this.wiggle = Math.max(0, this.wiggle - dt * 1.6);
    this.pileBump = Math.max(0, this.pileBump - dt * 3);
    this.ballPop = Math.min(1, this.ballPop + dt * 1.2);
    this.knotAppear = Math.min(1, this.knotAppear + dt * 2.5);
    if (game.done) this.confetti = Math.max(this.confetti, 0.5);
    this.sync(game, dt);
    // winding floaters, at most four a second
    // winding floaters: Yarn earned, about three a second at most
    this.floatT -= dt;
    if (this.yarnAcc > 0 && this.floatT <= 0) this.flushYarn(game);
    for (const bd of this.badges) bd.t += dt;
    this.badges = this.badges.filter((bd) => bd.t < bd.max);
    // cats animate (faster in a frenzy)
    const speed = frenzy ? 3 : 1;
    for (const st of this.cats.values()) {
      st.ph += dt * speed;
      st.pop = Math.min(1, st.pop + dt * 1.6);
      st.hop = Math.max(0, st.hop - dt * 2.4);
      if (st.jumpWait > 0) st.jumpWait -= dt; else if (st.jump) st.jump = Math.max(0, st.jump - dt * 0.95);
      st.swipeNext -= dt * speed;
      if (st.swipe >= 0) { st.swipe += dt * speed * 2.2; if (st.swipe >= 1) st.swipe = -1; }
      else if (st.swipeNext <= 0 && !game.done) { st.swipe = 0; st.swipeNext = (st.row === 0 ? 1.5 : 3) + Math.random() * 4; }
      st.blinkNext -= dt;
      if (st.blink >= 0) { st.blink += dt * 7; if (st.blink >= 1) st.blink = -1; }
      else if (st.blinkNext <= 0) { st.blink = 0; st.blinkNext = 2.5 + Math.random() * 5; }
    }
    // knot tracking (for bursts after it is gone)
    if (game.knot && !game.done) { const k = this.knotScreen(game); this.lastKnot = { ...k, kind: game.knot.kind }; }
    // particles
    for (const p of this.parts) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g || 0) * dt; p.vx *= 1 - dt * 1.2; p.rot += (p.vr || 0) * dt;
      if (p.type === 'conf') p.x += Math.sin(this.t * 3 + p.rot) * 20 * dt;
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const f of this.floaters) { f.life -= dt; f.x += f.vx * dt; f.y += f.vy * dt; const k = 1 - dt * 1.6; f.vx *= k; f.vy *= k; }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.max);
    // frenzy sparkles and world-done confetti
    if (frenzy) {
      // more sparkles the harder you wind: winding is worth the most now
      const m = clamp(game.momentum || 0, 0, 1); const n = dt * (14 + 46 * m);
      for (let i = 0; i < 4 && (i < Math.floor(n) || Math.random() < n - i); i++) {
        const b = this.ball(); const a = Math.random() * TAU; const rr = b.r + (15 + (Math.random() - 0.3) * 10) * this.S; const sp = 20 + 70 * m;
        this.part({ type: 'spark', x: b.x + Math.cos(a) * rr, y: b.y + Math.sin(a) * rr, vx: Math.cos(a) * sp - Math.sin(a) * sp * 0.6, vy: Math.sin(a) * sp + Math.cos(a) * sp * 0.6 - 20, life: 0.7, size: (3.5 + Math.random() * 4) * Math.max(0.8, this.S), col: Math.random() < 0.5 ? GOLD : i % 2 ? '#ffe9a8' : PINK, rot: 0, vr: 2, g: 0 });
      }
    }
    if (this.confetti > 0) {
      this.confetti = Math.max(0, this.confetti - dt * (game.done ? 0 : 1));
      const n = dt * 22;
      for (let i = 0; i < n || Math.random() < n - i; i++) {
        const cols = [RASP, TEAL, GOLD, CREAM, '#8cc8ea', '#a9d17c'];
        this.part({ type: 'conf', x: Math.random() * this.w, y: -10, vx: (Math.random() - 0.5) * 30, vy: 40 + Math.random() * 50, life: this.h / 50, size: (3 + Math.random() * 3) * Math.max(0.8, this.S), col: cols[Math.floor(Math.random() * cols.length)], rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 4, g: 0 });
        if (i > 4) break;
      }
    }
  }

  // ---------- drawing ----------
  draw(game) {
    const c = this.ctx; const dpr = this.dpr;
    if (!game) return;
    this.setWorld(game);
    if (this.bx === undefined) this.sync(game, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = this.shake > 0 ? (Math.random() - 0.5) * 14 * this.shake * this.S : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * 14 * this.shake * this.S : 0;
    c.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
    c.drawImage(this.bg, -2, -2, this.w + 4, this.h + 4);
    this.drawSky(c);
    const R = this.rotation();
    if (!game.done && this.br > 1) {
      this.drawBallBack(c, game);
      this.drawBall(c, game, R);
      this.drawRing(c, game);
    } else if (game.done) {
      this.drawBigPile(c);
    }
    // cats behind the strand (the back row), then the strand, then the rest by depth
    const cats = [...this.cats.values()].sort((a, b) => a.y - b.y);
    for (const st of cats) if (st.row === 0) this.drawCat(c, st, game);
    if (!game.done) this.drawStrand(c, game);
    let pileDrawn = false;
    for (const st of cats) {
      if (st.row === 0) continue;
      if (!pileDrawn && st.y > this.pileY - this.pileR * 0.3 && !game.done) { this.drawPile(c, game); pileDrawn = true; }
      this.drawCat(c, st, game);
    }
    if (!pileDrawn && !game.done) this.drawPile(c, game);
    this.drawParticles(c);
    this.drawFloaters(c);
    this.drawBadges(c, game);
    // the knot goes on top of everything on the stage (numbers, cats, sparkles), so it is never hidden
    if (game.knot && !game.done) this.drawKnot(c, game);
  }

  rotation() { return axisMatrix(this.axis, this.theta); }

  drawSky(c) {
    const t = this.t;
    for (const s of this.stars) {
      const tw = 0.55 + 0.45 * Math.sin(t * s.sp + s.ph);
      c.globalAlpha = 0.35 + 0.65 * tw;
      c.strokeStyle = s.col; c.lineCap = 'round';
      const z = s.s * (0.85 + 0.25 * tw);
      c.lineWidth = Math.max(1, z * 0.42);
      c.beginPath(); c.moveTo(s.x - z, s.y - z); c.lineTo(s.x + z, s.y + z); c.moveTo(s.x + z, s.y - z); c.lineTo(s.x - z, s.y + z);
      if (s.big) { const q = z * 1.5; c.moveTo(s.x, s.y - q); c.lineTo(s.x, s.y + q); c.moveTo(s.x - q, s.y); c.lineTo(s.x + q, s.y); }
      c.stroke();
    }
    c.globalAlpha = 1;
    for (const cl of this.clouds) {
      c.drawImage(cl.img, cl.x, cl.y, cl.w, cl.h);
    }
  }

  drawBallBack(c, game) {
    const { bx, by, br } = this; const L = this.L(game.layer);
    // ground shadow
    c.fillStyle = 'rgba(12,8,30,0.38)';
    c.beginPath(); c.ellipse(bx + br * 0.08, this.groundY + br * 0.05, br * 0.95, Math.max(4, br * 0.14), 0, 0, TAU); c.fill();
    // frenzy glow
    if (game.frenzy > 0) {
      // the harder you wind, the brighter and faster it throbs
      const m = clamp(game.momentum || 0, 0, 1);
      const pulse = 0.7 + 0.3 * Math.sin(this.t * (8 + 8 * m));
      const R1 = br * (1.75 + 0.35 * m) + 20 * this.S;
      const g = c.createRadialGradient(bx, by, br * 0.8, bx, by, R1);
      g.addColorStop(0, `rgba(255,205,95,${(0.6 + 0.3 * m) * pulse})`); g.addColorStop(0.5, `rgba(255,140,110,${(0.25 + 0.1 * m) * pulse})`); g.addColorStop(1, 'rgba(255,170,60,0)');
      c.fillStyle = g; c.beginPath(); c.arc(bx, by, R1, 0, TAU); c.fill();
    }
    // the Sun shines, the Moon glows softly
    if (this.wid === 'sun' || this.wid === 'moon') {
      const sun = this.wid === 'sun'; const R1 = br * (sun ? 1.9 : 1.45);
      const g = c.createRadialGradient(bx, by, br * 0.85, bx, by, R1);
      g.addColorStop(0, sun ? `rgba(255,190,80,${0.42 + 0.06 * Math.sin(this.t * 1.7)})` : 'rgba(200,215,255,0.22)'); g.addColorStop(1, sun ? 'rgba(255,120,60,0)' : 'rgba(200,215,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(bx, by, R1, 0, TAU); c.fill();
    }
    // fuzz halo, turning with the ball
    const fz = this.fuzzImg(Math.min(game.layer, 4)); const sc = br / this.maxR;
    c.save(); c.translate(bx, by); c.rotate(this.theta * 0.9); c.scale(sc, sc);
    if (L.fiber === 'mohair' || this.wid === 'sun') c.globalAlpha = 0.85 + 0.15 * Math.sin(this.t * 2);
    c.drawImage(fz.img, -fz.size / 2, -fz.size / 2, fz.size, fz.size);
    c.restore(); c.globalAlpha = 1;
  }

  drawBall(c, game, Rm) {
    const { bx: cx, by: cy, br: r } = this;
    const li = Math.min(game.layer, 4); const L = this.L(li); const nextL = this.L(li + 1);
    const p = clamp(game.layerProgress(), 0, 1);
    const [main, dark, light] = L.colors;
    const peek = smooth(0.25, 0.85, p);
    const deep = li < 4 ? nextL.colors : [darken(L.colors[1], 0.15), darken(L.colors[1], 0.3), L.colors[0]];
    const under = [mix(darken(dark, 0.1), deep[0], peek), mix(darken(dark, 0.3), deep[1], peek), mix(main, deep[2], peek)];
    c.save();
    c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.clip();
    // core sphere: the next layer, peeking through
    const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
    g.addColorStop(0, under[0]); g.addColorStop(1, darken(under[1], 0.25));
    c.fillStyle = g; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    const w = Math.max(1.6, r * 0.052);
    c.lineCap = 'round';
    const Q = this.quality;
    const drawBand = (band, cols, alpha, ply = true, hi = true) => {
      const n = mul(Rm, band.n);
      const col = cols[band.col];
      // a band being unwound loses whole strands (alpha = the fraction of strands left), never fades
      const ds = alpha >= 1 ? band.ds : band.ds.slice(0, Math.ceil(band.ds.length * alpha));
      band = { ds };
      c.beginPath(); for (const d of band.ds) addRing(c, cx + w * 0.2, cy + w * 0.34, r, n, d);
      c.strokeStyle = 'rgba(20,8,30,0.4)'; c.lineWidth = w * 1.15; c.stroke();
      c.beginPath(); for (const d of band.ds) addRing(c, cx, cy, r, n, d);
      c.strokeStyle = col; c.lineWidth = w; c.stroke();
      if (ply) { c.setLineDash([w * 0.45, w * 0.85]); c.strokeStyle = rgba(darken(col, 0.4), 0.3); c.lineWidth = w * 0.72; c.stroke(); c.setLineDash([]); }
      if (!hi) return;
      c.beginPath(); for (const d of band.ds) addRing(c, cx - w * 0.14, cy - w * 0.22, r, n, d);
      c.strokeStyle = rgba(lighten(col, 0.55), 0.42); c.lineWidth = w * 0.26; c.stroke();
    };
    // underlayer strands
    const ub = this.bands(Math.min(li + 1, 4));
    for (let b = 0; b < (Q > 0 ? 8 : 6); b++) drawBand(ub[b], under, 1, false, Q > 1);
    // this layer's strands: fewer as the layer is unwound, so the next one shows through
    const bands = this.bands(li);
    const nb = Q > 0 ? bands.length : 11;
    const shown = nb - p * (nb - 4);
    for (let b = 0; b < nb; b++) {
      const a = clamp(shown - b, 0, 1);
      if (a <= 0) break;
      drawBand(bands[b], [main, dark, light], a, Q > 0 && b >= shown - (Q > 1 ? 9 : 5), Q > 0 || b >= shown - 5);
    }
    c.globalAlpha = 1;
    // tweed herringbone
    if (L.fiber === 'tweed') {
      const pat = c.createPattern(this.herring, 'repeat');
      pat.setTransform(new DOMMatrix().rotate((this.theta * 180) / Math.PI).scale(1 / this.dpr));
      c.globalAlpha = 0.32 * (1 - p * 0.4); c.fillStyle = pat; c.fillRect(cx - r, cy - r, r * 2, r * 2); c.globalAlpha = 1;
    }
    // stitched-on decorations
    const decals = this.decalSet(li);
    const keep = 1 - p * 0.6;
    for (const d of decals) {
      if (d.rank > keep) continue;
      const q = mul(Rm, d.q); if (q[2] < 0.02) continue;
      const e1 = mul(Rm, d.e1); const e2 = mul(Rm, d.e2);
      const s = d.s * r * Math.sqrt(clamp((keep - d.rank) * 30, 0, 1)); // shrinks away as it is unwound
      if (s < 0.5) continue;
      let alpha = smooth(0.02, 0.1, q[2]);
      if (d.twinkle) alpha *= 0.4 + 0.6 * Math.abs(Math.sin(this.t * 2 + d.rank * 20));
      c.save(); c.globalAlpha = alpha;
      c.transform(e1[0] * s, e1[1] * s, e2[0] * s, e2[1] * s, cx + q[0] * r, cy + q[1] * r);
      c.drawImage(d.img, -0.5, -0.5, 1, 1);
      c.restore();
    }
    // shading: light from the top left, a soft dark limb
    const sh = c.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.15, cx - r * 0.1, cy - r * 0.1, r * 1.25);
    sh.addColorStop(0, 'rgba(255,250,235,0.22)'); sh.addColorStop(0.45, 'rgba(255,250,235,0)'); sh.addColorStop(0.8, 'rgba(25,10,45,0.25)'); sh.addColorStop(1, 'rgba(25,10,45,0.6)');
    c.fillStyle = sh; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    if (L.fiber === 'silk') {
      const sp = c.createRadialGradient(cx - r * 0.38, cy - r * 0.42, 0, cx - r * 0.38, cy - r * 0.42, r * 0.55);
      sp.addColorStop(0, 'rgba(255,255,240,0.65)'); sp.addColorStop(1, 'rgba(255,255,240,0)');
      c.fillStyle = sp; c.fillRect(cx - r, cy - r, r * 2, r * 2);
      c.strokeStyle = 'rgba(255,255,245,0.4)'; c.lineWidth = r * 0.05; c.beginPath(); c.arc(cx, cy, r * 0.82, Math.PI * 1.08, Math.PI * 1.42); c.stroke();
    }
    if (L.fiber === 'mohair') {
      const gl = c.createRadialGradient(cx, cy, r * 0.5, cx, cy, r);
      const [mr, mg, mb] = hexRgb(this.wid === 'earth' ? '#ffaa46' : L.colors[2]);
      gl.addColorStop(0, `rgba(${mr},${mg},${mb},0)`); gl.addColorStop(1, `rgba(${mr},${mg},${mb},${0.3 + 0.1 * Math.sin(this.t * 3)})`);
      c.fillStyle = gl; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    if (this.flash > 0) { c.fillStyle = `rgba(255,252,240,${0.75 * this.flash * this.flash})`; c.fillRect(cx - r, cy - r, r * 2, r * 2); }
    c.restore();
    c.strokeStyle = 'rgba(25,10,40,0.35)'; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
  }

  drawRing(c, game) {
    const { bx, by, br } = this; const S = this.S;
    const rr = br + 15 * S; const m = clamp(game.momentum || 0, 0, 1);
    const fz = game.frenzy > 0; const t = this.t;
    c.save(); c.lineCap = 'round';
    if (fz) {
      // frenzy: a glowing golden track with stars racing round it (faster with momentum): wind now!
      const pulse = 0.5 + 0.5 * Math.sin(t * (9 + 9 * m));
      c.shadowColor = GOLD; c.shadowBlur = (8 + 8 * pulse) * this.dpr;
      c.setLineDash([6 * S, 6 * S]); c.lineDashOffset = -t * (30 + 90 * m); c.strokeStyle = rgba(GOLD, 0.55 + 0.25 * pulse); c.lineWidth = 3.5 * S;
      c.beginPath(); c.arc(bx, by, rr, 0, TAU); c.stroke();
      c.shadowBlur = 0;
      c.setLineDash([2 * S, 9 * S]); c.lineDashOffset = t * (20 + 50 * m); c.strokeStyle = 'rgba(255,243,176,0.55)'; c.lineWidth = 2.5 * S;
      c.beginPath(); c.arc(bx, by, rr + 9 * S, 0, TAU); c.stroke();
      c.setLineDash([]);
      // three strands of bright yarn chase round the ball, faster the harder you wind
      const sp = 1.2 + 6 * m; const ro = rr + 9 * S;
      [RASP, TEAL, GOLD].forEach((col, i) => {
        const a = t * sp * (1 + i * 0.12) + (i * TAU) / 3;
        c.strokeStyle = 'rgba(20,8,30,0.4)'; c.lineWidth = 6 * S; c.beginPath(); c.arc(bx + S, by + 1.5 * S, ro, a, a + 0.7 + 0.5 * m); c.stroke();
        c.strokeStyle = col; c.lineWidth = 4.5 * S; c.beginPath(); c.arc(bx, by, ro, a, a + 0.7 + 0.5 * m); c.stroke();
        c.setLineDash([2 * S, 3 * S]); c.strokeStyle = rgba(lighten(col, 0.6), 0.7); c.lineWidth = 1.4 * S; c.beginPath(); c.arc(bx, by, ro, a, a + 0.7 + 0.5 * m); c.stroke(); c.setLineDash([]);
        this.star4(c, bx + Math.cos(a + 0.7 + 0.5 * m) * ro, by + Math.sin(a + 0.7 + 0.5 * m) * ro, (6 + 3 * pulse) * S, '#fff3b0');
      });
      const n = 8;
      for (let i = 0; i < n; i++) { const a = -t * (0.8 + 2 * m) + (i * TAU) / n; this.star4(c, bx + Math.cos(a) * (rr + 22 * S), by + Math.sin(a) * (rr + 22 * S), (3 + 2 * Math.sin(t * 9 + i)) * S, i % 2 ? '#fff3b0' : GOLD); }
    } else {
      c.setLineDash([5 * S, 7 * S]); c.lineDashOffset = -t * 8; c.strokeStyle = 'rgba(244,233,216,0.22)'; c.lineWidth = 2.5 * S;
      c.beginPath(); c.arc(bx, by, rr, 0, TAU); c.stroke();
    }
    if (m > 0.005) {
      const col = fz ? mix(GOLD, '#fff6c8', 0.5 + 0.5 * Math.sin(t * 14)) : mix(RASP, GOLD, m); const a0 = -Math.PI / 2; const a1 = a0 + m * TAU;
      c.setLineDash([]); c.strokeStyle = 'rgba(20,8,30,0.45)'; c.lineWidth = (fz ? 9 : 7) * S; c.beginPath(); c.arc(bx, by, rr, a0, a1); c.stroke();
      if (m > 0.95 || fz) { c.shadowColor = GOLD; c.shadowBlur = (10 + 6 * Math.sin(t * 10)) * this.dpr * (fz ? 1.6 : 1); }
      c.setLineDash([8 * S, 5 * S]); c.lineDashOffset = -t * (fz ? 90 : 40); c.strokeStyle = col; c.lineWidth = (fz ? 6 : 4.5) * S;
      c.beginPath(); c.arc(bx, by, rr, a0, a1); c.stroke();
      c.shadowBlur = 0; c.setLineDash([]);
      // a little needle at the tip
      const ex = bx + Math.cos(a1) * rr; const ey = by + Math.sin(a1) * rr;
      c.fillStyle = CREAM; c.beginPath(); c.arc(ex, ey, 4.5 * S, 0, TAU); c.fill();
      c.fillStyle = col; c.beginPath(); c.arc(ex, ey, 2.6 * S, 0, TAU); c.fill();
    }
    c.restore();
  }

  strandPoints(game) {
    const { bx, by, br } = this; const S = this.S;
    const a = Math.PI * 0.3; const sx = bx + Math.cos(a) * br * 0.9; const sy = by + Math.sin(a) * br * 0.9;
    const hr = Math.max(this.pileR, 46 * S * 0.75); const ex = this.pileX + hr * 0.2; const ey = this.pileY - 26 * S - hr * 0.5;
    const c1 = [sx + br * 0.35 + 20 * S, sy + 10 * S]; const c2 = [ex + hr + 40 * S, ey - 40 * S];
    const pts = []; const n = 28; const amp = this.wiggle * 7 * S;
    for (let i = 0; i <= n; i++) {
      const t = i / n; const u = 1 - t;
      let x = u * u * u * sx + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * ex;
      let y = u * u * u * sy + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * ey;
      const wv = Math.sin(t * 14 - this.t * 22) * amp * Math.sin(t * Math.PI) + Math.sin(t * 5 + this.t * 1.3) * 2 * S * Math.sin(t * Math.PI);
      x += wv * 0.6; y += wv;
      pts.push([x, y]);
    }
    return pts;
  }

  drawStrand(c, game) {
    if (this.br < 2) return;
    const pts = this.strandPoints(game); const col = this.L(game.layer).colors; const w = Math.max(3, 6.5 * this.S);
    const path = (ox = 0, oy = 0) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x + ox, y + oy) : c.moveTo(x + ox, y + oy))); };
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    path(1, 2); c.strokeStyle = 'rgba(15,8,30,0.35)'; c.lineWidth = w + 1; c.stroke();
    path(); c.strokeStyle = col[0]; c.lineWidth = w; c.stroke();
    c.setLineDash([w * 0.4, w * 0.7]); c.strokeStyle = rgba(darken(col[0], 0.4), 0.4); c.lineWidth = w * 0.7; c.stroke(); c.setLineDash([]);
    path(-w * 0.15, -w * 0.25); c.strokeStyle = rgba(lighten(col[0], 0.5), 0.5); c.lineWidth = w * 0.3; c.stroke();
    c.restore();
  }

  // A small yarn ball, for the pile.
  miniBall(c, x, y, r, cols, seed) {
    const R = rngOf(seed);
    c.save();
    c.shadowColor = 'rgba(15,8,30,0.45)'; c.shadowBlur = 3 * this.dpr; c.shadowOffsetY = 2 * this.dpr;
    c.fillStyle = cols[0]; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.restore();
    c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.clip();
    c.lineCap = 'round'; c.lineWidth = Math.max(1, r * 0.16);
    for (let k = 0; k < 5; k++) {
      const a = R() * Math.PI; c.strokeStyle = k % 2 ? cols[2] : cols[1];
      c.beginPath(); c.ellipse(x, y, r * (0.95 - k * 0.05), r * (0.3 + R() * 0.5), a, 0, TAU); c.stroke();
    }
    const g = c.createRadialGradient(x - r * 0.4, y - r * 0.4, 0, x, y, r * 1.1);
    g.addColorStop(0, 'rgba(255,255,240,0.3)'); g.addColorStop(0.6, 'rgba(255,255,240,0)'); g.addColorStop(1, 'rgba(20,8,30,0.45)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }

  heap(c, x, base, R, palettes, seed, bump = 0) {
    // a dome of little yarn balls and loops, back to front
    const rnd = rngOf(seed); const items = [];
    const n = Math.round(clamp(R / (4.5 * this.S), 3, 46));
    for (let k = 0; k < n; k++) {
      const a = Math.PI + rnd() * Math.PI; const d = Math.sqrt(rnd());
      const big = R > 60 * this.S; items.push({ x: x + Math.cos(a) * R * 0.95 * d, y: base + Math.sin(a) * R * 0.75 * d, r: R * (big ? 0.15 + rnd() * 0.12 : 0.24 + rnd() * 0.16), cols: palettes[k % palettes.length], s: Math.floor(rnd() * 1e6) });
    }
    items.sort((a, b) => a.y - b.y);
    c.save(); c.translate(x, base); c.scale(1 + bump * 0.04, 1 - bump * 0.06); c.translate(-x, -base);
    c.fillStyle = darken(palettes[0][1], 0.2);
    c.beginPath(); c.ellipse(x, base, R * 0.98, R * 0.7, 0, Math.PI, TAU); c.fill();
    for (const it of items) this.miniBall(c, it.x, it.y, it.r, it.cols, it.s);
    c.restore();
  }

  drawPile(c, game) {
    const S = this.S; const x = this.pileX; const y = this.pileY; const R = this.pileR;
    const bw = 46 * S; const bh = 30 * S; const top = y - bh;
    const pals = []; for (let i = Math.min(game.layer, 4); i >= 0; i--) pals.push(this.L(i).colors);
    // yarn heap behind the basket rim
    this.heap(c, x, top + 4 * S, Math.max(R, bw * 0.75), pals, 77 + pals.length, this.pileBump);
    // the basket
    c.save();
    c.shadowColor = 'rgba(15,8,30,0.5)'; c.shadowBlur = 6 * this.dpr; c.shadowOffsetY = 3 * this.dpr;
    c.fillStyle = '#a8713f';
    c.beginPath(); c.moveTo(x - bw, top); c.lineTo(x + bw, top); c.lineTo(x + bw * 0.82, y); c.quadraticCurveTo(x, y + 5 * S, x - bw * 0.82, y); c.closePath(); c.fill();
    c.restore();
    c.save(); c.beginPath(); c.moveTo(x - bw, top); c.lineTo(x + bw, top); c.lineTo(x + bw * 0.82, y); c.quadraticCurveTo(x, y + 5 * S, x - bw * 0.82, y); c.closePath(); c.clip();
    c.strokeStyle = 'rgba(70,40,20,0.5)'; c.lineWidth = 2 * S;
    for (let k = 1; k < 4; k++) { c.beginPath(); c.moveTo(x - bw, top + k * bh / 4); c.lineTo(x + bw, top + k * bh / 4); c.stroke(); }
    c.setLineDash([5 * S, 5 * S]); c.strokeStyle = 'rgba(240,200,150,0.55)'; c.lineWidth = 3 * S;
    for (let k = 0; k < 4; k++) { c.lineDashOffset = k % 2 ? 5 * S : 0; c.beginPath(); c.moveTo(x - bw, top + (k + 0.5) * bh / 4); c.lineTo(x + bw, top + (k + 0.5) * bh / 4); c.stroke(); }
    c.restore();
    // rim
    c.save(); c.fillStyle = '#c48a52'; c.beginPath(); c.ellipse(x, top, bw * 1.04, 5 * S, 0, 0, TAU); c.fill();
    c.setLineDash([4 * S, 3 * S]); c.strokeStyle = 'rgba(90,50,20,0.7)'; c.lineWidth = 1.2 * S; c.beginPath(); c.ellipse(x, top, bw * 0.96, 3 * S, 0, 0, TAU); c.stroke(); c.restore();
    // a felt label
    c.save(); c.fillStyle = CREAM; c.translate(x, top + bh * 0.55); c.rotate(-0.04);
    const lw = 30 * S; const lh = 11 * S;
    c.beginPath(); c.roundRect(-lw / 2, -lh / 2, lw, lh, 3 * S); c.fill();
    c.fillStyle = INK; c.font = `bold ${Math.round(8 * S + 1)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('YARN', 0, 0.5 * S);
    c.restore();
  }

  drawBigPile(c) { // the whole world, wound into one heap, in this planet's colors
    const S = this.S; const R = this.maxR * 0.78; const base = this.groundY + 6 * S;
    c.fillStyle = 'rgba(12,8,30,0.38)'; c.beginPath(); c.ellipse(this.cx, base + 4 * S, R * 1.1, R * 0.16, 0, 0, TAU); c.fill();
    const g = c.createRadialGradient(this.cx, base - R * 0.5, 0, this.cx, base - R * 0.5, R * 1.9);
    const [gr, gg, gb] = hexRgb(this.L(4).colors[2]);
    g.addColorStop(0, `rgba(${gr},${gg},${gb},${0.35 + 0.1 * Math.sin(this.t * 2)})`); g.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
    c.fillStyle = g; c.beginPath(); c.arc(this.cx, base - R * 0.5, R * 1.9, 0, TAU); c.fill();
    this.heap(c, this.cx, base, R, this.layersInfo.map((l) => l.colors), 1234 + (this.world % 4), 0);
  }

  // ---------- cats ----------
  sprite(kind, gear, h) {
    const dpr = this.dpr; const key = `${kind}|${gear.join(',')}|${Math.round(h * dpr)}`;
    let s = this.sprites.get(key);
    if (s) return s;
    const W = SPR.w * h * dpr; const H = SPR.h * h * dpr;
    const cv = makeCanvas(W, H); const x = cv.getContext('2d');
    x.setTransform(h * dpr, 0, 0, h * dpr, -SPR.x0 * h * dpr, -SPR.y0 * h * dpr);
    drawCatSprite(x, kind, gear, 1 / h, dpr, { knit: this.knit, knitScale: h * dpr });
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-atop';
    x.fillStyle = x.createPattern(this.tex, 'repeat'); x.fillRect(0, 0, cv.width, cv.height);
    x.globalCompositeOperation = 'source-over';
    s = cv;
    if (this.sprites.size > 120) this.sprites.clear();
    this.sprites.set(key, s);
    return s;
  }

  drawCat(c, st, game) {
    const K = KINDS[st.kind]; const [main, dark, light] = COAT[st.kind];
    const gear = PROJECTS.filter((p) => p.wear === st.kind && game.has(p.id)).map((p) => p.id);
    const h = st.h; const pop = elastic(st.pop);
    if (pop <= 0.01) return;
    // a buy hop, or the milestone's happy double jump
    const ju = st.jump ? 1 - st.jump : 1;
    const hop = Math.sin(st.hop * Math.PI) * 0.3 * h + (st.jump ? Math.abs(Math.sin(ju * TAU)) * 0.42 * h * (1 - ju * 0.35) : 0);
    const bob = Math.sin(st.ph * 2.2) * 0.012;
    c.save();
    c.translate(st.x, st.y - hop);
    // felt shadow on the ground
    c.fillStyle = 'rgba(12,8,30,0.3)'; c.beginPath(); c.ellipse(-st.face * h * 0.05, hop + 1, h * 0.42 * KINDS[st.kind].body[2] / 0.3, h * 0.07, 0, 0, TAU); c.fill();
    c.scale(st.face * h * pop, h * pop);
    c.scale(1 + bob * 0.5, 1 - bob);
    // tail (behind)
    const sway = Math.sin(st.ph * 1.7) * (game.frenzy > 0 ? 1.3 : 0.9);
    const tp = tailPath(K, sway);
    const tailCol = K.points ? dark : main;
    const tw = K.tailW;
    c.lineCap = 'round'; c.lineJoin = 'round';
    const tail = () => { c.beginPath(); c.moveTo(tp[0][0], tp[0][1]); c.bezierCurveTo(tp[1][0], tp[1][1], tp[2][0], tp[2][1], tp[3][0], tp[3][1]); };
    tail(); c.strokeStyle = 'rgba(22,10,34,0.4)'; c.lineWidth = tw + 0.025; c.stroke();
    c.strokeStyle = tailCol; c.lineWidth = tw; c.stroke();
    if (K.stripes) { c.setLineDash([0.045, 0.055]); c.strokeStyle = rgba(dark, 0.85); c.stroke(); c.setLineDash([]); }
    if (st.kind === 'cosmic') { c.setLineDash([0.02, 0.06]); c.strokeStyle = 'rgba(220,210,255,0.7)'; c.lineWidth = tw * 0.3; c.stroke(); c.setLineDash([]); }
    c.setLineDash([2.6 / h, 2.1 / h]); c.lineWidth = 1 / h; c.strokeStyle = st.kind === 'cosmic' ? 'rgba(200,185,255,0.6)' : rgba(darken(tailCol, 0.45), 0.6); tail(); c.stroke(); c.setLineDash([]);
    if (K.tuft) { c.fillStyle = dark; c.beginPath(); c.arc(tp[3][0], tp[3][1], 0.06, 0, TAU); c.fill(); }
    if (st.kind === 'cosmic') this.star4(c, tp[3][0], tp[3][1], 0.07 * (0.8 + 0.2 * Math.sin(this.t * 5)), '#fff3b0');
    // body sprite
    const spr = this.sprite(st.kind, gear, 2 ** (Math.round(Math.log2(h) * 16) / 16)); // size steps of ~4%, drawn at h
    c.drawImage(spr, SPR.x0, SPR.y0, SPR.w, SPR.h);
    // near front leg and paw (swipes at the ball)
    const [bx, by, brx, bry] = K.body;
    const sw = st.swipe >= 0 ? Math.sin(st.swipe * Math.PI) : 0;
    const shx = bx + brx * 0.55; const shy = by + bry * 0.1;
    const px0 = bx + brx * 0.72; const py0 = -0.04;
    const reach = st.row === 0 ? [0.26, -0.5] : [0.2, -0.36];
    const px = px0 + reach[0] * sw; const py = py0 + reach[1] * sw;
    const legCol = K.points ? dark : (gear.includes('bodysuit') ? TEAL : main);
    if (sw > 0.04) {
      const lx = lerp(px, shx, sw); const ly = lerp(py, shy, sw);
      c.beginPath(); c.moveTo(lx, ly); c.lineTo(px, py);
      c.strokeStyle = 'rgba(22,10,34,0.3)'; c.lineWidth = 0.105; c.stroke();
      c.strokeStyle = legCol; c.lineWidth = 0.085; c.stroke();
    }
    if (gear.includes('legwarmers') && sw > 0.04) { c.save(); c.setLineDash([0.025, 0.025]); c.strokeStyle = CREAM; c.lineWidth = 0.1; c.beginPath(); c.moveTo(lerp(shx, px, 0.45), lerp(shy, py, 0.45)); c.lineTo(lerp(shx, px, 0.85), lerp(shy, py, 0.85)); c.stroke(); c.setLineDash([0.025, 0.025]); c.lineDashOffset = 0.025; c.strokeStyle = TEAL; c.stroke(); c.restore(); }
    const mitt = gear.includes('mittens');
    c.fillStyle = 'rgba(22,10,34,0.3)'; c.beginPath(); c.ellipse(px + 0.008, py + 0.014, mitt ? 0.085 : 0.07, mitt ? 0.06 : 0.048, -0.4 * sw, 0, TAU); c.fill();
    c.save();
    c.fillStyle = mitt ? RASP : (K.points ? dark : light);
    c.beginPath(); c.ellipse(px, py, mitt ? 0.085 : 0.07, mitt ? 0.06 : 0.048, -0.4 * sw, 0, TAU); c.fill(); c.restore();
    if (mitt) { c.fillStyle = CREAM; c.beginPath(); c.ellipse(px - 0.06, py - 0.02, 0.025, 0.045, -0.4, 0, TAU); c.fill(); }
    c.setLineDash([2.2 / h, 2 / h]); c.lineWidth = 1 / h; c.strokeStyle = mitt ? 'rgba(255,240,230,0.7)' : rgba(darken(light, 0.45), 0.6);
    c.beginPath(); c.ellipse(px, py, Math.max(0.005, (mitt ? 0.085 : 0.07) - 1.6 / h), Math.max(0.005, (mitt ? 0.06 : 0.048) - 1.6 / h), -0.4 * sw, 0, TAU); c.stroke(); c.setLineDash([]);
    if (!mitt) { c.strokeStyle = rgba(darken(light, 0.5), 0.6); c.lineWidth = 1 / h; c.beginPath(); c.moveTo(px + 0.02, py + 0.01); c.lineTo(px + 0.02, py + 0.04); c.moveTo(px + 0.045, py); c.lineTo(px + 0.045, py + 0.035); c.stroke(); }
    // blink
    if (st.blink >= 0 && !K.sleepy) {
      const F = faceOf(K); const lid = K.points ? mix(dark, '#000000', 0.05) : main; const k = Math.sin(st.blink * Math.PI);
      for (const ex of [F.e1, F.e2]) {
        c.fillStyle = lid; c.beginPath(); c.ellipse(ex, F.eyeY - F.er * (1 - k), F.er * 1.15, F.er * 1.15 * k + 0.001, 0, 0, TAU); c.fill();
        if (k > 0.7) { c.strokeStyle = INK; c.lineWidth = 0.02; c.beginPath(); c.arc(ex, F.eyeY - F.er * 0.3, F.er * 0.85, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke(); }
      }
    }
    c.restore();
    // a stitched count tag for big families
    if (st.i === 0 && st.n > 3) {
      const tx = st.x - st.face * h * 0.35; const ty = st.y - 2;
      const txt = `x${fmt(st.n)}`; const fs = Math.max(10, 11 * this.S);
      c.save(); c.font = `bold ${fs}px ${FONT}`; const tw2 = c.measureText(txt).width + fs * 0.9;
      c.translate(tx, ty); c.rotate(-0.08 * st.face);
      c.shadowColor = 'rgba(12,6,25,0.45)'; c.shadowBlur = 3 * this.dpr; c.shadowOffsetY = 2 * this.dpr;
      c.fillStyle = CREAM; c.beginPath(); c.roundRect(-tw2 / 2, -fs * 0.72, tw2, fs * 1.44, fs * 0.35); c.fill(); c.shadowColor = 'transparent';
      c.setLineDash([3, 2.5]); c.strokeStyle = rgba(RASP, 0.8); c.lineWidth = 1.1; c.beginPath(); c.roundRect(-tw2 / 2 + 2.5, -fs * 0.72 + 2.5, tw2 - 5, fs * 1.44 - 5, fs * 0.25); c.stroke(); c.setLineDash([]);
      c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, 0, fs * 0.05);
      c.restore();
    }
  }

  star4(c, x, y, s, col) {
    c.fillStyle = col; c.beginPath();
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU - Math.PI / 2; const rr = k % 2 ? s * 0.28 : s; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    c.closePath(); c.fill();
  }

  drawKnot(c, game) {
    const k = this.knotScreen(game); if (!k) return;
    const kind = game.knot.kind; const col = kind === 'frenzy' ? GOLD : RASP; const t = this.t;
    const paused = !!game.holdKnots;
    // its last seconds: it pulses fast, blinks and its life ring turns red (paused while a window is open)
    const warn = !paused && game.knot.life <= RULES.knotWarn;
    const urgency = warn ? 1 - clamp(game.knot.life / RULES.knotWarn, 0, 1) : 0;
    const appear = elastic(this.knotAppear);
    const kr = k.r * appear * (1 + (warn ? 0.13 + 0.05 * urgency : 0.08) * Math.sin(t * (warn ? 16 + 8 * urgency : 7)));
    const life = clamp(game.knot.life / RULES.knotLife, 0, 1);
    const blink = warn ? 0.5 + 0.5 * Math.sin(t * (12 + 10 * urgency)) : 1;
    const WARN = '#ff3048';
    c.save(); c.translate(k.x, k.y);
    const glowCol = warn ? mix(col, WARN, 0.6) : col;
    const g = c.createRadialGradient(0, 0, 0, 0, 0, kr * 2.3);
    g.addColorStop(0, rgba(glowCol, warn ? 0.4 + 0.35 * blink : 0.5)); g.addColorStop(1, rgba(glowCol, 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, kr * 2.3, 0, TAU); c.fill();
    c.fillStyle = 'rgba(15,8,30,0.35)'; c.beginPath(); c.ellipse(kr * 0.12, kr * 0.25, kr * 0.95, kr * 0.85, 0, 0, TAU); c.fill();
    c.lineCap = 'round';
    const loops = (fn) => { for (let i = 0; i < 4; i++) { const a = t * 0.5 + (i * Math.PI) / 4 + (i % 2) * 0.3; const ox = Math.cos(i * 2.1) * kr * 0.12; const oy = Math.sin(i * 1.7) * kr * 0.12; fn(ox, oy, a, i); } };
    loops((ox, oy, a) => { c.beginPath(); c.ellipse(ox, oy, kr * 0.8, kr * 0.36, a, 0, TAU); c.strokeStyle = 'rgba(30,10,30,0.55)'; c.lineWidth = kr * 0.3; c.stroke(); c.strokeStyle = col; c.lineWidth = kr * 0.21; c.stroke(); c.setLineDash([kr * 0.07, kr * 0.12]); c.strokeStyle = rgba(darken(col, 0.4), 0.45); c.lineWidth = kr * 0.15; c.stroke(); c.setLineDash([]); c.strokeStyle = rgba(lighten(col, 0.6), 0.6); c.lineWidth = kr * 0.06; c.beginPath(); c.ellipse(ox - kr * 0.03, oy - kr * 0.05, kr * 0.8, kr * 0.36, a, Math.PI * 1.1, Math.PI * 1.7); c.stroke(); });
    // loose ends
    for (const s of [-1, 1]) {
      c.beginPath(); c.moveTo(s * kr * 0.5, kr * 0.2); c.bezierCurveTo(s * kr * 1.0, kr * 0.5, s * kr * 0.7, kr * 1.0, s * kr * 1.2 + Math.sin(t * 4 + s) * kr * 0.1, kr * 1.15);
      c.strokeStyle = 'rgba(30,10,30,0.5)'; c.lineWidth = kr * 0.22; c.stroke(); c.strokeStyle = col; c.lineWidth = kr * 0.15; c.stroke();
    }
    c.fillStyle = col; c.beginPath(); c.arc(0, 0, kr * 0.3, 0, TAU); c.fill();
    c.strokeStyle = rgba(lighten(col, 0.6), 0.7); c.lineWidth = 1.2; c.setLineDash([3, 2.5]); c.beginPath(); c.arc(0, 0, kr * 0.2, 0, TAU); c.stroke(); c.setLineDash([]);
    // life ring (stands still while knots are paused)
    c.lineWidth = Math.max(2, kr * (warn ? 0.17 : 0.12));
    c.strokeStyle = warn ? rgba(WARN, 0.3) : 'rgba(255,250,240,0.2)'; c.beginPath(); c.arc(0, 0, kr * 1.45, 0, TAU); c.stroke();
    if (warn) { c.shadowColor = WARN; c.shadowBlur = (6 + 10 * blink) * this.dpr; }
    c.strokeStyle = warn ? (blink > 0.35 ? WARN : '#ffd0d6') : paused ? 'rgba(255,250,240,0.55)' : 'rgba(255,250,240,0.9)';
    c.setLineDash([kr * 0.22, kr * 0.12]); c.beginPath(); c.arc(0, 0, kr * 1.45, -Math.PI / 2, -Math.PI / 2 + life * TAU); c.stroke(); c.setLineDash([]);
    c.shadowBlur = 0;
    if (paused) { // a little stitched pause mark at the top of the ring
      c.fillStyle = 'rgba(255,250,240,0.85)'; const pw = Math.max(2, kr * 0.09); const ph = Math.max(6, kr * 0.34);
      c.fillRect(-pw * 1.8, -kr * 1.45 - ph / 2, pw, ph); c.fillRect(pw * 0.8, -kr * 1.45 - ph / 2, pw, ph);
    }
    if (kind === 'frenzy') for (let i = 0; i < 3; i++) { const a = t * 3 + (i * TAU) / 3; this.star4(c, Math.cos(a) * kr * 1.45, Math.sin(a) * kr * 1.45, kr * 0.28, '#fff3b0'); }
    c.restore();
  }

  drawParticles(c) {
    for (const r of this.rings) {
      if (r.t < 0) continue;
      const k = r.t / r.max; const rad = lerp(r.r0, r.r1, 1 - (1 - k) ** 3);
      c.save(); c.globalAlpha = (1 - k) * 0.9; c.strokeStyle = r.col; c.lineWidth = (r.w || 6) * this.S * (1 - k * 0.6);
      c.setLineDash([10 * this.S, 7 * this.S]); c.beginPath(); c.arc(r.x, r.y, rad, 0, TAU); c.stroke(); c.restore();
    }
    c.lineCap = 'round';
    for (const p of this.parts) {
      const a = clamp(p.life / p.max, 0, 1);
      c.globalAlpha = p.type === 'conf' ? Math.min(1, a * 4) : a;
      if (p.type === 'spark') this.star4(c, p.x, p.y, p.size * (0.5 + 0.5 * a), p.col);
      else if (p.type === 'plus') { c.strokeStyle = p.col; c.lineWidth = p.size * 0.35; c.beginPath(); c.moveTo(p.x - p.size, p.y); c.lineTo(p.x + p.size, p.y); c.moveTo(p.x, p.y - p.size); c.lineTo(p.x, p.y + p.size); c.stroke(); }
      else if (p.type === 'conf') { c.strokeStyle = p.col; c.lineWidth = Math.max(1.4, p.size * 0.4); const s = p.size; const ca = Math.cos(p.rot) * s; const sa = Math.sin(p.rot) * s; c.beginPath(); c.moveTo(p.x - ca, p.y - sa); c.lineTo(p.x + ca, p.y + sa); c.moveTo(p.x + sa, p.y - ca); c.lineTo(p.x - sa, p.y + ca); c.stroke(); }
      else if (p.type === 'curl') { c.strokeStyle = p.col; c.lineWidth = Math.max(1.5, p.size * 0.35); c.beginPath(); c.arc(p.x, p.y, p.size, p.rot, p.rot + 3.6); c.stroke(); }
      else { c.fillStyle = p.col; c.beginPath(); c.arc(p.x, p.y, p.size * 0.6, 0, TAU); c.fill(); c.strokeStyle = p.col; c.lineWidth = 1.2; c.beginPath(); c.arc(p.x + p.size * 0.5, p.y, p.size * 0.6, p.rot, p.rot + 2.5); c.stroke(); }
    }
    c.globalAlpha = 1;
  }

  drawFloaters(c) {
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const f of this.floaters) {
      const k = f.life / f.max; const s = f.size * (k > 0.82 ? 1 + (k - 0.82) * 2.2 : 1);
      c.globalAlpha = Math.min(1, k * 2.5);
      c.font = `bold ${Math.round(s)}px ${FONT}`;
      const lw = Math.max(3, s * 0.24);
      if (!f.glyph) {
        c.strokeStyle = 'rgba(28,18,48,0.9)'; c.lineWidth = lw; c.strokeText(f.text, f.x, f.y);
        c.fillStyle = f.col; c.fillText(f.text, f.x, f.y);
        continue;
      }
      // "+12.3k" and a little yarn ball (the currency), centred together
      const tw = c.measureText(f.text).width; const gr = s * 0.36; const gap = s * 0.18;
      const x0 = f.x - (gr * 2 + gap) / 2; const gx = x0 + tw / 2 + gap + gr; const gy = f.y + s * 0.02;
      c.strokeStyle = 'rgba(28,18,48,0.9)'; c.lineWidth = lw; c.strokeText(f.text, x0, f.y);
      c.fillStyle = f.col; c.fillText(f.text, x0, f.y);
      const cols = f.glyph;
      c.fillStyle = 'rgba(28,18,48,0.9)'; c.beginPath(); c.arc(gx, gy, gr + lw * 0.45, 0, TAU); c.fill();
      c.fillStyle = cols[0]; c.beginPath(); c.arc(gx, gy, gr, 0, TAU); c.fill();
      c.strokeStyle = cols[2]; c.lineWidth = Math.max(1, gr * 0.28); c.lineCap = 'round';
      c.beginPath(); c.ellipse(gx, gy, gr * 0.78, gr * 0.36, -0.6, 0, TAU); c.stroke();
      c.strokeStyle = cols[1]; c.beginPath(); c.arc(gx + gr * 0.2, gy - gr * 0.1, gr * 0.55, 1.9, 4.2); c.stroke();
      c.strokeStyle = cols[0]; c.lineWidth = Math.max(1, gr * 0.3);
      c.beginPath(); c.moveTo(gx + gr * 0.7, gy + gr * 0.7); c.quadraticCurveTo(gx + gr * 1.3, gy + gr * 0.9, gx + gr * 1.2, gy + gr * 1.4); c.stroke();
    }
    c.restore();
  }

  // Milestone rosettes: a stitched felt "x2" over the first cat of the kind that just doubled.
  drawBadges(c, game) {
    if (!this.badges.length) return;
    const S = Math.max(0.8, this.S);
    for (const bd of this.badges) {
      const st = this.cats.get(`${bd.kind}#0`); if (!st) continue;
      const k = bd.t / bd.max; const pop = elastic(clamp(bd.t / 0.45, 0, 1)); const fade = 1 - smooth(0.78, 1, k);
      const r = 18 * S * pop; if (r < 0.5) continue;
      const x = st.x + st.face * st.h * 0.05; const y = st.y - st.h * 1.22 - 12 * S - bd.t * 6 * S;
      c.save(); c.globalAlpha = fade; c.translate(x, y); c.rotate(Math.sin(bd.t * 5) * 0.08);
      // ribbon tails
      for (const [sx, col] of [[-1, RASP], [1, TEAL]]) {
        c.fillStyle = col; c.beginPath(); c.moveTo(sx * r * 0.15, r * 0.4); c.lineTo(sx * r * 0.75, r * 1.55); c.lineTo(sx * r * 0.45, r * 1.38); c.lineTo(sx * r * 0.2, r * 1.62); c.lineTo(-sx * r * 0.1, r * 0.5); c.closePath(); c.fill();
      }
      // scalloped gold rosette
      c.save(); c.shadowColor = 'rgba(12,6,25,0.5)'; c.shadowBlur = 4 * this.dpr; c.shadowOffsetY = 2 * this.dpr;
      c.fillStyle = GOLD; c.beginPath();
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; c.moveTo(Math.cos(a) * r * 0.82 + r * 0.26, Math.sin(a) * r * 0.82); c.arc(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82, r * 0.26, 0, TAU); }
      c.arc(0, 0, r * 0.86, 0, TAU); c.fill(); c.restore();
      c.fillStyle = CREAM; c.beginPath(); c.arc(0, 0, r * 0.7, 0, TAU); c.fill();
      c.setLineDash([2.4, 2]); c.lineWidth = 1.1; c.strokeStyle = rgba(RASP, 0.85); c.beginPath(); c.arc(0, 0, r * 0.58, 0, TAU); c.stroke(); c.setLineDash([]);
      c.fillStyle = INK; c.font = `bold ${Math.round(r * 0.78)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(bd.text, 0, r * 0.04);
      for (let i = 0; i < 3; i++) { const a = bd.t * 2.6 + (i * TAU) / 3; this.star4(c, Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.3, (3 + 1.5 * Math.sin(bd.t * 9 + i)) * S, i % 2 ? '#fff3b0' : GOLD); }
      c.restore();
    }
  }
}
