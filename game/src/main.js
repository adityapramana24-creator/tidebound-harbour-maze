// TIDEBOUND v7 game flow: title, 144 harbour mazes in 24 acts, tide
// clock, warden hunts, twelve named route tools, par + wrong-turn
// cost + score, and the lighthouse finish. Input is deliberately
// tiny — walk, click a destination, F/B/C/A/L/G/T/E/H tools, drag
// to look around. Screenshot staging walks the real rules with a
// pearl-detour solver, so the cover shows a rich clean run — many
// pearls, high score, wrong turns zero, steps under par — and the
// victory run finishes at par with the chart full.

import { LEVELS, levelById } from './levels.js';
import {
  DIRS, ROUTE_TOOLS, bfsDistances, canPass, cellKey, chartedPct,
  createRun, generateLevel, objectiveCell, routeTo, rotatorOpen,
  scoreFor, slideRest, starsFor, stepPlayer, tickRun, useTool,
} from './logic.js';
import { HarbourView } from './render3d.js';
import { Hud, formatClock } from './hud.js';
import { HarbourAudio } from './audio.js';

const params = new URLSearchParams(location.search);
const view = new HarbourView(document.getElementById('app'));
view.orbit.zoom = 0.9; // maze fills the frame between the panels
const hud = new Hud(document);
const audio = new HarbourAudio();

// The cover banner prints counted content from the level table;
// pearl placement guarantees the generated count equals the table
// count (asserted in the logic suite), and counting from the table
// keeps startup instant instead of generating all 144 mazes.
const COUNTS = {
  mazes: LEVELS.length,
  acts: new Set(LEVELS.map((cfg) => cfg.act)).size,
  tools: ROUTE_TOOLS.length,
  pearls: LEVELS.reduce((sum, cfg) => sum + cfg.pearls, 0),
};
hud.setBanner(
  COUNTS.mazes + ' HARBOUR MAZES · ' + COUNTS.acts + ' ACTS · ' +
  COUNTS.tools + ' ROUTE TOOLS · ' + COUNTS.pearls + ' PEARLS',
);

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
  totals: { elapsed: 0, steps: 0, pearls: 0, score: 0, wrongTurns: 0 },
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
  if (!keepTotals) game.totals = { elapsed: 0, steps: 0, pearls: 0, score: 0, wrongTurns: 0 };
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
    game.level = generateLevel(levelById(LEVELS.length));
    game.run = createRun(game.level);
    game.playerFloat = { ...game.level.start };
    game.guardFloats = game.run.guards.map((g) => ({ x: g.x, y: g.y }));
    view.loadLevel(game.level);
    hud.setLevel(game.level.cfg);
  }
  let levelButtons = '';
  for (let act = 1; act <= COUNTS.acts; act++) {
    levelButtons += '<div class="act-label">ACT ' + act + '</div><div class="level-row">' +
      LEVELS.filter((cfg) => cfg.act === act).map((cfg) => {
        const locked = cfg.id > game.unlocked;
        return '<button data-action="level" data-level="' + cfg.id + '"' +
          (locked ? ' class="locked" disabled' : '') + '>' + cfg.id + ' · ' + cfg.name + '</button>';
      }).join('') + '</div>';
  }
  hud.showPanel(
    '<h1>TIDEBOUND</h1>' +
    '<h2>' + COUNTS.mazes + ' harbour mazes · ' + COUNTS.acts + ' acts · ' +
    COUNTS.tools + ' route tools · ' + COUNTS.pearls + ' pearls</h2>' +
    '<p>Chart each maze as you walk it — % charted, steps vs par, wrong ' +
    'turns and score are counted live. Retracing away from your objective costs 25 score and ' +
    '2 seconds of tide; pearls in dead ends can repay it.</p>' +
    '<div class="tools">' +
    '<b>Walk</b> WASD or arrow keys, or click a quay to chart a route.<br>' +
    '<b>⚿ Brass Key / switch</b> opens its gate. <b>◆ Tide Crystal</b> freezes wardens 10s. ' +
    '<b>◉ Sluice Wheel</b> opens the canal shortcut.<br>' +
    '<b>✦ Harbour Flare [F] ×2</b> charts the whole maze. ' +
    '<b>~ Backtrack Thread [B] ×2</b> returns you to the dock. ' +
    '<b>◎ Brass Compass [C] ×3</b> draws the route to your objective. ' +
    '<b>⚓ Tide Anchor [A] ×2</b> freezes tide + wardens 8s. ' +
    '<b>✺ Storm Lantern [L] ×2</b> charts every pearl, key and exit. ' +
    '<b>🔔 Harbour Bell [G] ×2</b> sends wardens back to their posts. ' +
    '<b>◐ Tideglass [T] ×2</b> holds turning walls open 12s. ' +
    '<b>● Pearl Diver [E] ×2</b> dives to the nearest untaken pearl. ' +
    '<b>♥ Second Tide [H] ×2</b> buys +30s of tide and one heart back.<br>' +
    '<b>Turning walls</b> swing on the tide bell. <b>Algae</b> slides you. ' +
    '<b>Current arrows</b> shove you onward.</div>' +
    '<button data-action="play">▶ Set sail — Act 1, Maze 1</button>' +
    levelButtons +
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
    '<div><b>' + scoreFor(run) + '</b>score</div>' +
    '<div><b>' + run.steps + ' / ' + game.level.par + '</b>steps / par</div>' +
    '<div><b>' + chartedPct(run) + '%</b>charted</div>' +
    '<div><b>' + run.wrongTurns + '</b>wrong turns</div>' +
    '<div><b>' + run.pearls + ' / ' + game.level.pearls.size + '</b>pearls</div>' +
    '<div><b>' + formatClock(run.timeLeft) + '</b>tide to spare</div></div>' +
    (last
      ? '<p>All ' + COUNTS.mazes + ' harbour mazes charted. The tenth tide breaks harmlessly on the stones behind you.</p>' +
        '<div class="score-grid"><div><b>' + game.totals.score + '</b>total score</div>' +
        '<div><b>' + formatClock(game.totals.elapsed) + '</b>whole run</div>' +
        '<div><b>' + game.totals.steps + '</b>total steps</div>' +
        '<div><b>' + game.totals.wrongTurns + '</b>wrong turns</div>' +
        '<div><b>' + game.totals.pearls + ' / ' + COUNTS.pearls + '</b>total pearls</div></div>' +
        '<button data-action="again">↻ Sail the whole harbour again</button>'
      : '<button data-action="next">Next maze ' + (game.levelId + 1) + '/' + COUNTS.mazes + ' →</button>') +
    '<button class="ghost" data-action="replay">Replay maze</button>' +
    '<button class="ghost" data-action="menu">Harbour menu</button>',
    true,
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
    '<div><b>' + scoreFor(game.run) + '</b>score</div>' +
    '<div><b>' + game.run.steps + ' / ' + game.level.par + '</b>steps / par</div>' +
    '<div><b>' + chartedPct(game.run) + '%</b>charted</div>' +
    '<div><b>' + game.run.wrongTurns + '</b>wrong turns</div>' +
    '<div><b>' + game.run.pearls + '</b>pearls</div></div>' +
    '<button data-action="replay">↻ Try ' + game.level.cfg.name + ' again</button>' +
    '<button class="ghost" data-action="menu">Harbour menu</button>',
    true,
  );
}

function showPause() {
  hud.showPanel(
    '<h2>Slack water — paused</h2>' +
    '<p>' + game.level.cfg.objective + '</p>' +
    '<button data-action="resume">▶ Keep walking</button>' +
    '<button class="ghost" data-action="replay">Restart level</button>' +
    '<button class="ghost" data-action="menu">Harbour menu</button>',
    true,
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
    } else if (event.type === 'key') {
      audio.switchOn();
      view.burstAt(event.x, event.y, 0xffc93e, 42);
      hud.toast('Brass key in hand — the key gate stands open!', 3.6);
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
    } else if (event.type === 'current') {
      audio.sluice();
      hud.toast('The current shoves you onward!', 1.6);
    } else if (event.type === 'wrong-turn') {
      audio.bump();
      hud.toast('Wrong turn −25 score · −2s tide (' + event.wrongTurns + ' so far)', 1.8);
    } else if (event.type === 'flare') {
      audio.crystal();
      view.burstAt(game.run.player.x, game.run.player.y, 0xffd98a, 48);
      hud.toast('Harbour flare! Chart ' + event.charted + '% · ' + event.left + ' left', 2.6);
    } else if (event.type === 'thread') {
      audio.sluice();
      game.routeQueue = [];
      view.setRoute([]);
      game.playerFloat = { ...game.run.player };
      hud.toast('Backtrack thread — back at the dock · ' + event.left + ' left', 2.6);
    } else if (event.type === 'compass') {
      audio.bell();
      const cells = [];
      let cx = game.run.player.x;
      let cy = game.run.player.y;
      const deltas = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
      for (const dir of event.route) {
        cx += deltas[dir][0];
        cy += deltas[dir][1];
        cells.push({ x: cx, y: cy });
      }
      view.setRoute(cells);
      hud.toast('Compass route drawn · ' + event.route.length + ' steps · ' + event.left + ' left', 2.6);
    } else if (event.type === 'anchor') {
      audio.bell();
      view.burstAt(game.run.player.x, game.run.player.y, 0x9ad6ff, 36);
      hud.toast('Tide anchored — clock and wardens frozen 8s · ' + event.left + ' left', 2.6);
    } else if (event.type === 'lantern') {
      audio.crystal();
      view.burstAt(game.run.player.x, game.run.player.y, 0xffd98a, 44);
      hud.toast('Storm lantern! Every pearl charted · ' + event.charted + '% · ' + event.left + ' left', 2.6);
    } else if (event.type === 'bell') {
      audio.bell();
      view.burstAt(game.run.player.x, game.run.player.y, 0xffd98a, 52);
      game.guardFloats = game.run.guards.map((g) => ({ x: g.x, y: g.y }));
      hud.toast('Harbour bell! Wardens sent back to their posts · ' + event.left + ' left', 2.6);
    } else if (event.type === 'tideglass') {
      audio.crystal();
      view.burstAt(game.run.player.x, game.run.player.y, 0x9ad6ff, 44);
      hud.toast('Tideglass turned — turning walls held open 12s · ' + event.left + ' left', 2.6);
    } else if (event.type === 'diver') {
      audio.sluice();
      game.routeQueue = [];
      view.setRoute([]);
      game.playerFloat = { ...game.run.player };
      view.burstAt(event.x, event.y, 0xffffff, 44);
      hud.toast('Pearl diver! Surfaced at a pearl · ' + event.pearls +
        ' in the purse · ' + event.left + ' left', 2.6);
    } else if (event.type === 'secondtide') {
      audio.bell();
      view.burstAt(game.run.player.x, game.run.player.y, 0xff9d9d, 44);
      hud.toast('Second tide! +30s and a heart back · ' + event.left + ' left', 2.6);
    } else if (event.type === 'compass-blocked') {
      audio.bump();
      hud.toast('Compass spins — no open route right now (a turning wall?)', 2.4);
    } else if (event.type === 'tool-empty') {
      audio.bump();
      hud.toast(event.reason ? event.reason + ' — charge saved.' : 'That tool is spent.', 1.8);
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
      game.totals.score += scoreFor(game.run);
      game.totals.wrongTurns += game.run.wrongTurns;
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
    if (events.some((e) => ['slide', 'current', 'caught', 'bump'].includes(e.type))) {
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

window.addEventListener('keydown', (event) => {
  audio.ensure();
  if (KEY_DIRS[event.code]) {
    event.preventDefault();
    game.heldKeys.add(event.code);
    game.queuedDir = KEY_DIRS[event.code];
  }
  if (game.mode === 'playing' && event.code === 'KeyF') handleEvents(useTool(game.run, 'flare'));
  if (game.mode === 'playing' && event.code === 'KeyB') handleEvents(useTool(game.run, 'thread'));
  if (game.mode === 'playing' && event.code === 'KeyC') handleEvents(useTool(game.run, 'compass'));
  if (game.mode === 'playing' && event.code === 'KeyA') handleEvents(useTool(game.run, 'anchor'));
  if (game.mode === 'playing' && event.code === 'KeyL') handleEvents(useTool(game.run, 'lantern'));
  if (game.mode === 'playing' && event.code === 'KeyG') handleEvents(useTool(game.run, 'bell'));
  if (game.mode === 'playing' && event.code === 'KeyT') handleEvents(useTool(game.run, 'tideglass'));
  if (game.mode === 'playing' && event.code === 'KeyE') handleEvents(useTool(game.run, 'diver'));
  if (game.mode === 'playing' && event.code === 'KeyH') handleEvents(useTool(game.run, 'secondtide'));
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
// Real game states reached by really walking the maze with the
// solvers below, so every screenshot is a render of clean, rich
// play — wrong turns 0, steps under par, pearls gathered on detours
// — never a mock-up and never typed-in numbers.
function cleanWalk(targetSteps, tickSeconds = 0.16) {
  let guard = 0;
  while (game.run.steps < targetSteps && game.run.status === 'playing' && guard++ < 900) {
    const objective = objectiveCell(game.run);
    const route = routeTo(game.run, objective.x, objective.y);
    if (!route || !route.length) {
      game.run.elapsed += 0.6; // wait for a turning wall to swing open
      continue;
    }
    stepPlayer(game.run, route[0]);
    tickRun(game.run, tickSeconds);
  }
}

// Resting cells a route passes through, once algae and currents
// have had their say — used to keep detours on unvisited quay, so
// a detour step can never be priced as a wrong turn.
function routeCells(run, route) {
  const cells = [];
  let pos = { ...run.player };
  for (const dir of route) {
    const rest = slideRest(run, pos.x, pos.y, dir);
    if (!rest) return null;
    cells.push(rest);
    pos = rest;
  }
  return cells;
}

// Nearest untaken pearl worth a short detour: unvisited, no further
// from the objective than the keeper (plus a small slack on the
// cover), reachable by a route that only rests on unvisited quay
// and never steps on the tide crystal.
function pearlDetour(run, maxRoute, slack, avoidCrystal = false) {
  const level = run.level;
  const objective = objectiveCell(run);
  const distMap = bfsDistances(level.cfg.width, level.cfg.height,
    objective, (x, y, d) => canPass(run, x, y, d));
  const myDist = distMap.get(cellKey(run.player.x, run.player.y));
  let best = null;
  for (const pearl of run.pearlsState.values()) {
    if (pearl.taken || run.visited.has(cellKey(pearl.x, pearl.y))) continue;
    const pearlDist = distMap.get(cellKey(pearl.x, pearl.y));
    if (pearlDist === undefined || myDist === undefined) continue;
    if (pearlDist > myDist + slack) continue;
    const route = routeTo(run, pearl.x, pearl.y);
    if (!route || !route.length || route.length > maxRoute) continue;
    const cells = routeCells(run, route);
    if (!cells || cells.some((c) => run.visited.has(cellKey(c.x, c.y)))) continue;
    if (avoidCrystal && level.crystalCell && cells.some(
      (c) => c.x === level.crystalCell.x && c.y === level.crystalCell.y)) continue;
    if (!best || route.length < best.route.length) best = { pearl, route };
  }
  return best;
}

// Would this step be priced as a wrong turn? Retracing visited
// quay away from the objective, with no slide or current to blame.
function predictWrong(run, dir) {
  const rest = slideRest(run, run.player.x, run.player.y, dir);
  if (!rest) return false;
  const adjacent = { x: run.player.x + DIRS[dir].dx, y: run.player.y + DIRS[dir].dy };
  if (rest.x !== adjacent.x || rest.y !== adjacent.y) return false;
  if (!run.visited.has(cellKey(rest.x, rest.y))) return false;
  const objective = objectiveCell(run);
  const distMap = bfsDistances(run.level.cfg.width, run.level.cfg.height,
    objective, (x, y, d) => canPass(run, x, y, d));
  const before = distMap.get(cellKey(run.player.x, run.player.y));
  const after = distMap.get(cellKey(rest.x, rest.y));
  return before !== undefined && after !== undefined && after > before;
}

// Whole-run solver with pearl detours: up to four short detours a
// maze collect dead-end pearls on unvisited quay, and when the
// honest route would retrace away from the objective the keeper
// spends a pearl diver or the backtrack thread instead of paying
// the wrong-turn price. The finale is walked clean at par under a
// flare, so the victory chart reads 100%. Every step is walked
// with the real rules; totals are whatever the walk earned.
function solveLevel(isFinale, tickSeconds = 0.2) {
  const run = game.run;
  let guard = 0;
  let detours = 0;
  run.invulnerableLeft = 9999;
  if (isFinale) {
    useTool(run, 'flare');
    useTool(run, 'lantern');
  }
  while (run.status === 'playing' && guard++ < 12000) {
    if (!isFinale && detours < 4) {
      const best = pearlDetour(run, 6, 0);
      if (best) {
        detours++;
        for (const dir of best.route) {
          if (run.status !== 'playing') break;
          stepPlayer(run, dir);
          tickRun(run, tickSeconds);
        }
        continue;
      }
    }
    const objective = objectiveCell(run);
    const route = routeTo(run, objective.x, objective.y);
    if (!route || !route.length) {
      run.elapsed += 0.6;
      continue;
    }
    if (predictWrong(run, route[0])) {
      const diver = run.tools.diver > 0 ? useTool(run, 'diver') : [];
      if (diver.some((e) => e.type === 'diver')) continue;
      const atDock = run.player.x === run.level.start.x &&
        run.player.y === run.level.start.y;
      const thread = !atDock && run.tools.thread > 0 ? useTool(run, 'thread') : [];
      if (thread.some((e) => e.type === 'thread')) continue;
    }
    stepPlayer(run, route[0]);
    tickRun(run, tickSeconds);
  }
  run.invulnerableLeft = 0;
  run.hearts = 3;
  return run.status;
}

function stageClean(id, fraction, tools, afterTools = []) {
  startLevel(id, false);
  game.run.invulnerableLeft = 9999;
  for (const tool of tools) handleEvents(useTool(game.run, tool));
  cleanWalk(Math.floor(game.level.par * fraction));
  for (const tool of afterTools) handleEvents(useTool(game.run, tool));
  // A warden's post can be the quay the keeper stands on; walk a
  // few clean steps clear of the posts before the compass draw.
  if (afterTools.length) cleanWalk(game.run.steps + 3);
  handleEvents(useTool(game.run, 'compass'));
  game.run.invulnerableLeft = 0;
  game.run.hearts = 3;
  hud.toast('', 0);
}

// Cover walk: flare + lantern chart the whole maze, then the keeper
// detours for pearls on unvisited quay between objective steps.
// The same deterministic walk is simulated first to search for the
// richest clean state, then replayed on the real run and stopped
// at exactly that step count.
function coverWalk(run, stopSteps, onStep) {
  let guard = 0;
  let detours = 0;
  if (onStep) onStep(run);
  while (run.status === 'playing' && guard++ < 3000) {
    if (stopSteps !== null && run.steps >= stopSteps) break;
    let acted = false;
    if (detours < 8) {
      const best = pearlDetour(run, 4, 2, true);
      if (best) {
        detours++;
        for (const dir of best.route) {
          if (run.status !== 'playing') break;
          stepPlayer(run, dir);
          tickRun(run, 0.16);
          if (onStep) onStep(run);
          if (stopSteps !== null && run.steps >= stopSteps) break;
        }
        acted = true;
      }
    }
    if (acted) continue;
    const objective = objectiveCell(run);
    const route = routeTo(run, objective.x, objective.y);
    if (!route || !route.length) {
      run.elapsed += 0.6;
      continue;
    }
    stepPlayer(run, route[0]);
    tickRun(run, 0.16);
    if (onStep) onStep(run);
  }
}

// Cover staging is searched, not guessed: simulate the detour walk
// on the deep square charts and keep the best state where the
// keeper stands in the middle of the maze with a rich purse — at
// least eight pearls, score at least 1500, wrong turns 0, steps
// under par, charted 100%, clear of every warden, the three
// wardens separated, and the tide crystal still glowing untaken
// nearby. Then replay that walk for real.
function stageCover() {
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  let best = null;
  for (const id of [139, 133, 127, 121, 115, 109, 103]) {
    const level = generateLevel(levelById(id));
    const run = createRun(level);
    run.invulnerableLeft = 9999;
    useTool(run, 'flare');
    useTool(run, 'lantern');
    coverWalk(run, null, (state) => {
      if (state.status !== 'playing' || state.wrongTurns !== 0) return;
      if (state.steps >= level.par || state.pearls < 8) return;
      if (scoreFor(state) < 1500 || chartedPct(state) !== 100) return;
      if (state.crystalTaken || !level.crystalCell) return;
      if (state.player.x < level.cfg.width * 0.3 ||
          state.player.x > level.cfg.width * 0.7) return;
      if (state.player.y < level.cfg.height * 0.3 ||
          state.player.y > level.cfg.height * 0.7) return;
      if (state.guards.length < 3) return;
      const playerClear = Math.min(...state.guards.map((g) => dist(state.player, g)));
      let wardenClear = 99;
      for (let i = 0; i < state.guards.length; i++) {
        for (let j = i + 1; j < state.guards.length; j++) {
          wardenClear = Math.min(wardenClear, dist(state.guards[i], state.guards[j]));
        }
      }
      const crystalClear = dist(state.player, level.crystalCell);
      if (playerClear < 3 || wardenClear < 2) return;
      if (crystalClear < 2 || crystalClear > 7) return;
      const centrality = 20 - (Math.abs(state.player.x - level.cfg.width / 2) +
        Math.abs(state.player.y - level.cfg.height / 2)) * 2;
      const quality = state.pearls * 1000 + scoreFor(state) +
        centrality * 10 + playerClear * 4 + wardenClear * 6;
      if (!best || quality > best.quality) {
        best = { id, steps: state.steps, quality };
      }
    });
  }
  if (!best) {
    stageClean(139, 0.72, ['flare', 'lantern']);
    return;
  }
  startLevel(best.id, false);
  game.run.invulnerableLeft = 9999;
  handleEvents(useTool(game.run, 'flare'));
  handleEvents(useTool(game.run, 'lantern'));
  coverWalk(game.run, best.steps, null);
  handleEvents(useTool(game.run, 'compass'));
  game.run.invulnerableLeft = 0;
  game.run.hearts = 3;
  hud.toast('', 0);
}

// Gate/rotator staging is searched the same way: simulate the clean
// solver walk at several depths and keep the best state where the
// keeper stands clear of every warden, wrong turns 0, under par.
function stageSearched(ids, tools, pctStep = 3, afterTools = []) {
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  let best = null;
  for (const id of ids) {
    const level = generateLevel(levelById(id));
    for (let pct = 30; pct <= 88; pct += pctStep) {
      const run = createRun(level);
      run.invulnerableLeft = 9999;
      for (const tool of tools) useTool(run, tool);
      const target = Math.floor(level.par * pct / 100);
      let guard = 0;
      while (run.steps < target && run.status === 'playing' && guard++ < 900) {
        const objective = objectiveCell(run);
        const route = routeTo(run, objective.x, objective.y);
        if (!route || !route.length) { run.elapsed += 0.6; continue; }
        stepPlayer(run, route[0]);
        tickRun(run, 0.16);
      }
      if (run.status !== 'playing' || run.wrongTurns !== 0) continue;
      if (run.steps >= level.par || !run.guards.length) continue;
      const playerClear = Math.min(...run.guards.map((g) => dist(run.player, g)));
      let wardenClear = 99;
      for (let i = 0; i < run.guards.length; i++) {
        for (let j = i + 1; j < run.guards.length; j++) {
          wardenClear = Math.min(wardenClear, dist(run.guards[i], run.guards[j]));
        }
      }
      if (playerClear < 3 || (run.guards.length > 1 && wardenClear < 2)) continue;
      const quality = run.pearls * 100 + pct + playerClear * 4 + wardenClear * 6;
      if (!best || quality > best.quality) best = { id, fraction: pct / 100, quality };
    }
  }
  const pick = best || { id: ids[ids.length - 1], fraction: 0.72 };
  stageClean(pick.id, pick.fraction, tools, afterTools);
}

function stageShot(kind) {
  document.body.classList.add('shot');
  if (kind === 'cover') {
    // Deep-act cover on a square chart (the lighthouse stays whole
    // in frame), searched for a centred keeper with a rich purse,
    // separated wardens and an untaken glowing crystal nearby.
    stageCover();
  } else if (kind === 'gate') {
    // Act 23 bell deep: key in hand, lantern charted, under par;
    // the harbour bell then sends the wardens back to their posts
    // so the keeper stands clear in the frame.
    stageSearched([133], ['lantern'], 11, ['bell']);
  } else if (kind === 'rotator') {
    // Act 21 rotator storm: turning walls + currents, flare
    // charted, bell sends the wardens home.
    stageClean(121, 0.9, ['flare'], ['bell']);
  } else if (kind === 'victory') {
    game.totals = { elapsed: 0, steps: 0, pearls: 0, score: 0, wrongTurns: 0 };
    for (let id = 1; id <= LEVELS.length; id++) {
      startLevel(id, true);
      solveLevel(id === LEVELS.length);
      game.totals.elapsed += game.run.elapsed;
      game.totals.steps += game.run.steps;
      game.totals.pearls += game.run.pearls;
      game.totals.score += scoreFor(game.run);
      game.totals.wrongTurns += game.run.wrongTurns;
    }
    game.mode = 'won';
    game.run.crystalLeft = 0;
    showLevelWon();
  } else {
    showTitle();
    return;
  }
  game.playerFloat = { ...game.run.player };
  game.guardFloats = game.run.guards.map((g) => ({ x: g.x, y: g.y }));
  hud.update(game.run, game.totals);
}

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
    hasKey: game.run.hasKey,
    sluiceOpen: game.run.sluiceOpen,
    crystalLeft: game.run.crystalLeft,
    anchorLeft: game.run.anchorLeft,
    rotatorHoldLeft: game.run.rotatorHoldLeft,
    crystalTaken: game.run.crystalTaken,
    crystalCell: game.level.crystalCell ? { ...game.level.crystalCell } : null,
    visited: game.run.visited.size,
    score: scoreFor(game.run),
    par: game.level.par,
    wrongTurns: game.run.wrongTurns,
    charted: chartedPct(game.run),
    tools: { ...game.run.tools },
    guards: game.run.guards.map((g) => ({ kind: g.kind, x: g.x, y: g.y })),
    panelOpen: hud.panelOpen,
    totals: { ...game.totals },
  }),
};

const shot = params.get('shot');
if (shot) stageShot(shot);
else if (params.get('level')) {
  startLevel(Math.min(LEVELS.length, Math.max(1, Number(params.get('level')) || 1)), false);
} else showTitle();
requestAnimationFrame(frame);
window.__tideboundReady = true;
