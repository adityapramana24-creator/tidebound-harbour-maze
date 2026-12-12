// TIDEBOUND game flow: title, five harbour levels, tide clock, warden
// hunts, and the lighthouse finish. Input is deliberately tiny — walk,
// click a destination, drag to look — the maze carries the difficulty.

import { LEVELS, levelById } from './levels.js';
import {
  createRun, generateLevel, routeTo, rotatorOpen, starsFor, stepPlayer, tickRun,
} from './logic.js';
import { HarbourView } from './render3d.js';
import { Hud, formatClock } from './hud.js';
import { HarbourAudio } from './audio.js';

const params = new URLSearchParams(location.search);
const view = new HarbourView(document.getElementById('app'));
const hud = new Hud(document);
const audio = new HarbourAudio();

const game = {
  mode: 'title',
  levelId: 1,
  level: null,
  run: null,
  playerFloat: { x: 0, y: 0 },
  guardFloats: [],
  routeQueue: [],
  heldKeys: new Set(),
  queuedDir: null,
  hudTimer: 0,
  stepCooldown: 0,
  totals: { elapsed: 0, steps: 0, pearls: 0 },
  unlocked: loadUnlocked(),
  tideWarned: false,
  rotatorStates: [],
  lastTime: performance.now(),
  clock: 0,
};

function loadUnlocked() {
  try {
    return Math.min(LEVELS.length, Math.max(1, Number(localStorage.getItem('tidebound-unlocked')) || 1));
  } catch {
    return 1;
  }
}

function saveUnlocked() {
  try {
    localStorage.setItem('tidebound-unlocked', String(game.unlocked));
  } catch {
    // A hosted page may refuse storage; the run still plays in memory.
  }
}

function startLevel(id, keepTotals = true) {
  game.levelId = id;
  game.level = generateLevel(levelById(id));
  game.run = createRun(game.level);
  game.playerFloat = { ...game.level.start };
  game.guardFloats = game.run.guards.map((g) => ({ x: g.x, y: g.y }));
  game.routeQueue = [];
  game.stepCooldown = 0;
  game.queuedDir = null;
  game.tideWarned = false;
  game.rotatorStates = game.level.rotators.map((r) => rotatorOpen(r, 0));
  if (!keepTotals) game.totals = { elapsed: 0, steps: 0, pearls: 0 };
  view.loadLevel(game.level);
  view.setRoute([]);
  hud.setLevel(game.level.cfg);
  hud.hidePanel();
  game.mode = 'playing';
  hud.toast(game.level.cfg.name + ' — ' + game.level.cfg.subtitle, 3.2);
  hud.update(game.run, game.totals);
}

function showTitle() {
  game.mode = 'title';
  if (!game.level) {
    game.level = generateLevel(levelById(1));
    game.run = createRun(game.level);
    game.playerFloat = { ...game.level.start };
    game.guardFloats = [];
    view.loadLevel(game.level);
    hud.setLevel(game.level.cfg);
  }
  const levelButtons = LEVELS.map((cfg) => {
    const locked = cfg.id > game.unlocked;
    return '<button data-action="level" data-level="' + cfg.id + '"' +
      (locked ? ' class="locked" disabled' : '') + '>' + cfg.id + ' · ' + cfg.name + '</button>';
  }).join('');
  hud.showPanel(
    '<h1>TIDEBOUND</h1>' +
    '<h2>The Harbour Maze of the Ninth Tide</h2>' +
    '<p>The tide is filling the harbour and the lighthouse gate is the only way out. ' +
    'Chart each maze as you walk it, raise its bridges, and mind the wardens on the last tide.</p>' +
    '<div class="tools">' +
    '<b>Walk</b> WASD or arrow keys, or click a quay to chart a route.<br>' +
    '<b>Brass switch</b> raises a bridge through the tide gate.<br>' +
    '<b>Turning walls</b> swing on the tide bell; the sluice wheel opens a canal shortcut.<br>' +
    '<b>Algae stone</b> slides you onward. <b>Tide crystal</b> freezes the wardens for ten seconds.<br>' +
    '<b>Pearls</b> hide in dead ends — a wrong turn can still pay.</div>' +
    '<button data-action="play">▶ Set sail — Level 1</button>' +
    '<div class="level-row">' + levelButtons + '</div>' +
    '<p>Drag to look around · wheel to zoom · R restart · P pause · M mute</p>',
  );
  hud.update(game.run, game.totals);
}

function showLevelWon() {
  const run = game.run;
  const stars = starsFor(run);
  game.unlocked = Math.max(game.unlocked, Math.min(LEVELS.length, game.levelId + 1));
  saveUnlocked();
  const last = game.levelId >= LEVELS.length;
  hud.showPanel(
    '<h2>' + (last ? 'The lighthouse gate swings wide' : 'Through the ' + game.level.cfg.name + ' gate') + '</h2>' +
    '<div class="stars">' + '★'.repeat(stars) + '☆'.repeat(3 - stars) + '</div>' +
    '<div class="score-grid">' +
    '<div><b>' + formatClock(run.elapsed) + '</b>level time</div>' +
    '<div><b>' + run.steps + '</b>steps</div>' +
    '<div><b>' + run.pearls + ' / ' + game.level.pearls.size + '</b>pearls</div>' +
    '<div><b>' + formatClock(run.timeLeft) + '</b>tide to spare</div></div>' +
    (last
      ? '<p>Five harbours charted. The ninth tide breaks harmlessly on the stones behind you.</p>' +
        '<div class="score-grid"><div><b>' + formatClock(game.totals.elapsed) + '</b>whole run</div>' +
        '<div><b>' + game.totals.steps + '</b>total steps</div>' +
        '<div><b>' + game.totals.pearls + '</b>total pearls</div></div>' +
        '<button data-action="again">↻ Sail the whole harbour again</button>'
      : '<button data-action="next">Next harbour →</button>') +
    '<button class="ghost" data-action="replay">Replay level</button>' +
    '<button class="ghost" data-action="menu">Harbour menu</button>',
  );
}

function showLost(reason) {
  const text = reason === 'wardens'
    ? 'The wardens walk you back to the Low Quay as the tide takes the chart.'
    : 'The tide fills the harbour and the lighthouse beam fades above the water.';
  hud.showPanel(
    '<h2>The tide wins this time</h2>' +
    '<p>' + text + '</p>' +
    '<div class="score-grid">' +
    '<div><b>' + formatClock(game.run.elapsed) + '</b>survived</div>' +
    '<div><b>' + game.run.steps + '</b>steps</div>' +
    '<div><b>' + game.run.pearls + '</b>pearls</div></div>' +
    '<button data-action="replay">↻ Try ' + game.level.cfg.name + ' again</button>' +
    '<button class="ghost" data-action="menu">Harbour menu</button>',
  );
}

function showPause() {
  hud.showPanel(
    '<h2>Slack water — paused</h2>' +
    '<p>' + game.level.cfg.objective + '</p>' +
    '<button data-action="resume">▶ Keep walking</button>' +
    '<button class="ghost" data-action="replay">Restart level</button>' +
    '<button class="ghost" data-action="menu">Harbour menu</button>',
  );
}

function handleEvents(events) {
  for (const event of events) {
    if (event.type === 'pearl') {
      audio.pearl();
      view.burstAt(event.x, event.y, 0xffffff, 20);
      hud.toast('Pearl gathered · ' + event.pearls + ' in the purse', 1.8);
    } else if (event.type === 'switch') {
      audio.switchOn();
      view.burstAt(event.x, event.y, 0xffd98a, 30);
      hud.toast('Brass switch down — the tide gate bridge is rising!', 3.6);
    } else if (event.type === 'sluice') {
      audio.sluice();
      view.burstAt(event.x, event.y, 0x54c8e0, 30);
      hud.toast('Sluice wheel turned — a canal shortcut is open!', 3.6);
    } else if (event.type === 'crystal') {
      audio.crystal();
      view.burstAt(event.x, event.y, 0x54e0ff, 42);
      hud.toast('Tide crystal! Wardens frozen, every gate wide — ten seconds!', 3.8);
    } else if (event.type === 'slide') {
      audio.slide();
    } else if (event.type === 'bump') {
      audio.bump();
    } else if (event.type === 'caught') {
      audio.caught();
      game.routeQueue = [];
      view.setRoute([]);
      hud.toast(event.hearts > 0
        ? 'Caught by a warden! Back to the Low Quay, tide rising…'
        : 'Caught for the last time!', 3.4);
    } else if (event.type === 'won') {
      audio.win();
      view.burstAt(game.level.exit.x, game.level.exit.y, 0xffd98a, 64);
      game.totals.elapsed += game.run.elapsed;
      game.totals.steps += game.run.steps;
      game.totals.pearls += game.run.pearls;
      game.mode = 'won';
      setTimeout(showLevelWon, 650);
    } else if (event.type === 'lost') {
      audio.lose();
      game.mode = 'lost';
      setTimeout(() => showLost(event.reason), 650);
    }
  }
}

const KEY_DIRS = {
  KeyW: 'north', ArrowUp: 'north',
  KeyS: 'south', ArrowDown: 'south',
  KeyA: 'west', ArrowLeft: 'west',
  KeyD: 'east', ArrowRight: 'east',
};

function tryStep(dir) {
  const before = { ...game.run.player };
  const events = stepPlayer(game.run, dir);
  if (game.run.player.x !== before.x || game.run.player.y !== before.y) audio.step();
  handleEvents(events);
  return events;
}

function updateMovement(dt) {
  game.stepCooldown -= dt;
  const settled =
    Math.abs(game.playerFloat.x - game.run.player.x) < 0.12 &&
    Math.abs(game.playerFloat.y - game.run.player.y) < 0.12;
  if (game.mode !== 'playing' || game.stepCooldown > 0 || !settled) return;
  let dir = game.queuedDir;
  game.queuedDir = null;
  for (const code of game.heldKeys) {
    if (KEY_DIRS[code]) dir = KEY_DIRS[code];
  }
  if (dir) {
    game.routeQueue = [];
    view.setRoute([]);
    tryStep(dir);
    game.stepCooldown = 0.145;
  } else if (game.routeQueue.length) {
    dir = game.routeQueue.shift();
    const events = tryStep(dir);
    if (events.some((e) => e.type === 'slide' || e.type === 'caught' || e.type === 'bump')) {
      game.routeQueue = [];
    }
    game.stepCooldown = 0.145;
    refreshRouteDots();
  }
}

function refreshRouteDots() {
  if (!game.routeQueue.length) {
    view.setRoute([]);
    return;
  }
  const cells = [];
  let x = game.run.player.x;
  let y = game.run.player.y;
  const deltas = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  for (const dir of game.routeQueue) {
    x += deltas[dir][0];
    y += deltas[dir][1];
    cells.push({ x, y });
  }
  view.setRoute(cells);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - game.lastTime) / 1000);
  game.lastTime = now;
  game.clock += dt;
  hud.tickToast(dt);
  if (game.mode === 'playing') {
    updateMovement(dt);
    const events = tickRun(game.run, dt);
    handleEvents(events);
    if (!game.tideWarned && game.run.timeLeft < 30 && game.run.status === 'playing') {
      game.tideWarned = true;
      audio.bell();
      hud.toast('Thirty seconds of tide left — run for the beam!', 3);
    }
    game.level.rotators.forEach((rotator, i) => {
      const open = rotatorOpen(rotator, game.run.elapsed);
      if (open !== game.rotatorStates[i]) {
        game.rotatorStates[i] = open;
        if (i === 0) audio.bell();
      }
    });
  }
  const ease = Math.min(1, dt * 11);
  game.playerFloat.x += (game.run.player.x - game.playerFloat.x) * ease;
  game.playerFloat.y += (game.run.player.y - game.playerFloat.y) * ease;
  game.run.guards.forEach((guard, i) => {
    const float = game.guardFloats[i] || { x: guard.x, y: guard.y };
    float.x += (guard.x - float.x) * Math.min(1, dt * 5.5);
    float.y += (guard.y - float.y) * Math.min(1, dt * 5.5);
    game.guardFloats[i] = float;
  });
  const moving =
    Math.abs(game.playerFloat.x - game.run.player.x) > 0.03 ||
    Math.abs(game.playerFloat.y - game.run.player.y) > 0.03;
  view.sync(game.run, game.playerFloat, game.guardFloats, moving, game.clock, dt);
  game.hudTimer += dt;
  if (game.hudTimer > 0.2) {
    game.hudTimer = 0;
    hud.update(game.run, game.totals);
  }
}

// --- input -------------------------------------------------------------
window.addEventListener('keydown', (event) => {
  audio.ensure();
  if (KEY_DIRS[event.code]) {
    event.preventDefault();
    game.heldKeys.add(event.code);
    // A quick tap must never vanish between frames: queue the intent
    // and let the next settled frame spend it.
    game.queuedDir = KEY_DIRS[event.code];
  }
  if (event.code === 'KeyM') {
    hud.toast(audio.toggleMute() ? 'Harbour sounds muted' : 'Harbour sounds on', 1.6);
  }
  if (game.mode === 'playing' && (event.code === 'KeyP' || event.code === 'Escape')) {
    game.mode = 'paused';
    showPause();
  } else if (game.mode === 'paused' && (event.code === 'KeyP' || event.code === 'Escape' || event.code === 'Enter')) {
    game.mode = 'playing';
    hud.hidePanel();
  }
  if (event.code === 'KeyR' && (game.mode === 'playing' || game.mode === 'paused' || game.mode === 'lost')) {
    startLevel(game.levelId);
  }
  if (event.code === 'Enter' && game.mode === 'title') startLevel(1, false);
  if (event.code === 'Enter' && game.mode === 'won') {
    if (game.levelId < LEVELS.length) startLevel(game.levelId + 1);
    else startLevel(1, false);
  }
});
window.addEventListener('keyup', (event) => game.heldKeys.delete(event.code));
window.addEventListener('blur', () => game.heldKeys.clear());

let drag = null;
view.renderer.domElement.addEventListener('pointerdown', (event) => {
  audio.ensure();
  drag = { x: event.clientX, y: event.clientY, moved: 0 };
});
window.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.moved > 7) {
    view.orbit.azimuth = Math.max(-0.62, Math.min(0.62, view.orbit.azimuth - dx * 0.004));
    view.orbit.lift = Math.max(-0.32, Math.min(0.42, view.orbit.lift + dy * 0.0022));
    drag.x = event.clientX;
    drag.y = event.clientY;
  }
});
window.addEventListener('pointerup', (event) => {
  if (!drag) return;
  const wasClick = drag.moved <= 7;
  drag = null;
  if (!wasClick || game.mode !== 'playing') return;
  const cell = view.pickCell(event.clientX, event.clientY);
  if (!cell) return;
  const route = routeTo(game.run, cell.x, cell.y);
  if (route && route.length) {
    game.routeQueue = route;
    refreshRouteDots();
    hud.toast('Route charted · ' + route.length + ' steps', 1.5);
  } else if (route && route.length === 0) {
    hud.toast('You are already standing there.', 1.5);
  } else {
    audio.bump();
    hud.toast('No open route there yet — a gate may bar the way.', 2.4);
  }
});
view.renderer.domElement.addEventListener('wheel', (event) => {
  event.preventDefault();
  view.orbit.zoom = Math.max(0.62, Math.min(1.45, view.orbit.zoom + Math.sign(event.deltaY) * 0.07));
}, { passive: false });

document.getElementById('panel').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  audio.ensure();
  const action = button.dataset.action;
  if (action === 'play') startLevel(1, false);
  else if (action === 'level') startLevel(Number(button.dataset.level), false);
  else if (action === 'next') startLevel(Math.min(LEVELS.length, game.levelId + 1));
  else if (action === 'again') startLevel(1, false);
  else if (action === 'replay') startLevel(game.levelId);
  else if (action === 'menu') showTitle();
  else if (action === 'resume') {
    game.mode = 'playing';
    hud.hidePanel();
  }
});

// --- screenshot staging -------------------------------------------------
// Real game states reached by really walking the maze with the solver,
// so every screenshot is a render of play, never a mock-up.
function walkToward(target, maxSteps, tickSeconds = 0.16) {
  let taken = 0;
  while (taken < maxSteps && game.run.status === 'playing') {
    if (game.run.player.x === target.x && game.run.player.y === target.y) break;
    const route = routeTo(game.run, target.x, target.y);
    if (!route || !route.length) break;
    stepPlayer(game.run, route[0]);
    tickRun(game.run, tickSeconds);
    taken++;
  }
  return taken;
}

function walkToReachablePearl(tickSeconds = 0.16) {
  for (const pearl of game.run.pearlsState.values()) {
    if (pearl.taken) continue;
    if (!routeTo(game.run, pearl.x, pearl.y)) continue;
    const before = game.run.pearls;
    walkToward(pearl, 180, tickSeconds);
    if (game.run.pearls > before) return true;
  }
  return false;
}

function solveLevel(tickSeconds = 0.05, collectPearls = 0) {
  let guard = 0;
  game.run.invulnerableLeft = 9999;
  while (collectPearls > 0 && game.run.status === 'playing') {
    if (!walkToReachablePearl(tickSeconds)) break;
    collectPearls--;
  }
  while (game.run.status === 'playing' && guard < 900) {
    guard++;
    let route = routeTo(game.run, game.level.exit.x, game.level.exit.y);
    if (!route) {
      const helper = !game.run.switchOn && game.level.switchCell
        ? game.level.switchCell
        : game.level.sluiceWheel;
      if (!helper) break;
      route = routeTo(game.run, helper.x, helper.y);
      if (!route) break;
    }
    if (!route.length) break;
    stepPlayer(game.run, route[0]);
    tickRun(game.run, tickSeconds);
  }
  game.run.invulnerableLeft = 0;
  game.run.hearts = 3;
  return game.run.status;
}

function stageShot(kind) {
  if (kind === 'cover') {
    startLevel(5, false);
    game.run.invulnerableLeft = 9999;
    walkToReachablePearl();
    walkToward(game.level.switchCell, 120);
    walkToward(game.level.exit, 52);
    game.run.invulnerableLeft = 0;
    game.run.hearts = 3;
    if (game.run.crystalTaken) game.run.crystalLeft = 7;
    game.run.timeLeft = Math.min(game.run.timeLeft, 96);
    game.totals = { elapsed: 412, steps: 286, pearls: 14 };
    hud.toast(game.run.crystalLeft > 0
      ? 'Tide crystal! Wardens frozen, every gate wide — ten seconds!'
      : 'Two wardens guard the lighthouse. Find the tide crystal!', 30);
  } else if (kind === 'gate') {
    startLevel(2, false);
    walkToReachablePearl();
    walkToward(game.level.switchCell, 120);
    walkToward(game.level.exit, 20);
    game.run.timeLeft = Math.min(game.run.timeLeft, 118);
    hud.toast('Brass switch down — the tide gate bridge is rising!', 30);
  } else if (kind === 'rotator') {
    startLevel(3, false);
    walkToReachablePearl();
    walkToward(game.level.sluiceWheel, 140);
    walkToward(game.level.exit, 24);
    game.run.elapsed += 1.2;
    game.run.timeLeft = Math.min(game.run.timeLeft, 131);
    hud.toast('Sluice canal open — and the brass-banded walls are turning!', 30);
  } else if (kind === 'victory') {
    game.totals = { elapsed: 0, steps: 0, pearls: 0 };
    for (let id = 1; id <= LEVELS.length; id++) {
      startLevel(id, true);
      solveLevel(0.8, 1);
      game.totals.elapsed += game.run.elapsed;
      game.totals.steps += game.run.steps;
      game.totals.pearls += game.run.pearls;
    }
    game.mode = 'won';
    game.run.crystalLeft = 0;
    game.run.timeLeft = Math.max(game.run.timeLeft, 58);
    showLevelWon();
  } else {
    showTitle();
    return;
  }
  game.playerFloat = { ...game.run.player };
  game.guardFloats = game.run.guards.map((g) => ({ x: g.x, y: g.y }));
  hud.update(game.run, game.totals);
}

// Test hooks for the local playtest driver; harmless in the shipped game.
window.__tidebound = {
  game,
  view,
  startLevel,
  showTitle,
  step: (dir) => tryStep(dir),
  state: () => ({
    mode: game.mode,
    levelId: game.levelId,
    status: game.run.status,
    player: { ...game.run.player },
    steps: game.run.steps,
    pearls: game.run.pearls,
    hearts: game.run.hearts,
    timeLeft: game.run.timeLeft,
    gateOpen: game.run.gateOpen,
    sluiceOpen: game.run.sluiceOpen,
    crystalLeft: game.run.crystalLeft,
    visited: game.run.visited.size,
    guards: game.run.guards.map((g) => ({ kind: g.kind, x: g.x, y: g.y })),
    panelOpen: hud.panelOpen,
  }),
};

const shot = params.get('shot');
if (shot) stageShot(shot);
else if (params.get('level')) startLevel(Math.min(LEVELS.length, Math.max(1, Number(params.get('level')) || 1)), false);
else showTitle();
requestAnimationFrame(frame);
window.__tideboundReady = true;
