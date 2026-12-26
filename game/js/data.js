// All tuning numbers and content for Unwind the World. Pure data, no logic.

export const SAVE_KEY = 'unwind-the-world.save.v1'; // the key stays; the save inside has its own version

export const RULES = {
  windPerTurn: 1,        // meters of yarn one full turn of the ball pulls (before multipliers)
  tapTurns: 0.25,        // a click (tug) counts as this many turns
  momentumPerTurn: 0.2,  // momentum gained per turn (0..1)
  momentumGrace: 0.5,    // seconds without winding before momentum starts to fall
  momentumDecay: 0.45,   // momentum lost per second after the grace
  momentumMax: 3,        // wind multiplier at full momentum (projects raise it)
  costGrowth: 1.2,       // each cat of a kind costs this much more than the last
  sellBack: 0,           // cats cannot be sold
  knotEvery: [45, 90],   // seconds between knots (random in range)
  knotLife: 13,          // seconds a knot stays before it slips away
  bundleSeconds: 60,     // a yarn bundle knot pays this many seconds of cat production...
  bundleMinTurns: 25,    // ...or this many turns of winding, whichever is more
  frenzyMult: 6,         // a frenzy knot multiplies cat output (and the needles' share of it) by this...
  frenzySeconds: 15,     // ...for this long
  frenzyChance: 0.4,     // chance a knot is a frenzy instead of a bundle
  offlineHours: 2,       // base offline cap
  offlinePct: 0.5,       // base offline efficiency
  knotWarn: 4,           // the last seconds of a knot's life, when it blinks
  worldGrowth: 8,        // each new world is this many times longer, its cats and winding this many times
                         // stronger and its prices this many times higher: worlds take about as long, heirlooms speed you up
  worldBonus: 6,
  heirloomChoices: 3,    // heirlooms offered after each world
  // Every cat kind doubles its pull at these counts (then every 100 more after the last).
  milestones: [10, 25, 50, 75, 100, 150, 200, 250, 300],
  // Smallest share of a full turn a winding circle earns: circles count fully once they are
  // at least windRadius of the ball radius (or of windMinRadius px) wide. Used by the input.
  windRadius: 0.7,
  windMinRadius: 140,
  windMinCredit: 0.15,
};

// Lengths of the five layers before this update (save version 1, worldGrowth 6). Saves from
// then keep how far they were through their layer.
export const LEGACY_V1 = { lengths: [10000, 1500000, 2500000000, 80000000000, 200000000000], worldGrowth: 6 };

// The world is a ball of yarn in five layers, outside in. Deeper yarn is fancier:
// every meter pulled from a layer pays `value` Yarn. `length` is meters in world 1.
export const LAYERS = [
  { id: 'meadow', name: 'Meadow Wool', fiber: 'wool', value: 1, length: 30000, colors: ['#7fb55a', '#5c9442', '#a9d17c'], note: 'Grassy green wool with knitted trees and sheep.' },
  { id: 'ocean', name: 'Ocean Cotton', fiber: 'cotton', value: 1.5, length: 2100000, colors: ['#3f8fc4', '#2a6f9e', '#8cc8ea'], note: 'Cool blue cotton, still damp, smells like the sea.' },
  { id: 'stone', name: 'Bedrock Tweed', fiber: 'tweed', value: 2, length: 63000000, colors: ['#8b8378', '#6a6259', '#b7ada0'], note: 'Scratchy grey tweed. The cats hate it. They pull anyway.' },
  { id: 'magma', name: 'Magma Mohair', fiber: 'mohair', value: 3, length: 8500000000, colors: ['#e2582f', '#b8371d', '#ffa057'], note: 'Fuzzy, glowing and very warm. Mind your paws.' },
  { id: 'core', name: 'Golden Core Silk', fiber: 'silk', value: 4, length: 960000000000, colors: ['#f2c443', '#cf9a1d', '#fff1a8'], note: 'The world\'s last thread. It hums when you pull it.' },
];

// The cats: idle helpers. `rate` is meters per second each (before multipliers), `cost` in Yarn.
// `coat` is the felt colors the scene draws them in; `gear` names the projects they wear.
export const CATS = [
  { id: 'kitten', name: 'Kitten', rate: 0.1, cost: 15, coat: ['#f3c58a', '#e0a35e', '#fff3df'], blurb: 'Bats at loose ends. Mostly falls over.' },
  { id: 'tabby', name: 'Tabby', rate: 1, cost: 100, coat: ['#d98b44', '#a8612a', '#f6d2a2'], blurb: 'A steady puller with a striped work ethic.' },
  { id: 'chonk', name: 'Chonk', rate: 8, cost: 1100, coat: ['#9a9a9a', '#6e6e6e', '#e8e8e8'], blurb: 'Sits on the yarn. The yarn gives up.' },
  { id: 'siamese', name: 'Siamese', rate: 45, cost: 12000, coat: ['#f1e6d2', '#5a4334', '#fffaf0'], blurb: 'Pulls with elegance and complains loudly.' },
  { id: 'mainecoon', name: 'Maine Coon', rate: 250, cost: 130000, coat: ['#7a5232', '#4c321f', '#d9b48a'], blurb: 'Huge, fluffy, unstoppable. Basically a small lion.' },
  { id: 'sphynx', name: 'Sphynx', rate: 1400, cost: 1500000, coat: ['#e9b8a6', '#c48c7a', '#fbe1d6'], blurb: 'No fur, so it really wants that yarn.' },
  { id: 'lion', name: 'Lion', rate: 7500, cost: 20000000, coat: ['#e0a548', '#9c5a1f', '#f7d88f'], blurb: 'Technically a cat. Unwinds whole mountains.' },
  { id: 'cosmic', name: 'Cosmic Cat', rate: 42000, cost: 300000000, coat: ['#3b2f6b', '#1d1740', '#b9a6ff'], blurb: 'Came from the space between the stitches.' },
];

// Knitting projects: one-time upgrades bought with Yarn.
// effect kinds:
//   cat {cat, x}        that cat's output x
//   allCats {x}         every cat's output x
//   wind {x}            winding (turns and taps) x
//   windFromRate {pct}  each turn also pulls pct of the cats' meters per second
//   momentum {add}      +add to the full-momentum multiplier
//   knotRate {x}        knots come x times as often
//   knotReward {x}      bundle and frenzy knots pay x
//   value {x}           every meter pays x Yarn
//   offline {hours, pct} offline cap and efficiency (the best owned wins)
// need: {cat, n} = own n of that cat first; {layer} = reach that layer first.
// wear: the cat that wears it in the scene (shown on cats of that kind).
export const PROJECTS = [
  { id: 'needles', name: 'Knitting Needles', cost: 50, effect: { kind: 'wind', x: 2 }, desc: 'Winding pulls 2x yarn.' },
  { id: 'mittens', name: 'Kitten Mittens', cost: 120, need: { cat: 'kitten', n: 5 }, effect: { kind: 'cat', cat: 'kitten', x: 1.5 }, wear: 'kitten', desc: 'Kittens pull 1.5x.' },
  { id: 'scarf', name: 'Striped Scarf', cost: 900, need: { cat: 'tabby', n: 5 }, effect: { kind: 'cat', cat: 'tabby', x: 1.5 }, wear: 'tabby', desc: 'Tabbies pull 1.5x.' },
  { id: 'catnip', name: 'Catnip Pouch', cost: 2500, effect: { kind: 'allCats', x: 1.25 }, desc: 'All cats pull 1.25x.' },
  { id: 'bamboo', name: 'Bamboo Needles', cost: 4000, effect: { kind: 'wind', x: 3 }, desc: 'Winding pulls 3x yarn, on top of the other needles.' },
  { id: 'circular', name: 'Circular Needles', cost: 6000, effect: { kind: 'windFromRate', pct: 0.05 }, desc: 'Each turn also pulls 5% of what your cats pull in a second (frenzies too).' },
  { id: 'catbed', name: 'Knitted Cat Bed', cost: 8000, effect: { kind: 'offline', hours: 8, pct: 0.5 }, desc: 'Away time counts for up to 8 hours instead of 2 (still at half speed).' },
  { id: 'pompom', name: 'Pompom Hats', cost: 9000, need: { cat: 'kitten', n: 25 }, effect: { kind: 'cat', cat: 'kitten', x: 2 }, wear: 'kitten', desc: 'Kittens pull 2x.' },
  { id: 'sweater', name: 'Chonky Sweater', cost: 12000, need: { cat: 'chonk', n: 5 }, effect: { kind: 'cat', cat: 'chonk', x: 1.5 }, wear: 'chonk', desc: 'Chonks pull 1.5x.' },
  { id: 'laser', name: 'Laser Pointer', cost: 15000, effect: { kind: 'knotRate', x: 1.6 }, desc: 'Knots turn up 1.6x as often.' },
  { id: 'winder', name: 'Ball Winder', cost: 30000, effect: { kind: 'momentum', add: 1 }, desc: 'Full momentum winds 4x instead of 3x.' },
  { id: 'legwarmers', name: 'Legwarmers', cost: 45000, need: { cat: 'tabby', n: 25 }, effect: { kind: 'cat', cat: 'tabby', x: 2 }, wear: 'tabby', desc: 'Tabbies pull 2x.' },
  { id: 'beret', name: 'Little Beret', cost: 130000, need: { cat: 'siamese', n: 5 }, effect: { kind: 'cat', cat: 'siamese', x: 1.5 }, wear: 'siamese', desc: 'Siamese pull 1.5x.' },
  { id: 'spinwheel', name: 'Spinning Wheel', cost: 200000, effect: { kind: 'value', x: 1.25 }, desc: 'Every meter is worth 1.25x Yarn.' },
  { id: 'cable', name: 'Cable Needles', cost: 300000, effect: { kind: 'windFromRate', pct: 0.05 }, desc: 'Each turn also pulls another 5% of your cats\' yarn per second.' },
  { id: 'blanket', name: 'Cozy Blanket', cost: 450000, need: { cat: 'chonk', n: 25 }, effect: { kind: 'cat', cat: 'chonk', x: 2 }, wear: 'chonk', desc: 'Chonks pull 2x.' },
  { id: 'feather', name: 'Feather Wand', cost: 600000, effect: { kind: 'knotReward', x: 1.5 }, desc: 'Knots pay 1.5x: bigger bundles, wilder frenzies.' },
  { id: 'earmuffs', name: 'Earmuffs', cost: 1400000, need: { cat: 'mainecoon', n: 5 }, effect: { kind: 'cat', cat: 'mainecoon', x: 1.5 }, wear: 'mainecoon', desc: 'Maine Coons pull 1.5x.' },
  { id: 'garden', name: 'Catnip Garden', cost: 2500000, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x.' },
  { id: 'heated', name: 'Heated Blanket', cost: 4000000, effect: { kind: 'offline', hours: 12, pct: 1 }, desc: 'Away time pays in full instead of half, for up to 12 hours.' },
  { id: 'turtleneck', name: 'Turtleneck', cost: 6000000, need: { cat: 'siamese', n: 25 }, effect: { kind: 'cat', cat: 'siamese', x: 2 }, wear: 'siamese', desc: 'Siamese pull 2x.' },
  { id: 'bodysuit', name: 'Full Bodysuit', cost: 16000000, need: { cat: 'sphynx', n: 5 }, effect: { kind: 'cat', cat: 'sphynx', x: 1.5 }, wear: 'sphynx', desc: 'Sphynxes pull 1.5x. Finally warm.' },
  { id: 'golden', name: 'Golden Needles', cost: 25000000, effect: { kind: 'windFromRate', pct: 0.1 }, desc: 'Each turn also pulls another 10% of your cats\' yarn per second.' },
  { id: 'poncho', name: 'Poncho', cost: 40000000, need: { cat: 'mainecoon', n: 25 }, effect: { kind: 'cat', cat: 'mainecoon', x: 2 }, wear: 'mainecoon', desc: 'Maine Coons pull 2x.' },
  { id: 'loom', name: 'Great Loom', cost: 80000000, effect: { kind: 'value', x: 1.5 }, desc: 'Every meter is worth 1.5x Yarn.' },
  { id: 'crown', name: 'Knitted Crown', cost: 200000000, need: { cat: 'lion', n: 5 }, effect: { kind: 'cat', cat: 'lion', x: 1.5 }, wear: 'lion', desc: 'Lions pull 1.5x.' },
  { id: 'hood', name: 'Cozy Hood', cost: 400000000, need: { cat: 'sphynx', n: 25 }, effect: { kind: 'cat', cat: 'sphynx', x: 2 }, wear: 'sphynx', desc: 'Sphynxes pull 2x.' },
  { id: 'starscarf', name: 'Star Scarf', cost: 2500000000, need: { cat: 'cosmic', n: 5 }, effect: { kind: 'cat', cat: 'cosmic', x: 1.5 }, wear: 'cosmic', desc: 'Cosmic Cats pull 1.5x.' },
  { id: 'cape', name: 'Royal Cape', cost: 6000000000, need: { cat: 'lion', n: 25 }, effect: { kind: 'cat', cat: 'lion', x: 2 }, wear: 'lion', desc: 'Lions pull 2x.' },
  { id: 'shawl', name: 'Galaxy Shawl', cost: 60000000000, need: { cat: 'cosmic', n: 25 }, effect: { kind: 'cat', cat: 'cosmic', x: 2 }, wear: 'cosmic', desc: 'Cosmic Cats pull 2x.' },
  // The deep layers: big projects to save for all the way down to the core.
  { id: 'chest', name: 'Moth-proof Chest', cost: 40000000, need: { layer: 2 }, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x.' },
  { id: 'zoomies', name: 'Midnight Zoomies', cost: 100000000, need: { layer: 2 }, effect: { kind: 'frenzyTime', x: 1.5 }, desc: 'Frenzies last 1.5x as long.' },
  { id: 'circle', name: 'Knitting Circle', cost: 1000000000, need: { layer: 3 }, effect: { kind: 'windFromRate', pct: 0.1 }, desc: 'Each turn also pulls another 10% of what your cats pull in a second.' },
  { id: 'infinity', name: 'Infinity Scarf', cost: 3000000000, need: { layer: 3 }, effect: { kind: 'value', x: 1.25 }, desc: 'Every meter is worth 1.25x Yarn.' },
  { id: 'treehouse', name: 'Cat Treehouse', cost: 10000000000, need: { layer: 3 }, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x.' },
  { id: 'celestial', name: 'Celestial Loom', cost: 60000000000, need: { layer: 4 }, effect: { kind: 'value', x: 1.5 }, desc: 'Every meter is worth 1.5x Yarn.' },
  { id: 'nap', name: 'Great Group Nap', cost: 250000000000, need: { layer: 4 }, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x. They wake up refreshed.' },
  { id: 'quilt', name: 'World Quilt', cost: 1000000000000, need: { layer: 4 }, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x. The last stitch before the core.' },
];

// Each world after the first is a new planet: its own five layers (same fibers, new names
// and colors) and one rule of its own. After the fourth the list starts over ("Candy Planet II").
// rule kinds: knotRate {x}, momentum {decay, add}, frenzyTime {x}, value {x}
export const WORLDS = [
  { id: 'earth', name: 'Earth', rule: null, ruleText: '', sky: null, layers: null },
  {
    id: 'candy', name: 'Candy Planet', rule: { kind: 'knotRate', x: 2 }, ruleText: 'Sweet tooth: knots turn up twice as often.',
    sky: ['#4a2350', '#6b3170', '#2c1738'],
    layers: [
      { name: 'Cotton Candy Fluff', colors: ['#f7a6c9', '#e07aa8', '#ffd3e6'], note: 'Pink, sticky and gone in a second if it gets wet.' },
      { name: 'Licorice Twist', colors: ['#6b4a7d', '#45294f', '#9d7bb0'], note: 'Dark, chewy, and the cats will not stop licking it.' },
      { name: 'Caramel Chenille', colors: ['#d99a4e', '#a86a28', '#f3c98b'], note: 'Soft and golden. Smells like a fair in autumn.' },
      { name: 'Mint Boucle', colors: ['#7fd6b9', '#4fae92', '#c3f0e0'], note: 'Loopy, cool and fresh. Every cat sneezes once.' },
      { name: 'Sugar Glass Silk', colors: ['#f6e7b0', '#d8b860', '#fffbe8'], note: 'The sweetest thread there is. It crackles when it bends.' },
    ],
  },
  {
    id: 'moon', name: 'The Moon', rule: { kind: 'momentum', decay: 0.5, add: 1 }, ruleText: 'Low gravity: momentum fades half as fast and full momentum winds 1x more.',
    sky: ['#121735', '#202857', '#0a0d22'],
    layers: [
      { name: 'Moondust Angora', colors: ['#c9c3dc', '#9d96b8', '#ebe7f5'], note: 'Pale and powdery. Every pull leaves a footprint.' },
      { name: 'Crater Felt', colors: ['#7d7a92', '#5a5770', '#a9a6bd'], note: 'Pocked grey felt. The cats hide in the dents.' },
      { name: 'Tide Cotton', colors: ['#5a7fc4', '#3c5ea0', '#93b2e8'], note: 'It pulls the oceans of Earth. Gently, please.' },
      { name: 'Moonrock Mohair', colors: ['#6fd0e0', '#3fa3b8', '#b5eef5'], note: 'Cold, glowing and very, very fuzzy.' },
      { name: 'Silver Core Silk', colors: ['#d8dde6', '#a7afbd', '#ffffff'], note: 'Moonlight on a spool.' },
    ],
  },
  {
    id: 'sun', name: 'The Sun', rule: { kind: 'frenzyTime', x: 2 }, ruleText: 'Solar flares: frenzies last twice as long.',
    sky: ['#3a1530', '#5a2240', '#1f0a1a'],
    layers: [
      { name: 'Sunrise Wool', colors: ['#ffb36b', '#f08a3c', '#ffd9a8'], note: 'Warm as a windowsill at 7 in the morning.' },
      { name: 'Flare Cotton', colors: ['#ff7a5c', '#e0523a', '#ffb3a0'], note: 'It jumps off the ball in loops. The cats love that.' },
      { name: 'Ember Tweed', colors: ['#c2452f', '#8f2a1c', '#e9806a'], note: 'Crackling red tweed. Paws up!' },
      { name: 'Corona Mohair', colors: ['#ffd84a', '#e8b21d', '#fff0a0'], note: 'A halo of fuzz you can see from Earth.' },
      { name: 'White-Hot Silk', colors: ['#fff6e0', '#f2d9a0', '#ffffff'], note: 'The brightest thread in the sky.' },
    ],
  },
];

// Heirlooms: after each world you keep one for good (pick 1 of 3). Each can be taken up to `max` times.
// effect kinds: wind {x}, allCats {x}, knotRate {x}, knotReward {x}, cost {x} (projects and cats),
//   start {kitten, tabby} (cats you start each world with), offline {hours, pct}, momentum {decay, add}
export const HEIRLOOMS = [
  { id: 'needles', name: "Grandma's Needles", max: 3, effect: { kind: 'wind', x: 2 }, desc: 'Winding pulls 2x.' },
  { id: 'cattree', name: 'Cat Tree', max: 3, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x.' },
  { id: 'thimble', name: 'Lucky Thimble', max: 3, effect: { kind: 'knotRate', x: 1.3 }, desc: 'Knots turn up 1.3x as often.' },
  { id: 'spindle', name: 'Golden Spindle', max: 3, effect: { kind: 'knotReward', x: 1.4 }, desc: 'Knots pay 1.4x.' },
  { id: 'pattern', name: 'Pattern Book', max: 3, effect: { kind: 'cost', x: 0.8 }, desc: 'Cats and projects cost 20% less.' },
  { id: 'basket', name: 'Kitten Basket', max: 3, effect: { kind: 'start', kitten: 10, tabby: 5 }, desc: 'Start every world with 10 more Kittens and 5 Tabbies.' },
  { id: 'lap', name: 'Warm Lap', max: 2, effect: { kind: 'offline', hours: 6, pct: 0.25 }, desc: 'Away time: 6 hours more, and 25% more pay.' },
  { id: 'swift', name: 'Yarn Swift', max: 3, effect: { kind: 'momentum', decay: 0.7, add: 0.5 }, desc: 'Momentum fades 30% slower and winds 0.5x more at full.' },
];

// Colors shared by the scene and the cover (the CSS keeps its own copy in :root).
export const THEME = {
  felt: '#f4e9d8',      // cream felt background
  felt2: '#eadbc3',
  stitch: '#7a5a43',    // stitch lines and outlines
  ink: '#4a3428',
  space: ['#2b2350', '#3d3170', '#1c1738'], // the night sky the world floats in
  accent: '#e0567a',    // raspberry pink
  accent2: '#4fb0a5',   // teal
  gold: '#f2c443',
};
