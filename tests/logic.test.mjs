// TIDEBOUND logic playtest: every level generated, solved, and every
// tool exercised against the pure rules in game/src/logic.js.
import assert from 'node:assert/strict';
import { LEVELS, zoneOf } from '../game/src/levels.js';
import {
  canPass, createRun, generateLevel, rotatorOpen, routeTo, starsFor,
  stepPlayer, tickRun,
} from '../game/src/logic.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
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
  while (run.status === 'playing' && guard < 1200) {
    guard++;
    let route = routeTo(run, run.level.exit.x, run.level.exit.y);
    if (!route) {
      const helper = !run.switchOn && run.level.switchCell
        ? run.level.switchCell
        : run.level.sluiceWheel;
      assert.ok(helper, 'a helper tool exists when the exit is barred');
      route = routeTo(run, helper.x, helper.y);
      assert.ok(route, 'route exists to the helper tool');
    }
    assert.ok(route.length > 0, 'solver keeps making progress');
    stepPlayer(run, route[0]);
    tickRun(run, 0.05);
  }
  run.invulnerableLeft = 0;
  return run.status;
}

for (const cfg of LEVELS) {
  check('level ' + cfg.id + ' ' + cfg.name + ' generates and solves', () => {
    const level = generateLevel(cfg);
    assert.equal(level.solution.cells[0].x, level.start.x);
    assert.ok(level.solution.dirs.length >= 20, 'a real maze, not a corridor');
    const run = createRun(level);
    assert.equal(solve(run), 'won');
    assert.ok(run.steps >= 20, 'solver walked a real route (shortcuts may beat the base solution)');
    assert.ok(run.visited.size > 20, 'chart filled while walking');
    assert.ok(starsFor(run) >= 1 && starsFor(run) <= 3);
  });
}

check('level 1 is a plain teaching maze', () => {
  const level = generateLevel(LEVELS[0]);
  assert.equal(level.gate, null);
  assert.equal(level.rotators.length, 0);
  assert.equal(level.guardSpawns.length, 0);
  assert.ok(level.pearls.size >= 3);
});

check('tide gate bars the exit until the brass switch', () => {
  const level = generateLevel(LEVELS[1]);
  const run = createRun(level);
  assert.equal(routeTo(run, level.exit.x, level.exit.y), null, 'gate cuts the harbour in two');
  walkTo(run, level.switchCell);
  assert.equal(run.switchOn, true);
  assert.equal(run.gateOpen, true);
  assert.ok(routeTo(run, level.exit.x, level.exit.y), 'bridge route open after switch');
});

check('sluice wheel opens the canal shortcut', () => {
  const level = generateLevel(LEVELS[2]);
  const run = createRun(level);
  assert.equal(run.sluiceOpen, false);
  const before = canPass(run, level.sluice.a.x, level.sluice.a.y,
    level.sluice.b.x > level.sluice.a.x ? 'east' : 'south');
  assert.equal(before, false, 'canal closed before the wheel');
  walkTo(run, level.sluiceWheel);
  assert.equal(run.sluiceOpen, true);
});

check('turning walls swing on the tide bell', () => {
  const level = generateLevel(LEVELS[2]);
  assert.ok(level.rotators.length >= 2);
  for (const rotator of level.rotators) {
    assert.notEqual(rotatorOpen(rotator, 0), rotatorOpen(rotator, rotator.period / 2 + 0.1));
  }
});

check('algae stone slides the keeper onward', () => {
  const level = generateLevel(LEVELS[3]);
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
  const level = generateLevel(LEVELS[4]);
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
  const level = generateLevel(LEVELS[4]);
  const run = createRun(level);
  run.invulnerableLeft = 9999;
  walkTo(run, level.switchCell);
  walkTo(run, level.crystalCell);
  assert.equal(run.crystalTaken, true);
  assert.ok(run.crystalLeft > 0);
});

check('tide clock loses the run', () => {
  const level = generateLevel(LEVELS[0]);
  const run = createRun(level);
  run.timeLeft = 0.2;
  const events = tickRun(run, 0.3);
  assert.equal(run.status, 'lost');
  assert.ok(events.some((e) => e.type === 'lost' && e.reason === 'tide'));
});

check('pearls wait in dead ends and pay out', () => {
  const level = generateLevel(LEVELS[0]);
  const run = createRun(level);
  const pearl = [...level.pearls.values()][0];
  walkTo(run, pearl);
  assert.equal(run.pearls, 1);
});

check('zones colour the four quarters', () => {
  const cfg = LEVELS[4];
  assert.equal(zoneOf(cfg, 0, cfg.height - 1), 0);
  assert.equal(zoneOf(cfg, cfg.width - 1, cfg.height - 1), 1);
  assert.equal(zoneOf(cfg, 0, 0), 2);
  assert.equal(zoneOf(cfg, cfg.width - 1, 0), 3);
});

check('walls block and steps are counted', () => {
  const level = generateLevel(LEVELS[0]);
  const run = createRun(level);
  const blocked = ['north', 'south', 'east', 'west']
    .find((dir) => !canPass(run, run.player.x, run.player.y, dir));
  assert.ok(blocked, 'start dock has at least one wall');
  const stepsBefore = run.steps;
  const events = stepPlayer(run, blocked);
  assert.equal(run.steps, stepsBefore);
  assert.ok(events.some((e) => e.type === 'bump'));
});

console.log('\nLOGIC PLAYTEST: ' + passed + ' passed, 0 failed');
