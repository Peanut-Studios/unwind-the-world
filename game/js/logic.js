// The rules of Unwind the World. Pure logic: no DOM, runs in Node for the playtest.
// The world is a ball of yarn. Wind it (drag circles) or let cats pull it; every
// meter pulled pays Yarn, which buys more cats and knitting projects. Unwind all
// five layers to finish the world, keep an heirloom, then knit the next planet.
import { RULES, LAYERS, CATS, PROJECTS, WORLDS, HEIRLOOMS, LEGACY_V1 } from './data.js';
import { makeRng } from './rng.js';

export const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));
export const PROJECT_BY_ID = Object.fromEntries(PROJECTS.map((p) => [p.id, p]));
export const HEIRLOOM_BY_ID = Object.fromEntries(HEIRLOOMS.map((h) => [h.id, h]));
const SAVE_VERSION = 2;
const ROMAN = ['', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];

export class Game {
  constructor(seed = 0) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.time = 0;             // seconds played in this session's simulation (all worlds)
    this.worldTime = 0;        // seconds spent on the current world
    this.world = 0;            // 0 = the first world (Earth)
    this.yarn = 0;             // spendable Yarn
    this.lifetimeYarn = 0;     // all Yarn ever earned (all worlds)
    this.worldYarn = 0;        // Yarn earned on this world
    this.unwound = 0;          // meters pulled off this world
    this.layer = 0;            // index into LAYERS of the layer being pulled
    this.done = false;         // the whole world is unwound
    this.heirlooms = {};       // id -> times taken (kept across worlds)
    this.pendingPicks = 0;     // heirlooms still to choose
    this.heirloomOffer = [];   // the ids on offer for the next pick
    this.cats = this.startCats();
    this.seen = { kitten: true }; // cats revealed in the shop
    this.projects = [];        // ids owned, in buy order
    this.momentum = 0;         // 0..1
    this.sinceWind = 99;       // seconds since the last turn
    this.turns = 0;            // lifetime turns wound
    this.knot = null;          // {id, kind, u, v, life} u,v in -1..1 on the ball face
    this.knotTimer = this.nextKnotDelay();
    this.knotSeq = 0;
    this.knotsUntied = 0;
    this.holdKnots = false;    // the page sets this while a window covers the ball: knots wait
    this.frenzy = 0;           // seconds of frenzy left
    this.flow = 0;             // Yarn per second actually earned lately (cats + winding, smoothed)
    this.bestFlow = 0;         // the best flow ever
    this.earnAcc = 0;          // Yarn from cats and winding since the last step
    this.events = [];          // what happened since the last drain, for the scene/audio/UI
  }

  // ---------- worlds and heirlooms ----------
  // Lengths, cat and winding strength and prices all grow by worldGrowth per world.
  worldScale() { return RULES.worldGrowth ** this.world; }
  worldBonus() { return RULES.worldBonus ** this.world; }
  worldInfo(w = this.world) {
    const base = WORLDS[w % WORLDS.length];
    const lap = Math.floor(w / WORLDS.length);
    return { ...base, index: w, name: base.name + (ROMAN[lap] ?? ` ${lap + 1}`) };
  }
  // A layer as this world shows it: name, colors and note from the world, the rest from LAYERS.
  layerInfo(i = this.layer) {
    const k = Math.max(0, Math.min(LAYERS.length - 1, i));
    const o = this.worldInfo().layers?.[k];
    return o ? { ...LAYERS[k], ...o } : LAYERS[k];
  }
  rule(kind) { const r = this.worldInfo().rule; return r && r.kind === kind ? r : null; }
  heirloom(id) { return this.heirlooms[id] || 0; }
  heirloomPow(kind, field) {
    let m = 1;
    for (const h of HEIRLOOMS) if (h.effect.kind === kind && this.heirloom(h.id)) m *= h.effect[field] ** this.heirloom(h.id);
    return m;
  }
  heirloomSum(kind, field) {
    let s = 0;
    for (const h of HEIRLOOMS) if (h.effect.kind === kind) s += (h.effect[field] || 0) * this.heirloom(h.id);
    return s;
  }
  startCats() {
    const cats = Object.fromEntries(CATS.map((c) => [c.id, 0]));
    cats.kitten = 1 + this.heirloomSum('start', 'kitten'); // you start with one kitten
    cats.tabby = this.heirloomSum('start', 'tabby');
    return cats;
  }
  rollHeirlooms() {
    const open = HEIRLOOMS.filter((h) => this.heirloom(h.id) < h.max).map((h) => h.id);
    this.heirloomOffer = this.rng.pickDistinct(open, RULES.heirloomChoices);
    return this.heirloomOffer;
  }
  pickHeirloom(id) {
    if (this.pendingPicks <= 0 || !this.heirloomOffer.includes(id)) return false;
    this.heirlooms[id] = this.heirloom(id) + 1;
    this.pendingPicks -= 1;
    const h = HEIRLOOM_BY_ID[id];
    if (h.effect.kind === 'start') { this.cats.kitten += h.effect.kitten; this.cats.tabby += h.effect.tabby; this.seen.tabby = true; }
    this.heirloomOffer = [];
    if (this.pendingPicks > 0) this.rollHeirlooms();
    this.events.push({ type: 'heirloom', id, level: this.heirlooms[id] });
    return true;
  }

  // ---------- derived numbers ----------
  layerLength(i) { return LAYERS[i].length * this.worldScale(); }
  worldLength() { return LAYERS.reduce((s, _, i) => s + this.layerLength(i), 0); }
  remaining() { return Math.max(0, this.worldLength() - this.unwound); }
  layerStart(i) { let s = 0; for (let k = 0; k < i; k++) s += this.layerLength(k); return s; }
  // Meters left in the current layer.
  layerLeft() { return this.done ? 0 : Math.max(0, this.layerStart(this.layer) + this.layerLength(this.layer) - this.unwound); }
  // 0..1 through the current layer.
  layerProgress() {
    if (this.done) return 1;
    return Math.min(1, (this.unwound - this.layerStart(this.layer)) / this.layerLength(this.layer));
  }
  worldProgress() { return Math.min(1, this.unwound / this.worldLength()); }
  has(id) { return this.projects.includes(id); }
  owned(kind) { return this.projects.map((id) => PROJECT_BY_ID[id]).filter((p) => p.effect.kind === kind); }
  // How many doubling milestones a count of cats has reached.
  milestones(n) {
    const ms = RULES.milestones; let k = 0;
    for (const m of ms) if (n >= m) k += 1;
    const last = ms[ms.length - 1];
    if (n >= last) k += Math.floor((n - last) / 100);
    return k;
  }
  nextMilestone(n) {
    for (const m of RULES.milestones) if (n < m) return m;
    const last = RULES.milestones[RULES.milestones.length - 1];
    return last + 100 * (Math.floor((n - last) / 100) + 1);
  }
  catMult(id, count = this.cats[id]) {
    let m = this.worldBonus() * 2 ** this.milestones(count) * this.heirloomPow('allCats', 'x');
    for (const p of this.owned('cat')) if (p.effect.cat === id) m *= p.effect.x;
    for (const p of this.owned('allCats')) m *= p.effect.x;
    return m;
  }
  catRate(id) { return CAT_BY_ID[id].rate * this.catMult(id); } // meters/s for one cat
  catYarnRate(id) { return this.catRate(id) * this.yarnPerMeter(); }
  // Meters per second from all cats (frenzy included unless base=true).
  rate(base = false) {
    if (this.done) return 0;
    let r = 0;
    for (const c of CATS) r += this.cats[c.id] * this.catRate(c.id);
    return base || this.frenzy <= 0 ? r : r * this.frenzyMult();
  }
  frenzyMult() { return RULES.frenzyMult * this.knotRewardMult(); }
  frenzyTimeMult() {
    let m = 1; for (const p of this.owned('frenzyTime')) m *= p.effect.x;
    const r = this.rule('frenzyTime'); if (r) m *= r.x;
    return m;
  }
  frenzySeconds() { return RULES.frenzySeconds * this.frenzyTimeMult(); }
  valueMult() { let m = 1; for (const p of this.owned('value')) m *= p.effect.x; return m; }
  yarnPerMeter() { return LAYERS[Math.min(this.layer, LAYERS.length - 1)].value * this.valueMult(); }
  yarnRate() { return this.rate() * this.yarnPerMeter(); }
  windMult() { let m = this.worldBonus() * this.heirloomPow('wind', 'x'); for (const p of this.owned('wind')) m *= p.effect.x; return m; }
  momentumMax() {
    const r = this.rule('momentum');
    return RULES.momentumMax + this.owned('momentum').reduce((s, p) => s + p.effect.add, 0) + (r ? r.add : 0) + this.heirloomSum('momentum', 'add');
  }
  momentumDecay() { const r = this.rule('momentum'); return RULES.momentumDecay * (r ? r.decay : 1) * this.heirloomPow('momentum', 'decay'); }
  momentumMult() { return 1 + (this.momentumMax() - 1) * this.momentum; }
  windFromRate() { return this.owned('windFromRate').reduce((s, p) => s + p.effect.pct, 0); }
  // Meters one full turn pulls right now. The needles' share follows the cats, frenzy included.
  metersPerTurn() {
    return (RULES.windPerTurn * this.windMult() + this.windFromRate() * this.rate()) * this.momentumMult();
  }
  knotRateMult() {
    let m = this.heirloomPow('knotRate', 'x');
    for (const p of this.owned('knotRate')) m *= p.effect.x;
    const r = this.rule('knotRate'); if (r) m *= r.x;
    return m;
  }
  knotRewardMult() { let m = this.heirloomPow('knotReward', 'x'); for (const p of this.owned('knotReward')) m *= p.effect.x; return m; }
  // What the current (or a) knot is worth right now: {kind, meters, yarn, seconds} or {kind, mult, seconds}.
  knotValue(kind = this.knot && this.knot.kind) {
    if (!kind) return null;
    if (kind === 'frenzy') return { kind, mult: this.frenzyMult(), seconds: this.frenzySeconds() };
    const meters = Math.max(this.rate(true) * RULES.bundleSeconds, RULES.bundleMinTurns * this.metersPerTurn()) * this.knotRewardMult();
    return { kind, meters, yarn: Math.min(meters, this.remaining()) * this.yarnPerMeter(), seconds: RULES.bundleSeconds };
  }
  costMult() { return this.worldScale() * this.heirloomPow('cost', 'x'); }
  projectCost(p) { return Math.ceil((typeof p === 'string' ? PROJECT_BY_ID[p] : p).cost * this.costMult()); }
  offline() {
    let hours = RULES.offlineHours; let pct = RULES.offlinePct;
    for (const p of this.owned('offline')) { hours = Math.max(hours, p.effect.hours); pct = Math.max(pct, p.effect.pct); }
    hours += this.heirloomSum('offline', 'hours');
    pct = Math.min(1, pct + this.heirloomSum('offline', 'pct'));
    return { hours, pct };
  }

  // ---------- the clock ----------
  step(dt) {
    if (dt <= 0) return;
    this.time += dt;
    if (!this.done) this.worldTime += dt;
    // momentum
    this.sinceWind += dt;
    if (this.sinceWind > RULES.momentumGrace) this.momentum = Math.max(0, this.momentum - this.momentumDecay() * dt);
    // frenzy
    if (this.frenzy > 0) {
      this.frenzy -= dt;
      if (this.frenzy <= 0) { this.frenzy = 0; this.events.push({ type: 'frenzyEnd' }); }
    }
    // cats pull
    const r = this.rate();
    if (r > 0) this.pull(r * dt, 'cats');
    // what you actually earn per second, winding included (smoothed over about 2 s)
    const sample = this.earnAcc / dt; this.earnAcc = 0;
    this.flow += (sample - this.flow) * Math.min(1, dt / 2);
    if (!this.done) this.bestFlow = Math.max(this.bestFlow, this.flow);
    // knots (they wait while a window covers the ball)
    if (this.holdKnots) return;
    if (this.knot) {
      this.knot.life -= dt;
      if (this.knot.life <= 0) { this.events.push({ type: 'knotGone', id: this.knot.id }); this.knot = null; }
    } else if (!this.done) {
      this.knotTimer -= dt * this.knotRateMult();
      if (this.knotTimer <= 0) this.spawnKnot();
    }
  }

  nextKnotDelay() { const [a, b] = RULES.knotEvery; return a + this.rng.next() * (b - a); }

  spawnKnot() {
    const ang = this.rng.next() * Math.PI * 2;
    const rad = 0.25 + this.rng.next() * 0.5;
    const kind = this.rng.next() < RULES.frenzyChance ? 'frenzy' : 'bundle';
    this.knot = { id: ++this.knotSeq, kind, u: Math.cos(ang) * rad, v: Math.sin(ang) * rad, life: RULES.knotLife };
    this.knotTimer = this.nextKnotDelay();
    this.events.push({ type: 'knotSpawn', id: this.knot.id, kind });
  }

  // ---------- the verbs ----------
  // Wind the ball by `turns` full turns (fractions are fine). Returns meters pulled.
  wind(turns) {
    if (this.done || !(turns > 0)) return 0;
    this.momentum = Math.min(1, this.momentum + turns * RULES.momentumPerTurn);
    this.sinceWind = 0;
    this.turns += turns;
    const m = turns * this.metersPerTurn();
    const y = this.pull(m, 'wind');
    this.events.push({ type: 'wind', turns, meters: m, yarn: y });
    return m;
  }

  // A click on the ball: a small tug.
  tap() {
    if (this.done) return 0;
    const m = this.wind(RULES.tapTurns);
    this.events.push({ type: 'tap', meters: m });
    return m;
  }

  // Pull meters off the world, crossing layers. Returns Yarn earned.
  pull(meters, source) {
    let left = meters; let earned = 0;
    while (left > 0 && !this.done) {
      const end = this.layerStart(this.layer) + this.layerLength(this.layer);
      const take = Math.min(left, end - this.unwound);
      this.unwound += take;
      left -= take;
      earned += take * this.yarnPerMeter();
      if (this.unwound >= end - 1e-9) {
        this.unwound = end;
        if (this.layer < LAYERS.length - 1) {
          this.layer += 1;
          this.events.push({ type: 'layer', index: this.layer });
        } else {
          this.done = true;
          this.knot = null;
          this.frenzy = 0;
          this.events.push({ type: 'worldDone', world: this.world, time: this.worldTime });
        }
      }
    }
    if (source === 'cats' || source === 'wind') this.earnAcc += earned;
    this.earn(earned);
    return earned;
  }

  earn(y) {
    if (!(y > 0)) return;
    this.yarn += y; this.lifetimeYarn += y; this.worldYarn += y;
    for (const c of CATS) {
      if (!this.seen[c.id] && this.worldYarn >= c.cost * this.costMult() * 0.4) { this.seen[c.id] = true; this.events.push({ type: 'reveal', id: c.id }); }
    }
  }

  // Cost of the next n cats of a kind.
  catCost(id, n = 1) {
    const c = CAT_BY_ID[id]; const k = this.cats[id]; const g = RULES.costGrowth;
    return Math.ceil(c.cost * this.costMult() * g ** k * (g ** n - 1) / (g - 1));
  }
  maxBuy(id) {
    const c = CAT_BY_ID[id]; const g = RULES.costGrowth;
    const first = c.cost * this.costMult() * g ** this.cats[id];
    let n = Math.floor(Math.log(1 + this.yarn * (g - 1) / first) / Math.log(g));
    while (n > 0 && this.catCost(id, n) > this.yarn) n -= 1;
    return Math.max(0, n);
  }
  // Yarn per second that buying n more of a cat would add (milestone doublings included).
  catGain(id, n = 1) {
    const k = this.cats[id]; const base = CAT_BY_ID[id].rate * this.yarnPerMeter();
    return base * ((k + n) * this.catMult(id, k + n) - k * this.catMult(id, k));
  }
  // The cat that pays for itself fastest right now (revealed ones only), or null.
  bestCat() {
    let best = null; let score = Infinity;
    for (const c of CATS) {
      if (!this.seen[c.id]) continue;
      const gain = this.catGain(c.id); if (gain <= 0) continue;
      const s = this.catCost(c.id) / gain;
      if (s < score) { score = s; best = c.id; }
    }
    return best;
  }
  buyCat(id, n = 1) {
    if (this.done || !CAT_BY_ID[id] || n < 1) return false;
    const cost = this.catCost(id, n);
    if (cost > this.yarn) return false;
    this.yarn -= cost;
    const first = this.cats[id] === 0;
    const before = this.milestones(this.cats[id]);
    this.cats[id] += n;
    this.seen[id] = true;
    this.events.push({ type: 'buyCat', id, n, first, cost });
    const after = this.milestones(this.cats[id]);
    if (after > before) this.events.push({ type: 'milestone', id, count: this.cats[id], x: 2 ** (after - before) });
    return true;
  }

  needMet(p) {
    if (!p.need) return true;
    if (p.need.cat) return this.cats[p.need.cat] >= p.need.n;
    if (p.need.layer !== undefined) return this.layer >= p.need.layer;
    return true;
  }
  canBuyProject(id) {
    const p = PROJECT_BY_ID[id];
    return !!p && !this.done && !this.has(id) && this.needMet(p) && this.yarn >= this.projectCost(p);
  }
  buyProject(id) {
    if (!this.canBuyProject(id)) return false;
    const p = PROJECT_BY_ID[id];
    this.yarn -= this.projectCost(p);
    this.projects.push(id);
    this.events.push({ type: 'project', id, wear: p.wear || null });
    return true;
  }
  // Projects to show in the shop: not owned, need met, sorted by cost.
  shopProjects() { return PROJECTS.filter((p) => !this.has(p.id) && this.needMet(p)); }

  // Click (or wind across) the knot. Returns {kind, yarn} or null.
  untie(id = this.knot && this.knot.id) {
    if (!this.knot || this.knot.id !== id || this.done) return null;
    const k = this.knot; const v = this.knotValue(k.kind); this.knot = null; this.knotsUntied += 1;
    if (k.kind === 'frenzy') {
      this.frenzy = v.seconds;
      this.events.push({ type: 'untie', id: k.id, kind: 'frenzy', seconds: v.seconds, mult: v.mult });
      return { kind: 'frenzy', yarn: 0 };
    }
    const y = this.pull(v.meters, 'knot');
    this.events.push({ type: 'untie', id: k.id, kind: 'bundle', meters: v.meters, yarn: y });
    return { kind: 'bundle', yarn: y };
  }

  // After the world is unwound: knit the next planet. Cats, projects and Yarn reset;
  // the new world is bigger and stronger in step, and you choose an heirloom to keep.
  reknit() {
    if (!this.done) return false;
    this.world += 1;
    this.worldTime = 0; this.yarn = 0; this.worldYarn = 0; this.unwound = 0; this.layer = 0; this.done = false;
    this.seen = { kitten: true };
    this.cats = this.startCats();
    if (this.cats.tabby) this.seen.tabby = true;
    this.projects = []; this.momentum = 0; this.knot = null; this.frenzy = 0; this.flow = 0; this.bestFlow = 0;
    this.knotTimer = this.nextKnotDelay();
    this.pendingPicks += 1;
    if (!this.heirloomOffer.length) this.rollHeirlooms();
    this.events.push({ type: 'reknit', world: this.world });
    return true;
  }

  // Time away: cats pull at the offline rate. Returns {seconds, meters, yarn} (seconds actually paid).
  applyOffline(seconds) {
    if (!(seconds > 0) || this.done) return { seconds: 0, meters: 0, yarn: 0 };
    const { hours, pct } = this.offline();
    const paid = Math.min(seconds, hours * 3600);
    const meters = this.rate(true) * paid * pct;
    const yarn = meters > 0 ? this.pull(meters, 'offline') : 0;
    return { seconds: paid, capped: seconds > hours * 3600, meters, yarn, pct, hours };
  }

  // Take and clear the events since the last call.
  drain() { const e = this.events; this.events = []; return e; }

  // ---------- save / load ----------
  toSave(now = Date.now()) {
    return {
      v: SAVE_VERSION, savedAt: now, seed: this.seed, time: this.time, worldTime: this.worldTime, world: this.world,
      yarn: this.yarn, lifetimeYarn: this.lifetimeYarn, worldYarn: this.worldYarn, unwound: this.unwound, layer: this.layer,
      done: this.done, cats: { ...this.cats }, seen: { ...this.seen }, projects: [...this.projects], turns: this.turns,
      knotsUntied: this.knotsUntied, knotTimer: this.knotTimer, bestFlow: this.bestFlow,
      heirlooms: { ...this.heirlooms }, pendingPicks: this.pendingPicks, heirloomOffer: [...this.heirloomOffer],
    };
  }

  static fromSave(s) {
    if (!s || typeof s !== 'object' || (s.v !== 1 && s.v !== SAVE_VERSION)) return null;
    const g = new Game(s.seed || 1);
    for (const k of ['time', 'worldTime', 'world', 'yarn', 'lifetimeYarn', 'worldYarn', 'unwound', 'layer', 'turns', 'knotsUntied', 'knotTimer', 'bestFlow', 'pendingPicks']) {
      if (typeof s[k] === 'number' && Number.isFinite(s[k])) g[k] = s[k];
    }
    g.world = Math.max(0, Math.floor(g.world));
    g.done = !!s.done;
    for (const c of CATS) g.cats[c.id] = Math.max(0, Math.floor(Number(s.cats?.[c.id]) || 0));
    g.seen = { kitten: true, ...(s.seen || {}) };
    g.projects = (s.projects || []).filter((id) => PROJECT_BY_ID[id]);
    g.layer = Math.max(0, Math.min(LAYERS.length - 1, Math.floor(g.layer)));
    if (s.heirlooms && typeof s.heirlooms === 'object') {
      for (const h of HEIRLOOMS) { const n = Math.floor(Number(s.heirlooms[h.id]) || 0); if (n > 0) g.heirlooms[h.id] = Math.min(h.max, n); }
    }
    g.heirloomOffer = (Array.isArray(s.heirloomOffer) ? s.heirloomOffer : []).filter((id) => HEIRLOOM_BY_ID[id]);
    if (s.v === 1) Game.migrateV1(g, s);
    g.pendingPicks = Math.max(0, Math.floor(g.pendingPicks));
    if (g.pendingPicks > 0 && !g.heirloomOffer.length) g.rollHeirlooms();
    // keep the position consistent with the layer lengths
    if (g.done) { g.layer = LAYERS.length - 1; g.unwound = g.worldLength(); } else {
      const lo = g.layerStart(g.layer); const len = g.layerLength(g.layer);
      g.unwound = Math.min(Math.max(g.unwound, lo), lo + len * (1 - 1e-9));
    }
    return g;
  }

  // Version 1 saves (before the layer lengths and world rules changed): keep how far the
  // player was through their layer, scale Yarn to the new prices, and owe one heirloom per world done.
  static migrateV1(g, s) {
    const scale1 = LEGACY_V1.worldGrowth ** g.world;
    const lens = LEGACY_V1.lengths.map((l) => l * scale1);
    let start = 0; for (let i = 0; i < g.layer; i++) start += lens[i];
    const frac = Math.min(1, Math.max(0, ((Number(s.unwound) || 0) - start) / lens[g.layer]));
    g.unwound = g.layerStart(g.layer) + frac * g.layerLength(g.layer);
    const priceUp = g.costMult();
    g.yarn *= priceUp; g.worldYarn *= priceUp;
    g.bestFlow = 0;
    g.pendingPicks = g.world;
  }
}

// Short number format: 999, 1.23k, 45.6M, 7.89B, 1.2T, then 1.2e15.
export function fmt(n) {
  if (!Number.isFinite(n)) return '0';
  const a = Math.abs(n);
  if (a < 1000) return a < 10 && a % 1 ? n.toFixed(1) : String(Math.floor(n));
  const units = ['k', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  let i = -1; let v = a;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i += 1; }
  if (v >= 1000) return n.toExponential(2).replace('+', '');
  return `${n < 0 ? '-' : ''}${v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.floor(v)}${units[i]}`;
}

// Meters as distance: 12 m, 3.4 km, 5.6M km (and so on).
export function fmtMeters(m) {
  if (m < 1000) return `${m < 10 && m % 1 ? m.toFixed(1) : Math.floor(m)} m`;
  return `${fmt(m / 1000)} km`;
}

// Seconds as 1h 02m, 4m 05s, 12s.
export function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}
