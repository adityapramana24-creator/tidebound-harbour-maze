# TIDEBOUND — 144 harbour mazes, 24 acts, 12 route tools, charted map, timed and counted

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/adityapramana24-creator/tidebound-harbour-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/adityapramana24-creator/tidebound-harbour-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

A 3D isometric maze game about a harbour filling with the tide.
**144 harbour mazes in 24 acts of 6**, four building materials
(sandstone, timber, brick, iron), **12 named route tools**, **1998
pearls** on routes and in dead ends, a harbour chart that fills in gold as you
walk, and every run timed and counted: score, steps vs solver par,
% charted, and wrong turns — retracing your trail away from the objective costs
25 score and 2 seconds of tide (exploring new quays is free).

Built for the make.fun bounty "Make the best maze game"
(`best-maze-game-20261212-1200`).

## Play

```sh
node serve.ts
# open http://localhost:8327/
```

The game is static files under `game/` and plays offline in a desktop
browser. No build step and no network requests: three.js is vendored
as `game/vendor/three.module.min.js`.

## How it plays

- **Walk** with WASD or the arrow keys, or click a quay to chart a
  route there. Drag to look around, wheel to zoom.
- **24 acts × 6 mazes:** plain charting, a brass switch that raises
  a bridge through the tide gate, turning walls plus a sluice-canal
  shortcut, algae-slick stone that slides you onward, harbour
  wardens turned back by the tide crystal, a great brass key that
  must be carried to its gate, tide-current arrow tiles that shove
  you one quay further, then combination acts — key against the
  current, slick stone under watch, three wardens hunting the
  keyholder, the Last Bell, bell-watch, glass-current and bell-hunt
  acts, the Ninth Bell, pearl-diver and second-tide acts, deep-key,
  slick-current, rotator-storm, hunt-glass and bell-deep acts — and
  the Tenth Bell finale with every system at once.
  Three warden kinds: patrol, hunter, and one that cuts you off.
  Every generated chart is solver-validated before it is served:
  a maze the solver cannot finish is reseeded, never shipped.
- **12 route tools, named and counted in the side panel:** ⚿ Brass
  Key (fetch it, the key gate opens), ◆ Tide Crystal (freezes
  wardens, throws gates wide for 10s), ◉ Sluice Wheel (opens the
  canal shortcut), ✦ Harbour Flare [F] ×2 (charts the whole maze),
  ~ Backtrack Thread [B] ×2 (returns you to the start dock),
  ◎ Brass Compass [C] ×3 (draws the route to your objective),
  ⚓ Tide Anchor [A] ×2 (freezes tide clock and wardens for 8s),
  ✺ Storm Lantern [L] ×2 (charts every pearl, key and exit),
  🔔 Harbour Bell [G] ×2 (sends every warden back to its post),
  ◐ Tideglass [T] ×2 (holds turning walls open for 12s),
  ● Pearl Diver [E] ×2 (dives to the nearest untaken pearl),
  ♥ Second Tide [H] ×2 (+30s of tide and one heart back).
- **Counted, live:** score, tide clock, steps vs par (par is measured
  by a solver walking each maze with the real rules), % charted,
  wrong turns (retracing away) at −25 score / −2s tide, pearls +150, beating
  par at +10 per step. The harbour chart (bottom right) fills gold
  where you have walked; the red EXIT dot is the lighthouse gate.
- Each maze ends at the lighthouse gate with stars, score, steps/par,
  % charted and wrong turns on the finish card.

## Layout

- `game/index.html` — page and HUD shell (system panel + stats)
- `game/src/levels.js` — the 144 mazes: 24 acts × 6, teaching order
- `game/src/logic.js` — pure maze rules (generation, route tools,
  wardens, par, wrong-turn cost, score)
- `game/src/render3d.js` — isometric three.js harbour
- `game/src/hud.js` — system panel, counters, harbour chart
- `game/src/audio.js` — synthesised harbour sounds, no audio files
- `game/src/main.js` — game flow and input
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to
  the output directory and writes `dossier.json`
- `tests/` — Node logic playtest and headless-Chrome browser playtest

## Verify

```sh
node tests/logic.test.mjs
node tests/browser.mjs test
node tests/browser.mjs shots
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```
