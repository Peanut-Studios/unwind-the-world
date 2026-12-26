// Wiring: the loop, input (winding the ball), saving, settings and window.__pw for the smoke test.
// Rules live in logic.js, the stage in scene.js, sound in audio.js, the panels in ui.js.
import { SAVE_KEY, RULES } from './data.js';
import { Game } from './logic.js';
import { Scene } from './scene.js';
import { Sound } from './audio.js';
import { UI, replay } from './ui.js';

const $ = (id) => document.getElementById(id);
const STEP = 1 / 60;
const MAX_TPS = 5;            // winding is capped at 5 turns per second of real time
const SET_KEY = 'unwind-the-world.settings';
const params = new URLSearchParams(location.search);
const manual = params.has('manual');
const seed = params.has('seed') ? Number(params.get('seed')) || 1 : 1 + Math.floor(Math.random() * 1e9);

const state = { phase: 'title', modal: null, game: new Game(seed), windTurns: 0, awayAfter: null };
let wiping = false;

// ---------- settings ----------
function readJSON(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
const settings = { volume: 0.7, muted: false, music: true, ...(readJSON(SET_KEY) || {}) };
function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch { /* storage blocked */ } }

// ---------- modules ----------
const canvas = $('scene');
const scene = new Scene(canvas);
const sound = new Sound();
sound.setVolume(settings.volume); sound.setMuted(settings.muted); sound.setMusic(settings.music);
const ui = new UI({ game: () => state.game, state, settings });

function syncAudioUi() { $('muteBtn').classList.toggle('muted', settings.muted || settings.volume === 0); }
function setMuted(m) { sound.unlock(); settings.muted = m; sound.setMuted(m); syncAudioUi(); saveSettings(); }

// ---------- save and load ----------
function save() {
  if (wiping || state.phase !== 'play') return false;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state.game.toSave(Date.now()))); } catch { return false; }
  ui.savedTick();
  return true;
}
// Load the save (if any), pay the time away, and return {seconds, capped, meters, yarn, away} or null.
function loadSave() {
  const raw = readJSON(SAVE_KEY);
  const g = raw && Game.fromSave(raw);
  if (!g) return null;
  state.game = g; state.phase = 'play'; state.windTurns = g.turns > 10 ? 99 : 0;
  ui.reset();
  const away = Math.max(0, (Date.now() - (Number(raw.savedAt) || Date.now())) / 1000);
  const r = g.applyOffline(away);
  g.drain(); // loading makes no toasts; the away card says it all
  return { ...r, away };
}
function load() {
  const r = loadSave();
  if (!r) return false;
  showOpening(r);
  ui.refresh();
  return true;
}
function showOpening(r) {
  const away = r && r.away > 60 && r.yarn > 0 ? r : null;
  if (state.game.done) ui.showDone({ world: state.game.world, time: state.game.worldTime });
  else if (state.game.pendingPicks > 0 && ui.showHeirloom()) state.awayAfter = away;
  else if (away) ui.showAway(away);
  else ui.closeModal();
}
function wipe() {
  wiping = true;
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
  location.reload();
}

// ---------- actions ----------
function start() {
  sound.unlock();
  if (state.phase !== 'title') return;
  state.phase = 'play';
  ui.closeModal();
  save();
  ui.refresh();
}
function tap() {
  if (state.phase !== 'play' || state.game.done) return;
  state.game.tap(); scene.spin(0.25); state.windTurns += 0.25;
}
function fail(el) { sound.ui('error'); if (el) replay(el, 'shake'); }
function buyCat(el) {
  const g = state.game; const id = el.dataset.cat;
  const n = el.dataset.n === 'max' ? g.maxBuy(id) : Number(el.dataset.n);
  if (n > 0 && g.buyCat(id, n)) { sound.ui('click'); replay(el, 'squish'); save(); } else fail(el);
  ui.refresh();
}
function buyProject(el) {
  if (state.game.buyProject(el.dataset.project)) { sound.ui('click'); save(); } else fail(el);
  ui.refresh();
}
function reknit() {
  if (!state.game.reknit()) return;
  sound.ui('click'); ui.closeModal(); state.windTurns = 99;
  dispatch(state.game.drain()); // the 'reknit' event opens the heirloom card
  save(); ui.refresh();
}
function pickHeirloom(id) {
  if (!state.game.pickHeirloom(id)) return fail();
  sound.ui('click'); save();
  if (!ui.showHeirloom()) { if (state.awayAfter) ui.showAway(state.awayAfter); else ui.closeModal(); state.awayAfter = null; }
  ui.refresh();
}
function untie(id) { if (state.phase === 'play' && !state.modal) state.game.untie(id); }

// ---------- clicks and keys ----------
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-act],[data-cat],[data-project],[data-locked],[data-heirloom]');
  if (!t) return;
  if (ev.detail && t.tagName === 'BUTTON') t.blur(); // so Space (tug) never re-presses it
  const d = t.dataset;
  if (d.cat) return buyCat(t);
  if (d.project) return buyProject(t);
  if (d.locked) { fail(t); return ui.lockedToast(d.locked); }
  if (d.heirloom) return pickHeirloom(d.heirloom);
  switch (d.act) {
    case 'start': return start();
    case 'untie': return untie();
    case 'close': sound.ui('close'); ui.closeModal(); return ui.refresh();
    case 'reknit': return reknit();
    case 'settings': sound.ui('open'); return ui.showSettings(false);
    case 'wipe': sound.ui(d.armed ? 'close' : 'error'); return d.armed ? wipe() : ui.showSettings(true);
    case 'mute': setMuted(!settings.muted); sound.ui('click'); if (state.modal === 'settings') ui.showSettings(false); return;
    case 'music':
      sound.unlock(); settings.music = !settings.music; sound.setMusic(settings.music); saveSettings(); sound.ui('click');
      return ui.showSettings(false);
    default:
  }
});
document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'volSlider') return;
  sound.unlock();
  settings.volume = Number(ev.target.value) / 100;
  ev.target.style.setProperty('--v', `${ev.target.value}%`);
  sound.setVolume(settings.volume);
  if (settings.muted && settings.volume > 0) { settings.muted = false; sound.setMuted(false); document.querySelector('.toggle[data-act="mute"]')?.classList.add('on'); }
  syncAudioUi(); saveSettings();
});
// Disabled buttons swallow clicks, so a press on one is caught here to give the "can't afford" feedback.
document.addEventListener('pointerdown', (ev) => {
  sound.unlock();
  const b = ev.target.closest?.('button:disabled');
  if (b) fail(b);
}, true);
document.addEventListener('keydown', (ev) => {
  sound.unlock();
  if (ev.target.tagName === 'INPUT' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (state.modal === 'title') { if (ev.key === 'Enter' || ev.code === 'Space') { ev.preventDefault(); start(); } return; }
  if (ev.key === 'm' || ev.key === 'M') return setMuted(!settings.muted);
  if (ev.key === 'Escape' && state.modal && state.modal !== 'done' && state.modal !== 'heirloom') { ui.closeModal(); return; }
  if (ev.code === 'Space') { ev.preventDefault(); if (!ev.repeat && !state.modal) tap(); }
});

// ---------- winding: drag circles around the ball ----------
const drag = { id: null, a: 0, turns: 0, t0: 0 };
let pending = 0;
const TAU = Math.PI * 2;
function local(ev) { const r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
function overBall(p) { const b = scene.ball(); return !!b && Math.hypot(p.x - b.x, p.y - b.y) <= b.r * 1.25 + 24; }
// Share of a turn a pointer move earns: big circles around the ball count fully, tiny scribbles less.
function credit(dist, b) {
  const full = RULES.windRadius * Math.max(b.r, RULES.windMinRadius);
  return Math.min(1, Math.max(RULES.windMinCredit, dist / full));
}
// Winding across the knot unties it (checks a few points along the move, so fast circles count).
function sweepKnot(p0, p1) {
  const g = state.game; if (!g.knot || state.modal) return;
  for (let i = 1; i <= 4; i++) {
    const k = scene.knotAt(p0.x + (p1.x - p0.x) * i / 4, p0.y + (p1.y - p0.y) * i / 4, g);
    if (k != null) { g.untie(k); return; }
  }
}
canvas.addEventListener('pointerdown', (ev) => {
  if (state.phase !== 'play' || state.game.done || ev.button > 0) return;
  const p = local(ev);
  const k = scene.knotAt(p.x, p.y, state.game);
  if (k != null && !overBall(p)) { ev.preventDefault(); state.game.untie(k); return; }
  if (k != null) state.game.untie(k); // a press on the knot unties it and still starts a wind
  if (!overBall(p)) return;
  ev.preventDefault();
  try { canvas.setPointerCapture(ev.pointerId); } catch { /* synthetic pointer */ }
  const b = scene.ball();
  scene.pointer?.(p.x, p.y);
  Object.assign(drag, { id: ev.pointerId, a: Math.atan2(p.y - b.y, p.x - b.x), turns: 0, t0: performance.now(), p, untied: k != null });
  canvas.classList.add('grabbing'); ui.dragging = true;
});
canvas.addEventListener('pointermove', (ev) => {
  const p = local(ev);
  if (drag.id === ev.pointerId) {
    scene.pointer?.(p.x, p.y);
    sweepKnot(drag.p, p); drag.p = p;
    const b = scene.ball(); const dist = Math.hypot(p.x - b.x, p.y - b.y);
    if (dist < 6) return; // the angle is noise right at the centre
    const a = Math.atan2(p.y - b.y, p.x - b.x);
    let d = a - drag.a;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    drag.a = a;
    const t = Math.abs(d) / TAU;
    drag.turns += t; pending += t * credit(dist, b);
    return;
  }
  if (state.phase !== 'play' || state.game.done) { canvas.classList.remove('grab', 'knot'); return; }
  const knot = scene.knotAt(p.x, p.y, state.game) != null;
  canvas.classList.toggle('knot', knot);
  canvas.classList.toggle('grab', !knot && overBall(p));
});
function endDrag(ev) {
  if (drag.id !== ev.pointerId) return;
  if (ev.type === 'pointerup' && !drag.untied && drag.turns < 0.08 && performance.now() - drag.t0 < 450) tap();
  drag.id = null; ui.dragging = false;
  canvas.classList.remove('grabbing');
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
// Called every frame: wind the turns the pointer produced, at most MAX_TPS turns per second.
function flushWind(dt) {
  if (pending <= 0) return;
  const take = Math.min(pending, MAX_TPS * Math.max(dt, 1 / 240));
  pending = Math.min(pending - take, 1); // a fast flick still counts once, never more
  if (state.phase !== 'play' || state.game.done) { pending = 0; return; }
  state.game.wind(take); scene.spin(take); state.windTurns += take;
}

// ---------- layout ----------
const fit = () => scene.resize();
new ResizeObserver(fit).observe($('stageWrap'));
window.addEventListener('resize', fit);

// ---------- loop ----------
function dispatch(ev) { const g = state.game; scene.handle(ev, g); sound.handle(ev, g); ui.handle(ev, g); }
// Step the game by `sec` seconds of game time (60 steps a second), then draw the panels once.
function advance(sec) {
  const n = Math.round(Math.max(0, sec) * 60);
  state.game.holdKnots = !!state.modal;
  for (let i = 0; i < n; i++) { state.game.step(STEP); const ev = state.game.drain(); if (ev.length) dispatch(ev); }
  ui.refresh();
}
// After the tab slept (no animation frames): up to 30 s are played live, the rest pays as time away.
function catchUp(sec) {
  const live = Math.min(sec, 30);
  advance(live);
  if (sec - live > 0) {
    const r = state.game.applyOffline(sec - live);
    dispatch(state.game.drain());
    if (sec > 60 && r.yarn > 0 && !state.modal) ui.showAway({ ...r, away: sec });
  }
}

let last = performance.now(); let acc = 0; let lastUi = 0; let lastSave = performance.now(); let lastModal = null;
function frame(now) {
  requestAnimationFrame(frame); // first, so one bad frame never stops the game
  let dt = (now - last) / 1000; last = now;
  if (dt > 2 && !manual && state.phase === 'play') { catchUp(dt); dt = 0; }
  dt = Math.min(dt, 0.25);
  flushWind(dt);
  state.game.holdKnots = !!state.modal; // knots wait while a window covers the ball
  if (!manual && state.phase === 'play') {
    acc += dt;
    while (acc >= STEP) { acc -= STEP; state.game.step(STEP); }
  }
  const g = state.game;
  const ev = g.drain();
  dispatch(ev);
  sound.update(dt, g);
  ui.refreshMomentum();
  if (now - lastUi > 100) { lastUi = now; ui.refresh(); }
  if (now - lastSave > 10000) { lastSave = now; save(); }
  if (state.modal !== lastModal) { if (state.modal === 'away') sound.ui('open'); lastModal = state.modal; }
  scene.update(dt, g);
  scene.draw(g);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
window.addEventListener('pagehide', save);

// ---------- boot ----------
await document.fonts.ready;
syncAudioUi();
const opening = loadSave();
fit();
ui.refresh();
if (state.phase === 'title') ui.showTitle(); else showOpening(opening);
requestAnimationFrame(frame);

// Hooks for the browser smoke test (tests/smoke.mjs). Keep these.
window.__pw = { state, game: () => state.game, advance, save, load, wipe, scene, sound, ui, start, tap };
document.body.dataset.ready = '1';
