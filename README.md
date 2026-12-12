# TIDEBOUND — The Harbour Maze of the Ninth Tide

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/adityapramana24-creator/tidebound-harbour-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/adityapramana24-creator/tidebound-harbour-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

A 3D isometric maze game about a harbour filling with the tide. Chart
five stone harbours as you walk them, raise their bridges, and reach
the lighthouse gate before the water takes the chart.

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
- **Harbour chart** (bottom right) fills in as you explore; the tide
  clock and step counter run at top right.
- **Five levels, one new tool each:** a plain charting maze, a brass
  switch that raises a bridge through the tide gate, turning walls
  plus a sluice-canal shortcut, algae-slick stone that slides you
  onward, and two harbour wardens — one patrolling, one hunting —
  turned back by the tide crystal, which freezes both and throws
  every gate wide for ten seconds.
- **Pearls** hide in dead ends, so a wrong turn can still pay. Each
  level ends at the lighthouse gate with stars for time and pearls.

## Layout

- `game/index.html` — page and HUD shell
- `game/src/levels.js` — the five harbours and their teaching order
- `game/src/logic.js` — pure maze rules (generation, tools, wardens)
- `game/src/render3d.js` — isometric three.js harbour
- `game/src/hud.js` — tide clock, counters, harbour chart
- `game/src/audio.js` — synthesised harbour sounds, no audio files
- `game/src/main.js` — game flow and input
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to
  the output directory and writes `dossier.json`
- `tests/` — Node logic playtest and headless-Chrome browser playtest

## Verify

```sh
node tests/logic.test.mjs
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```
