# Architecture: the contract between modules

Plain ES modules, no build. Rules are pure (`data.js`, `logic.js`, `bot.js`, `rng.js`: no DOM, run in Node).

## Rules (done, owned by the lead)
- `data.js`: `RULES`, `LAYERS` (id, name, value, length, colors[3], note), `CATS` (id, name, rate, cost, coat[3] = main/dark/light felt colors, blurb), `PROJECTS` (id, name, cost, need?, effect, wear?, desc), `THEME`, `SAVE_KEY`.
- `logic.js`: `class Game`, `fmt(n)`, `fmtMeters(m)`, `fmtTime(s)`, `CAT_BY_ID`, `PROJECT_BY_ID`.
  - State read by views: `yarn, lifetimeYarn, worldYarn, unwound, layer, done, world, cats{id:n}, seen{id:true}, projects[ids], momentum (0..1), knot ({id, kind:'bundle'|'frenzy', u, v, life} or null; u,v in -1..1 = position on the ball's face, x right, y down), frenzy (seconds left), time, worldTime, turns, knotsUntied`.
  - Derived: `rate()` m/s from cats (with frenzy), `yarnRate()`, `yarnPerMeter()`, `metersPerTurn()`, `momentumMult()`, `momentumMax()`, `layerProgress()` (0..1 in the current layer), `worldProgress()`, `layerStart(i)`, `layerLength(i)`, `worldLength()`, `remaining()`, `catRate(id)`, `catCost(id, n)`, `maxBuy(id)`, `shopProjects()`, `needMet(p)`, `canBuyProject(id)`, `has(id)`, `offline()` → {hours, pct}.
  - Verbs: `step(dt)`, `wind(turns)`, `tap()`, `buyCat(id, n)`, `buyProject(id)`, `untie(id)`, `reknit()`, `applyOffline(seconds)` → {seconds, capped, meters, yarn}.
  - Save: `toSave(now)` → plain object, `Game.fromSave(obj)` → Game or null.
  - `drain()` returns and clears the event list. Events (`type` plus fields):
    - `wind` {turns, meters, yarn} · `tap` {meters}
    - `buyCat` {id, n, first, cost} · `project` {id, wear} · `reveal` {id} (a new cat shows in the shop)
    - `knotSpawn` {id, kind} · `knotGone` {id} · `untie` {id, kind, meters?, yarn?, seconds?, mult?} · `frenzyEnd`
    - `layer` {index} (just broke into LAYERS[index]) · `worldDone` {world, time} · `reknit` {world}
- `bot.js`: `class Bot` (`decide(game, dt)` → list of actions `{type:'wind', turns} | {type:'untie', id} | {type:'buyCat', id, n} | {type:'project', id} | {type:'reknit'}`), `apply(game, action)`.

## Main loop (main.js)
Fixed step 1/60 s: `game.step(STEP)`, then `const ev = game.drain()` is passed to `scene.handle(ev, game)`, `sound.handle(ev, game)` and `ui.handle(ev, game)` every frame (same array to all three). `scene.update(dt, game)` and `scene.draw(game)` every animation frame. `sound.update(dt, game)` every frame (purr level, whirr). `?manual` in the URL stops the real-time clock; `__pw.advance(sec)` then drives it (used by the smoke test).

## Scene (scene.js)  `export class Scene`
- `constructor(canvas)`: draws at full device resolution. `resize()` reads the canvas's CSS size and `devicePixelRatio`; all scene coordinates are CSS pixels.
- `handle(events, game)`, `update(dt, game)`, `draw(game)`.
- `ball()` → `{x, y, r}` the ball's centre and radius in CSS pixels (input uses it to measure winding angles).
- `knotAt(x, y, game)` → knot id or null (CSS px relative to the canvas). `knotScreen(game)` → `{x, y, r}` or null (for the bot/smoke test).
- `spin(turns)`: the ball turns visibly when wound (main.js calls it with the turns the input produced; cats also turn it slowly on their own).
- `wind feedback`: the scene draws the momentum ring around the ball from `game.momentum`.
- Floating numbers (+12 m, +1.2k Yarn) and bursts are drawn on the canvas.

## Sound (audio.js)  `export class Sound`
- `constructor()`, `unlock()` (call on the first user gesture), `setVolume(0..1)`, `setMuted(bool)`, `setMusic(bool)`, `handle(events, game)`, `update(dt, game)`, `ui(kind)` for interface clicks (`'click'|'hover'|'error'|'open'|'close'`).
- All sounds synthesized, nothing loaded. Must never throw when the AudioContext is missing or suspended (Node or headless).

## UI (index.html, css/style.css, ui.js, main.js)
Selectors the smoke test relies on:
- `#scene` the stage canvas; `[data-act="start"]` title button; `[data-act="close"]` closes any modal (away earnings, layer card); `[data-act="reknit"]` knit a new world (on the world-done modal); `[data-act="settings"]`, `[data-act="wipe"]`.
- `[data-cat="<id>"][data-n="1"|"10"|"max"]` buy buttons (`disabled` when not affordable); `[data-project="<id>"]` project buttons (`disabled` when not affordable).
- `#yarn`, `#yarnRate`, `#progress`.
- `window.__pw = { state, game: () => state.game, advance(sec), save(), load(), wipe(), scene, sound }` and `document.body.dataset.ready = '1'` when ready. `state.phase` is `'title' | 'play'`; `state.modal` is the open modal's name or null.
- Saves: `localStorage[SAVE_KEY] = JSON.stringify(game.toSave())` every 10 s, after any purchase and on `visibilitychange`/`pagehide`. On load: `Game.fromSave`, then `applyOffline((Date.now() - savedAt)/1000)` and the away card if more than 60 s.
