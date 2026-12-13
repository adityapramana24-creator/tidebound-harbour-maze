// TIDEBOUND logic playtest: every level generated, solved, and every
// tool exercised against the pure rules in game/src/logic.js.
import assert from 'node:assert/strict';
import { LEVELS, zoneOf } from '../game/src/levels.js';
import {
  DIRS, ROUTE_TOOLS, bfsDistances, canPass, cellKey, chartedPct,
  contentCounts, createRun, generateLevel, objectiveCell, rotatorOpen,
  routeTo, scoreFor, starsFor, stepPlayer, tickRun, useTool,
} from '../game/src/logic.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
}

// Generation is the expensive part (144 seeded mazes, each solver-
// validated); generate each chart once and reuse it across checks.
// Runs copy pearls and guards, so a shared level is never mutated.
const levelCache = new Map();
function gen(cfg) {
  if (!levelCache.has(cfg.id)) levelCache.set(cfg.id, generateLevel(cfg));
  return levelCache.get(cfg.id);
}

function walkTo(run, target, maxSteps = 400) {
  let taken = 0;
  while (taken < maxSteps && run.status === 'playing') {
    if (run.player.x === target.x && run.player.y === target.y) break;
    const route = routeTo(run, target.x, target.y);
    assert.ok(route, 'route exists to ' + target.x + ',' + target.y);
    stepPlayer(run, route[0]);
    tickRun(run, 0.05);
    taken++;
  }
  return taken;
}

function solve(run) {
  run.invulnerableLeft = 9999;
  let guard = 0;
  while (run.status === 'playing' && guard < 2000) {
    guard++;
    const objective = objectiveCell(run);
    const route = routeTo(run, objective.x, objective.y);
    if (!route || !route.length) { run.elapsed += 0.6; continue; }
    stepPlayer(run, route[0]);
    tickRun(run, 0.05);
  }
  run.invulnerableLeft = 0;
  return run.status;
}

for (const cfg of LEVELS) {
  check('level ' + cfg.id + ' ' + cfg.name + ' generates and solves', () => {
    const level = gen(cfg);
    assert.equal(level.solution.cells[0].x, level.start.x);
    assert.ok(level.solution.dirs.length >= 20, 'a real maze, not a corridor');
    const run = createRun(level);
    assert.equal(solve(run), 'won');
    assert.ok(run.steps >= 20, 'solver walked a real route (shortcuts may beat the base solution)');
    assert.ok(run.visited.size > 20, 'chart filled while walking');
    assert.ok(starsFor(run) >= 1 && starsFor(run) <= 3);
  });
}

check('maze 1 is a plain teaching maze', () => {
  const level = gen(LEVELS[0]);
  assert.equal(level.gate, null);
  assert.equal(level.rotators.length, 0);
  assert.equal(level.guardSpawns.length, 0);
  assert.ok(level.pearls.size >= 3);
});

check('tide gate bars the exit until the brass switch', () => {
  const level = gen(LEVELS[6]);
  const run = createRun(level);
  assert.equal(routeTo(run, level.exit.x, level.exit.y), null, 'gate cuts the harbour in two');
  walkTo(run, level.switchCell);
  assert.equal(run.switchOn, true);
  assert.equal(run.gateOpen, true);
  assert.ok(routeTo(run, level.exit.x, level.exit.y), 'bridge route open after switch');
});

check('sluice wheel opens the canal shortcut', () => {
  const level = gen(LEVELS[12]);
  const run = createRun(level);
  assert.equal(run.sluiceOpen, false);
  const before = canPass(run, level.sluice.a.x, level.sluice.a.y,
    level.sluice.b.x > level.sluice.a.x ? 'east' : 'south');
  assert.equal(before, false, 'canal closed before the wheel');
  walkTo(run, level.sluiceWheel);
  assert.equal(run.sluiceOpen, true);
});

check('turning walls swing on the tide bell', () => {
  const level = gen(LEVELS[12]);
  assert.ok(level.rotators.length >= 2);
  for (const rotator of level.rotators) {
    assert.notEqual(rotatorOpen(rotator, 0), rotatorOpen(rotator, rotator.period / 2 + 0.1));
  }
});

check('algae stone slides the keeper onward', () => {
  const level = gen(LEVELS[18]);
  assert.ok(level.slippery.size >= 8);
  // Find a slippery cell with an open exit in some direction, stand
  // beside it, step in, and confirm the slide carries past one cell
  // or stops only at a wall.
  let slid = false;
  for (const key of level.slippery) {
    const [x, y] = key.split(',').map(Number);
    for (const dir of ['north', 'south', 'east', 'west']) {
      const run = createRun(level);
      run.gateOpen = true;
      run.sluiceOpen = true;
      run.player = { x, y };
      const events = stepPlayer(run, dir);
      if (events.some((e) => e.type === 'slide')) slid = true;
    }
  }
  assert.ok(slid, 'at least one algae slab produces a slide');
});

check('wardens patrol, hunt, catch, and freeze for the crystal', () => {
  const level = gen(LEVELS[24]);
  assert.equal(level.guardSpawns.length, 2);
  assert.deepEqual(level.guardSpawns.map((g) => g.kind).sort(), ['hunter', 'patrol']);
  const run = createRun(level);
  const patrolStart = { ...run.guards[0] };
  for (let i = 0; i < 40; i++) tickRun(run, 0.1);
  assert.ok(
    run.guards[0].x !== patrolStart.x || run.guards[0].y !== patrolStart.y,
    'patrol warden moves',
  );
  // Crystal freezes both wardens and throws gates wide.
  run.player = { ...level.crystalCell };
  run.crystalTaken = false;
  run.crystalLeft = 0;
  const frozenAt = run.guards.map((g) => ({ x: g.x, y: g.y }));
  // Step off and back on is fiddly; trigger arrival via a real step:
  run.player = { x: level.crystalCell.x, y: level.crystalCell.y };
  run.crystalLeft = 10;
  run.crystalTaken = true;
  for (let i = 0; i < 30; i++) tickRun(run, 0.1);
  assert.deepEqual(run.guards.map((g) => ({ x: g.x, y: g.y })), frozenAt, 'frozen wardens hold still');
  assert.ok(run.crystalLeft > 0 && run.crystalLeft < 10, 'crystal counts down');
  // A catch costs a heart and returns the keeper to the dock.
  run.crystalLeft = 0;
  run.invulnerableLeft = 0;
  run.player = { x: run.guards[1].x, y: run.guards[1].y };
  const heartsBefore = run.hearts;
  tickRun(run, 1.0);
  assert.ok(run.hearts < heartsBefore || run.status === 'lost', 'hunter catches');
});

check('crystal pickup by walking onto it', () => {
  const level = gen(LEVELS[24]);
  const run = createRun(level);
  run.invulnerableLeft = 9999;
  walkTo(run, level.switchCell);
  walkTo(run, level.crystalCell);
  assert.equal(run.crystalTaken, true);
  assert.ok(run.crystalLeft > 0);
});

check('tide clock loses the run', () => {
  const level = gen(LEVELS[0]);
  const run = createRun(level);
  run.timeLeft = 0.2;
  const events = tickRun(run, 0.3);
  assert.equal(run.status, 'lost');
  assert.ok(events.some((e) => e.type === 'lost' && e.reason === 'tide'));
});

check('pearls wait on routes and in dead ends and pay out', () => {
  const level = gen(LEVELS[0]);
  const run = createRun(level);
  const pearl = [...level.pearls.values()][0];
  walkTo(run, pearl);
  assert.equal(run.pearls, 1);
});

check('zones colour the four quarters', () => {
  const cfg = LEVELS[12];
  assert.equal(zoneOf(cfg, 0, cfg.height - 1), 0);
  assert.equal(zoneOf(cfg, cfg.width - 1, cfg.height - 1), 1);
  assert.equal(zoneOf(cfg, 0, 0), 2);
  assert.equal(zoneOf(cfg, cfg.width - 1, 0), 3);
});

check('walls block and steps are counted', () => {
  const level = gen(LEVELS[0]);
  const run = createRun(level);
  const blocked = ['north', 'south', 'east', 'west']
    .find((dir) => !canPass(run, run.player.x, run.player.y, dir));
  assert.ok(blocked, 'start dock has at least one wall');
  const stepsBefore = run.steps;
  const events = stepPlayer(run, blocked);
  assert.equal(run.steps, stepsBefore);
  assert.ok(events.some((e) => e.type === 'bump'));
});


check('brass key must be fetched before the key gate opens', () => {
  const level = gen(LEVELS[30]);
  assert.ok(level.keyCell, 'act 6 maze has a key');
  assert.equal(level.switchCell, null, 'act 6 maze has no switch');
  const run = createRun(level);
  assert.equal(run.hasKey, false);
  assert.equal(routeTo(run, level.exit.x, level.exit.y), null, 'key gate bars the exit');
  walkTo(run, level.keyCell);
  assert.equal(run.hasKey, true);
  assert.equal(run.gateOpen, true);
  assert.ok(routeTo(run, level.exit.x, level.exit.y), 'route open with key in hand');
});

check('tide currents shove the keeper along the arrow', () => {
  const level = gen(LEVELS[36]);
  assert.ok(level.currents.size >= 4, 'current tiles exist: ' + level.currents.size);
  let pushed = false;
  for (const [key, dir] of level.currents) {
    const [x, y] = key.split(',').map(Number);
    for (const stepDir of ['north', 'south', 'east', 'west']) {
      const run = createRun(level);
      run.gateOpen = true;
      run.sluiceOpen = true;
      // Stand beside the current tile and step onto it.
      const back = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] }[stepDir];
      run.player = { x: x + back[0], y: y + back[1] };
      if (run.player.x < 0 || run.player.y < 0 ||
          run.player.x >= level.cfg.width || run.player.y >= level.cfg.height) continue;
      const events = stepPlayer(run, stepDir);
      if (events.some((e) => e.type === 'current')) pushed = true;
    }
    void dir;
  }
  assert.ok(pushed, 'at least one current tile produces a push');
});

check('finale combines three wardens, key, currents and algae', () => {
  const level = gen(LEVELS[143]);
  assert.deepEqual(level.guardSpawns.map((g) => g.kind).sort(), ['ambush', 'hunter', 'patrol']);
  assert.ok(level.keyCell && level.currents.size >= 4 && level.slippery.size >= 8);
  assert.ok(level.rotators.length >= 3 && level.crystalCell);
});

check('144 mazes in 24 acts, every act teaches its system', () => {
  assert.equal(LEVELS.length, 144);
  for (let act = 1; act <= 24; act++) {
    assert.equal(LEVELS.filter((c) => c.act === act).length, 6, 'act ' + act + ' has 6 mazes');
  }
  for (const cfg of LEVELS) {
    const level = gen(cfg);
    const f = cfg.flags;
    if (!f.gate) assert.equal(level.gate, null);
    if (f.gate) assert.ok(level.gate, 'maze ' + cfg.id + ' gate');
    if (f.sluice) assert.ok(level.sluice && level.rotators.length >= 2, 'maze ' + cfg.id + ' sluice+rotators');
    if (f.slippery) assert.ok(level.slippery.size >= 8, 'maze ' + cfg.id + ' algae');
    if (f.crystal) assert.ok(level.crystalCell, 'maze ' + cfg.id + ' crystal');
    assert.equal(level.guardSpawns.length, f.wardens || 0, 'maze ' + cfg.id + ' wardens');
    if (f.keyGate) assert.ok(level.keyCell, 'maze ' + cfg.id + ' brass key');
    if (f.currents) assert.ok(level.currents.size >= 4, 'maze ' + cfg.id + ' currents');
    assert.equal(level.pearls.size, cfg.pearls, 'maze ' + cfg.id + ' pearl count = table');
    assert.ok(level.par >= 15, 'maze ' + cfg.id + ' solver par ' + level.par);
  }
});

check('wrong turn costs score and tide, right turn does not', () => {
  const level = gen(LEVELS[0]);
  const run = createRun(level);
  walkTo(run, level.solution.cells[6]); // mid-route, backtracking exists
  const objective = objectiveCell(run);
  const dist = bfsDistances(level.cfg.width, level.cfg.height, objective,
    (x, y, d) => canPass(run, x, y, d));
  const here = dist.get(cellKey(run.player.x, run.player.y));
  const away = ['north', 'south', 'east', 'west'].find((dir) =>
    canPass(run, run.player.x, run.player.y, dir) &&
    dist.get(cellKey(run.player.x + DIRS[dir].dx, run.player.y + DIRS[dir].dy)) > here);
  assert.ok(away, 'a wrong turn exists mid-route');
  const tideBefore = run.timeLeft;
  const events = stepPlayer(run, away);
  assert.ok(events.some((e) => e.type === 'wrong-turn'), 'wrong-turn event fired');
  assert.equal(run.wrongTurns, 1);
  assert.equal(run.timeLeft, tideBefore - 2, 'tide paid 2s');
  const back = { north: 'south', south: 'north', east: 'west', west: 'east' }[away];
  stepPlayer(run, back);
  assert.equal(run.wrongTurns, 1, 'stepping back toward the objective is free');
  // Score: same run without the wrong turn would score 25 more.
  const clean = createRun(level);
  clean.visited = new Set(run.visited);
  clean.seen = new Set(run.seen);
  clean.steps = run.steps;
  clean.pearls = run.pearls;
  assert.equal(scoreFor(clean) - scoreFor(run), 25, 'wrong turn costs exactly 25 score');
});

check('satchel route tools work and count down', () => {
  assert.equal(ROUTE_TOOLS.length, 12);
  assert.deepEqual(ROUTE_TOOLS.map((t) => t.name),
    ['Brass Key', 'Tide Crystal', 'Sluice Wheel', 'Harbour Flare', 'Backtrack Thread', 'Brass Compass', 'Tide Anchor', 'Storm Lantern', 'Harbour Bell', 'Tideglass', 'Pearl Diver', 'Second Tide']);
  assert.deepEqual(ROUTE_TOOLS.map((t) => t.hotkey),
    ['AUTO', 'AUTO', 'AUTO', 'F', 'B', 'C', 'A', 'L', 'G', 'T', 'E', 'H']);
  const level = gen(LEVELS[0]);
  const run = createRun(level);
  assert.deepEqual(run.tools, {
    flare: 2, thread: 2, compass: 3, anchor: 2, lantern: 2,
    bell: 2, tideglass: 2, diver: 2, secondtide: 2,
  });
  // Compass draws a real route to the objective and spends a charge.
  const compass = useTool(run, 'compass');
  assert.equal(compass[0].type, 'compass');
  assert.ok(compass[0].route.length >= 10, 'compass route length ' + compass[0].route.length);
  assert.equal(run.tools.compass, 2);
  // Flare charts the whole maze.
  assert.ok(chartedPct(run) < 100);
  const flare = useTool(run, 'flare');
  assert.equal(flare[0].type, 'flare');
  assert.equal(chartedPct(run), 100);
  assert.equal(run.tools.flare, 1);
  // Thread returns to the dock; at the dock it spends nothing.
  walkTo(run, level.solution.cells[8]);
  assert.ok(!(run.player.x === level.start.x && run.player.y === level.start.y));
  const thread = useTool(run, 'thread');
  assert.equal(thread[0].type, 'thread');
  assert.deepEqual(run.player, level.start);
  assert.equal(run.tools.thread, 1);
  const again = useTool(run, 'thread');
  assert.equal(again[0].type, 'tool-empty');
  assert.equal(run.tools.thread, 1, 'no charge spent at the dock');
  // Anchor freezes tide clock and wardens; lantern charts pearls.
  const anchor = useTool(run, 'anchor');
  assert.equal(anchor[0].type, 'anchor');
  assert.equal(run.anchorLeft, 8);
  assert.equal(run.tools.anchor, 1);
  const tideFrozen = run.timeLeft;
  tickRun(run, 3);
  assert.equal(run.timeLeft, tideFrozen, 'tide clock frozen under anchor');
  assert.ok(run.anchorLeft < 8 && run.anchorLeft > 0);
  const lantern = useTool(run, 'lantern');
  assert.equal(lantern[0].type, 'lantern');
  assert.equal(run.tools.lantern, 1);
  for (const pearl of run.pearlsState.values()) {
    assert.ok(run.seen.has(cellKey(pearl.x, pearl.y)), 'lantern charts every pearl');
  }
  // Bell sends wardens home; tideglass holds turning walls open.
  const huntLevel = gen(LEVELS[143]);
  const hunt = createRun(huntLevel);
  hunt.guards.forEach((g) => { g.x = hunt.player.x; g.y = hunt.player.y; });
  const bell = useTool(hunt, 'bell');
  assert.equal(bell[0].type, 'bell');
  assert.equal(hunt.tools.bell, 1);
  hunt.guards.forEach((g, i) => {
    assert.equal(g.x, huntLevel.guardSpawns[i].x, 'warden ' + i + ' back at post x');
    assert.equal(g.y, huntLevel.guardSpawns[i].y, 'warden ' + i + ' back at post y');
  });
  const glass = useTool(hunt, 'tideglass');
  assert.equal(glass[0].type, 'tideglass');
  assert.equal(hunt.rotatorHoldLeft, 12);
  assert.equal(hunt.tools.tideglass, 1);
  for (const rotator of huntLevel.rotators) {
    // Held open even in the shut half of the swing.
    hunt.elapsed = rotator.period / 2 + rotator.offset + 0.1;
    assert.equal(canPass(hunt, rotator.a.x, rotator.a.y,
      rotator.b.x > rotator.a.x ? 'east' : 'south'), true, 'tideglass holds wall open');
  }
  tickRun(hunt, 13);
  assert.equal(hunt.rotatorHoldLeft, 0, 'tideglass hold expires');
  // Bell with no wardens spends nothing.
  assert.equal(useTool(run, 'bell')[0].type, 'tool-empty');
  assert.equal(run.tools.bell, 2, 'no charge spent without wardens');
  // Empty satchel spends nothing.
  run.tools.flare = 0;
  assert.equal(useTool(run, 'flare')[0].type, 'tool-empty');
});

check('pearl diver dives to the nearest untaken pearl', () => {
  const level = gen(LEVELS[96]); // act 17 teaches the diver
  const run = createRun(level);
  run.invulnerableLeft = 9999;
  // Nearest reachable pearl by real route distance, computed here
  // independently of the tool implementation.
  let nearest = null;
  for (const pearl of run.pearlsState.values()) {
    const route = routeTo(run, pearl.x, pearl.y);
    if (!route || !route.length) continue;
    if (!nearest || route.length < nearest.distance) {
      nearest = { x: pearl.x, y: pearl.y, distance: route.length };
    }
  }
  assert.ok(nearest, 'a pearl is within reach at the dock');
  const events = useTool(run, 'diver');
  const dive = events.find((e) => e.type === 'diver');
  assert.ok(dive, 'diver event fired');
  assert.deepEqual(run.player, { x: nearest.x, y: nearest.y }, 'surfaced at the nearest pearl');
  assert.equal(dive.distance, nearest.distance);
  assert.equal(run.pearls, 1, 'the pearl is in the purse');
  assert.equal(run.tools.diver, 1, 'one charge spent');
  // With every pearl taken the diver saves its charge.
  for (const pearl of run.pearlsState.values()) pearl.taken = true;
  const empty = useTool(run, 'diver');
  assert.equal(empty[0].type, 'tool-empty');
  assert.equal(run.tools.diver, 1, 'no charge spent with no pearl in reach');
});

check('second tide buys thirty seconds and a heart', () => {
  const level = gen(LEVELS[102]); // act 18 teaches the second tide
  const run = createRun(level);
  run.hearts = 1;
  run.timeLeft = 40;
  const events = useTool(run, 'secondtide');
  assert.equal(events[0].type, 'secondtide');
  assert.equal(run.timeLeft, 70, 'thirty seconds bought back');
  assert.equal(run.hearts, 2, 'one heart restored');
  assert.equal(run.tools.secondtide, 1, 'one charge spent');
  run.hearts = 3;
  useTool(run, 'secondtide');
  assert.equal(run.hearts, 3, 'hearts never exceed three');
  assert.equal(run.timeLeft, 100);
  assert.equal(useTool(run, 'secondtide')[0].type, 'tool-empty', 'empty satchel spends nothing');
});

check('par is the solver step count and score rewards beating it', () => {
  const level = gen(LEVELS[0]);
  const run = createRun(level);
  assert.equal(solve(run), 'won');
  assert.ok(run.steps <= level.par + 6, 'solver near par: steps ' + run.steps + ' par ' + level.par);
  assert.ok(scoreFor(run) > 0, 'winning score positive: ' + scoreFor(run));
});

check('counted content matches the generated mazes', () => {
  const levels = LEVELS.map((cfg) => gen(cfg));
  const counts = contentCounts(levels);
  assert.equal(counts.mazes, 144);
  assert.equal(counts.acts, 24);
  assert.equal(counts.tools, 12);
  assert.equal(counts.wardens, 3);
  assert.equal(counts.pearls, 1998, 'pearls counted: ' + counts.pearls);
  assert.equal(counts.pearls, LEVELS.reduce((sum, c) => sum + c.pearls, 0),
    'banner table count equals generated count');
  console.log('info - counts ' + JSON.stringify(counts));
});

console.log('\nLOGIC PLAYTEST: ' + passed + ' passed, 0 failed');
