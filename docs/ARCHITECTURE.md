# Architecture: the contract between modules

Plain ES modules, no build. Rules are pure (`data.js`, `logic.js`, `bot.js`, `rng.js`: no DOM, run in Node).

## Rules (done, owned by the lead)
- `data.js`: `RULES` (incl. `milestones`, `windRadius`, `windMinRadius`, `windMinCredit`, `knotWarn`), `LAYERS` (id, name, value, length, colors[3], note), `CATS` (id, name, rate, cost, coat[3] = main/dark/light felt colors, blurb), `PROJECTS` (id, name, cost, need?, effect, wear?, desc), `THEME`, `SAVE_KEY`, `WORLDS` (per world: id, name, rule, ruleText, sky colors or null, layers[5] overrides {name, colors, note} or null), `HEIRLOOMS` (id, name, max, effect, desc), `LEGACY_V1` (old layer lengths for save migration).
- `logic.js`: `class Game`, `fmt(n)`, `fmtMeters(m)`, `fmtTime(s)`, `CAT_BY_ID`, `PROJECT_BY_ID`, `HEIRLOOM_BY_ID`.
  - Worlds: `world` (0 = Earth), `worldInfo()` → {id, name (e.g. 'Candy Planet', 'Earth II'), rule, ruleText, sky, index}, `layerInfo(i)` → the layer as this world shows it ({name, colors, note, fiber, value, ...}). ALWAYS use `game.layerInfo(i)` for layer names and colors, never `LAYERS[i]` directly.
  - Heirlooms: `heirlooms {id: level}`, `pendingPicks` (heirlooms still to choose), `heirloomOffer` (ids on offer), `pickHeirloom(id)`.
  - New derived: `layerLeft()` meters to the next layer, `flow` (Yarn/s actually earned, cats + winding, smoothed), `bestFlow`, `catYarnRate(id)` Yarn/s per cat, `catGain(id, n)` Yarn/s that buying n adds (milestones included), `bestCat()` the best-value cat id, `milestones(n)`, `nextMilestone(n)`, `projectCost(p)` (ALWAYS use this, never `p.cost`: prices scale per world and with heirlooms), `knotValue()` → bundle {kind, yarn, meters, seconds} or frenzy {kind, mult, seconds}, `frenzySeconds()`, `frenzyMult()`, `holdKnots` (set true while a window covers the ball: knots wait), `momentumDecay()`.
  - State read by views: `yarn, lifetimeYarn, worldYarn, unwound, layer, done, world, cats{id:n}, seen{id:true}, projects[ids], momentum (0..1), knot ({id, kind:'bundle'|'frenzy', u, v, life} or null; u,v in -1..1 = position on the ball's face, x right, y down), frenzy (seconds left), time, worldTime, turns, knotsUntied`.
  - Derived: `rate()` m/s from cats (with frenzy), `yarnRate()`, `yarnPerMeter()`, `metersPerTurn()`, `momentumMult()`, `momentumMax()`, `layerProgress()` (0..1 in the current layer), `worldProgress()`, `layerStart(i)`, `layerLength(i)`, `worldLength()`, `remaining()`, `catRate(id)`, `catCost(id, n)`, `maxBuy(id)`, `shopProjects()`, `needMet(p)`, `canBuyProject(id)`, `has(id)`, `offline()` → {hours, pct}.
  - Verbs: `step(dt)`, `wind(turns)`, `tap()`, `buyCat(id, n)`, `buyProject(id)`, `untie(id)`, `reknit()`, `applyOffline(seconds)` → {seconds, capped, meters, yarn}.
  - Save: `toSave(now)` → plain object, `Game.fromSave(obj)` → Game or null.
  - `drain()` returns and clears the event list. Events (`type` plus fields):
    - `wind` {turns, meters, yarn} · `tap` {meters}
    - `buyCat` {id, n, first, cost} · `project` {id, wear} · `reveal` {id} (a new cat shows in the shop)
    - `knotSpawn` {id, kind} · `knotGone` {id} · `untie` {id, kind, meters?, yarn?, seconds?, mult?} · `wind` and `untie` carry `yarn` (show Yarn to players, not meters) · `frenzyEnd`
    - `layer` {index} (just broke into layer index) · `worldDone` {world, time} · `reknit` {world}
    - `milestone` {id, count, x} (a cat kind just doubled) · `heirloom` {id, level}
- `bot.js`: `class Bot` (`decide(game, dt)` → list of actions `{type:'wind', turns} | {type:'untie', id} | {type:'buyCat', id, n} | {type:'project', id} | {type:'reknit'}`), `apply(game, action)`.

## Main loop (main.js)
Fixed step 1/60 s: `game.step(STEP)`, then `const ev = game.drain()` is passed to `scene.handle(ev, game)`, `sound.handle(ev, game)` and `ui.handle(ev, game)` every frame (same array to all three). `scene.update(dt, game)` and `scene.draw(game)` every animation frame. `sound.update(dt, game)` every frame (purr level, whirr). `?manual` in the URL stops the real-time clock; `__pw.advance(sec)` then drives it (used by the smoke test).

## Scene (scene.js)  `export class Scene`
- `constructor(canvas, opts)`: `opts.cover` = cover layout (tools/cover.html), `opts.quality` 2|1|0 (drops by itself on slow frames). Draws at full device resolution. `resize()` reads the canvas's CSS size and `devicePixelRatio`; all scene coordinates are CSS pixels.
- `handle(events, game)`, `update(dt, game)`, `draw(game)`.
- `ball()` → `{x, y, r}` the ball's centre and radius in CSS pixels (input uses it to measure winding angles).
- `knotAt(x, y, game)` → knot id or null (CSS px relative to the canvas). `knotScreen(game)` → `{x, y, r}` or null (for the bot/smoke test).
- `pointer(x, y)` (optional): wind floaters rise from the pointer for 0.6 s.
- `setWorld(game)`: called after load and reknit; resets caches, sky and decorations for the current planet (`game.worldInfo()`, `game.layerInfo(i)`). `L(i)` is the cached layer info. `floatSpot()` picks a spot for a floater off the ball's face; `flushYarn(game)` merges small Yarn floaters (at most 3 a second, 8 alive).
- The knot is drawn on top of everything, blinks in its last `RULES.knotWarn` seconds and shows a pause mark while `game.holdKnots`. `knotAt` accepts a radius of max(34 px, 1.5x the knot).
- `ball()` moves as the world shrinks (the ball sits on the hill): read it fresh for winding angles. `update()` notices size and DPR changes by itself.
- `spin(turns)`: the ball turns visibly when wound (main.js calls it with the turns the input produced; cats also turn it slowly on their own).
- `wind feedback`: the scene draws the momentum ring around the ball from `game.momentum`.
- Floating numbers (+12 m, +1.2k Yarn) and bursts are drawn on the canvas.

## Sound (audio.js)  `export class Sound`
- `constructor()`, `unlock()` (call on the first user gesture), `setVolume(0..1)`, `setMuted(bool)`, `setMusic(bool)`, `handle(events, game)`, `update(dt, game)`, `ui(kind)` for interface clicks (`'click'|'hover'|'error'|'open'|'close'`).
- `unlock()` must be called on a user gesture or nothing plays (autoplay policy). Settings (volume, mute, music) are persisted by the UI in localStorage `unwind-the-world.settings`, not by audio.js.
- All sounds synthesized, nothing loaded. Must never throw when the AudioContext is missing or suspended (Node or headless).

## UI (index.html, css/style.css, ui.js, main.js)
Selectors the smoke test relies on:
- `#scene` the stage canvas; `[data-act="start"]` title button; `[data-act="close"]` closes any modal (away earnings, settings); `[data-heirloom="<id>"]` picks an heirloom on the heirloom modal (`state.modal === 'heirloom'`, no close button); `[data-act="reknit"]` knit a new world (on the world-done modal); `[data-act="settings"]`, `[data-act="wipe"]`.
- `[data-cat="<id>"][data-n="1"|"10"|"max"]` buy buttons (`disabled` when not affordable); `[data-project="<id>"]` project buttons (`disabled` when not affordable).
- `#yarn`, `#yarnRate` (total flow, cats plus winding; sub-line cats only), `#progress` (countdown to the next layer); `#knotPill [data-act="untie"]` the knot badge (worth and a warning; click unties); `#layerBanner` the new-layer banner (never takes input, there is no layer modal); `[data-act="mute"]`, `[data-act="music"]`. Locked projects carry `data-locked` (not `data-project`); unrevealed cat rows are `hidden`.
- Winding input: press within `ball().r * 1.25 + 24` of the centre, then the angle change around the centre counts as turns (capped at 5 turns per real second, flushed once a frame). Turn credit is weighted by the drag radius: `min(1, max(RULES.windMinCredit, r / (RULES.windRadius * max(ball r, RULES.windMinRadius))))`, so scribbles pay less than big circles. A short press (< 0.08 turns, < 450 ms) is a tap; a press on the knot unties it, and so does dragging across it (checked at 4 points per move). While any modal is open `game.holdKnots = true` (knots wait).
- `window.__pw = { state, game: () => state.game, advance(sec), save(), load(), wipe(), scene, sound, ui, start, tap }` and `document.body.dataset.ready = '1'` when ready. `state.phase` is `'title' | 'play'`; `state.modal` is the open modal's name or null.
- Saves: `localStorage[SAVE_KEY] = JSON.stringify(game.toSave())` every 10 s, after any purchase and on `visibilitychange`/`pagehide`. On load: `Game.fromSave`, then `applyOffline((Date.now() - savedAt)/1000)` and the away card if more than 60 s.
