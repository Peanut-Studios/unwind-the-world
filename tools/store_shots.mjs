// Store page screenshots for itch.io (itch/screenshots/*.jpg, 1920x1080).
// The playtest bot plays real saves in Node (Earth, Candy Planet, The Moon), the page loads
// each save, the real mouse winds a few circles and the shot is taken. Run after art or UI changes:
//   node tools/store_shots.mjs        (needs playwright, like tests/smoke.mjs)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
import { Game } from '../game/js/logic.js';
import { Bot, apply } from '../game/js/bot.js';
import { SAVE_KEY } from '../game/js/data.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = 'itch/screenshots';

// Play with the bot until `until(g)` is true (or the world is done and `stopAtDone`).
function play(g, bot, until, maxSec = 6 * 3600, dt = 0.25) {
  const end = g.time + maxSec;
  while (g.time < end && !until(g)) {
    g.step(dt);
    for (const a of bot.decide(g, dt)) apply(g, a);
    g.drain();
  }
  if (!until(g)) throw new Error('the bot never reached the shot');
  return g;
}
const frac = (g) => 1 - g.layerLeft() / g.layerLength(g.layer);
const g = new Game(7); const bot = new Bot({ seed: 7 });
const shots = [];
const snap = (name, opts = {}) => shots.push({ name, save: g.toSave(Date.now()), ...opts });

play(g, bot, (x) => x.worldTime > 150);
snap('1-earth-meadow-knot', { knot: 'frenzy' });
play(g, bot, (x) => x.layer === 2 && frac(x) > 0.4);
snap('2-earth-bedrock-tweed', { wind: 3 });
// the bot picks its heirloom as soon as it can: take that shot from the finished world
play(g, bot, (x) => x.done);
snap('5-heirloom-choice', { heirloom: true });
play(g, bot, (x) => x.world === 1 && x.layer === 1 && frac(x) > 0.05);
snap('3-candy-planet-licorice', { banner: true, knot: 'bundle' });
play(g, bot, (x) => x.world === 2 && x.layer === 3 && frac(x) > 0.3);
snap('4-the-moon-moonrock', { wind: 3, frenzy: true });
console.log(shots.map((s) => `${s.name}: world ${s.save.world + 1}`).join('\n'));

const server = await serve('game');
const base = `http://127.0.0.1:${server.address().port}/?manual`;
const browser = await chromium.launch();
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.rmSync(`${OUT}/${f}`);
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [SAVE_KEY, JSON.stringify(s.save)]);
  await page.goto(base);
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  if (s.heirloom) {
    // reknit by hand so the heirloom card shows
    await page.locator('[data-act="reknit"]:visible').first().click().catch(() => {});
    await page.waitForTimeout(400);
  } else {
    await page.evaluate(() => { const pw = window.__pw; if (pw.state.modal && pw.state.modal !== 'heirloom') pw.ui.closeModal(); pw.advance(1); });
    for (let w = 0; w < (s.wind || 1); w++) await wind(page);
    if (s.frenzy) await page.evaluate(() => { const g = window.__pw.game(); g.spawnKnot(); g.knot.kind = 'frenzy'; g.untie(g.knot.id); window.__pw.advance(0.2); });
    if (s.knot) await page.evaluate((kind) => { const g = window.__pw.game(); g.spawnKnot(); g.knot.kind = kind; g.knot.u = 0.35; g.knot.v = -0.3; window.__pw.advance(0.3); }, s.knot);
    if (s.banner) await page.evaluate(() => { const pw = window.__pw; pw.ui.layerBanner(pw.game().layer); });
    await page.waitForTimeout(s.banner ? 900 : 300);
  }
  await page.screenshot({ path: `${OUT}/${s.name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(`${s.name}.jpg${errors.length ? ` ERRORS: ${errors.join(' | ')}` : ''}`);
  await page.close();
}
await browser.close(); server.close();

// Wind two big circles with the real mouse (builds momentum, shows the ring and floaters).
async function wind(page) {
  const b = await page.evaluate(() => {
    const r = document.getElementById('scene').getBoundingClientRect(); const ball = window.__pw.scene.ball();
    return { x: r.left + ball.x, y: r.top + ball.y, r: ball.r };
  });
  const rad = Math.max(b.r * 0.9, 104);
  await page.mouse.move(b.x + rad, b.y); await page.mouse.down();
  for (let i = 1; i <= 24; i++) {
    const a = (i / 12) * Math.PI * 2;
    await page.mouse.move(b.x + Math.cos(a) * rad, b.y + Math.sin(a) * rad);
    await page.evaluate(() => window.__pw.advance(1 / 12));
  }
  await page.mouse.up();
}
