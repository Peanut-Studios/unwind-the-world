// The page around the stage: top bar, cat shop, knitting projects, stats, modals, tooltips, toasts.
// Builds its DOM once and then only touches text, classes and `disabled` that changed
// (main.js calls refresh() about ten times a second). Pure view: it never changes the game.
import { LAYERS, CATS, PROJECTS, RULES } from './data.js';
import { fmt, fmtMeters, fmtTime, CAT_BY_ID, PROJECT_BY_ID } from './logic.js';

const $ = (id) => document.getElementById(id);
const YARN = '<svg class="yarn-i" aria-hidden="true"><use href="#iYarn"/></svg>';
const LOCK = '<svg aria-hidden="true"><use href="#iLock"/></svg>';
const plural = (n, one, many = `${one}s`) => `${n === 1 ? one : many}`;
const catPlural = (c) => (c.id === 'sphynx' ? 'Sphynxes' : c.id === 'siamese' ? 'Siamese' : `${c.name}s`);

function setText(el, v) { if (el._v !== v) { el._v = v; el.textContent = v; } }
function setHTML(el, v) { if (el._h !== v) { el._h = v; el.innerHTML = v; } }
function setClass(el, cls, on) { if (el.classList.contains(cls) !== !!on) el.classList.toggle(cls, !!on); }
function setTip(el, v) { if (el.dataset.tip !== v) el.dataset.tip = v; }
function setDisabled(el, v) { if (el.disabled !== !!v) el.disabled = !!v; }
function setHidden(el, v) { if (el.hidden !== !!v) el.hidden = !!v; }
export function replay(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

// ---------- felt cat faces (inline SVG, in each cat's coat colors) ----------
export function catSVG(cat, mystery = false) {
  const id = cat.id;
  const [m, d, l] = mystery ? ['#b9a690', '#a18b74', '#c9b8a4'] : cat.coat;
  const rx = id === 'chonk' ? 19.5 : id === 'kitten' ? 15.5 : 17; const ry = id === 'chonk' ? 15.5 : 14.5; const cy = 29;
  const ex = id === 'chonk' ? 8 : 7;
  const earTip = id === 'sphynx' ? 2 : id === 'kitten' ? 8 : 5; const earOut = id === 'sphynx' ? 4 : 0;
  const inner = mystery ? d : id === 'siamese' || id === 'cosmic' ? d : '#f2a5b8';
  const earsFill = id === 'siamese' && !mystery ? d : m;
  let s = `<svg viewBox="0 0 48 48" aria-hidden="true">`;
  if (id === 'lion' && !mystery) s += `<circle cx="24" cy="${cy}" r="19" fill="${d}" stroke="${d}" stroke-width="7" stroke-dasharray="0.1 6.2" stroke-linecap="round"/>`;
  s += `<path d="M${24 - rx + 3 - earOut} ${cy - 5} L${24 - rx + 3 - earOut} ${earTip} L${21} ${cy - 13} Z" fill="${earsFill}" stroke-linejoin="round" stroke="${earsFill}" stroke-width="2"/>`;
  s += `<path d="M${24 + rx - 3 + earOut} ${cy - 5} L${24 + rx - 3 + earOut} ${earTip} L${27} ${cy - 13} Z" fill="${earsFill}" stroke-linejoin="round" stroke="${earsFill}" stroke-width="2"/>`;
  s += `<path d="M${24 - rx + 6 - earOut} ${cy - 8} L${24 - rx + 6 - earOut} ${earTip + 7} L${19.5} ${cy - 13} Z" fill="${inner}" opacity=".85"/>`;
  s += `<path d="M${24 + rx - 6 + earOut} ${cy - 8} L${24 + rx - 6 + earOut} ${earTip + 7} L${28.5} ${cy - 13} Z" fill="${inner}" opacity=".85"/>`;
  if (id === 'mainecoon' && !mystery) s += `<path d="M${24 - rx + 3} ${earTip} l-2 -4 M${24 + rx - 3} ${earTip} l2 -4" stroke="${d}" stroke-width="1.8" stroke-linecap="round"/>`;
  s += `<ellipse cx="24" cy="${cy}" rx="${rx}" ry="${ry}" fill="${m}"/>`;
  s += `<ellipse cx="24" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="rgba(60,35,20,.28)" stroke-width="1.2"/>`;
  if (mystery) {
    s += `<ellipse cx="24" cy="${cy}" rx="${rx - 2.6}" ry="${ry - 2.6}" fill="none" stroke="${d}" stroke-width="1.1" stroke-dasharray="2 2"/>`;
    s += `<text x="24" y="${cy + 6.5}" text-anchor="middle" font-family="Fuzzy Bubbles, cursive" font-weight="700" font-size="18" fill="#f4e9d8">?</text></svg>`;
    return s;
  }
  if (id === 'tabby') s += `<g stroke="${d}" stroke-width="2.2" stroke-linecap="round"><path d="M24 ${cy - 13} v5"/><path d="M19 ${cy - 12} l1 4.2"/><path d="M29 ${cy - 12} l-1 4.2"/><path d="M${24 - rx + 1} ${cy + 1} h4M${24 - rx + 1.5} ${cy + 5} h3.5M${24 + rx - 1} ${cy + 1} h-4M${24 + rx - 1.5} ${cy + 5} h-3.5"/></g>`;
  if (id === 'sphynx') s += `<g stroke="${d}" stroke-width="1.1" fill="none" stroke-linecap="round" opacity=".8"><path d="M19 ${cy - 10} q5 -2 10 0"/><path d="M20.5 ${cy - 7.5} q3.5 -1.4 7 0"/></g>`;
  if (id === 'chonk') s += `<path d="M14 ${cy + 9} q10 5 20 0" stroke="${l}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".7"/>`;
  if (id === 'cosmic') s += `<g fill="${l}"><path d="M15 ${cy - 7} l.8 2 2 .8 -2 .8 -.8 2 -.8 -2 -2 -.8 2 -.8z"/><path d="M33 ${cy - 9} l.6 1.5 1.5 .6 -1.5 .6 -.6 1.5 -.6 -1.5 -1.5 -.6 1.5 -.6z"/><circle cx="36" cy="${cy + 2}" r=".9"/><circle cx="12.5" cy="${cy + 3}" r=".8"/></g>`;
  // stitched edge and muzzle
  s += `<ellipse cx="24" cy="${cy}" rx="${rx - 2.6}" ry="${ry - 2.6}" fill="none" stroke="${d}" stroke-width="1.05" stroke-dasharray="2 1.8" opacity=".6"/>`;
  s += `<ellipse cx="24" cy="${cy + 5}" rx="7.6" ry="5.4" fill="${l}"/>`;
  if (id === 'siamese') s += `<ellipse cx="24" cy="${cy + 4.6}" rx="4.6" ry="4" fill="${d}"/>`;
  // sewn-on button eyes
  const er = id === 'kitten' ? 3.8 : 3.3; const eyeC = id === 'cosmic' ? '#f2c443' : '#3a2a22';
  for (const x of [24 - ex, 24 + ex]) {
    s += `<circle cx="${x}" cy="${cy - 1.5}" r="${er}" fill="${eyeC}"/><circle cx="${x}" cy="${cy - 1.5}" r="${er - 1}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width=".7"/>`;
    s += `<path d="M${x - 1.1} ${cy - 2.6} l2.2 2.2 M${x + 1.1} ${cy - 2.6} l-2.2 2.2" stroke="${id === 'cosmic' ? '#5a3a08' : '#c9b19c'}" stroke-width=".8" stroke-linecap="round"/>`;
  }
  s += `<path d="M22 ${cy + 2.6} h4 l-2 2.3 z" fill="#e0567a" stroke="#e0567a" stroke-width=".8" stroke-linejoin="round"/>`;
  s += `<path d="M24 ${cy + 4.9} q-1.5 2 -3.3 .9 M24 ${cy + 4.9} q1.5 2 3.3 .9" stroke="${id === 'siamese' ? l : d}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
  s += `<g stroke="${id === 'siamese' || id === 'cosmic' ? l : d}" stroke-width=".8" opacity=".55" stroke-linecap="round"><path d="M17 ${cy + 4} l-7 -1.5M17 ${cy + 6} l-7 1.2M31 ${cy + 4} l7 -1.5M31 ${cy + 6} l7 1.2"/></g>`;
  return `${s}</svg>`;
}

// ---------- knitting project icons (viewBox 24) ----------
const GARMENT = {
  mittens: 'mitten', legwarmers: 'mitten', pompom: 'hat', beret: 'beret', earmuffs: 'hat', crown: 'crown', hood: 'hat',
  scarf: 'scarf', starscarf: 'scarf', shawl: 'scarf', cape: 'scarf', poncho: 'scarf',
  sweater: 'sweater', turtleneck: 'sweater', bodysuit: 'sweater', blanket: 'sweater',
};
export function projSVG(p) {
  const e = p.effect; const o = '<svg viewBox="0 0 24 24" aria-hidden="true">'; const st = 'stroke-linecap="round" stroke-linejoin="round"';
  switch (e.kind) {
    case 'cat': {
      const c = CAT_BY_ID[e.cat]; const g = GARMENT[p.id] || 'sweater';
      const col = e.x >= 3 ? '#4fb0a5' : '#e0567a'; const rib = e.x >= 3 ? '#2a6e66' : '#93294b';
      const accent = c.coat[0];
      if (g === 'mitten') return `${o}<path d="M7 21V11a5 5 0 0 1 10 0v10z" fill="${col}"/><path d="M7 12.5 4.6 10a2 2 0 0 1 3-2.6L9 9" fill="${col}"/><path d="M6.5 17.5h11" stroke="${accent}" stroke-width="2.6"/><path d="M8.6 11.8a3.4 3.4 0 0 1 6.8 0" stroke="#fff" stroke-opacity=".5" stroke-width="1.1" stroke-dasharray="1.5 1.3" fill="none"/></svg>`;
      if (g === 'hat') return `${o}<path d="M4 18a8 8 0 0 1 16 0z" fill="${col}"/><rect x="3" y="16.5" width="18" height="4.2" rx="2" fill="${rib}"/><path d="M5 18.6h14" stroke="#fff" stroke-opacity=".5" stroke-dasharray="1.4 1.4"/><circle cx="12" cy="7.2" r="3.4" fill="${accent}" stroke="rgba(0,0,0,.18)"/></svg>`;
      if (g === 'beret') return `${o}<ellipse cx="12" cy="13" rx="9.5" ry="5.5" fill="${col}"/><path d="M6 16.5q6 3 12 0" stroke="${rib}" stroke-width="2.6" fill="none" ${st}/><path d="M12 7.6v-2.6" stroke="${rib}" stroke-width="2" ${st}/><ellipse cx="12" cy="12.6" rx="7" ry="3.3" fill="none" stroke="#fff" stroke-opacity=".45" stroke-dasharray="1.4 1.3"/></svg>`;
      if (g === 'crown') return `${o}<path d="M4 19V8l4.2 4L12 5l3.8 7L20 8v11z" fill="#f2c443" stroke="#b8861a" stroke-width="1.2" ${st}/><path d="M4.5 16.5h15" stroke="${col}" stroke-width="2.4"/><circle cx="12" cy="12.6" r="1.4" fill="${col}"/></svg>`;
      if (g === 'scarf') return `${o}<path d="M4 7.5q8 4 16 0v4.5q-8 4 -16 0z" fill="${col}"/><path d="M13.5 11.8l1 9.2h4.4l-1.6-10.6" fill="${col}"/><path d="M14 15h4.3M14.4 18h4.2M7.5 8.6v4.2M11.5 9.6v4.2M16 9.6v4.1" stroke="${accent}" stroke-width="1.8"/><path d="M14.6 21v1.6M16.4 21v1.6M18.2 21v1.6" stroke="${rib}" stroke-width="1.2" ${st}/></svg>`;
      return `${o}<path d="M8.5 4.5 12 6l3.5-1.5 5.5 3.8-2.4 4-2.1-1.2V20.5H7.5V11.1l-2.1 1.2-2.4-4z" fill="${col}" stroke-linejoin="round"/><path d="M9.5 4.6q2.5 3.6 5 0" stroke="${rib}" stroke-width="1.8" fill="none"/><path d="M7.5 18.6h9" stroke="${rib}" stroke-width="2.2"/><path d="M7.5 13h9M7.5 15.4h9" stroke="${accent}" stroke-width="1.5"/></svg>`;
    }
    case 'wind': {
      const n = e.x >= 3 ? '#c9a26b' : '#9aa6b2';
      return `${o}<path d="M5 20 17.5 3.5M19 20 6.5 3.5" stroke="${n}" stroke-width="2" ${st}/><circle cx="18" cy="3.3" r="1.9" fill="#e0567a"/><circle cx="6" cy="3.3" r="1.9" fill="#4fb0a5"/><circle cx="12" cy="17" r="5" fill="#e0567a"/><path d="M8 15.4q4 1.4 8-.8M7.4 18q4.4 1.4 9-1.6" stroke="#ffd2dd" stroke-width="1" fill="none"/></svg>`;
    }
    case 'windFromRate': {
      const n = e.pct >= 0.1 ? '#f2c443' : p.id === 'cable' ? '#c9a26b' : '#9aa6b2';
      return `${o}<path d="M5 6.5q-1 12 7 13t7-13" stroke="#4fb0a5" stroke-width="1.8" fill="none" ${st}/><path d="M5 2.5v6M19 2.5v6" stroke="${n}" stroke-width="2.6" ${st}/><circle cx="12" cy="11" r="3.3" fill="#e0567a"/></svg>`;
    }
    case 'allCats': {
      const big = e.x >= 2;
      return `${o}<path d="M12 21V10" stroke="#5c9442" stroke-width="1.6" ${st}/><path d="M12 13C6 13 4 9 4.5 5.5 9 5.5 12 8.5 12 13z" fill="#7fb55a"/><path d="M12 11c5.4-.2 7.6-3.5 7.2-7C15 4 12 6.6 12 11z" fill="#a9d17c"/>${big ? '<path d="M12 18c-3.6 0-5-2.2-4.8-4.4 2.7 0 4.8 1.7 4.8 4.4zM12 17c3.6 0 5-2.2 4.8-4.4-2.7 0-4.8 1.7-4.8 4.4z" fill="#5c9442"/><path d="M4 21.5h16" stroke="#8a5a3a" stroke-width="2.2" stroke-linecap="round"/>' : ''}</svg>`;
    }
    case 'momentum': return `${o}<path d="M7 5h10l-2.5 14h-5z" fill="#4fb0a5"/><path d="M7.6 8.6h8.8M8.2 12h7.6M8.8 15.4h6.4" stroke="#bfe8e2" stroke-width="1.3"/><path d="M5 20.5h14" stroke="#8a5a3a" stroke-width="2.4" stroke-linecap="round"/><path d="M17 5q4-2 4.5 2" stroke="#e0567a" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;
    case 'knotRate': return `${o}<rect x="2.5" y="15" width="10" height="5" rx="2" transform="rotate(-30 7.5 17.5)" fill="#6e6e6e"/><path d="M11 13 17 9.5" stroke="#e0567a" stroke-width="1.6" stroke-dasharray="1.6 1.4" stroke-linecap="round"/><circle cx="18.5" cy="8.6" r="2.6" fill="#ff4d6d"/><path d="M18.5 3.4v1.4M23.6 8.6h-1.4M22.1 5l-1 1M22.1 12.2l-1-1" stroke="#ff4d6d" stroke-width="1.3" stroke-linecap="round"/></svg>`;
    case 'knotReward': return `${o}<path d="M5 21 14 9" stroke="#8a5a3a" stroke-width="1.6" stroke-linecap="round"/><path d="M8.5 16.5C7 10 12 4 19.5 2.8 19 9.5 14.5 15.5 8.5 16.5z" fill="#4fb0a5"/><path d="M9.6 15.2 17.5 5.4M11.5 12.6l-2.2-.4M13.6 10l-2.4-.6M15.6 7.6l-2.2-.4M12.6 12.4l2.6.4M14.6 9.8l2.6.2" stroke="#bfe8e2" stroke-width="1" stroke-linecap="round"/><path d="M5 21q-1.6-1.6-.6-3.4" stroke="#e0567a" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;
    case 'value': {
      const gold = e.x >= 2;
      return `${o}<circle cx="11" cy="11" r="7.6" fill="none" stroke="${gold ? '#d29f22' : '#a8612a'}" stroke-width="2.2"/><path d="M11 3.4v15.2M3.4 11h15.2M5.6 5.6l10.8 10.8M16.4 5.6 5.6 16.4" stroke="${gold ? '#f2c443' : '#c98a52'}" stroke-width="1.2"/><circle cx="11" cy="11" r="2" fill="${gold ? '#f2c443' : '#8a5a3a'}"/><path d="M11 18.6 7 22.5M11 18.6l4 3.9" stroke="#8a5a3a" stroke-width="1.6" stroke-linecap="round"/><circle cx="20.5" cy="5" r="2.4" fill="#e0567a"/></svg>`;
    }
    case 'offline': {
      if (e.pct >= 1) return `${o}<rect x="3" y="7" width="18" height="13" rx="3" fill="#e0567a"/><path d="M3 11.5h18M3 15.5h18" stroke="#f6b3c6" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M8 2.5q1.5 1.5 0 3M12 2q1.5 1.5 0 3M16 2.5q1.5 1.5 0 3" stroke="#f2c443" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>`;
      return `${o}<ellipse cx="12" cy="16.5" rx="9.5" ry="5" fill="#4fb0a5"/><ellipse cx="12" cy="15.4" rx="6.6" ry="2.8" fill="#bfe8e2"/><path d="M17.5 3.2a4.3 4.3 0 1 0 3.6 6.4 3.4 3.4 0 0 1-3.6-6.4z" fill="#f2c443"/><path d="M5 6h3l-3 3h3" stroke="#7a5a43" stroke-width="1.2" fill="none" ${st}/></svg>`;
    }
    default: return `${o}<circle cx="12" cy="12" r="8" fill="#e0567a"/></svg>`;
  }
}

// The title art: the world as a knitted yarn ball with a kitten batting its loose end.
function titleArt() {
  const k = catSVG(CAT_BY_ID.kitten).replace('<svg ', '<svg x="18" y="86" width="56" height="56" ');
  return `<svg class="title-art" viewBox="0 0 240 150" aria-hidden="true">
    <ellipse cx="146" cy="140" rx="62" ry="6" fill="rgba(74,52,40,.16)"/>
    <circle cx="146" cy="74" r="62" fill="#3f8fc4"/>
    <path d="M100 40c14-8 30-6 36 4s-6 18-2 28-14 16-26 10-22-10-20-22 4-14 12-20zM150 24c16-4 34 2 42 16 4 8-6 10-14 8s-14 6-22 2-12-22-6-26zM158 92c10-4 24-2 30 8s-8 22-20 22-20-8-18-16 2-12 8-14z" fill="#7fb55a"/>
    <g fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2.4" stroke-linecap="round">
      <path d="M86 58c30 10 72 8 116-10"/><path d="M85 80c34 10 78 6 120-14"/><path d="M92 102c30 8 66 2 100-22"/><path d="M120 16c-10 28-6 70 22 118"/><path d="M164 15c-4 32 4 66 26 96"/></g>
    <circle cx="146" cy="74" r="62" fill="none" stroke="#2a6f9e" stroke-width="2"/>
    <circle cx="146" cy="74" r="57" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6" stroke-dasharray="4 4"/>
    <path d="M86 92c-14 6-22 18-28 24s-14 4-18-4" fill="none" stroke="#7fb55a" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M86 92c-14 6-22 18-28 24s-14 4-18-4" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="1" stroke-dasharray="3 3"/>
    ${k}
    <path d="M60 118 l6 -7 4 6" fill="#f3c58a" stroke="#e0a35e" stroke-width="1.5" stroke-linejoin="round"/>
    <g fill="#f2c443"><path d="M24 20l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z"/><path d="M220 120l1 2.4 2.4 1-2.4 1-1 2.4-1-2.4-2.4-1 2.4-1z"/><circle cx="54" cy="44" r="1.8"/><circle cx="226" cy="30" r="2"/></g>
  </svg>`;
}

const LAYER_W = LAYERS.map((L) => Math.log10(L.length));
const LAYER_SUM = LAYER_W.reduce((a, b) => a + b, 0);

export class UI {
  // ctx: { game: () => Game, state, settings }
  constructor(ctx) {
    this.ctx = ctx;
    this.lastToast = {};
    this.prev = {};
    this.buildProgress();
    this.buildShop();
    this.setupTooltips();
  }
  get g() { return this.ctx.game(); }
  get st() { return this.ctx.state; }

  // ---------- build once ----------
  buildProgress() {
    $('progress').innerHTML = LAYERS.map((L, i) => `<div class="seg" data-seg="${i}" style="flex:${LAYER_W[i] / LAYER_SUM};--c1:${L.colors[0]};--c2:${L.colors[1]};--c3:${L.colors[2]}"><i></i></div>`).join('');
    this.segEls = [...$('progress').children];
  }
  buildShop() {
    const rows = CATS.map((c) => `<div class="cat" data-row="${c.id}" hidden>
      <div class="cat-ico">${catSVG(c)}</div>
      <div class="cat-top"><span class="cat-name">${c.name}</span><span class="cat-rate"></span><span class="cat-own"></span></div>
      <div class="cat-buy">
        <button class="btn b1" data-cat="${c.id}" data-n="1">${YARN}<span></span></button>
        <button class="btn bn cream" data-cat="${c.id}" data-n="10">x10</button>
        <button class="btn bm cream" data-cat="${c.id}" data-n="max">max</button>
      </div></div>`).join('');
    $('shop').innerHTML = `${rows}<div class="cat mystery" id="mystery" hidden><div class="cat-ico"></div>
      <div class="cat-top"><span class="cat-name">? ? ?</span></div><div class="myst-hint"><span class="myst-bar"><i></i></span><span class="myst-cost"></span></div></div>`;
    this.catEls = Object.fromEntries(CATS.map((c) => {
      const el = document.querySelector(`[data-row="${c.id}"]`);
      return [c.id, {
        el, rate: el.querySelector('.cat-rate'), own: el.querySelector('.cat-own'),
        b1: el.querySelector('[data-n="1"]'), b1t: el.querySelector('[data-n="1"] span'), b10: el.querySelector('[data-n="10"]'), bm: el.querySelector('[data-n="max"]'),
      }];
    }));
    this.mystery = $('mystery');
    this.projKey = null; this.ownedKey = null;
  }

  // Forget cached view state (after a reknit or a load) so everything redraws.
  reset() { this.projKey = null; this.ownedKey = null; this.projNodes = null; $('projects').innerHTML = ''; this.prev = {}; for (const c of CATS) this.catEls[c.id].seen = undefined; }

  // ---------- refresh (about ten times a second) ----------
  refresh() {
    const g = this.g; const st = this.st;
    // top bar
    setText($('yarn'), fmt(g.yarn));
    setText($('yarnRate'), `${fmt(g.yarnRate())}/s`);
    setText($('metersRate'), `Yarn/s · ${fmtMeters(g.rate())}/s`);
    this.refreshProgress();
    // stage overlays
    setText($('worldPill'), `World ${g.world + 1}${g.world ? ` · cats x${fmt(g.worldBonus())}` : ''}`);
    const fp = $('frenzyPill'); setHidden(fp, !(g.frenzy > 0));
    if (g.frenzy > 0) setText(fp, `Frenzy x${fmt(RULES.frenzyMult * g.knotRewardMult())} · ${Math.ceil(g.frenzy)}s`);
    setHidden($('knotPill'), !g.knot);
    this.refreshMomentum();
    setClass($('hint'), 'gone', st.windTurns >= 3 || g.turns >= 3 || st.phase !== 'play' || g.done || !!g.knot || g.frenzy > 0);
    this.refreshShop();
    this.refreshProjects();
    this.refreshStats();
  }

  refreshMomentum() {
    const g = this.g;
    setText($('momentumVal'), `x${g.momentumMult().toFixed(1)}`);
    $('momentumFill').style.width = `${(g.momentum * 100).toFixed(1)}%`;
    setClass($('momentum'), 'hot', g.momentum > 0.6);
  }

  refreshProgress() {
    const g = this.g;
    const lp = g.layerProgress();
    setText($('layerName'), g.done ? 'World unwound!' : LAYERS[g.layer].name);
    setText($('layerPct'), g.done ? '' : `${(lp * 100).toFixed(lp < 0.1 ? 1 : 0)}%`);
    const wp = g.worldProgress();
    setText($('worldLeft'), g.done ? `World ${g.world + 1} done` : `${fmtMeters(g.remaining())} to the core`);
    $('progress').setAttribute('aria-valuenow', (wp * 100).toFixed(1));
    this.segEls.forEach((el, i) => {
      const p = g.done || i < g.layer ? 1 : i === g.layer ? lp : 0;
      const w = `${(p * 100).toFixed(2)}%`;
      if (el._w !== w) { el._w = w; el.firstChild.style.width = w; el.style.setProperty('--p', w); }
      setClass(el, 'reached', i <= g.layer || g.done);
      setClass(el, 'cur', i === g.layer && !g.done);
      const Ld = LAYERS[i];
      setTip(el, `<h4>${Ld.name}</h4><span class="q">${Ld.note}</span><div class="row"><span>Pays</span><b>${Ld.value} Yarn / m</b></div><div class="row"><span>Length</span><b>${fmtMeters(g.layerLength(i))}</b></div>${i === g.layer && !g.done ? `<div class="row"><span>Unwound</span><b>${(p * 100).toFixed(1)}%</b></div>` : i < g.layer || g.done ? '<div class="row"><span>Done</span><b>✓</b></div>' : ''}`);
    });
  }

  refreshShop() {
    const g = this.g; const total = g.rate(true) || 1; let firstHidden = null;
    let cats = 0;
    for (const c of CATS) {
      const e = this.catEls[c.id]; const seen = !!g.seen[c.id]; const n = g.cats[c.id];
      cats += n;
      if (e.seen === false && seen) replay(e.el, 'new');
      e.seen = seen;
      setHidden(e.el, !seen);
      if (!seen) { if (!firstHidden) firstHidden = c; continue; }
      const c1 = g.catCost(c.id, 1); const c10 = g.catCost(c.id, 10); const mx = g.maxBuy(c.id);
      setText(e.rate, `${fmt(g.catRate(c.id))} m/s`);
      setText(e.own, `${n}`);
      setClass(e.own, 'zero', n === 0);
      if (e.n !== undefined && n > e.n) { replay(e.own, 'bump'); replay(e.el, 'owned-bump'); }
      e.n = n;
      setText(e.b1t, fmt(c1));
      setDisabled(e.b1, g.done || g.yarn < c1);
      setDisabled(e.b10, g.done || g.yarn < c10);
      setDisabled(e.bm, g.done || mx < 1);
      setClass(e.el, 'can', !g.done && g.yarn >= c1);
      setTip(e.b1, `<h4>Adopt a ${c.name}</h4><div class="row"><span>Cost</span><b>${fmt(c1)} Yarn</b></div><div class="row"><span>Adds</span><b>${fmt(g.catRate(c.id))} m/s</b></div>`);
      setTip(e.b10, `<h4>Adopt 10 ${catPlural(c)}</h4><div class="row"><span>Cost</span><b>${fmt(c10)} Yarn</b></div>${g.yarn < c10 ? `<div class="warn">${fmt(c10 - g.yarn)} Yarn short</div>` : ''}`);
      setTip(e.bm, mx > 0 ? `<h4>Adopt ${mx} ${mx === 1 ? c.name : catPlural(c)}</h4><div class="row"><span>Cost</span><b>${fmt(g.catCost(c.id, mx))} Yarn</b></div>` : `<h4>Adopt as many as you can</h4>You can't afford one yet.`);
      const share = n ? (n * g.catRate(c.id)) / total : 0;
      setTip(e.el, `<h4>${c.name}</h4><span class="q">${c.blurb}</span><div class="row"><span>Each pulls</span><b>${fmtMeters(g.catRate(c.id))}/s</b></div><div class="row"><span>${n} owned pull</span><b>${fmtMeters(n * g.catRate(c.id))}/s</b></div><div class="row"><span>Share of the cats' pull</span><b>${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%</b></div>`);
    }
    setText($('catCount'), `${cats} ${plural(cats, 'cat')}`);
    const my = this.mystery; setHidden(my, !firstHidden);
    if (firstHidden) {
      if (my._id !== firstHidden.id) { my._id = firstHidden.id; my.querySelector('.cat-ico').innerHTML = catSVG(firstHidden, true); }
      const need = firstHidden.cost * 0.4; const p = Math.min(1, g.worldYarn / need);
      my.querySelector('.myst-bar i').style.width = `${(p * 100).toFixed(1)}%`;
      setHTML(my.querySelector('.myst-cost'), `${YARN}~${fmt(firstHidden.cost)}`);
      setTip(my, `<h4>Someone is watching the yarn…</h4>A new cat shows up once you have earned <b>${fmt(need)}</b> Yarn on this world (${Math.floor(p * 100)}%). It costs about <b>${fmt(firstHidden.cost)}</b>.`);
    }
  }

  // The project list: affordable-or-next available ones (cheapest first), then a couple of locked ones.
  projectList() {
    const g = this.g;
    const avail = g.shopProjects();
    const can = avail.filter((p) => g.yarn >= p.cost).length;
    const show = avail.slice(0, Math.max(6, can + 2));
    const locked = PROJECTS.filter((p) => !g.has(p.id) && !g.needMet(p) && (!p.need?.cat || g.seen[p.need.cat])).slice(0, 2);
    return { show, locked };
  }
  needText(p) {
    const g = this.g;
    if (p.need?.cat) { const c = CAT_BY_ID[p.need.cat]; return `Own ${p.need.n} ${p.need.n === 1 ? c.name : catPlural(c)} · ${g.cats[c.id]}/${p.need.n}`; }
    if (p.need?.layer !== undefined) return `Reach ${LAYERS[p.need.layer].name}`;
    return '';
  }
  refreshProjects() {
    const g = this.g; const { show, locked } = this.projectList();
    const key = `${show.map((p) => p.id).join(',')}|${locked.map((p) => p.id).join(',')}`;
    if (key !== this.projKey) {
      // keyed diff: keep the nodes that stay (so a click in progress is never lost), add new ones sliding in
      const box = $('projects'); const first = this.projKey === null;
      const old = this.projNodes || new Map(); const next = new Map();
      const want = [...show.map((p) => ({ p, k: p.id })), ...locked.map((p) => ({ p, k: `L${p.id}` }))];
      for (const { p, k } of want) {
        let el = old.get(k);
        if (!el) {
          const avail = k[0] !== 'L';
          el = document.createElement(avail ? 'button' : 'div');
          el.className = `proj${avail ? '' : ' locked'}${first ? '' : ' new'}`;
          el.dataset[avail ? 'project' : 'locked'] = p.id;
          el.innerHTML = `<span class="p-ico">${projSVG(p)}</span><span class="p-body"><span class="p-name">${p.name}</span>${avail ? `<span class="p-desc">${p.desc}</span>` : `<span class="p-need">${LOCK}<span></span></span>`}</span><span class="p-cost">${YARN}${fmt(p.cost)}</span>`;
        }
        next.set(k, el);
      }
      for (const [k, el] of old) if (!next.has(k)) el.remove();
      box.querySelector('.proj-empty')?.remove();
      let i = 0;
      for (const el of next.values()) { if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null); i += 1; }
      if (!want.length) box.innerHTML = '<div class="proj-empty">Every project is knitted. The cats look very cozy.</div>';
      this.projNodes = next; this.projKey = key;
      this.projEls = show.map((p) => ({ p, el: next.get(p.id) }));
      this.lockEls = locked.map((p) => ({ p, el: next.get(`L${p.id}`) }));
    }
    for (const { p, el } of this.projEls) {
      const ok = g.canBuyProject(p.id);
      setDisabled(el, !ok);
      setTip(el, `<h4>${p.name}</h4>${p.desc}${p.wear ? `<p class="q">Your ${catPlural(CAT_BY_ID[p.wear])} will wear it.</p>` : ''}<div class="row"><span>Cost</span><b>${fmt(p.cost)} Yarn</b></div>${ok ? '' : `<div class="warn">${fmt(p.cost - g.yarn)} Yarn short</div>`}`);
    }
    for (const { p, el } of this.lockEls) {
      setText(el.querySelector('.p-need span'), this.needText(p));
      setTip(el, `<h4>${p.name}</h4>${p.desc}<p class="warn">${this.needText(p)}</p>`);
    }
    // owned strip
    const okey = g.projects.join(',');
    if (okey !== this.ownedKey) {
      const grew = this.ownedKey !== null && g.projects.length > this.ownedKey.split(',').filter(Boolean).length;
      $('badges').innerHTML = g.projects.map((id, i) => {
        const p = PROJECT_BY_ID[id];
        return `<span class="badge${grew && i === g.projects.length - 1 ? ' new' : ''}" data-tip="<h4>${p.name}</h4>${p.desc.replace(/"/g, '&quot;')}">${projSVG(p)}</span>`;
      }).join('');
      setHidden($('owned'), g.projects.length === 0);
      this.ownedKey = okey;
    }
  }

  refreshStats() {
    const g = this.g; let cats = 0; for (const c of CATS) cats += g.cats[c.id];
    const rows = [
      ['Time this world', fmtTime(g.worldTime)], ['Cats', fmt(cats)],
      ['Knots untied', fmt(g.knotsUntied)], ['Turns wound', fmt(Math.floor(g.turns))],
      ['Best pull', `${fmtMeters(g.bestRate)}/s`], ['Worlds unwound', fmt(g.world)],
    ];
    const key = rows.map((r) => r[1]).join('|');
    if (key === this.prev.stats) return;
    this.prev.stats = key;
    setHTML($('stats'), rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join(''));
  }

  // ---------- events from the game ----------
  handle(events) {
    if (!events.length) return;
    const g = this.g; let layer = -1; let done = null;
    for (const e of events) {
      switch (e.type) {
        case 'reveal': { const c = CAT_BY_ID[e.id]; if (c.id !== 'kitten') this.toast(`<b>A ${c.name} wandered in!</b> ${c.blurb}`, 'teal', catSVG(c)); break; }
        case 'project': {
          const p = PROJECT_BY_ID[e.id];
          this.toast(`<b>Knitted: ${p.name}</b> ${p.wear ? `Your ${catPlural(CAT_BY_ID[p.wear])} put it on.` : p.desc}`, 'rasp', projSVG(p));
          break;
        }
        case 'untie':
          if (e.kind === 'frenzy') this.toast(`<b>Frenzy!</b> Your cats pull <em>x${fmt(e.mult)}</em> for ${e.seconds}s`, 'rasp', '<svg viewBox="0 0 24 24"><use href="#iKnot"/></svg>');
          else { this.toast(`<b>Yarn bundle!</b> <em>+${fmt(e.yarn)}</em> Yarn`, 'gold', '<svg viewBox="0 0 24 24"><use href="#iYarn"/></svg>'); replay($('yarn'), 'bump'); }
          break;
        case 'frenzyEnd': this.toast('<b>Frenzy over.</b> The cats need a little nap.', '', '<svg viewBox="0 0 24 24"><use href="#iKnot"/></svg>', 'frenzyEnd', 5); break;
        case 'knotGone': this.toast('The knot slipped back into the ball.', '', '<svg viewBox="0 0 24 24"><use href="#iKnot"/></svg>', 'knotGone', 20); break;
        case 'layer': layer = e.index; break;
        case 'worldDone': done = e; break;
        case 'reknit': this.reset(); this.toast(`<b>World ${e.world + 1}</b> is knitted. Cats and winding x${fmt(g.worldBonus())} for good!`, 'teal', '<svg viewBox="0 0 24 24"><use href="#iYarn"/></svg>'); break;
        default:
      }
    }
    if (layer >= 0) replay($('progress'), 'wiggle');
    if (done) this.showDone(done);
    else if (layer >= 0) {
      if (!this.st.modal || this.st.modal === 'layer') this.showLayer(layer);
      else this.toast(`<b>New layer: ${LAYERS[layer].name}</b> Each meter pays ${fmt(g.yarnPerMeter())} Yarn now.`, 'gold');
    }
  }

  // ---------- toasts, saved tick ----------
  toast(html, cls = '', ico = '', key = null, throttle = 0) {
    const now = performance.now() / 1000;
    if (key && throttle && this.lastToast[key] && now - this.lastToast[key] < throttle) return;
    if (key) this.lastToast[key] = now;
    const box = $('toasts');
    while (box.children.length >= 3) box.firstChild.remove();
    const t = document.createElement('div');
    t.className = `toast ${cls}`;
    t.innerHTML = `${ico ? `<span class="t-ico">${ico}</span>` : ''}<span>${html}</span>`;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }
  savedTick() {
    const el = $('saved'); el.classList.add('on');
    clearTimeout(this.savedT); this.savedT = setTimeout(() => el.classList.remove('on'), 1400);
  }

  // ---------- tooltips (any element with data-tip; HTML allowed) ----------
  setupTooltips() {
    const tip = $('tip');
    const place = (x, y) => {
      tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, x + 14))}px`;
      const below = y + 18;
      tip.style.top = `${below + tip.offsetHeight > window.innerHeight - 8 ? Math.max(8, y - tip.offsetHeight - 12) : below}px`;
    };
    const show = (ev) => {
      const el = ev.target.closest?.('[data-tip]');
      const html = el ? el.dataset.tip : '';
      if (!html || this.dragging) { tip.classList.remove('on'); this.tipEl = null; return; }
      if (this.tipEl !== el || tip._h !== html) { tip.innerHTML = html; tip._h = html; this.tipEl = el; }
      tip.classList.add('on');
      place(ev.clientX, ev.clientY);
    };
    document.addEventListener('pointermove', (ev) => { if (ev.pointerType !== 'touch') show(ev); });
    document.addEventListener('mouseleave', () => tip.classList.remove('on'));
    document.addEventListener('pointerdown', () => tip.classList.remove('on'));
    // keep the tooltip text fresh while hovering a still element
    setInterval(() => { if (this.tipEl && tip.classList.contains('on') && this.tipEl.dataset.tip !== tip._h) { tip._h = this.tipEl.dataset.tip; tip.innerHTML = tip._h; } }, 250);
  }

  // ---------- modals ----------
  modal(kind, html, cls = '', light = false) {
    this.st.modal = kind;
    const card = $('modalCard');
    card.className = `modal-card ${cls}`;
    card.innerHTML = html;
    card.scrollTop = 0;
    $('modal').classList.add('on');
    $('modal').classList.toggle('light', light);
    $('tip').classList.remove('on');
  }
  closeModal() { this.st.modal = null; $('modal').classList.remove('on'); }

  showTitle() {
    this.modal('title', `${titleArt()}
      <h1><span>Unwind</span>the World</h1>
      <div class="tagline">The world is a ball of yarn. You have one kitten.</div>
      <ol class="how">
        <li><b>1</b><span>Drag circles on the world to <em>wind</em> yarn off it. Keep going to build momentum.</span></li>
        <li><b>2</b><span>Spend Yarn on <em>cats</em> that pull on their own, and on knitting projects.</span></li>
        <li><b>3</b><span>Click the <em>knots</em> that turn up. Unwind all five layers to the golden core.</span></li>
      </ol>
      <div class="modal-btns"><button class="btn rasp big" data-act="start">Start unwinding</button></div>
      <div class="small-note">Sound on! Space tugs, M mutes. Your progress saves on this device.</div>`, 'title-card');
  }

  showAway(a) {
    const g = this.g; const off = g.offline();
    const cap = a.capped ? `<p class="small-note">Your cats napped after ${off.hours} hours${off.hours < 8 ? '. A <b>Knitted Cat Bed</b> keeps them going for 8.' : '.'}</p>`
      : `<p class="small-note">Away, cats pull at ${Math.round(off.pct * 100)}% for up to ${off.hours} hours.</p>`;
    this.modal('away', `<div class="kicker">welcome back</div><h1>While you were away</h1>
      <p>your cats unwound <b>${fmtMeters(a.meters)}</b> and earned</p>
      <div class="big-num"><svg aria-hidden="true"><use href="#iYarn"/></svg>${fmt(a.yarn)}</div>
      <div class="facts"><div class="fact"><small>Time away</small><b>${fmtTime(a.away)}</b></div><div class="fact"><small>Paid for</small><b>${fmtTime(a.seconds)}</b></div></div>
      ${cap}
      <div class="modal-btns"><button class="btn rasp big" data-act="close">Good kitties</button></div>`, 'away-card');
  }

  showLayer(i) {
    const L = LAYERS[i]; const g = this.g;
    this.modal('layer', `<div class="layer-ball" style="--c1:${L.colors[0]};--c2:${L.colors[1]};--c3:${L.colors[2]}"></div>
      <div class="kicker">layer ${i + 1} of ${LAYERS.length} · ${L.fiber}</div><h1>${L.name}</h1>
      <p class="q">${L.note}</p>
      <p>Every meter now pays <b>${fmt(g.yarnPerMeter())} Yarn</b>.</p>
      <div class="modal-btns"><button class="btn rasp big" data-act="close">Keep pulling!</button></div>`, 'layer-card', true);
  }

  showDone(e) {
    const g = this.g; let cats = 0; for (const c of CATS) cats += g.cats[c.id];
    const cols = ['#e0567a', '#4fb0a5', '#f2c443', '#7fb55a', '#3f8fc4', '#e2582f'];
    const confetti = Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${cols[i % cols.length]};animation-duration:${3 + (i % 5) * 0.7}s;animation-delay:${-(i % 7) * 0.6}s"></i>`).join('');
    this.modal('done', `<div class="confetti">${confetti}</div>
      <div class="kicker">world ${e.world + 1} · all five layers</div><h1>The world is unwound!</h1>
      <p>Nothing left but a very large pile of yarn and some proud cats.</p>
      <div class="facts"><div class="fact"><small>Time</small><b>${fmtTime(e.time)}</b></div><div class="fact"><small>Cats</small><b>${fmt(cats)}</b></div><div class="fact"><small>Knots untied</small><b>${fmt(g.knotsUntied)}</b></div></div>
      <p>Knit a new world: it is <b>${RULES.worldGrowth}x longer</b>, your cats and projects start over, and every unwound world makes <b>cats and winding x${RULES.worldBonus}</b> forever.</p>
      <div class="modal-btns"><button class="btn rasp big" data-act="reknit">Knit a new world</button></div>`, 'done-card');
  }

  showSettings(confirm = false) {
    const s = this.ctx.settings;
    const v = Math.round(s.volume * 100);
    this.modal('settings', `<h1>Settings</h1>
      <div class="set-row"><span>Volume</span><input type="range" id="volSlider" min="0" max="100" value="${v}" style="--v:${v}%" aria-label="Volume"></div>
      <div class="set-row"><span>Sound<small>Every pull, purr and meow (M)</small></span><button class="toggle${s.muted ? '' : ' on'}" data-act="mute" aria-label="Sound"></button></div>
      <div class="set-row"><span>Music box<small>A quiet lullaby</small></span><button class="toggle${s.music ? ' on' : ''}" data-act="music" aria-label="Music"></button></div>
      ${confirm ? `<div class="confirm-box"><p>Unravel everything? Your cats, projects and worlds are gone for good.</p>
        <div class="modal-btns" style="margin-top:0"><button class="btn cream" data-act="settings">Keep my yarn</button><button class="btn danger" data-act="wipe" data-armed="1">Yes, wipe it</button></div></div>`
    : '<div class="set-row wipe-row"><span>Saved game<small>Start over from one kitten</small></span><button class="btn cream" data-act="wipe">Wipe save</button></div>'}
      <div class="modal-btns"><button class="btn rasp" data-act="close">Done</button></div>`, 'settings-card');
  }
}
