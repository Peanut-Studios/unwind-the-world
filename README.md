# Unwind the World

*The world is a ball of yarn. You have one kitten.*

A browser idle / incremental game. Drag circles around the world to wind its yarn off, buy cats that keep pulling, knit them gear, untie knots for bonuses, and unwind five layers (Meadow Wool to Golden Core Silk) to finish the world. Then knit a bigger one. Knitted-felt look, all drawn in code; all sound synthesized with WebAudio. Design and scope: [`GAME.md`](GAME.md).

Plain JavaScript ES modules, HTML and CSS: no bundler, no framework, no build step. `game/` is the web build.

## Run locally
```bash
node tools/serve.mjs game 8080   # or: npm run dev, or any static server on game/
```
Open http://127.0.0.1:8080/. URL options: `?seed=123` fixes the random seed, `?manual` stops the real-time clock (tests drive it with `__pw.advance(sec)`).

## Test
```bash
node tests/playtest.mjs   # rule checks + the bot plays whole worlds (Node, ~15 s)
node tests/smoke.mjs      # the bot plays a whole world in Chromium by clicking the real page; screenshots in build/screens
tools/verify.sh           # syntax, playtest, web build (under 10 MB), smoke test: must pass before shipping
```
Playwright: `npm ci && npx playwright install chromium` (CI does this).

## Module map
The contract between modules (state, events, selectors) is [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
- `game/js/data.js` tuning and content (layers, cats, projects, theme) · `logic.js` the rules (`Game`) · `bot.js` the playtest bot · `rng.js` seeded RNG. These are pure and run in Node.
- `game/js/scene.js` the stage canvas · `audio.js` synthesized sound · `ui.js` the interface · `main.js` wiring, saves and `window.__pw`.
- `tests/` playtest and smoke test · `tools/` dev server, verify, cover, ship · `itch/` cover, embed size and store page (applied automatically).

Pushing a `claude/*` branch with a green build ships it: `main` auto-ships to itch.io.
