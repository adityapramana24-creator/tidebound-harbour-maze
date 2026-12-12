// TIDEBOUND pure maze logic: generation, movement, tools, wardens.
// No rendering and no DOM here, so the same rules run in the browser
// game and in the Node playtest suite.

import { zoneOf } from './levels.js';

export const DIRS = {
  north: { dx: 0, dy: -1, wall: 'n', opposite: 's' },
  east: { dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  south: { dx: 0, dy: 1, wall: 's', opposite: 'n' },
  west: { dx: -1, dy: 0, wall: 'w', opposite: 'e' },
};
export const DIR_NAMES = Object.keys(DIRS);

export function cellKey(x, y) {
  return x + ',' + y;
}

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
    if (!options.length) {
      stack.pop();
      continue;
    }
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

// Breadth-first distances over a passability function.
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
// brass switch is a real tool and not decoration. Search solution
// edges in the back half for one whose closure disconnects the exit.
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
        const earlyA = fromStart.get(cellKey(x, y));
        const lateB = fromExit.get(cellKey(nx, ny));
        const earlyB = fromStart.get(cellKey(nx, ny));
        const lateA = fromExit.get(cellKey(x, y));
        const score = Math.min(earlyA + lateB, earlyB + lateA);
        if (score < span * 0.55 && (!best || score < best.score)) {
          best = {
            a: { x, y },
            b: { x: nx, y: ny },
            key: edgeKey(x, y, nx, ny),
            score,
          };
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
    cfg,
    cells,
    start,
    exit,
    solution,
    gate: null,
    switchCell: null,
    sluice: null,
    sluiceWheel: null,
    rotators: [],
    slippery: new Set(),
    crystalCell: null,
    pearls: new Map(),
    guardSpawns: [],
  };

  if (cfg.id >= 2) {
    level.gate = findGateEdge(cells, cfg, start, exit, solution);
    if (!level.gate) return null;
    const switchIndex = Math.max(2, Math.floor(level.gate.atIndex * 0.55));
    level.switchCell = { ...solution.cells[switchIndex] };
  }

  if (cfg.id >= 3) {
    level.sluice = findSluiceEdge(cells, cfg, start, exit, solution);
    if (!level.sluice) return null;
    // The wheel waits in the second zone, on the way through.
    const wheelSpot = solution.cells.find(
      (c) => zoneOf(cfg, c.x, c.y) === 1 && !(c.x === start.x && c.y === start.y),
    );
    level.sluiceWheel = wheelSpot ? { ...wheelSpot } : { ...solution.cells[Math.floor(solution.cells.length / 3)] };
  }

  if (cfg.id >= 3) {
    // Turning walls: closed walls beside the route that swing open on
    // the tide bell, offering timed shortcuts. The main route stays
    // open, so a closed turning wall costs time, never the run.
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
    for (let i = 0; i < 3 && candidates.length; i++) {
      const pick = candidates.splice(Math.floor(rnd() * candidates.length), 1)[0];
      level.rotators.push({ ...pick, period: 7, offset: i * 2.3 });
    }
    if (level.rotators.length < 2) return null;
  }

  if (cfg.id === 4) {
    // Algae belongs to level 4 alone: level 5 keeps the gate, sluice
    // and turning walls, but its new lesson is the wardens, and slick
    // stone under a hunt would blur that lesson.
    const taken = new Set([
      cellKey(start.x, start.y),
      cellKey(exit.x, exit.y),
      level.switchCell ? cellKey(level.switchCell.x, level.switchCell.y) : '',
      level.sluiceWheel ? cellKey(level.sluiceWheel.x, level.sluiceWheel.y) : '',
      cellKey(solution.cells[Math.floor(solution.cells.length * 0.5)].x,
        solution.cells[Math.floor(solution.cells.length * 0.5)].y),
    ]);
    const pool = solution.cells.filter((c) => !taken.has(cellKey(c.x, c.y)));
    let guard = 0;
    while (level.slippery.size < 12 && guard < 300) {
      guard++;
      const c = pool[Math.floor(rnd() * pool.length)];
      level.slippery.add(cellKey(c.x, c.y));
    }
  }

  // Pearls reward the wrong turn: they sit in dead ends.
  const ends = deadEnds(cells, cfg, start, exit)
    .filter((c) => !level.slippery.has(cellKey(c.x, c.y)));
  for (let i = ends.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ends[i], ends[j]] = [ends[j], ends[i]];
  }
  for (const end of ends.slice(0, cfg.pearls)) {
    level.pearls.set(cellKey(end.x, end.y), { x: end.x, y: end.y, taken: false });
  }

  if (cfg.id >= 5) {
    const mid = solution.cells[Math.floor(solution.cells.length * 0.5)];
    level.crystalCell = { ...mid };
    const patrolA = solution.cells[Math.floor(solution.cells.length * 0.62)];
    const patrolB = solution.cells[Math.floor(solution.cells.length * 0.86)];
    const hunter = solution.cells[Math.floor(solution.cells.length * 0.78)];
    level.guardSpawns = [
      { kind: 'patrol', x: patrolA.x, y: patrolA.y, waypoints: [{ ...patrolA }, { ...patrolB }], waypoint: 1, moveEvery: 0.55, timer: 0 },
      { kind: 'hunter', x: hunter.x, y: hunter.y, waypoints: [], waypoint: 0, moveEvery: 0.95, timer: 0 },
    ];
  }

  return level;
}

export function generateLevel(cfg) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const level = buildOnce(cfg, cfg.seed + attempt * 7919);
    if (level) return level;
  }
  throw new Error('could not generate level ' + cfg.id);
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
    gateOpen: !level.gate,
    sluiceOpen: false,
    crystalLeft: 0,
    crystalTaken: false,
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

// Can the keeper cross from (x,y) in direction dir right now?
export function canPass(run, x, y, dir) {
  const level = run.level;
  const d = DIRS[dir];
  const nx = x + d.dx;
  const ny = y + d.dy;
  if (nx < 0 || ny < 0 || nx >= level.cfg.width || ny >= level.cfg.height) return false;
  const key = edgeKey(x, y, nx, ny);
  if (level.gate && key === level.gate.key) {
    return run.gateOpen || run.crystalLeft > 0;
  }
  if (level.sluice && key === level.sluice.key) {
    return run.sluiceOpen || run.crystalLeft > 0;
  }
  const rotator = level.rotators.find((r) => r.key === key);
  if (rotator) return rotatorOpen(rotator, run.elapsed);
  return !level.cells[y][x][d.wall];
}

function guardPass(run) {
  // Wardens carry harbour keys: gates and turning walls do not stop
  // them, but stone does.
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

// One deliberate step. Slippery stone keeps the keeper sliding in the
// same direction until dry stone, a wall, or the lighthouse stops her.
export function stepPlayer(run, dir) {
  const events = [];
  if (run.status !== 'playing') return events;
  run.facing = dir;
  if (!canPass(run, run.player.x, run.player.y, dir)) {
    events.push({ type: 'bump', dir });
    return events;
  }
  const d = DIRS[dir];
  let slid = 0;
  for (;;) {
    run.player.x += d.dx;
    run.player.y += d.dy;
    run.steps++;
    arrive(run, events);
    if (run.status !== 'playing') break;
    const here = cellKey(run.player.x, run.player.y);
    if (!run.level.slippery.has(here)) break;
    if (!canPass(run, run.player.x, run.player.y, dir)) break;
    slid++;
    if (slid > 40) break;
  }
  if (slid > 0) events.push({ type: 'slide', cells: slid + 1 });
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

// Advance time: tide clock, crystal countdown, warden movement.
export function tickRun(run, dt) {
  const events = [];
  if (run.status !== 'playing') return events;
  run.elapsed += dt;
  run.timeLeft -= dt;
  if (run.invulnerableLeft > 0) run.invulnerableLeft = Math.max(0, run.invulnerableLeft - dt);
  if (run.crystalLeft > 0) {
    run.crystalLeft = Math.max(0, run.crystalLeft - dt);
    if (run.crystalLeft === 0) events.push({ type: 'crystal-end' });
  }
  if (run.timeLeft <= 0) {
    run.timeLeft = 0;
    run.status = 'lost';
    events.push({ type: 'lost', reason: 'tide' });
    run.events.push(...events);
    return events;
  }
  if (run.crystalLeft <= 0) {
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

// Route planning that knows about algae: a step onto slick stone
// ends wherever the slide stops, so the search transitions to the
// slide's resting cell, not the cell first entered.
export function slideRest(run, x, y, dir) {
  if (!canPass(run, x, y, dir)) return null;
  const d = DIRS[dir];
  let cx = x + d.dx;
  let cy = y + d.dy;
  let guard = 0;
  while (
    run.level.slippery.has(cellKey(cx, cy)) &&
    canPass(run, cx, cy, dir) &&
    guard < 40
  ) {
    cx += d.dx;
    cy += d.dy;
    guard++;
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
  // The exact cell may be a slide-through; accept any route whose
  // slide crosses the target by planning to its neighbours instead.
  return null;
}

export function starsFor(run) {
  const cfg = run.level.cfg;
  const timeShare = run.timeLeft / cfg.tideSeconds;
  const pearlShare = run.level.pearls.size ? run.pearls / run.level.pearls.size : 1;
  if (timeShare > 0.35 && pearlShare >= 0.5) return 3;
  if (timeShare > 0.15 || pearlShare >= 0.5) return 2;
  return 1;
}
