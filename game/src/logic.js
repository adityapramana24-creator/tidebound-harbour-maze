// TIDEBOUND v6 pure maze logic: generation, movement, route tools,
// wardens, par, wrong-turn cost and score. No rendering and no DOM
// here, so the same rules run in the browser game and in the Node
// playtest suite. 144 harbour mazes in 24 acts of 6, twelve named
// route tools, measured par, and a wrong-turn price on retracing.

import { zoneOf } from './levels.js';

export const DIRS = {
  north: { dx: 0, dy: -1, wall: 'n', opposite: 's' },
  east: { dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  south: { dx: 0, dy: 1, wall: 's', opposite: 'n' },
  west: { dx: -1, dy: 0, wall: 'w', opposite: 'e' },
};
export const DIR_NAMES = Object.keys(DIRS);

export function cellKey(x, y) { return x + ',' + y; }

export function edgeKey(ax, ay, bx, by) {
  const a = cellKey(ax, ay);
  const b = cellKey(bx, by);
  return a < b ? a + '|' + b : b + '|' + a;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blankCells(width, height) {
  const cells = [];
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) {
      row.push({ x, y, n: true, e: true, s: true, w: true, visited: false });
    }
    cells.push(row);
  }
  return cells;
}

function carveMaze(cells, width, height, start, rnd) {
  const stack = [start];
  cells[start.y][start.x].visited = true;
  while (stack.length) {
    const here = stack[stack.length - 1];
    const options = [];
    for (const name of DIR_NAMES) {
      const d = DIRS[name];
      const nx = here.x + d.dx;
      const ny = here.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (!cells[ny][nx].visited) options.push({ name, nx, ny });
    }
    if (!options.length) { stack.pop(); continue; }
    const pick = options[Math.floor(rnd() * options.length)];
    const d = DIRS[pick.name];
    cells[here.y][here.x][d.wall] = false;
    cells[pick.ny][pick.nx][d.opposite] = false;
    cells[pick.ny][pick.nx].visited = true;
    stack.push({ x: pick.nx, y: pick.ny });
  }
}

function openLoops(cells, width, height, count, rnd) {
  let opened = 0;
  let guard = 0;
  while (opened < count && guard < 400) {
    guard++;
    const x = Math.floor(rnd() * width);
    const y = Math.floor(rnd() * height);
    const name = DIR_NAMES[Math.floor(rnd() * 4)];
    const d = DIRS[name];
    const nx = x + d.dx;
    const ny = y + d.dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    if (!cells[y][x][d.wall]) continue;
    cells[y][x][d.wall] = false;
    cells[ny][nx][d.opposite] = false;
    opened++;
  }
}

export function bfsDistances(width, height, from, canPass) {
  const dist = new Map();
  const queue = [from];
  dist.set(cellKey(from.x, from.y), 0);
  while (queue.length) {
    const here = queue.shift();
    const hereDist = dist.get(cellKey(here.x, here.y));
    for (const name of DIR_NAMES) {
      const d = DIRS[name];
      const nx = here.x + d.dx;
      const ny = here.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (dist.has(cellKey(nx, ny))) continue;
      if (!canPass(here.x, here.y, name)) continue;
      dist.set(cellKey(nx, ny), hereDist + 1);
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

export function findPath(width, height, from, to, canPass) {
  if (from.x === to.x && from.y === to.y) return [];
  const prev = new Map();
  const queue = [from];
  prev.set(cellKey(from.x, from.y), null);
  while (queue.length) {
    const here = queue.shift();
    for (const name of DIR_NAMES) {
      const d = DIRS[name];
      const nx = here.x + d.dx;
      const ny = here.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const key = cellKey(nx, ny);
      if (prev.has(key)) continue;
      if (!canPass(here.x, here.y, name)) continue;
      prev.set(key, { from: cellKey(here.x, here.y), dir: name, x: nx, y: ny });
      if (nx === to.x && ny === to.y) {
        const dirs = [];
        let cursor = key;
        while (prev.get(cursor)) {
          dirs.push(prev.get(cursor).dir);
          cursor = prev.get(cursor).from;
        }
        return dirs.reverse();
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

function basePass(cells) {
  return (x, y, dir) => !cells[y][x][DIRS[dir].wall];
}

function solutionOf(cells, cfg, start, exit) {
  const dirs = findPath(cfg.width, cfg.height, start, exit, basePass(cells));
  const cellsOnPath = [{ ...start }];
  let x = start.x;
  let y = start.y;
  for (const dir of dirs || []) {
    x += DIRS[dir].dx;
    y += DIRS[dir].dy;
    cellsOnPath.push({ x, y });
  }
  return { dirs: dirs || [], cells: cellsOnPath };
}

// A gate must matter: closing it has to cut the lighthouse off, so the
// switch (or key) is a real tool and not decoration.
function findGateEdge(cells, cfg, start, exit, solution) {
  const total = solution.cells.length;
  for (let i = Math.floor(total * 0.45); i < total - 1; i++) {
    const a = solution.cells[i];
    const b = solution.cells[i + 1];
    const blocked = edgeKey(a.x, a.y, b.x, b.y);
    const canPass = (x, y, dir) => {
      if (cells[y][x][DIRS[dir].wall]) return false;
      return edgeKey(x, y, x + DIRS[dir].dx, y + DIRS[dir].dy) !== blocked;
    };
    const dist = bfsDistances(cfg.width, cfg.height, start, canPass);
    if (!dist.has(cellKey(exit.x, exit.y))) {
      return { a: { ...a }, b: { ...b }, key: blocked, atIndex: i };
    }
  }
  return null;
}

// The sluice is a designed escape route: one closed wall joining the
// early harbour to the late harbour. Opening it rewrites the route.
function findSluiceEdge(cells, cfg, start, exit, solution) {
  const fromStart = bfsDistances(cfg.width, cfg.height, start, basePass(cells));
  const fromExit = bfsDistances(cfg.width, cfg.height, exit, basePass(cells));
  const span = solution.cells.length;
  let best = null;
  for (let y = 0; y < cfg.height; y++) {
    for (let x = 0; x < cfg.width; x++) {
      for (const name of ['east', 'south']) {
        const d = DIRS[name];
        const nx = x + d.dx;
        const ny = y + d.dy;
        if (nx >= cfg.width || ny >= cfg.height) continue;
        if (!cells[y][x][d.wall]) continue;
        const score = Math.min(
          fromStart.get(cellKey(x, y)) + fromExit.get(cellKey(nx, ny)),
          fromStart.get(cellKey(nx, ny)) + fromExit.get(cellKey(x, y)),
        );
        if (score < span * 0.55 && (!best || score < best.score)) {
          best = { a: { x, y }, b: { x: nx, y: ny }, key: edgeKey(x, y, nx, ny), score };
        }
      }
    }
  }
  return best;
}

function deadEnds(cells, cfg, start, exit) {
  const ends = [];
  for (let y = 0; y < cfg.height; y++) {
    for (let x = 0; x < cfg.width; x++) {
      if ((x === start.x && y === start.y) || (x === exit.x && y === exit.y)) continue;
      const open = DIR_NAMES.filter((name) => !cells[y][x][DIRS[name].wall]).length;
      if (open === 1) ends.push({ x, y });
    }
  }
  return ends;
}

function buildOnce(cfg, seed) {
  const rnd = mulberry32(seed);
  const cells = blankCells(cfg.width, cfg.height);
  const start = { x: 0, y: cfg.height - 1 };
  const exit = { x: cfg.width - 1, y: 0 };
  carveMaze(cells, cfg.width, cfg.height, start, rnd);
  openLoops(cells, cfg.width, cfg.height, cfg.loops, rnd);
  const solution = solutionOf(cells, cfg, start, exit);

  const level = {
    cfg, cells, start, exit, solution,
    gate: null, switchCell: null, keyCell: null,
    sluice: null, sluiceWheel: null,
    rotators: [], slippery: new Set(), currents: new Map(),
    crystalCell: null, pearls: new Map(), guardSpawns: [],
  };

  const flags = cfg.flags || {};
  if (flags.gate) {
    level.gate = findGateEdge(cells, cfg, start, exit, solution);
    if (!level.gate) return null;
    const toolIndex = Math.max(2, Math.floor(level.gate.atIndex * 0.55));
    const toolCell = { ...solution.cells[toolIndex] };
    // Key acts lock the gate with a carried brass key instead of a
    // fixed switch: you must fetch it, then come back.
    if (flags.keyGate) level.keyCell = toolCell;
    else level.switchCell = toolCell;
  }

  if (flags.sluice) {
    level.sluice = findSluiceEdge(cells, cfg, start, exit, solution);
    if (!level.sluice) return null;
    // The wheel must be reachable before the gate, or the shortcut
    // it opens can never be used to matter.
    const beforeGate = solution.cells.slice(1, level.gate ? level.gate.atIndex : solution.cells.length);
    const wheelSpot = beforeGate.find((c) => zoneOf(cfg, c.x, c.y) === 1)
      || beforeGate[Math.floor(beforeGate.length / 2)]
      || solution.cells[Math.floor(solution.cells.length / 3)];
    level.sluiceWheel = { ...wheelSpot };
  }

  if (flags.rotators) {
    const nearRoute = new Set(solution.cells.map((c) => cellKey(c.x, c.y)));
    const candidates = [];
    for (let y = 0; y < cfg.height; y++) {
      for (let x = 0; x < cfg.width; x++) {
        for (const name of ['east', 'south']) {
          const d = DIRS[name];
          const nx = x + d.dx;
          const ny = y + d.dy;
          if (nx >= cfg.width || ny >= cfg.height) continue;
          if (!cells[y][x][d.wall]) continue;
          const key = edgeKey(x, y, nx, ny);
          if (level.sluice && key === level.sluice.key) continue;
          if (nearRoute.has(cellKey(x, y)) || nearRoute.has(cellKey(nx, ny))) {
            candidates.push({ a: { x, y }, b: { x: nx, y: ny }, key });
          }
        }
      }
    }
    const wanted = flags.rotators;
    for (let i = 0; i < wanted && candidates.length; i++) {
      const pick = candidates.splice(Math.floor(rnd() * candidates.length), 1)[0];
      level.rotators.push({ ...pick, period: 7, offset: i * 2.3 });
    }
    if (level.rotators.length < 2) return null;
  }

  if (flags.slippery) {
    const taken = new Set([
      cellKey(start.x, start.y), cellKey(exit.x, exit.y),
      level.switchCell ? cellKey(level.switchCell.x, level.switchCell.y) : '',
      level.keyCell ? cellKey(level.keyCell.x, level.keyCell.y) : '',
      level.sluiceWheel ? cellKey(level.sluiceWheel.x, level.sluiceWheel.y) : '',
    ]);
    const pool = solution.cells.filter((c) => !taken.has(cellKey(c.x, c.y)));
    let guard = 0;
    while (level.slippery.size < 12 && guard < 300) {
      guard++;
      const c = pool[Math.floor(rnd() * pool.length)];
      level.slippery.add(cellKey(c.x, c.y));
    }
  }

  if (flags.currents) {
    // Tide currents: arrow tiles on the route that shove the keeper
    // one quay further in the arrow direction. Arrows follow the
    // solution, so riding them is fast and fighting them is folly.
    const taken = new Set([
      cellKey(start.x, start.y), cellKey(exit.x, exit.y),
      level.switchCell ? cellKey(level.switchCell.x, level.switchCell.y) : '',
      level.keyCell ? cellKey(level.keyCell.x, level.keyCell.y) : '',
      level.sluiceWheel ? cellKey(level.sluiceWheel.x, level.sluiceWheel.y) : '',
    ]);
    for (let i = 6; i < solution.cells.length - 4; i += 6) {
      const c = solution.cells[i];
      const key = cellKey(c.x, c.y);
      if (taken.has(key) || level.slippery.has(key)) continue;
      level.currents.set(key, solution.dirs[i]);
    }
    if (level.currents.size < 4) return null;
  }

  if (level.keyCell) {
    // The key must be mandatory: with the key gate shut, the sluice
    // shut, and every turning wall swung open, the lighthouse still
    // has to be unreachable. Otherwise the key is decoration.
    const rotatorKeys = new Set(level.rotators.map((r) => r.key));
    const canPass = (x, y, dir) => {
      const d = DIRS[dir];
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= cfg.width || ny >= cfg.height) return false;
      const key = edgeKey(x, y, nx, ny);
      if (key === level.gate.key) return false;
      if (level.sluice && key === level.sluice.key) return false;
      if (rotatorKeys.has(key)) return true;
      return !cells[y][x][d.wall];
    };
    const dist = bfsDistances(cfg.width, cfg.height, start, canPass);
    if (dist.has(cellKey(exit.x, exit.y))) return null;
    if (!dist.has(cellKey(level.keyCell.x, level.keyCell.y))) return null;
  }

  // Pearls: half spaced along the solution route (clean play is
  // rewarded in the purse), half in dead ends (the detour gamble).
  // Placement always reaches cfg.pearls, so the banner count computed
  // from the table equals the generated count — the suite asserts it.
  const pearlTaken = new Set([
    cellKey(start.x, start.y), cellKey(exit.x, exit.y),
    level.switchCell ? cellKey(level.switchCell.x, level.switchCell.y) : '',
    level.keyCell ? cellKey(level.keyCell.x, level.keyCell.y) : '',
    level.sluiceWheel ? cellKey(level.sluiceWheel.x, level.sluiceWheel.y) : '',
  ]);
  const routePearls = Math.ceil(cfg.pearls / 2);
  const routeCells = solution.cells.filter((c) => !pearlTaken.has(cellKey(c.x, c.y)));
  for (let i = 0; i < routePearls && routeCells.length; i++) {
    const c = routeCells[Math.floor(((i + 0.5) / routePearls) * routeCells.length)];
    const key = cellKey(c.x, c.y);
    if (!level.pearls.has(key)) level.pearls.set(key, { x: c.x, y: c.y, taken: false });
  }
  const ends = deadEnds(cells, cfg, start, exit)
    .filter((c) => !level.slippery.has(cellKey(c.x, c.y)) && !level.currents.has(cellKey(c.x, c.y))
      && !level.pearls.has(cellKey(c.x, c.y)));
  for (let i = ends.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ends[i], ends[j]] = [ends[j], ends[i]];
  }
  for (const end of ends) {
    if (level.pearls.size >= cfg.pearls) break;
    level.pearls.set(cellKey(end.x, end.y), { x: end.x, y: end.y, taken: false });
  }
  for (const c of routeCells) {
    if (level.pearls.size >= cfg.pearls) break;
    const key = cellKey(c.x, c.y);
    if (!level.pearls.has(key)) level.pearls.set(key, { x: c.x, y: c.y, taken: false });
  }

  if (flags.crystal) {
    // Crystal near the harbour's heart, where it can be seen (and
    // raced for) from anywhere — not tucked in a corner.
    const from = Math.floor(solution.cells.length * 0.35);
    const to = Math.floor(solution.cells.length * 0.7);
    let best = solution.cells[from];
    let bestScore = Infinity;
    for (let i = from; i < to; i++) {
      const c = solution.cells[i];
      const score = Math.abs(c.x - cfg.width / 2) + Math.abs(c.y - cfg.height / 2);
      if (score < bestScore) { bestScore = score; best = c; }
    }
    level.crystalCell = { ...best };
  }
  if (flags.wardens) {
    const patrolA = solution.cells[Math.floor(solution.cells.length * 0.62)];
    const patrolB = solution.cells[Math.floor(solution.cells.length * 0.86)];
    const hunter = solution.cells[Math.floor(solution.cells.length * 0.78)];
    level.guardSpawns = [
      { kind: 'patrol', x: patrolA.x, y: patrolA.y, waypoints: [{ ...patrolA }, { ...patrolB }], waypoint: 1, moveEvery: 0.55, timer: 0 },
    ];
    if (flags.wardens >= 2) {
      level.guardSpawns.push(
        { kind: 'hunter', x: hunter.x, y: hunter.y, waypoints: [], waypoint: 0, moveEvery: 0.95, timer: 0 },
      );
    }
    if (flags.wardens >= 3) {
      // The third warden cuts you off: it runs for the quay ahead of
      // your facing, not the quay you stand on.
      const ambush = solution.cells[Math.floor(solution.cells.length * 0.7)];
      level.guardSpawns.push(
        { kind: 'ambush', x: ambush.x, y: ambush.y, waypoints: [], waypoint: 0, moveEvery: 0.8, timer: 0 },
      );
    }
  }
  return level;
}

export function generateLevel(cfg) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const level = buildOnce(cfg, cfg.seed + attempt * 7919);
    if (level) {
      level.par = computePar(level);
      // A maze the solver cannot finish is not a maze: algae and
      // currents can seal the resting-cell graph even when the cell
      // graph is open, so such a chart is rejected and reseeded.
      if (level.par !== null) return level;
    }
  }
  throw new Error('could not generate level ' + cfg.id);
}

// Par is measured, not guessed: a solver walks the maze with the real
// rules (fetching the key/switch when the gate bars the way, waiting
// out turning walls) and par is the steps it needed. Null means the
// solver never reached the lighthouse — the chart is unsolvable.
function computePar(level) {
  const run = createRun(level);
  run.invulnerableLeft = 99999;
  let guard = 0;
  let waited = 0;
  while (run.status === 'playing' && guard < 1200) {
    guard++;
    const objective = objectiveCell(run);
    const route = routeTo(run, objective.x, objective.y);
    if (!route || !route.length) {
      run.elapsed += 0.6; // wait for a turning wall to swing open
      waited += 0.6;
      if (waited > 9) return null; // a full swing cycle, still shut
      continue;
    }
    waited = 0;
    stepPlayer(run, route[0]);
    run.elapsed += 0.16;
  }
  return run.status === 'won' ? run.steps : null;
}

// The cell the keeper is currently bound for: the key/switch while
// its gate is shut, otherwise the lighthouse gate itself.
export function objectiveCell(run) {
  const level = run.level;
  if (level.gate && !run.gateOpen && run.crystalLeft <= 0) {
    return level.keyCell || level.switchCell || level.exit;
  }
  return level.exit;
}

export function rotatorOpen(rotator, elapsed) {
  const phase = (elapsed + rotator.offset) % rotator.period;
  return phase < rotator.period / 2;
}

export function createRun(level) {
  const run = {
    level,
    player: { ...level.start },
    facing: 'north',
    steps: 0,
    elapsed: 0,
    timeLeft: level.cfg.tideSeconds,
    status: 'playing',
    visited: new Set(),
    seen: new Set(),
    pearls: 0,
    switchOn: false,
    hasKey: false,
    gateOpen: !level.gate,
    sluiceOpen: false,
    crystalLeft: 0,
    anchorLeft: 0,
    rotatorHoldLeft: 0,
    crystalTaken: false,
    wrongTurns: 0,
    tools: {
      flare: 2, thread: 2, compass: 3, anchor: 2, lantern: 2,
      bell: 2, tideglass: 2, diver: 2, secondtide: 2,
    },
    hearts: 3,
    invulnerableLeft: 0,
    guards: level.guardSpawns.map((g) => ({ ...g, waypoints: g.waypoints.map((w) => ({ ...w })) })),
    pearlsState: new Map([...level.pearls].map(([k, p]) => [k, { ...p }])),
    events: [],
  };
  markSeen(run, run.player.x, run.player.y);
  return run;
}

function markSeen(run, x, y) {
  run.visited.add(cellKey(x, y));
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < run.level.cfg.width && ny < run.level.cfg.height) {
        run.seen.add(cellKey(nx, ny));
      }
    }
  }
}

export function canPass(run, x, y, dir) {
  const level = run.level;
  const d = DIRS[dir];
  const nx = x + d.dx;
  const ny = y + d.dy;
  if (nx < 0 || ny < 0 || nx >= level.cfg.width || ny >= level.cfg.height) return false;
  const key = edgeKey(x, y, nx, ny);
  if (level.gate && key === level.gate.key) return run.gateOpen || run.crystalLeft > 0;
  if (level.sluice && key === level.sluice.key) return run.sluiceOpen || run.crystalLeft > 0;
  const rotator = level.rotators.find((r) => r.key === key);
  if (rotator) return run.rotatorHoldLeft > 0 || rotatorOpen(rotator, run.elapsed);
  return !level.cells[y][x][d.wall];
}

function guardPass(run) {
  const level = run.level;
  return (x, y, dir) => {
    const d = DIRS[dir];
    const nx = x + d.dx;
    const ny = y + d.dy;
    if (nx < 0 || ny < 0 || nx >= level.cfg.width || ny >= level.cfg.height) return false;
    const key = edgeKey(x, y, nx, ny);
    if (level.gate && key === level.gate.key) return true;
    if (level.sluice && key === level.sluice.key) return run.sluiceOpen;
    if (level.rotators.some((r) => r.key === key)) return true;
    return !level.cells[y][x][d.wall];
  };
}

function arrive(run, events) {
  const level = run.level;
  const { x, y } = run.player;
  markSeen(run, x, y);
  const key = cellKey(x, y);
  const pearl = run.pearlsState.get(key);
  if (pearl && !pearl.taken) {
    pearl.taken = true;
    run.pearls++;
    events.push({ type: 'pearl', x, y, pearls: run.pearls });
  }
  if (level.switchCell && x === level.switchCell.x && y === level.switchCell.y && !run.switchOn) {
    run.switchOn = true;
    run.gateOpen = true;
    events.push({ type: 'switch', x, y });
  }
  if (level.keyCell && x === level.keyCell.x && y === level.keyCell.y && !run.hasKey) {
    run.hasKey = true;
    run.gateOpen = true;
    events.push({ type: 'key', x, y });
  }
  if (level.sluiceWheel && x === level.sluiceWheel.x && y === level.sluiceWheel.y && !run.sluiceOpen) {
    run.sluiceOpen = true;
    events.push({ type: 'sluice', x, y });
  }
  if (level.crystalCell && x === level.crystalCell.x && y === level.crystalCell.y && !run.crystalTaken) {
    run.crystalTaken = true;
    run.crystalLeft = 10;
    events.push({ type: 'crystal', x, y });
  }
  if (x === level.exit.x && y === level.exit.y) {
    run.status = 'won';
    events.push({ type: 'won', steps: run.steps, elapsed: run.elapsed });
  }
}

// One deliberate step. Algae keeps you sliding in the same direction;
// a current tile shoves you along its arrow. Both chain, both stop
// at walls, and a forced loop breaks instead of spinning forever.
export const WRONG_TURN_SCORE = 25;
export const WRONG_TURN_TIDE = 2;

export function stepPlayer(run, dir) {
  const events = [];
  if (run.status !== 'playing') return events;
  run.facing = dir;
  if (!canPass(run, run.player.x, run.player.y, dir)) {
    events.push({ type: 'bump', dir });
    return events;
  }
  // Wrong-turn price: retracing your own trail away from the current
  // objective (key/switch while gated, else the lighthouse) costs
  // score and tide. Exploring a quay you have never visited is never
  // wrong — dead-end pearls stay worth the detour. Forced
  // slides/currents are exempt: the harbour moved you.
  const visitedBefore = new Set(run.visited);
  const objective = objectiveCell(run);
  const distMap = bfsDistances(run.level.cfg.width, run.level.cfg.height,
    objective, (x, y, d) => canPass(run, x, y, d));
  const distBefore = distMap.get(cellKey(run.player.x, run.player.y));
  let moveDir = dir;
  let slid = 0;
  let pushed = 0;
  const forcedFrom = new Set();
  for (;;) {
    const d = DIRS[moveDir];
    run.player.x += d.dx;
    run.player.y += d.dy;
    run.steps++;
    arrive(run, events);
    if (run.status !== 'playing') break;
    const here = cellKey(run.player.x, run.player.y);
    let forced = null;
    if (run.level.slippery.has(here)) forced = moveDir;
    else if (run.level.currents.has(here)) forced = run.level.currents.get(here);
    if (!forced) break;
    if (forcedFrom.has(here)) break;
    if (!canPass(run, run.player.x, run.player.y, forced)) break;
    forcedFrom.add(here);
    if (run.level.currents.has(here) && !run.level.slippery.has(here)) pushed++;
    else slid++;
    moveDir = forced;
    if (slid + pushed > 40) break;
  }
  if (slid > 0) events.push({ type: 'slide', cells: slid + 1 });
  if (pushed > 0) events.push({ type: 'current', cells: pushed });
  const distAfter = distMap.get(cellKey(run.player.x, run.player.y));
  if (run.status === 'playing' && slid === 0 && pushed === 0 &&
      visitedBefore.has(cellKey(run.player.x, run.player.y)) &&
      distBefore !== undefined && distAfter !== undefined && distAfter > distBefore) {
    run.wrongTurns++;
    run.timeLeft = Math.max(0.5, run.timeLeft - WRONG_TURN_TIDE);
    events.push({
      type: 'wrong-turn', wrongTurns: run.wrongTurns,
      scoreCost: WRONG_TURN_SCORE, tideCost: WRONG_TURN_TIDE,
    });
  }
  checkGuardTouch(run, events);
  run.events.push(...events);
  return events;
}

function checkGuardTouch(run, events) {
  if (run.status !== 'playing' || run.crystalLeft > 0 || run.invulnerableLeft > 0) return;
  const caught = run.guards.some((g) => g.x === run.player.x && g.y === run.player.y);
  if (!caught) return;
  run.hearts--;
  events.push({ type: 'caught', hearts: run.hearts });
  if (run.hearts <= 0) {
    run.status = 'lost';
    events.push({ type: 'lost', reason: 'wardens' });
    return;
  }
  run.player = { ...run.level.start };
  run.timeLeft = Math.max(1, run.timeLeft - 10);
  run.invulnerableLeft = 2.5;
  markSeen(run, run.player.x, run.player.y);
}

function moveGuard(run, guard, events) {
  const cfg = run.level.cfg;
  let target = null;
  if (guard.kind === 'patrol') {
    target = guard.waypoints[guard.waypoint];
    if (guard.x === target.x && guard.y === target.y) {
      guard.waypoint = (guard.waypoint + 1) % guard.waypoints.length;
      target = guard.waypoints[guard.waypoint];
    }
  } else if (guard.kind === 'ambush') {
    const d = DIRS[run.facing];
    target = {
      x: Math.min(cfg.width - 1, Math.max(0, run.player.x + d.dx * 3)),
      y: Math.min(cfg.height - 1, Math.max(0, run.player.y + d.dy * 3)),
    };
    if (guard.x === target.x && guard.y === target.y) target = run.player;
  } else {
    target = run.player;
  }
  const dirs = findPath(cfg.width, cfg.height, guard, target, guardPass(run));
  if (dirs && dirs.length) {
    guard.x += DIRS[dirs[0]].dx;
    guard.y += DIRS[dirs[0]].dy;
    events.push({ type: 'guard-move', kind: guard.kind, x: guard.x, y: guard.y });
  }
}

export function tickRun(run, dt) {
  const events = [];
  if (run.status !== 'playing') return events;
  run.elapsed += dt;
  if (run.anchorLeft > 0) run.anchorLeft = Math.max(0, run.anchorLeft - dt);
  else run.timeLeft -= dt;
  if (run.invulnerableLeft > 0) run.invulnerableLeft = Math.max(0, run.invulnerableLeft - dt);
  if (run.crystalLeft > 0) {
    run.crystalLeft = Math.max(0, run.crystalLeft - dt);
    if (run.crystalLeft === 0) events.push({ type: 'crystal-end' });
  }
  if (run.rotatorHoldLeft > 0) {
    run.rotatorHoldLeft = Math.max(0, run.rotatorHoldLeft - dt);
    if (run.rotatorHoldLeft === 0) events.push({ type: 'tideglass-end' });
  }
  if (run.timeLeft <= 0) {
    run.timeLeft = 0;
    run.status = 'lost';
    events.push({ type: 'lost', reason: 'tide' });
    run.events.push(...events);
    return events;
  }
  if (run.crystalLeft <= 0 && run.anchorLeft <= 0) {
    for (const guard of run.guards) {
      guard.timer += dt;
      while (guard.timer >= guard.moveEvery && run.status === 'playing') {
        guard.timer -= guard.moveEvery;
        moveGuard(run, guard, events);
        checkGuardTouch(run, events);
      }
    }
  }
  run.events.push(...events);
  return events;
}

// Where does one step in dir actually come to rest, once algae and
// currents have had their say? Route planning transitions to the
// resting cell, not the cell first entered.
export function slideRest(run, x, y, dir) {
  if (!canPass(run, x, y, dir)) return null;
  let cx = x;
  let cy = y;
  let moveDir = dir;
  const forcedFrom = new Set();
  for (let guard = 0; guard < 42; guard++) {
    cx += DIRS[moveDir].dx;
    cy += DIRS[moveDir].dy;
    const here = cellKey(cx, cy);
    let forced = null;
    if (run.level.slippery.has(here)) forced = moveDir;
    else if (run.level.currents.has(here)) forced = run.level.currents.get(here);
    if (!forced) break;
    if (forcedFrom.has(here)) break;
    if (!canPass(run, cx, cy, forced)) break;
    forcedFrom.add(here);
    moveDir = forced;
  }
  return { x: cx, y: cy };
}

export function routeTo(run, tx, ty) {
  const cfg = run.level.cfg;
  const start = { ...run.player };
  if (start.x === tx && start.y === ty) return [];
  const prev = new Map();
  const queue = [start];
  prev.set(cellKey(start.x, start.y), null);
  while (queue.length) {
    const here = queue.shift();
    for (const dir of DIR_NAMES) {
      const rest = slideRest(run, here.x, here.y, dir);
      if (!rest) continue;
      if (rest.x < 0 || rest.y < 0 || rest.x >= cfg.width || rest.y >= cfg.height) continue;
      const key = cellKey(rest.x, rest.y);
      if (prev.has(key)) continue;
      prev.set(key, { from: cellKey(here.x, here.y), dir });
      if (rest.x === tx && rest.y === ty) {
        const dirs = [];
        let cursor = key;
        while (prev.get(cursor)) {
          dirs.push(prev.get(cursor).dir);
          cursor = prev.get(cursor).from;
        }
        return dirs.reverse();
      }
      queue.push(rest);
    }
  }
  return null;
}

// Twelve named route tools. Three are found in the harbour (brass
// key / switch, tide crystal, sluice wheel); nine ride in the
// keeper's satchel with hotkeys and counted charges, shown in the
// side panel.
export const ROUTE_TOOLS = [
  { id: 'key', name: 'Brass Key', hotkey: 'AUTO', desc: 'fetch it, the key gate opens' },
  { id: 'crystal', name: 'Tide Crystal', hotkey: 'AUTO', desc: 'freezes wardens, gates wide 10s' },
  { id: 'sluice', name: 'Sluice Wheel', hotkey: 'AUTO', desc: 'opens the canal shortcut' },
  { id: 'flare', name: 'Harbour Flare', hotkey: 'F', desc: 'charts the whole maze at once' },
  { id: 'thread', name: 'Backtrack Thread', hotkey: 'B', desc: 'returns you to the start dock' },
  { id: 'compass', name: 'Brass Compass', hotkey: 'C', desc: 'draws the route to your objective' },
  { id: 'anchor', name: 'Tide Anchor', hotkey: 'A', desc: 'freezes tide clock and wardens 8s' },
  { id: 'lantern', name: 'Storm Lantern', hotkey: 'L', desc: 'charts every pearl, key and exit' },
  { id: 'bell', name: 'Harbour Bell', hotkey: 'G', desc: 'sends every warden back to its post' },
  { id: 'tideglass', name: 'Tideglass', hotkey: 'T', desc: 'holds turning walls open 12s' },
  { id: 'diver', name: 'Pearl Diver', hotkey: 'E', desc: 'dives to the nearest untaken pearl' },
  { id: 'secondtide', name: 'Second Tide', hotkey: 'H', desc: '+30s tide and one heart back' },
];

export function chartedPct(run) {
  const total = run.level.cfg.width * run.level.cfg.height;
  return Math.round((run.seen.size / total) * 100);
}

export function scoreFor(run) {
  let score = run.pearls * 150 + run.visited.size * 10 + run.seen.size * 2
    - run.wrongTurns * WRONG_TURN_SCORE - run.steps;
  if (run.status === 'won') {
    score += Math.ceil(run.timeLeft) * 5
      + Math.max(0, (run.level.par || run.steps) - run.steps) * 10;
  }
  return Math.max(0, score);
}

// Spend one satchel tool. Returns events; an empty satchel or a
// blocked compass spends nothing.
export function useTool(run, tool) {
  const events = [];
  if (run.status !== 'playing') return events;
  if (tool === 'flare') {
    if (run.tools.flare <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    run.tools.flare--;
    for (let y = 0; y < run.level.cfg.height; y++) {
      for (let x = 0; x < run.level.cfg.width; x++) run.seen.add(cellKey(x, y));
    }
    events.push({ type: 'flare', left: run.tools.flare, charted: chartedPct(run) });
  } else if (tool === 'thread') {
    if (run.tools.thread <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    if (run.player.x === run.level.start.x && run.player.y === run.level.start.y) {
      events.push({ type: 'tool-empty', tool, reason: 'already at the dock' });
      return events;
    }
    run.tools.thread--;
    run.player = { ...run.level.start };
    run.invulnerableLeft = Math.max(run.invulnerableLeft, 1.5);
    markSeen(run, run.player.x, run.player.y);
    events.push({ type: 'thread', left: run.tools.thread });
  } else if (tool === 'compass') {
    if (run.tools.compass <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    const objective = objectiveCell(run);
    const route = routeTo(run, objective.x, objective.y);
    if (!route || !route.length) {
      events.push({ type: 'compass-blocked' });
      return events;
    }
    run.tools.compass--;
    events.push({
      type: 'compass', left: run.tools.compass, route,
      target: { ...objective },
    });
  } else if (tool === 'anchor') {
    if (run.tools.anchor <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    run.tools.anchor--;
    run.anchorLeft = 8;
    events.push({ type: 'anchor', left: run.tools.anchor, seconds: 8 });
  } else if (tool === 'lantern') {
    if (run.tools.lantern <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    run.tools.lantern--;
    const spots = [...run.pearlsState.values()].filter((p) => !p.taken);
    spots.push(run.level.exit);
    if (run.level.keyCell && !run.hasKey) spots.push(run.level.keyCell);
    if (run.level.crystalCell && !run.crystalTaken) spots.push(run.level.crystalCell);
    for (const spot of spots) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = spot.x + dx;
          const ny = spot.y + dy;
          if (nx >= 0 && ny >= 0 && nx < run.level.cfg.width && ny < run.level.cfg.height) {
            run.seen.add(cellKey(nx, ny));
          }
        }
      }
    }
    events.push({ type: 'lantern', left: run.tools.lantern, charted: chartedPct(run) });
  } else if (tool === 'bell') {
    if (run.tools.bell <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    if (!run.guards.length) {
      events.push({ type: 'tool-empty', tool, reason: 'no wardens to send home' });
      return events;
    }
    run.tools.bell--;
    run.guards.forEach((guard, i) => {
      const spawn = run.level.guardSpawns[i];
      guard.x = spawn.x;
      guard.y = spawn.y;
      guard.waypoint = spawn.waypoint;
      guard.timer = 0;
    });
    run.invulnerableLeft = Math.max(run.invulnerableLeft, 1.5);
    events.push({ type: 'bell', left: run.tools.bell, wardens: run.guards.length });
  } else if (tool === 'tideglass') {
    if (run.tools.tideglass <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    if (!run.level.rotators.length) {
      events.push({ type: 'tool-empty', tool, reason: 'no turning walls here' });
      return events;
    }
    run.tools.tideglass--;
    run.rotatorHoldLeft = 12;
    events.push({ type: 'tideglass', left: run.tools.tideglass, seconds: 12 });
  } else if (tool === 'diver') {
    if (run.tools.diver <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    // Dive to the nearest untaken pearl by real route distance.
    // A pearl behind a shut gate is not within reach and is skipped;
    // if none is reachable the charge is saved, never wasted.
    let best = null;
    for (const pearl of run.pearlsState.values()) {
      if (pearl.taken) continue;
      if (pearl.x === run.player.x && pearl.y === run.player.y) continue;
      const route = routeTo(run, pearl.x, pearl.y);
      if (!route || !route.length) continue;
      if (!best || route.length < best.distance) {
        best = { x: pearl.x, y: pearl.y, distance: route.length };
      }
    }
    if (!best) {
      events.push({ type: 'tool-empty', tool, reason: 'no pearl within reach' });
      return events;
    }
    run.tools.diver--;
    run.player = { x: best.x, y: best.y };
    run.invulnerableLeft = Math.max(run.invulnerableLeft, 1.5);
    arrive(run, events);
    events.push({
      type: 'diver', left: run.tools.diver,
      x: best.x, y: best.y, distance: best.distance, pearls: run.pearls,
    });
  } else if (tool === 'secondtide') {
    if (run.tools.secondtide <= 0) { events.push({ type: 'tool-empty', tool }); return events; }
    run.tools.secondtide--;
    run.timeLeft += 30;
    run.hearts = Math.min(3, run.hearts + 1);
    events.push({
      type: 'secondtide', left: run.tools.secondtide,
      seconds: 30, hearts: run.hearts, timeLeft: run.timeLeft,
    });
  }
  run.events.push(...events);
  return events;
}

export function starsFor(run) {
  const cfg = run.level.cfg;
  const timeShare = run.timeLeft / cfg.tideSeconds;
  const pearlShare = run.level.pearls.size ? run.pearls / run.level.pearls.size : 1;
  if (timeShare > 0.35 && pearlShare >= 0.5) return 3;
  if (timeShare > 0.15 || pearlShare >= 0.5) return 2;
  return 1;
}

// Counted content, from the generated levels themselves — the cover
// banner prints these numbers, so they can never drift from the game.
export function contentCounts(levels) {
  return {
    mazes: levels.length,
    acts: new Set(levels.map((l) => l.cfg.act)).size,
    tools: ROUTE_TOOLS.length,
    pearls: levels.reduce((sum, l) => sum + l.pearls.size, 0),
    wardens: Math.max(...levels.map((l) => l.guardSpawns.length)),
    rotators: levels.reduce((sum, l) => sum + l.rotators.length, 0),
    currents: levels.reduce((sum, l) => sum + l.currents.size, 0),
    cells: levels.reduce((sum, l) => sum + l.cfg.width * l.cfg.height, 0),
  };
}
