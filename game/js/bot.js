// The playtest bot. Plays the real mechanic: winds the ball (when active), unties
// knots after a human-ish delay, and buys whatever pays itself back fastest.
// Used by tests/playtest.mjs (Node) and tests/smoke.mjs (clicks the real page).
import { CATS, PROJECTS, RULES } from './data.js';
import { makeRng } from './rng.js';

export class Bot {
  // turnsPerSec: how fast it winds (0 = a pure idler who never winds or unties knots)
  // buys: false = never buys anything
  constructor({ seed = 1, turnsPerSec = 1.5, buys = true, reaction = 2.5, untie = true } = {}) {
    this.rng = makeRng(seed);
    this.turnsPerSec = turnsPerSec;
    this.buys = buys;
    this.reaction = reaction;
    this.untieKnots = untie && turnsPerSec > 0;
    this.knotSeen = 0;
    this.thinkTimer = 0;
  }

  // Yarn per second this option would add (rough), used to rank buys by payback time.
  gain(g, act) {
    const ypm = g.yarnPerMeter();
    const catRate = g.rate(true);
    const windMps = this.turnsPerSec * g.metersPerTurn();
    if (act.type === 'buyCat') { const gn = g.catGain(act.id, act.n); return gn + this.turnsPerSec * g.windFromRate() * gn * g.momentumMult(); }
    const p = PROJECTS.find((x) => x.id === act.id); const e = p.effect;
    switch (e.kind) {
      case 'cat': return g.cats[e.cat] * g.catRate(e.cat) * (e.x - 1) * ypm;
      case 'allCats': return catRate * (e.x - 1) * ypm;
      case 'wind': return this.turnsPerSec * RULES.windPerTurn * g.windMult() * (e.x - 1) * g.momentumMult() * ypm;
      case 'windFromRate': return this.turnsPerSec * e.pct * catRate * g.momentumMult() * ypm;
      case 'momentum': return windMps * (e.add / g.momentumMax()) * ypm;
      case 'value': return (catRate + windMps) * (e.x - 1) * ypm;
      case 'knotRate': case 'knotReward': case 'frenzyTime': return this.untieKnots ? catRate * ypm * 0.15 : 0;
      case 'offline': return catRate * ypm * 0.05;
      default: return 0;
    }
  }

  // The best buy right now, or null. Picks the option with the shortest payback
  // (cost / gain), and waits for it if it is not affordable yet but soon will be.
  bestBuy(g) {
    const opts = [];
    for (const c of CATS) {
      if (!g.seen[c.id]) continue;
      opts.push({ type: 'buyCat', id: c.id, n: 1, cost: g.catCost(c.id, 1) });
    }
    for (const p of g.shopProjects()) opts.push({ type: 'project', id: p.id, cost: g.projectCost(p) });
    let best = null; let bestScore = Infinity;
    const income = Math.max(1e-9, g.yarnRate() + this.turnsPerSec * g.metersPerTurn() * g.yarnPerMeter());
    for (const o of opts) {
      const gain = this.gain(g, o);
      if (gain <= 0) continue;
      // time to afford + time to pay back
      const wait = Math.max(0, o.cost - g.yarn) / income;
      const score = wait + o.cost / gain;
      if (score < bestScore) { bestScore = score; best = o; }
    }
    return best && best.cost <= g.yarn ? best : null;
  }

  // Heirloom preference: strongest first for a winder, cats first for an idler.
  pickHeirloom(g) {
    const order = this.turnsPerSec > 0 ? ['cattree', 'needles', 'pattern', 'spindle', 'thimble', 'swift', 'basket', 'lap'] : ['cattree', 'pattern', 'basket', 'lap', 'spindle', 'thimble', 'needles', 'swift'];
    return [...g.heirloomOffer].sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
  }

  // Actions to take this tick: [{type:'wind', turns} | {type:'untie', id} | {type:'buyCat', id, n} | {type:'project', id} | {type:'reknit'} | {type:'heirloom', id}]
  decide(g, dt) {
    const acts = [];
    if (g.done) { acts.push({ type: 'reknit' }); return acts; }
    if (g.pendingPicks > 0 && g.heirloomOffer.length) { acts.push({ type: 'heirloom', id: this.pickHeirloom(g) }); return acts; }
    if (this.turnsPerSec > 0) acts.push({ type: 'wind', turns: this.turnsPerSec * dt });
    if (g.knot && this.untieKnots) {
      if (this.knotSeen !== g.knot.id) { this.knotSeen = g.knot.id; this.knotDelay = this.reaction * (0.5 + this.rng.next()); }
      this.knotDelay -= dt;
      if (this.knotDelay <= 0) acts.push({ type: 'untie', id: g.knot.id });
    }
    this.thinkTimer -= dt;
    if (this.buys && this.thinkTimer <= 0) {
      this.thinkTimer = 0.5;
      const b = this.bestBuy(g);
      if (b) acts.push(b.type === 'buyCat' ? { type: 'buyCat', id: b.id, n: 1 } : { type: 'project', id: b.id });
    }
    return acts;
  }
}

// Apply one bot action to a Game (the Node playtest uses this; the smoke test clicks instead).
export function apply(g, a) {
  switch (a.type) {
    case 'wind': return g.wind(a.turns);
    case 'untie': return g.untie(a.id);
    case 'buyCat': return g.buyCat(a.id, a.n);
    case 'project': return g.buyProject(a.id);
    case 'reknit': return g.reknit();
    case 'heirloom': return g.pickHeirloom(a.id);
    default: return null;
  }
}
