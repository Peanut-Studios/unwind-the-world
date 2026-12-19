// All tuning numbers and content for Unwind the World. Pure data, no logic.

export const SAVE_KEY = 'unwind-the-world.save.v1';

export const RULES = {
  windPerTurn: 1,        // meters of yarn one full turn of the ball pulls (before multipliers)
  tapTurns: 0.25,        // a click (tug) counts as this many turns
  momentumPerTurn: 0.2,  // momentum gained per turn (0..1)
  momentumGrace: 0.5,    // seconds without winding before momentum starts to fall
  momentumDecay: 0.45,   // momentum lost per second after the grace
  momentumMax: 3,        // wind multiplier at full momentum (projects raise it)
  costGrowth: 1.15,      // each cat of a kind costs this much more than the last
  sellBack: 0,           // cats cannot be sold
  knotEvery: [45, 90],   // seconds between knots (random in range)
  knotLife: 13,          // seconds a knot stays before it slips away
  bundleSeconds: 60,     // a yarn bundle knot pays this many seconds of cat production...
  bundleMinTurns: 25,    // ...or this many turns of winding, whichever is more
  frenzyMult: 7,         // a frenzy knot multiplies cat output by this...
  frenzySeconds: 15,     // ...for this long
  frenzyChance: 0.4,     // chance a knot is a frenzy instead of a bundle
  offlineHours: 2,       // base offline cap
  offlinePct: 0.5,       // base offline efficiency
  worldGrowth: 6,        // each new world is this many times longer
  worldBonus: 2,         // each unwound world multiplies cats and winding by this
};

// The world is a ball of yarn in five layers, outside in. Deeper yarn is fancier:
// every meter pulled from a layer pays `value` Yarn. `length` is meters in world 1.
export const LAYERS = [
  { id: 'meadow', name: 'Meadow Wool', fiber: 'wool', value: 1, length: 10000, colors: ['#7fb55a', '#5c9442', '#a9d17c'], note: 'Grassy green wool with knitted trees and sheep.' },
  { id: 'ocean', name: 'Ocean Cotton', fiber: 'cotton', value: 1.5, length: 1500000, colors: ['#3f8fc4', '#2a6f9e', '#8cc8ea'], note: 'Cool blue cotton, still damp, smells like the sea.' },
  { id: 'stone', name: 'Bedrock Tweed', fiber: 'tweed', value: 2, length: 2500000000, colors: ['#8b8378', '#6a6259', '#b7ada0'], note: 'Scratchy grey tweed. The cats hate it. They pull anyway.' },
  { id: 'magma', name: 'Magma Mohair', fiber: 'mohair', value: 3, length: 80000000000, colors: ['#e2582f', '#b8371d', '#ffa057'], note: 'Fuzzy, glowing and very warm. Mind your paws.' },
  { id: 'core', name: 'Golden Core Silk', fiber: 'silk', value: 4, length: 200000000000, colors: ['#f2c443', '#cf9a1d', '#fff1a8'], note: 'The world\'s last thread. It hums when you pull it.' },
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
  { id: 'mittens', name: 'Kitten Mittens', cost: 120, need: { cat: 'kitten', n: 5 }, effect: { kind: 'cat', cat: 'kitten', x: 2 }, wear: 'kitten', desc: 'Kittens pull 2x.' },
  { id: 'scarf', name: 'Striped Scarf', cost: 900, need: { cat: 'tabby', n: 5 }, effect: { kind: 'cat', cat: 'tabby', x: 2 }, wear: 'tabby', desc: 'Tabbies pull 2x.' },
  { id: 'catnip', name: 'Catnip Pouch', cost: 2500, effect: { kind: 'allCats', x: 1.5 }, desc: 'All cats pull 1.5x.' },
  { id: 'bamboo', name: 'Bamboo Needles', cost: 4000, effect: { kind: 'wind', x: 3 }, desc: 'Winding pulls 3x yarn.' },
  { id: 'circular', name: 'Circular Needles', cost: 6000, effect: { kind: 'windFromRate', pct: 0.05 }, desc: 'Each turn also pulls 5% of your cats\' yarn per second.' },
  { id: 'catbed', name: 'Knitted Cat Bed', cost: 8000, effect: { kind: 'offline', hours: 8, pct: 0.5 }, desc: 'Cats keep pulling for up to 8 hours while you are away.' },
  { id: 'pompom', name: 'Pompom Hats', cost: 9000, need: { cat: 'kitten', n: 25 }, effect: { kind: 'cat', cat: 'kitten', x: 3 }, wear: 'kitten', desc: 'Kittens pull 3x.' },
  { id: 'sweater', name: 'Chonky Sweater', cost: 12000, need: { cat: 'chonk', n: 5 }, effect: { kind: 'cat', cat: 'chonk', x: 2 }, wear: 'chonk', desc: 'Chonks pull 2x.' },
  { id: 'laser', name: 'Laser Pointer', cost: 15000, effect: { kind: 'knotRate', x: 1.6 }, desc: 'Knots turn up 1.6x as often.' },
  { id: 'winder', name: 'Ball Winder', cost: 30000, effect: { kind: 'momentum', add: 1 }, desc: 'Full momentum winds 4x instead of 3x.' },
  { id: 'legwarmers', name: 'Legwarmers', cost: 45000, need: { cat: 'tabby', n: 25 }, effect: { kind: 'cat', cat: 'tabby', x: 3 }, wear: 'tabby', desc: 'Tabbies pull 3x.' },
  { id: 'beret', name: 'Little Beret', cost: 130000, need: { cat: 'siamese', n: 5 }, effect: { kind: 'cat', cat: 'siamese', x: 2 }, wear: 'siamese', desc: 'Siamese pull 2x.' },
  { id: 'spinwheel', name: 'Spinning Wheel', cost: 200000, effect: { kind: 'value', x: 1.5 }, desc: 'Every meter is worth 1.5x Yarn.' },
  { id: 'cable', name: 'Cable Needles', cost: 300000, effect: { kind: 'windFromRate', pct: 0.05 }, desc: 'Each turn also pulls another 5% of your cats\' yarn per second.' },
  { id: 'blanket', name: 'Cozy Blanket', cost: 450000, need: { cat: 'chonk', n: 25 }, effect: { kind: 'cat', cat: 'chonk', x: 3 }, wear: 'chonk', desc: 'Chonks pull 3x.' },
  { id: 'feather', name: 'Feather Wand', cost: 600000, effect: { kind: 'knotReward', x: 2 }, desc: 'Knots pay 2x.' },
  { id: 'earmuffs', name: 'Earmuffs', cost: 1400000, need: { cat: 'mainecoon', n: 5 }, effect: { kind: 'cat', cat: 'mainecoon', x: 2 }, wear: 'mainecoon', desc: 'Maine Coons pull 2x.' },
  { id: 'garden', name: 'Catnip Garden', cost: 2500000, effect: { kind: 'allCats', x: 2 }, desc: 'All cats pull 2x.' },
  { id: 'heated', name: 'Heated Blanket', cost: 4000000, effect: { kind: 'offline', hours: 12, pct: 1 }, desc: 'Away time pays in full, for up to 12 hours.' },
  { id: 'turtleneck', name: 'Turtleneck', cost: 6000000, need: { cat: 'siamese', n: 25 }, effect: { kind: 'cat', cat: 'siamese', x: 3 }, wear: 'siamese', desc: 'Siamese pull 3x.' },
  { id: 'bodysuit', name: 'Full Bodysuit', cost: 16000000, need: { cat: 'sphynx', n: 5 }, effect: { kind: 'cat', cat: 'sphynx', x: 2 }, wear: 'sphynx', desc: 'Sphynxes pull 2x. Finally warm.' },
  { id: 'golden', name: 'Golden Needles', cost: 25000000, effect: { kind: 'windFromRate', pct: 0.1 }, desc: 'Each turn also pulls another 10% of your cats\' yarn per second.' },
  { id: 'poncho', name: 'Poncho', cost: 40000000, need: { cat: 'mainecoon', n: 25 }, effect: { kind: 'cat', cat: 'mainecoon', x: 3 }, wear: 'mainecoon', desc: 'Maine Coons pull 3x.' },
  { id: 'loom', name: 'Great Loom', cost: 80000000, effect: { kind: 'value', x: 2 }, desc: 'Every meter is worth 2x Yarn.' },
  { id: 'crown', name: 'Knitted Crown', cost: 200000000, need: { cat: 'lion', n: 5 }, effect: { kind: 'cat', cat: 'lion', x: 2 }, wear: 'lion', desc: 'Lions pull 2x.' },
  { id: 'hood', name: 'Cozy Hood', cost: 400000000, need: { cat: 'sphynx', n: 25 }, effect: { kind: 'cat', cat: 'sphynx', x: 3 }, wear: 'sphynx', desc: 'Sphynxes pull 3x.' },
  { id: 'starscarf', name: 'Star Scarf', cost: 2500000000, need: { cat: 'cosmic', n: 5 }, effect: { kind: 'cat', cat: 'cosmic', x: 2 }, wear: 'cosmic', desc: 'Cosmic Cats pull 2x.' },
  { id: 'cape', name: 'Royal Cape', cost: 6000000000, need: { cat: 'lion', n: 25 }, effect: { kind: 'cat', cat: 'lion', x: 3 }, wear: 'lion', desc: 'Lions pull 3x.' },
  { id: 'shawl', name: 'Galaxy Shawl', cost: 60000000000, need: { cat: 'cosmic', n: 25 }, effect: { kind: 'cat', cat: 'cosmic', x: 3 }, wear: 'cosmic', desc: 'Cosmic Cats pull 3x.' },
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
