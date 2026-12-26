// Browser smoke test: serves the game and lets the playtest bot (game/js/bot.js) unwind a
// whole world by using the real interface: it winds by dragging real circles around the
// ball, clicks the real shop buttons, clicks knots on the canvas, closes the modals and
// knits a new world. Then it checks save + offline progress and the settings, fails on any
// script error, and saves screenshots to build/screens.
// The test drives the game clock itself (?manual + __pw.advance), so slow software
// rendering on CI plays exactly the same game as a fast desktop.
// Run: node tests/smoke.mjs [dir]   (dir defaults to game/; verify.sh passes build/web)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from '../tools/serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const dir = process.argv[2] || 'game';
const OUT = 'build/screens';
const CAP_MS = 9 * 60 * 1000; // hard cap on real time for the bot's world
fs.mkdirSync(OUT, { recursive: true });

const server = await serve(dir);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (e) => { errors.push(String(e)); console.log(`page error: ${(e.stack || String(e)).split('\n').slice(0, 4).join(' / ')}`); });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
const failures = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };
const shot = (name) => page.screenshot({ path: `${OUT}/${name}` });
const CLICK = { timeout: 4000 };

// What the test needs from the game, in one round trip.
const st = () => page.evaluate(() => {
  const g = window.__pw.game();
  return {
    phase: window.__pw.state.phase, modal: window.__pw.state.modal ?? null,
    world: g.world, worldTime: g.worldTime, layer: g.layer, done: g.done, yarn: g.yarn, worldYarn: g.worldYarn,
    unwound: g.unwound, turns: g.turns, knot: g.knot ? { ...g.knot } : null, knotsUntied: g.knotsUntied,
    cats: { ...g.cats }, projects: [...g.projects], kinds: Object.values(g.cats).filter((n) => n > 0).length,
  };
});

// Is a visible button for this selector on the page?
const visible = (sel) => page.locator(`${sel}:visible`).count().then((c) => c > 0);

// Drag `turns` circles around the ball with the real mouse, starting inside the ball.
async function windDrag(turns = 2, stepsPerTurn = 12) {
  const b = await page.evaluate(() => {
    const r = document.getElementById('scene').getBoundingClientRect();
    const ball = window.__pw.scene.ball();
    return { x: r.left + ball.x, y: r.top + ball.y, r: ball.r };
  });
  // Big circles count in full (small scribbles earn less): at least 0.7 x max(r, 140) px.
  const rad = Math.max(b.r * 0.9, 104);
  await page.mouse.move(b.x + rad, b.y);
  await page.mouse.down();
  const steps = Math.round(turns * stepsPerTurn);
  for (let i = 1; i <= steps; i++) {
    const a = (i / stepsPerTurn) * Math.PI * 2;
    await page.mouse.move(b.x + Math.cos(a) * rad, b.y + Math.sin(a) * rad);
  }
  await page.mouse.up();
}

// Click the knot on the canvas where the scene draws it.
async function clickKnot() {
  const p = await page.evaluate(() => {
    const r = document.getElementById('scene').getBoundingClientRect();
    const k = window.__pw.scene.knotScreen(window.__pw.game());
    return k ? { x: r.left + k.x, y: r.top + k.y } : null;
  });
  if (p) await page.mouse.click(p.x, p.y);
  return !!p;
}

// Close any open modal that offers [data-act="close"]; on the heirloom card, pick the first heirloom.
const seenModals = new Set();
async function closeModal() {
  const m = await page.evaluate(() => window.__pw.state.modal);
  if (m) seenModals.add(m);
  const h = page.locator('[data-heirloom]:visible');
  if (await h.count()) { await h.first().click(CLICK); return true; }
  const loc = page.locator('[data-act="close"]:visible');
  if (await loc.count()) { await loc.first().click(CLICK); return true; }
  return false;
}

// Wind one circle that passes straight over the knot, starting on the far side of the ball.
async function windAcrossKnot() {
  const p = await page.evaluate(() => {
    const r = document.getElementById('scene').getBoundingClientRect();
    const k = window.__pw.scene.knotScreen(window.__pw.game()); const b = window.__pw.scene.ball();
    return k ? { x: r.left + b.x, y: r.top + b.y, kx: r.left + k.x, ky: r.top + k.y } : null;
  });
  if (!p) return false;
  const a0 = Math.atan2(p.ky - p.y, p.kx - p.x); const rad = Math.hypot(p.kx - p.x, p.ky - p.y);
  const start = a0 + Math.PI; // opposite the knot
  await page.mouse.move(p.x + Math.cos(start) * rad, p.y + Math.sin(start) * rad);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) { const a = start + (i / 16) * Math.PI * 2; await page.mouse.move(p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad); }
  await page.mouse.up();
  return true;
}

// Advance the clock up to `sec` game seconds, stopping early when a knot appears, a modal
// opens or the world is done (so the bot can react like a player would).
const advance = (sec) => page.evaluate((n) => {
  const pw = window.__pw;
  const k0 = pw.game().knot ? pw.game().knot.id : null;
  let t = 0;
  while (t < n) {
    const d = Math.min(1, n - t);
    pw.advance(d); t += d;
    const g = pw.game();
    if (pw.state.modal || g.done || (g.knot && g.knot.id !== k0)) break;
  }
  return t;
}, sec);

// Ask the in-page bot for its next buy and click the real button. Returns true if bought.
const clicks = { cat: 0, project: 0, knot: 0, dragKnot: 0, failed: 0 };
const catKindsClicked = new Set();
async function buyOnce() {
  const b = await page.evaluate(() => { const x = window.__bot.bestBuy(window.__pw.game()); return x ? { type: x.type, id: x.id } : null; });
  if (!b) return false;
  // Late in a world the bot wants dozens of the same cat: the x10 button saves clicks.
  const n10 = b.type === 'buyCat' && (await page.evaluate((id) => window.__pw.game().maxBuy(id) >= 10, b.id));
  const sel = b.type === 'buyCat' ? `[data-cat="${b.id}"][data-n="${n10 ? 10 : 1}"]` : `[data-project="${b.id}"]`;
  const before = await page.evaluate(() => { const g = window.__pw.game(); return Object.values(g.cats).reduce((a, n) => a + n, 0) + g.projects.length; });
  try {
    await page.locator(`${sel}:not([disabled])`).first().click(CLICK);
  } catch (e) {
    clicks.failed += 1;
    console.log(`click failed for ${sel}: ${String(e).split('\n')[0]}`);
    if (clicks.failed > 25) throw new Error('too many failed clicks');
    return false;
  }
  const after = await page.evaluate(() => { const g = window.__pw.game(); return Object.values(g.cats).reduce((a, n) => a + n, 0) + g.projects.length; });
  if (after <= before) return false;
  if (b.type === 'buyCat') { clicks.cat += 1; catKindsClicked.add(b.id); } else clicks.project += 1;
  return true;
}

try {
  await page.goto(`${base}?seed=4242&manual`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* fresh start */ } });
  await page.waitForTimeout(500);
  await shot('1-title.png');
  check(await visible('[data-act="start"]'), 'the title screen offers a start button');
  await page.click('[data-act="start"]', CLICK);
  await page.waitForFunction(() => window.__pw.state.phase === 'play');
  await page.evaluate(async () => { const m = await import('./js/bot.js'); window.__bot = new m.Bot({ seed: 4242 }); });

  const t0 = Date.now();
  const shots = {};
  let dragTurns = 0; let drags = 0; let iter = 0;
  let s = await st();
  while (Date.now() - t0 < CAP_MS) {
    iter += 1;
    s = await st();
    if (s.done) break;
    if (s.modal) { if (!(await closeModal())) await page.waitForTimeout(100); continue; }
    // A knot: click it on the canvas.
    if (s.knot) {
      if (!shots.knot) { await shot('4-knot.png'); shots.knot = true; }
      // The first few knots: wind across them (that unties them too); later ones: click.
      if (clicks.dragKnot < 2 && (await windAcrossKnot())) {
        const after = await st();
        if (after.knotsUntied > s.knotsUntied) clicks.dragKnot += 1;
        else { await clickKnot(); const a2 = await st(); if (a2.knotsUntied > s.knotsUntied) clicks.knot += 1; }
        continue;
      }
      if (await clickKnot()) {
        const after = await st();
        if (after.knotsUntied > s.knotsUntied) clicks.knot += 1;
        else if (after.knot && after.knot.id === s.knot.id) await advance(0.5); // missed: let the clock move on
      }
      continue;
    }
    // Wind two turns by dragging real circles.
    await windDrag(2);
    const w = await st();
    dragTurns += Math.max(0, w.turns - s.turns); drags += 1;
    // Buy what the bot wants, by clicking.
    for (let i = 0; i < 25 && (await buyOnce()); i++) { /* keep buying */ }
    s = await st();
    if (!shots.early && s.worldTime >= 60) { await shot('2-early.png'); shots.early = true; }
    if (!shots.mid && s.layer >= 1 && s.layer <= 2 && s.kinds >= 3 && s.projects.length >= 3) { await page.waitForTimeout(200); await shot('3-mid.png'); shots.mid = true; }
    if (iter % 40 === 0) console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s real: ${Math.round(s.worldTime)}s game, layer ${s.layer + 1}, ${s.kinds} cat kinds, ${s.projects.length} projects, knots ${s.knotsUntied}`);
    // Let the clock run: short steps early (screenshots), longer later. advance() stops early
    // for knots and modals, so long steps never skip a knot.
    await advance(s.worldTime < 300 ? 8 : s.worldTime < 1200 ? 20 : 40);
  }
  s = await st();
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`smoke: world 1 ${s.done ? 'unwound' : 'NOT unwound'} in ${Math.round(s.worldTime)} s game / ${secs} s real; layer ${s.layer + 1}; ${drags} drags (${dragTurns.toFixed(1)} turns); clicks ${JSON.stringify(clicks)}; cats ${JSON.stringify(s.cats)}; ${s.projects.length} projects`);
  check(s.done, 'the bot unwound a whole world through the real interface');
  check(drags > 0 && dragTurns > 0, `dragging circles around the ball winds it (${dragTurns.toFixed(1)} turns from ${drags} drags)`);
  check(catKindsClicked.size >= 5, `the bot bought at least 5 cat kinds by clicking (${catKindsClicked.size})`);
  check(clicks.project >= 5, `the bot bought projects by clicking (${clicks.project})`);
  check(clicks.knot >= 1, `a knot was untied by clicking it on the canvas (${clicks.knot})`);
  check(clicks.dragKnot >= 1, `winding across a knot unties it (${clicks.dragKnot})`);
  check(!seenModals.has('layer'), 'no window pops up for a new layer (a banner shows instead)');

  // The world-done modal: screenshot, then knit a new world.
  await page.locator('[data-act="reknit"]:visible').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(400);
  await shot('5-done.png');
  await page.locator('[data-act="reknit"]:visible').first().click(CLICK);
  await page.waitForFunction(() => window.__pw.game().world === 1 && !window.__pw.game().done);
  // Keep an heirloom: three cards, click one.
  await page.locator('[data-heirloom]:visible').first().waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(400);
  await shot('5b-heirloom.png');
  check((await page.locator('[data-heirloom]:visible').count()) === 3, 'a finished world offers three heirlooms');
  await page.locator('[data-heirloom]:visible').first().click(CLICK);
  await page.waitForFunction(() => window.__pw.game().pendingPicks === 0 && !window.__pw.state.modal);
  s = await st();
  const w2 = await page.evaluate(() => ({ id: window.__pw.game().worldInfo().id, heir: Object.keys(window.__pw.game().heirlooms).length }));
  check(s.world === 1 && s.cats.kitten >= 1 && s.projects.length === 0 && w2.heir === 1, 'Knit a new world starts world 2 with an heirloom kept');
  check(w2.id === 'candy', `world 2 is a new planet (${w2.id})`);
  // Play world 2 for a few minutes of game time.
  for (let i = 0; i < 20; i++) {
    s = await st();
    if (s.modal) { await closeModal(); continue; }
    if (s.knot) { await clickKnot(); continue; }
    await windDrag(2);
    for (let k = 0; k < 10 && (await buyOnce()); k++) { /* keep buying */ }
    await advance(8);
  }
  if ((await st()).modal) await closeModal();
  await page.waitForTimeout(300);
  await shot('6-world2.png');

  // Save, pretend three hours pass, reload: the away card shows and Yarn grew.
  await page.evaluate(() => window.__pw.save());
  const key = await page.evaluate(async () => (await import('./js/data.js')).SAVE_KEY);
  const raw = await page.evaluate((k) => localStorage.getItem(k), key);
  const saved = raw ? JSON.parse(raw) : null;
  check(!!saved && saved.world === 1, 'a save exists in localStorage');
  if (saved) {
    const before = { yarn: saved.yarn, unwound: saved.unwound, cats: saved.cats, projects: saved.projects };
    saved.savedAt -= 3 * 3600 * 1000;
    // Write the aged save before the next page's scripts run (the old page saves again on pagehide).
    await page.addInitScript(([k, v]) => {
      if (!sessionStorage.getItem('smoke-aged')) { localStorage.setItem(k, v); sessionStorage.setItem('smoke-aged', '1'); }
    }, [key, JSON.stringify(saved)]);
    await page.goto(`${base}?seed=4242`);
    await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
    await page.waitForTimeout(300);
    if (await visible('[data-act="start"]')) await page.click('[data-act="start"]', CLICK);
    await page.locator('[data-act="close"]:visible').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(400);
    await shot('7-away.png');
    const l = await st();
    console.log(`save/load: Yarn ${before.yarn.toFixed(1)} -> ${l.yarn.toFixed(1)}, unwound ${before.unwound.toFixed(1)} -> ${l.unwound.toFixed(1)}`);
    check(l.world === 1 && Object.keys(before.cats).every((id) => l.cats[id] === before.cats[id]) && l.projects.join() === before.projects.join(), 'reloading restores the world, cats and projects');
    check(l.yarn > before.yarn && l.unwound > before.unwound, 'three hours away pay offline Yarn, shown on the away card');
    await closeModal();
  }

  // itch.io draws its own buttons over the top-right and bottom-right corners: nothing clickable there.
  const covered = await page.evaluate(() => {
    const hit = [];
    for (const [x0, x1, y0, y1] of [[1140, 1280, 0, 100], [1216, 1280, 656, 720]]) {
      for (let x = x0; x < x1; x += 8) for (let y = y0; y < y1; y += 8) {
        for (const el of document.elementsFromPoint(x, y)) {
          if (el.closest('button, a, input, [data-act], [data-cat], [data-project], [data-heirloom]')) { hit.push(`${x},${y} ${el.tagName}`); break; }
        }
      }
    }
    return hit;
  });
  check(covered.length === 0, `nothing clickable under itch.io's corner buttons${covered.length ? ` (${covered.slice(0, 3).join('; ')})` : ''}`);

  // Settings.
  await page.click('[data-act="settings"]', CLICK);
  await page.locator('[data-act="close"]:visible').first().waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(300);
  await shot('8-settings.png');
  check(await visible('[data-act="wipe"]'), 'settings offer wiping the save');
  await closeModal();
  await page.waitForTimeout(200);
  check(!(await page.evaluate(() => window.__pw.state.modal)), 'settings close again');
} catch (e) {
  failures.push(String(e));
  console.log(`FAIL ${e}`);
  await shot('error.png').catch(() => {});
}
check(errors.length === 0, `no script errors${errors.length ? `: ${errors.slice(0, 8).join(' | ')}` : ''}`);
await browser.close();
server.close();
if (failures.length) { console.log('SMOKE FAIL'); process.exit(1); }
console.log(`SMOKE PASS (screenshots in ${OUT}/)`);
