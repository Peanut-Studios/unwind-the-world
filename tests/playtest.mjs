// Automated playtest. Run: node tests/playtest.mjs
// Rule checks on the pure logic (data.js, logic.js), then the playtest bot (bot.js)
// plays whole worlds. Exit code 0 = pass, 1 = fail. Update the bot when the mechanic
// changes; never delete checks to make it pass.
import { RULES, LAYERS, CATS, PROJECTS, WORLDS, HEIRLOOMS } from '../game/js/data.js';
import { Game, fmt, fmtMeters, fmtTime, CAT_BY_ID, PROJECT_BY_ID } from '../game/js/logic.js';
import { Bot, apply } from '../game/js/bot.js';

const failures = [];
function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}
const near = (a, b, rel = 1e-9, abs = 1e-9) => Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)));
const types = (evs) => evs.map((e) => e.type);
const n = (x, d = 2) => Number(x).toFixed(d);

// ---------------------------------------------------------------- rules
function checkStart() {
  const g = new Game(1);
  check(g.cats.kitten === 1 && CATS.every((c) => c.id === 'kitten' || g.cats[c.id] === 0), 'a new game starts with exactly 1 kitten');
  check(g.yarn === 0 && g.unwound === 0 && g.layer === 0 && !g.done && g.world === 0, 'a new game starts with 0 Yarn on layer 1 of world 1');
}

function checkWinding() {
  const g = new Game(1);
  const m = g.wind(1);
  check(near(m, g.metersPerTurn()) && m > 0, `wind(1) pulls metersPerTurn() (${n(m)} m)`);
  check(near(g.unwound, m) && near(g.yarn, m * LAYERS[0].value) && near(g.yarn, m * g.yarnPerMeter()), 'wind earns Yarn at yarnPerMeter');
  check(types(g.drain()).includes('wind'), 'wind emits a wind event');
  check(near(g.momentum, RULES.momentumPerTurn), `momentum rises by momentumPerTurn per turn (${n(g.momentum)})`);
  const base = RULES.windPerTurn * g.windMult();
  check(g.momentumMult() > 1 && near(g.metersPerTurn(), base * g.momentumMult()), 'momentum multiplies winding');
  for (let i = 0; i < 20; i++) g.wind(1);
  check(g.momentum === 1 && near(g.momentumMult(), RULES.momentumMax), `full momentum winds ${RULES.momentumMax}x`);
  const before = g.momentum;
  g.step(RULES.momentumGrace * 0.8);
  check(g.momentum === before, 'momentum holds during the grace period');
  g.step(RULES.momentumGrace * 0.4 + 0.2);
  check(g.momentum < before, `momentum decays after the grace (${n(g.momentum)})`);
  g.step(30);
  check(g.momentum === 0 && near(g.metersPerTurn(), base), 'momentum fades to zero when you stop');

  const t = new Game(1);
  const tm = t.tap();
  check(tm > 0 && near(tm, RULES.tapTurns * t.metersPerTurn()) && near(t.turns, RULES.tapTurns), `tap() pulls tapTurns worth (${n(tm, 3)} m)`);
  check(types(t.drain()).includes('tap'), 'tap emits a tap event');
  check(new Game(1).wind(0) === 0 && new Game(1).wind(-3) === 0, 'winding zero or negative turns does nothing');
}

function checkCats() {
  const g = new Game(1);
  g.yarn = 1000;
  const cost1 = g.catCost('kitten', 1);
  check(g.buyCat('kitten', 1) && g.cats.kitten === 2 && near(g.yarn, 1000 - cost1), `buying a kitten spends catCost (${cost1})`);
  const cost2 = g.catCost('kitten', 1);
  check(Math.abs(cost2 - cost1 * RULES.costGrowth) <= 1, `the next kitten costs 15% more (${cost1} -> ${cost2})`);
  const ev = g.drain().find((e) => e.type === 'buyCat');
  check(ev && ev.id === 'kitten' && ev.n === 1 && ev.cost === cost1 && ev.first === false, 'buyCat emits {id, n, first, cost}');

  const h = new Game(1);
  h.yarn = 1e7;
  const ten = h.catCost('tabby', 10);
  let sum = 0;
  for (let i = 0; i < 10; i++) { const c = h.catCost('tabby', 1); sum += c; h.buyCat('tabby', 1); }
  check(Math.abs(ten - sum) <= 10, `catCost(id, 10) equals 10 single buys (${ten} vs ${sum})`);
  check(h.drain().filter((e) => e.type === 'buyCat')[0].first === true, 'the first cat of a kind is flagged first');

  for (const [id, yarn] of [['tabby', 12345], ['kitten', 999], ['chonk', 1e6], ['siamese', 5e4]]) {
    const k = new Game(1); k.yarn = yarn;
    const mb = k.maxBuy(id);
    const ok = mb >= 0 && (mb === 0 || k.catCost(id, mb) <= yarn) && k.catCost(id, mb + 1) > yarn;
    check(ok, `maxBuy(${id}) with ${yarn} Yarn = ${mb}: affordable, and ${mb + 1} is not`);
  }
  const k = new Game(1); k.yarn = 12345;
  const mb = k.maxBuy('tabby');
  check(k.buyCat('tabby', mb) && k.cats.tabby === mb && k.yarn >= 0, 'buying maxBuy cats works');

  const poor = new Game(1); poor.yarn = 10;
  check(!poor.buyCat('tabby', 1) && poor.cats.tabby === 0 && poor.yarn === 10, 'cannot buy a cat with too little Yarn');
  check(!poor.buyCat('nope', 1) && !poor.buyCat('kitten', 0), 'unknown cat ids and n < 1 are refused');

  const r = new Game(1);
  const sphynx = CAT_BY_ID.sphynx;
  check(!r.seen.sphynx, 'expensive cats start hidden');
  r.earn(sphynx.cost * 0.41);
  check(r.seen.sphynx && r.drain().some((e) => e.type === 'reveal' && e.id === 'sphynx'), 'a cat is revealed at 40% of its price earned');

  const c = new Game(1);
  c.cats.tabby = 10;
  check(near(c.rate(), CAT_BY_ID.kitten.rate + 10 * CAT_BY_ID.tabby.rate * 2), 'cats pull rate() meters per second (10 Tabbies have doubled once)');
  const u0 = c.unwound; c.step(2);
  check(near(c.unwound - u0, c.rate() * 2), 'cats pull rate() x dt on step');
}

function checkProjects() {
  const g = new Game(1);
  g.yarn = 1e9;
  check(!g.needMet(PROJECT_BY_ID.mittens) && !g.buyProject('mittens'), 'a project with an unmet need cannot be bought');
  check(!g.shopProjects().some((p) => p.id === 'mittens'), 'the shop hides projects whose need is not met');
  g.cats.kitten = 5;
  const kr = g.catRate('kitten');
  check(g.buyProject('mittens') && near(g.catRate('kitten'), kr * PROJECT_BY_ID.mittens.effect.x), `cat x${PROJECT_BY_ID.mittens.effect.x} (Kitten Mittens) multiplies that cat's catRate`);
  check(g.drain().some((e) => e.type === 'project' && e.id === 'mittens' && e.wear === 'kitten'), 'buying a project emits {id, wear}');
  check(!g.buyProject('mittens') && g.has('mittens'), 'a project can only be bought once');
  const y = g.yarn;
  check(!new Game(1).buyProject('needles') && g.yarn === y, 'cannot buy a project with too little Yarn');

  const w = new Game(1); w.yarn = 1e9;
  const mpt = w.metersPerTurn();
  w.buyProject('needles');
  check(w.momentum === 0 && near(w.metersPerTurn(), mpt * 2), 'wind x2 (Knitting Needles) doubles metersPerTurn at zero momentum');

  const v = new Game(1); v.yarn = 1e9;
  const ypm = v.yarnPerMeter();
  v.buyProject('spinwheel');
  check(near(v.yarnPerMeter(), ypm * PROJECT_BY_ID.spinwheel.effect.x), `value x${PROJECT_BY_ID.spinwheel.effect.x} (Spinning Wheel) multiplies yarnPerMeter`);

  const f = new Game(1); f.yarn = 1e9; f.cats.tabby = 10;
  const base = f.metersPerTurn();
  f.buyProject('circular');
  check(near(f.metersPerTurn(), base + 0.05 * f.rate(true)), 'windFromRate (Circular Needles) adds 5% of the cats\' rate to each turn');

  const m = new Game(1); m.yarn = 1e9;
  m.buyProject('winder');
  check(m.momentumMax() === RULES.momentumMax + 1, `momentum (Ball Winder) raises momentumMax to ${m.momentumMax()}`);

  const o = new Game(1); o.yarn = 1e9;
  const off0 = o.offline();
  check(off0.hours === RULES.offlineHours && off0.pct === RULES.offlinePct, `base offline: ${off0.hours} h at ${off0.pct * 100}%`);
  o.buyProject('catbed');
  check(o.offline().hours === 8 && o.offline().pct === 0.5, 'offline (Cat Bed) raises the cap to 8 h');
  o.buyProject('heated');
  check(o.offline().hours === 12 && o.offline().pct === 1, 'offline (Heated Blanket) pays 100% for 12 h');

  const a = new Game(1); a.yarn = 1e9; a.cats.tabby = 3;
  const tr = a.rate();
  a.buyProject('catnip');
  check(near(a.rate(), tr * PROJECT_BY_ID.catnip.effect.x), 'allCats (Catnip Pouch) multiplies every cat');
  const kn = new Game(1); kn.yarn = 1e9;
  kn.buyProject('laser'); kn.buyProject('feather');
  check(kn.knotRateMult() === 1.6 && kn.knotRewardMult() === 1.5, 'knotRate and knotReward projects apply');
}

function checkLayers() {
  const g = new Game(1);
  g.unwound = g.layerStart(1) - 0.5;
  g.wind(1); // pulls more than 0.5 m
  const ev = g.drain();
  const lay = ev.filter((e) => e.type === 'layer');
  check(lay.length === 1 && lay[0].index === 1 && g.layer === 1, 'pulling across a layer boundary emits a layer event');
  check(g.yarnPerMeter() === LAYERS[1].value, `the new layer pays ${LAYERS[1].value} Yarn per meter`);
  const m = ev.find((e) => e.type === 'wind').meters;
  check(near(g.yarn, 0.5 * LAYERS[0].value + (m - 0.5) * LAYERS[1].value, 1e-6), 'a pull across a boundary pays each layer its own value');

  const h = new Game(1);
  h.cats.cosmic = 1000; // one huge offline pull
  const r = h.applyOffline(2 * 3600);
  const idx = h.drain().filter((e) => e.type === 'layer').map((e) => e.index);
  check(idx.length >= 3 && idx.every((v, i) => v === i + 1) && h.layer === idx[idx.length - 1], `one huge pull crosses several layers at once (${idx.join(', ')}; ${fmtMeters(r.meters)})`);

  const d = new Game(1);
  d.yarn = 1e15;
  d.unwound = d.worldLength() - 1;
  d.layer = LAYERS.length - 1;
  d.wind(1);
  const de = d.drain();
  check(d.done && de.some((e) => e.type === 'worldDone' && e.world === 0), 'unwinding the last meter emits worldDone and sets done');
  check(d.worldProgress() === 1 && d.remaining() === 0 && d.rate() === 0, 'a finished world has no meters left and the cats stop');
  check(!d.buyCat('kitten', 1) && !d.buyProject('needles') && d.maxBuy('kitten') >= 0, 'nothing can be bought when the world is done');
  check(d.wind(1) === 0 && d.tap() === 0 && d.untie(1) === null, 'winding, tugging and knots stop when the world is done');
  d.step(200);
  check(d.knot === null, 'no knots spawn on a finished world');
}

function checkReknit() {
  const g = new Game(1);
  check(!g.reknit() && g.world === 0, 'cannot reknit an unfinished world');
  const len0 = g.worldLength();
  const kit0 = g.catRate('kitten');
  const wind0 = g.metersPerTurn();
  g.yarn = 1e9; g.cats.tabby = 5; g.buyProject('needles'); g.buyProject('scarf');
  g.unwound = g.worldLength() - 0.1; g.layer = LAYERS.length - 1;
  g.wind(1);
  check(g.done, 'world finished for reknit');
  g.drain();
  check(g.reknit() && g.drain().some((e) => e.type === 'reknit' && e.world === 1), 'reknit after a finished world emits reknit');
  check(g.world === 1 && !g.done && g.layer === 0 && g.unwound === 0 && g.worldTime === 0, 'reknit starts world 2 from the outside');
  check(g.cats.kitten === 1 && CATS.every((c) => c.id === 'kitten' || g.cats[c.id] === 0), 'reknit resets the cats to one kitten');
  check(g.projects.length === 0 && g.yarn === 0, 'reknit resets projects and Yarn');
  check(near(g.worldLength(), len0 * RULES.worldGrowth), `the new world is ${RULES.worldGrowth}x longer`);
  check(near(g.catRate('kitten'), kit0 * RULES.worldBonus), `cats pull ${RULES.worldBonus}x after one world`);
  check(g.momentum === 0 && near(g.metersPerTurn(), wind0 * RULES.worldBonus), `winding pulls ${RULES.worldBonus}x after one world`);
}

// Step a game until a knot spawns; returns seconds waited.
function untilKnot(g, dt = 0.05, max = 400) {
  let t = 0;
  while (!g.knot && t < max) { g.step(dt); t += dt; }
  return t;
}

function checkKnots() {
  const [lo, hi] = RULES.knotEvery;
  let okRange = true; const waits = [];
  for (let s = 1; s <= 12; s++) {
    const g = new Game(s);
    const t = untilKnot(g);
    waits.push(t);
    if (!(t >= lo - 0.1 && t <= hi + 0.1)) okRange = false;
    const k = g.knot;
    if (!k || Math.hypot(k.u, k.v) > 1 || !['bundle', 'frenzy'].includes(k.kind)) okRange = false;
  }
  check(okRange, `knots spawn within ${lo} to ${hi} s, on the ball face (${waits.map((w) => w.toFixed(0)).join(' ')})`);

  const fast = new Game(3); fast.yarn = 1e9; fast.buyProject('laser');
  const tf = untilKnot(fast);
  check(tf <= hi / fast.knotRateMult() + 0.1, `Laser Pointer: knots within ${(hi / 1.6).toFixed(0)} s (${tf.toFixed(1)} s)`);

  const e = new Game(5);
  untilKnot(e);
  const id = e.knot.id;
  check(e.drain().some((x) => x.type === 'knotSpawn' && x.id === id), 'a knot emits knotSpawn');
  let life = 0;
  while (e.knot && life < 60) { e.step(0.05); life += 0.05; }
  check(Math.abs(life - RULES.knotLife) < 0.2 && e.drain().some((x) => x.type === 'knotGone' && x.id === id), `an untouched knot slips away after ${RULES.knotLife} s with knotGone (${life.toFixed(2)} s)`);

  // Bundle with cats: pays bundleSeconds of production.
  const b = new Game(7); b.cats.tabby = 10;
  untilKnot(b); b.knot.kind = 'bundle'; b.drain();
  const u0 = b.unwound; const expect = b.rate(true) * RULES.bundleSeconds;
  const res = b.untie(b.knot.id);
  check(res && res.kind === 'bundle' && near(b.unwound - u0, expect, 1e-6) && b.knot === null && b.knotsUntied === 1, `a bundle pays ${RULES.bundleSeconds} s of cat production (${fmtMeters(expect)})`);
  check(b.drain().some((x) => x.type === 'untie' && x.kind === 'bundle' && x.yarn > 0), 'untie emits {kind, meters, yarn}');
  // Bundle without cats: pays bundleMinTurns turns.
  const bt = new Game(7);
  untilKnot(bt); bt.knot.kind = 'bundle'; bt.momentum = 0;
  const minM = RULES.bundleMinTurns * bt.metersPerTurn();
  const ut0 = bt.unwound; bt.untie(bt.knot.id);
  check(near(bt.unwound - ut0, Math.max(minM, bt.rate(true) * RULES.bundleSeconds), 1e-6) && bt.unwound - ut0 >= minM - 1e-9, `a bundle pays at least ${RULES.bundleMinTurns} turns (${fmtMeters(bt.unwound - ut0)})`);

  // Frenzy.
  const f = new Game(9); f.cats.tabby = 4;
  untilKnot(f); f.knot.kind = 'frenzy'; f.drain();
  const base = f.rate();
  f.untie(f.knot.id);
  check(f.frenzy === RULES.frenzySeconds && near(f.rate(), base * RULES.frenzyMult), `a frenzy makes the cats pull ${RULES.frenzyMult}x`);
  let ft = 0; let ended = false;
  while (ft < 30 && !ended) { f.step(0.05); ft += 0.05; ended = f.drain().some((x) => x.type === 'frenzyEnd'); }
  check(ended && Math.abs(ft - RULES.frenzySeconds) < 0.2 && near(f.rate(), base), `the frenzy ends after ${RULES.frenzySeconds} s with frenzyEnd (${ft.toFixed(2)} s)`);

  // Wrong or old ids do nothing.
  const w = new Game(11);
  untilKnot(w);
  const wid = w.knot.id; const wu = w.unwound;
  check(w.untie(wid + 1) === null && w.untie(-1) === null && w.knot && w.knot.id === wid && w.unwound === wu, 'untie with a wrong id does nothing');
  w.untie(wid);
  check(w.untie(wid) === null && w.knotsUntied === 1, 'untie with an old id does nothing');

  // Two seeds, different knot timings.
  const timings = (seed) => { const g = new Game(seed); const out = []; for (let i = 0; i < 5; i++) { out.push(untilKnot(g, 0.25).toFixed(2)); g.untie(); } return out.join(','); };
  check(timings(1) !== timings(2), 'two seeds give different knot timings');
}

function checkOffline() {
  const g = new Game(1); g.cats.tabby = 10;
  const r = g.rate(true); const { pct, hours } = g.offline();
  const res = g.applyOffline(600);
  check(res.seconds === 600 && !res.capped && near(res.meters, r * 600 * pct) && near(g.unwound, res.meters) && res.yarn > 0, `applyOffline(600) pays rate x ${pct * 100}% (${fmtMeters(res.meters)})`);
  const h = new Game(1); h.cats.tabby = 10;
  const res2 = h.applyOffline(hours * 3600 * 3);
  check(res2.capped && res2.seconds === hours * 3600 && near(res2.meters, r * hours * 3600 * pct), `applyOffline caps at ${hours} h and says so`);
  check(new Game(1).applyOffline(0).seconds === 0 && new Game(1).applyOffline(-5).yarn === 0, 'no time away pays nothing');
}

// Run a game with a bot for `seconds`, returns the game.
function runFor(g, bot, seconds, dt = 0.25) {
  const end = g.time + seconds;
  while (g.time < end - 1e-9) {
    g.step(dt);
    for (const a of bot.decide(g, dt)) apply(g, a);
    g.drain();
  }
  return g;
}

function checkSave() {
  const g = new Game(77);
  const bot = new Bot({ seed: 77, untie: false });
  runFor(g, bot, 600);
  while (g.knot || g.frenzy > 0) { g.step(0.25); for (const a of bot.decide(g, 0.25)) apply(g, a); g.drain(); }
  const save = JSON.parse(JSON.stringify(g.toSave(123456)));
  check(save.v === 2 && save.savedAt === 123456, 'toSave records the version and savedAt');
  const l = Game.fromSave(save);
  const same = l && ['time', 'worldTime', 'world', 'yarn', 'lifetimeYarn', 'worldYarn', 'unwound', 'layer', 'turns', 'knotsUntied', 'done', 'seed']
    .every((k) => l[k] === g[k]);
  check(!!same, `save -> JSON -> fromSave keeps the numbers (Yarn ${fmt(g.yarn)}, ${fmtMeters(g.unwound)}, layer ${g.layer + 1})`);
  check(l && CATS.every((c) => l.cats[c.id] === g.cats[c.id]) && JSON.stringify(l.projects) === JSON.stringify(g.projects), `fromSave keeps the cats and projects (${g.projects.length} projects)`);
  check(l && near(l.rate(), g.rate()) && near(l.yarnPerMeter(), g.yarnPerMeter()) && near(l.metersPerTurn() / l.momentumMult(), g.metersPerTurn() / g.momentumMult()), 'a loaded game has the same rates');
  check(l && CATS.every((c) => !!l.seen[c.id] === !!g.seen[c.id]), 'fromSave keeps the revealed cats');
  // Both keep playing for 60 s.
  runFor(g, bot, 60);
  runFor(l, new Bot({ seed: 77, untie: false }), 60);
  const diff = Math.abs(l.worldYarn - g.worldYarn) / Math.max(1, g.worldYarn);
  check(diff < 0.01, `a loaded game continues like the original for 60 s of bot play (Yarn earned ${fmt(g.worldYarn)} vs ${fmt(l.worldYarn)}, ${(diff * 100).toFixed(2)}%)`);
  const bad = [null, undefined, 'garbage', 42, {}, { v: 99 }, { ...save, v: 0 }];
  check(bad.every((x) => Game.fromSave(x) === null), 'fromSave rejects null, garbage and wrong versions');
  const junk = Game.fromSave({ v: 1, yarn: 'lots', cats: { tabby: -3, kitten: 2.7 }, projects: ['needles', 'nope'], layer: 99 });
  check(junk && junk.yarn === 0 && junk.cats.tabby === 0 && junk.cats.kitten === 2 && junk.projects.join() === 'needles' && junk.layer === LAYERS.length - 1, 'fromSave cleans bad fields');
}

function checkUpdate2() {
  // cat milestones
  const m = new Game(1);
  check(m.milestones(9) === 0 && m.milestones(10) === 1 && m.milestones(25) === 2 && m.milestones(300) === 9 && m.milestones(400) === 10, 'milestones at 10, 25, ... 300, then every 100');
  check(m.nextMilestone(0) === 10 && m.nextMilestone(10) === 25 && m.nextMilestone(300) === 400, 'nextMilestone names the next doubling');
  m.cats.tabby = 9; m.yarn = 1e12; const r9 = m.catRate('tabby');
  const gain = m.catGain('tabby');
  m.buyCat('tabby', 1);
  check(near(m.catRate('tabby'), r9 * 2) && m.drain().some((e) => e.type === 'milestone' && e.id === 'tabby' && e.count === 10), 'the 10th Tabby doubles every Tabby and says so');
  check(near(gain, (10 * r9 * 2 - 9 * r9) * m.yarnPerMeter()), 'catGain counts the milestone doubling');
  check(m.bestCat() !== null && CAT_BY_ID[m.bestCat()], 'bestCat names a revealed cat');
  // frenzy winding: the needles' share follows the frenzy
  const f = new Game(1); f.yarn = 1e12; f.cats.tabby = 30; f.buyProject('circular');
  const before = f.metersPerTurn(); f.frenzy = 5;
  check(f.metersPerTurn() > before * 2, `winding in a frenzy pulls more (${fmt(before)} -> ${fmt(f.metersPerTurn())} m a turn)`);
  // flow counts winding
  const w = new Game(1); for (let i = 0; i < 300; i++) { w.wind(1.5 / 60); w.step(1 / 60); }
  check(w.flow > w.yarnRate() * 2 && w.bestFlow >= w.flow * 0.99, `Yarn/s shows winding too (flow ${n(w.flow)} vs cats ${n(w.yarnRate())})`);
  // knots wait while a window is open, and knotValue says what one is worth
  const k = new Game(3); while (!k.knot) k.step(0.5);
  const life = k.knot.life; k.holdKnots = true; for (let i = 0; i < 100; i++) k.step(0.25);
  check(k.knot && k.knot.life === life, 'a knot waits while a window covers the ball');
  k.holdKnots = false;
  const kv = k.knotValue();
  check(kv && (kv.kind === 'frenzy' ? kv.mult === k.frenzyMult() && kv.seconds === k.frenzySeconds() : kv.yarn > 0), 'knotValue tells what the knot is worth');
  // layer countdown
  const l = new Game(1); l.wind(3);
  check(near(l.layerLeft(), l.layerLength(0) - l.unwound), 'layerLeft counts down to the next layer');
  // layers grow evenly enough that a new layer moves: no layer is over 2000x the one before
  check(LAYERS.every((L, i) => i === 0 || L.length / LAYERS[i - 1].length < 2000), 'no layer is over 2000x longer than the one before');
  // worlds and heirlooms
  const g = new Game(5); g.unwound = g.worldLength() - 1; g.layer = LAYERS.length - 1; g.wind(10);
  check(g.done, 'the world can be finished');
  const p0 = g.projectCost('needles'); const c0 = g.catCost('kitten');
  g.reknit();
  check(g.world === 1 && g.worldInfo().id === 'candy' && g.layerInfo(0).name !== LAYERS[0].name && g.layerInfo(0).colors[0] !== LAYERS[0].colors[0], `world 2 is a new planet (${g.worldInfo().name}: ${g.layerInfo(0).name})`);
  check(g.worldInfo().rule && g.worldInfo().ruleText && g.knotRateMult() === 2, 'Candy Planet has its own rule (knots twice as often)');
  check(near(g.projectCost('needles'), p0 * RULES.worldGrowth, 1e-6, 1) && g.catCost('kitten') > c0, 'prices grow with the world');
  check(g.pendingPicks === 1 && g.heirloomOffer.length === RULES.heirloomChoices && new Set(g.heirloomOffer).size === RULES.heirloomChoices, 'a finished world offers 3 different heirlooms');
  const pick = g.heirloomOffer.includes('cattree') ? 'cattree' : g.heirloomOffer[0];
  const rate0 = g.catRate('kitten');
  check(!g.pickHeirloom('nope') && g.pickHeirloom(pick) && g.heirloom(pick) === 1 && g.pendingPicks === 0, 'picking an heirloom keeps it');
  if (pick === 'cattree') check(near(g.catRate('kitten'), rate0 * 1.5), 'Cat Tree makes cats pull 1.5x');
  const names = new Set([0, 1, 2, 3, 4].map((i) => new Game(1).worldInfo(i).name));
  check(names.size === 5 && new Game(1).worldInfo(5).name === 'Candy Planet II', 'worlds cycle with new names (Candy Planet II)');
  check(WORLDS.every((W) => !W.layers || (W.layers.length === 5 && W.layers.every((L) => L.name && L.note && L.colors.length === 3))), 'every planet names and colors all five layers');
  check(HEIRLOOMS.every((h) => h.max >= 1 && h.desc && h.name), 'every heirloom has a name, desc and max');
  const st = new Game(1); st.heirlooms.basket = 2; const sc = st.startCats();
  check(sc.kitten === 21 && sc.tabby === 10, 'Kitten Basket adds starting cats');
  const save2 = JSON.parse(JSON.stringify(g.toSave()));
  const g2 = Game.fromSave(save2);
  check(g2 && g2.world === 1 && g2.heirloom(pick) === 1 && g2.pendingPicks === 0, 'heirlooms and the world survive save and load');
  // version 1 saves still load, keeping how far through the layer they were
  const v1 = { v: 1, savedAt: 1, seed: 3, world: 0, layer: 1, unwound: 10000 + 0.5 * 1500000, yarn: 5000, worldYarn: 9000, cats: { kitten: 12, tabby: 8 }, projects: ['needles', 'mittens'], seen: { kitten: true, tabby: true } };
  const m1 = Game.fromSave(v1);
  check(m1 && m1.layer === 1 && near(m1.layerProgress(), 0.5, 1e-6) && m1.cats.tabby === 8 && m1.has('mittens') && m1.pendingPicks === 0, `a v1 save halfway through layer 2 loads halfway through layer 2 (${(m1.layerProgress() * 100).toFixed(1)}%)`);
  const v1w = { ...v1, world: 2, layer: 3, unwound: (10000 + 1500000 + 2500000000 + 0.25 * 80000000000) * 36, yarn: 1e6 };
  const m2 = Game.fromSave(v1w);
  check(m2 && m2.world === 2 && m2.layer === 3 && near(m2.layerProgress(), 0.25, 1e-6) && m2.pendingPicks === 2 && m2.heirloomOffer.length === 3 && near(m2.yarn, 1e6 * 64), 'a v1 save on world 3 keeps its place, owes 2 heirlooms and keeps its buying power');
  const v1d = { ...v1, done: true, layer: 4, unwound: 1e30 };
  const m3 = Game.fromSave(v1d);
  check(m3 && m3.done && m3.remaining() === 0, 'a finished v1 world loads as finished');
}

function checkData() {
  const ids = PROJECTS.map((p) => p.id);
  check(new Set(ids).size === ids.length, `every project id is unique (${ids.length} projects)`);
  check(new Set(CATS.map((c) => c.id)).size === CATS.length && new Set(LAYERS.map((l) => l.id)).size === LAYERS.length, 'cat and layer ids are unique');
  const KINDS = { cat: ['cat', 'x'], allCats: ['x'], wind: ['x'], windFromRate: ['pct'], momentum: ['add'], knotRate: ['x'], knotReward: ['x'], value: ['x'], offline: ['hours', 'pct'], frenzyTime: ['x'] };
  const badKind = PROJECTS.filter((p) => !KINDS[p.effect.kind] || KINDS[p.effect.kind].some((f) => p.effect[f] === undefined));
  check(badKind.length === 0, `every effect kind is known and complete${badKind.length ? ` (bad: ${badKind.map((p) => p.id)})` : ''}`);
  const badCat = PROJECTS.filter((p) => (p.wear && !CAT_BY_ID[p.wear]) || (p.need?.cat && !CAT_BY_ID[p.need.cat]) || (p.effect.cat && !CAT_BY_ID[p.effect.cat]));
  check(badCat.length === 0, `every wear, need.cat and effect.cat is a real cat${badCat.length ? ` (bad: ${badCat.map((p) => p.id)})` : ''}`);
  check(PROJECTS.every((p) => p.cost > 0 && p.name && p.desc), 'every project has a name, cost and description');
  const hex = (c) => /^#[0-9a-f]{6}$/i.test(c);
  check(LAYERS.every((l) => Array.isArray(l.colors) && l.colors.length === 3 && l.colors.every(hex)), 'every layer has 3 colors');
  check(CATS.every((c) => Array.isArray(c.coat) && c.coat.length === 3 && c.coat.every(hex)), 'every cat has 3 coat colors');
  check(LAYERS.every((l, i) => i === 0 || l.value > LAYERS[i - 1].value), 'deeper layers pay more per meter');
  check(CATS.every((c, i) => i === 0 || (c.cost > CATS[i - 1].cost && c.rate > CATS[i - 1].rate)), 'each cat costs and pulls more than the last');
  check(LAYERS.length === 5 && CATS.length === 8 && PROJECTS.length === 38, `5 layers, 8 cats, 38 projects (${LAYERS.length}, ${CATS.length}, ${PROJECTS.length})`);
}

function checkFormat() {
  const cases = [
    [fmt(1234), '1.23k'], [fmt(5), '5'], [fmt(0), '0'], [fmt(2.5), '2.5'], [fmt(999), '999'], [fmt(12345), '12.3k'],
    [fmt(123456), '123k'], [fmt(1234567), '1.23M'], [fmt(1e9), '1.00B'], [fmt(4.56e12), '4.56T'], [fmt(NaN), '0'],
    [fmtMeters(12), '12 m'], [fmtMeters(3.25), '3.3 m'], [fmtMeters(3400), '3.4 km'], [fmtMeters(12345), '12 km'], [fmtMeters(2.5e6), '2.50k km'],
    [fmtTime(12), '12s'], [fmtTime(245), '4m 05s'], [fmtTime(3720), '1h 02m'], [fmtTime(-3), '0s'],
  ];
  const bad = cases.filter(([a, b]) => a !== b);
  check(bad.length === 0, `fmt, fmtMeters and fmtTime format sample numbers${bad.length ? ` (got ${bad.map(([a, b]) => `${a} for ${b}`).join(', ')})` : ''}`);
  const big = [1e15, 1e18, 1e21, 1e30].map(fmt);
  check(big.every((s) => s.length <= 8 && !s.includes('NaN') && !s.includes('Infinity')), `huge numbers stay short (${big.join(', ')})`);
}

// ---------------------------------------------------------------- bot runs
// Plays one world with the bot. Returns {time, done, layers:[seconds at each layer break], game}.
function playWorld(g, bot, maxSeconds, dt = 0.25) {
  const start = g.worldTime;
  const layers = [];
  let doneAt = null;
  const end = g.time + maxSeconds;
  while (g.time < end && doneAt === null) {
    g.step(dt);
    const acts = g.done ? [] : bot.decide(g, dt);
    for (const a of acts) apply(g, a);
    for (const e of g.drain()) {
      if (e.type === 'layer') layers.push({ index: e.index, t: g.worldTime - start });
      if (e.type === 'worldDone') doneAt = e.time;
    }
  }
  return { time: doneAt ?? g.worldTime, done: doneAt !== null, layers, game: g };
}
const splits = (r) => r.layers.map((l) => `${LAYERS[l.index].name} ${fmtTime(l.t)}`).join(', ');
const catSummary = (g) => CATS.map((c) => `${c.id} ${g.cats[c.id]}`).join(' ');

function checkBots() {
  const active = [];
  for (const seed of [1, 2, 3]) {
    const r = playWorld(new Game(seed), new Bot({ seed }), 2 * 3600);
    active.push(r);
    const g = r.game;
    console.log(`bot active seed ${seed}: world 1 ${r.done ? 'done' : 'NOT done'} in ${fmtTime(r.time)} (${Math.round(r.time)} s) | ${splits(r)} | ${g.projects.length} projects, knots ${g.knotsUntied}, turns ${Math.round(g.turns)} | ${catSummary(g)}`);
    check(r.done && r.time >= 30 * 60 && r.time <= 60 * 60, `active bot (seed ${seed}) finishes world 1 in 30 to 60 min (${fmtTime(r.time)})`);
    const order = r.layers.map((l) => l.index).join(',');
    check(order === '1,2,3,4', `active bot (seed ${seed}) reaches every layer in order (${order})`);
    check(CATS.every((c) => g.cats[c.id] > 0), `active bot (seed ${seed}) buys every cat kind`);
    check(g.projects.length >= 25, `active bot (seed ${seed}) buys at least 25 projects (${g.projects.length})`);
    check(g.knotsUntied > 0, `active bot (seed ${seed}) unties knots (${g.knotsUntied})`);
  }
  const activeMean = active.reduce((s, r) => s + r.time, 0) / active.length;

  const idle = playWorld(new Game(1), new Bot({ seed: 1, turnsPerSec: 0 }), 8 * 3600);
  console.log(`bot idle (buys, never winds): world 1 ${idle.done ? 'done' : 'NOT done'} in ${fmtTime(idle.time)} (${Math.round(idle.time)} s) | ${splits(idle)} | ${idle.game.projects.length} projects | ${catSummary(idle.game)}`);
  check(idle.done && idle.time < 5 * 3600, `idle bot finishes world 1 in under 5 hours (${fmtTime(idle.time)})`);
  check(idle.game.turns === 0 && idle.game.knotsUntied === 0, 'the idle bot never winds or unties');
  check(idle.done && activeMean < idle.time / 2, `winding beats not winding (active ${fmtTime(activeMean)} < idle ${fmtTime(idle.time)} / 2)`);

  const nobuy = playWorld(new Game(1), new Bot({ seed: 1, buys: false, turnsPerSec: 1.5 }), 3600);
  const l1 = nobuy.layers.find((l) => l.index === 1);
  console.log(`bot never buys (winds 1.5/s): after 1 h on layer ${nobuy.game.layer + 1}, unwound ${fmtMeters(nobuy.game.unwound)} (layer 1 is ${fmtMeters(nobuy.game.layerLength(0))})${l1 ? `, finished layer 1 at ${fmtTime(l1.t)}` : ''}`);
  // Winding alone can scrape through the thin Meadow layer, but buying is what gets you deep.
  check(nobuy.game.layer <= 1 && nobuy.game.unwound < nobuy.game.layerStart(2) * 0.02, `a player who never buys stays near the surface for an hour (layer ${nobuy.game.layer + 1}, ${fmtMeters(nobuy.game.unwound)})`);
  check(!l1 || l1.t > 20 * 60, `a player who never buys needs over 20 minutes for layer 1${l1 ? ` (${fmtTime(l1.t)})` : ''}`);

  // World 2: keep the seed-1 active bot playing after reknit.
  const g = active[0].game;
  const bot = new Bot({ seed: 1 });
  for (const a of bot.decide(g, 0.25)) apply(g, a); // the bot reknits a finished world
  g.drain();
  check(g.world === 1 && !g.done, 'the bot knits a new world');
  const w2 = playWorld(g, bot, 3 * 3600);
  console.log(`bot active seed 1: world 2 ${w2.done ? 'done' : 'NOT done'} in ${fmtTime(w2.time)} (${Math.round(w2.time)} s) | ${splits(w2)} | ${g.projects.length} projects | ${catSummary(g)}`);
  check(w2.done && w2.time < 90 * 60, `world 2 finishes in under 90 min (${fmtTime(w2.time)})`);
  check(w2.time >= 10 * 60, `world 2 is not shorter than 10 min (${fmtTime(w2.time)})`);
}

const t0 = Date.now();
checkStart();
checkWinding();
checkCats();
checkProjects();
checkLayers();
checkReknit();
checkKnots();
checkOffline();
checkSave();
checkData();
checkUpdate2();
checkFormat();
checkBots();
console.log(`playtest took ${((Date.now() - t0) / 1000).toFixed(1)} s`);

if (failures.length) { console.log(`PLAYTEST FAIL (${failures.length}): ${failures.join(' | ')}`); process.exit(1); }
console.log('PLAYTEST PASS');
