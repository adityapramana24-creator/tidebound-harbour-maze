// TIDEBOUND v6 heads-up display: a dense system panel on the left
// (twelve named route tools with counts + hotkeys, objective,
// legend), counted stats on the right (score, time, steps vs par,
// % charted, wrong turns, pearls), and the harbour chart that fills
// as you walk.

import { LEVELS, ZONE_NAMES, zoneOf } from './levels.js';
import { cellKey, chartedPct, scoreFor } from './logic.js';

function formatClock(seconds) {
  const whole = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return String(minutes).padStart(2, '0') + ':' + String(rest).padStart(2, '0');
}

export class Hud {
  constructor(root) {
    this.el = {};
    for (const id of [
      'level-name', 'level-sub', 'stat-score', 'stat-time', 'stat-par',
      'stat-charted', 'stat-wrong', 'stat-pearls', 'stat-hearts',
      'key-chip', 'tide-fill', 'objective', 'toast', 'panel',
      'panel-card', 'crystal-chip', 'zone-chip', 'content-banner',
      'map-label',
    ]) {
      this.el[id] = root.querySelector('#' + id);
    }
    this.toolState = {};
    for (const id of ['key', 'crystal', 'sluice', 'flare', 'thread', 'compass', 'anchor', 'lantern', 'bell', 'tideglass', 'diver', 'secondtide']) {
      this.toolState[id] = root.querySelector('#tool-' + id + ' .tool-state');
    }
    this.map = root.querySelector('#minimap');
    this.mapCtx = this.map.getContext('2d');
    this.toastTimer = 0;
  }

  setBanner(text) {
    this.el['content-banner'].textContent = text;
  }

  setLevel(cfg) {
    this.el['level-name'].textContent =
      'Act ' + cfg.act + ' · Maze ' + cfg.id + '/' + LEVELS.length + ' · ' + cfg.name;
    this.el['level-sub'].textContent = cfg.subtitle;
    this.el.objective.innerHTML =
      '<b>Objective</b> ' + cfg.objective + '<br><span>' + cfg.teach + '</span>';
  }

  toast(message, seconds = 3.4) {
    this.el.toast.textContent = message;
    this.el.toast.classList.add('show');
    this.toastTimer = seconds;
  }

  tickToast(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
    }
  }

  update(run, totals) {
    const cfg = run.level.cfg;
    const charted = chartedPct(run);
    this.el['stat-score'].textContent = String(scoreFor(run));
    this.el['stat-time'].textContent = formatClock(run.timeLeft);
    this.el['stat-time'].classList.toggle('danger', run.timeLeft < 25 && run.status === 'playing');
    this.el['stat-par'].textContent = run.steps + ' / ' + run.level.par;
    this.el['stat-par'].classList.toggle('danger', run.steps > run.level.par);
    this.el['stat-charted'].textContent = charted + '%';
    this.el['stat-wrong'].textContent = String(run.wrongTurns);
    this.el['stat-wrong'].classList.toggle('danger', run.wrongTurns > 0);
    this.el['stat-pearls'].textContent = run.pearls + ' / ' + run.level.pearls.size;
    this.el['stat-hearts'].textContent = run.guards.length
      ? '♥'.repeat(Math.max(0, run.hearts)) + '♡'.repeat(Math.max(0, 3 - run.hearts))
      : '';
    this.el['key-chip'].textContent = run.level.keyCell
      ? (run.hasKey ? '⚿ KEY IN HAND' : '⚿ FIND THE KEY')
      : '';
    const tideShare = 1 - run.timeLeft / cfg.tideSeconds;
    this.el['tide-fill'].style.width = Math.round(Math.max(0, Math.min(1, tideShare)) * 100) + '%';
    this.el['zone-chip'].textContent = ZONE_NAMES[zoneOf(cfg, run.player.x, run.player.y)].toUpperCase();
    this.el['map-label'].textContent = 'HARBOUR CHART · ' + charted + '% CHARTED';
    // Route-tool inventory: found tools report their state, satchel
    // tools report counted charges left.
    this.toolState.key.textContent = run.level.keyCell
      ? (run.hasKey ? 'IN HAND' : 'FIND IT')
      : run.level.switchCell
        ? (run.switchOn ? 'BRIDGE UP' : 'SWITCH WAITING')
        : '—';
    this.toolState.crystal.textContent = !run.level.crystalCell
      ? '—'
      : run.crystalLeft > 0
        ? Math.ceil(run.crystalLeft) + 's ACTIVE'
        : run.crystalTaken ? 'SPENT' : 'IN THE MAZE';
    this.toolState.sluice.textContent = !run.level.sluice
      ? '—'
      : run.sluiceOpen ? 'CANAL OPEN' : 'WHEEL WAITING';
    this.toolState.flare.textContent = '×' + run.tools.flare;
    this.toolState.thread.textContent = '×' + run.tools.thread;
    this.toolState.compass.textContent = '×' + run.tools.compass;
    this.toolState.anchor.textContent = run.anchorLeft > 0
      ? Math.ceil(run.anchorLeft) + 's FROZEN' : '×' + run.tools.anchor;
    this.toolState.lantern.textContent = '×' + run.tools.lantern;
    this.toolState.bell.textContent = '×' + run.tools.bell;
    this.toolState.tideglass.textContent = run.rotatorHoldLeft > 0
      ? Math.ceil(run.rotatorHoldLeft) + 's OPEN' : '×' + run.tools.tideglass;
    this.toolState.diver.textContent = '×' + run.tools.diver;
    this.toolState.secondtide.textContent = '×' + run.tools.secondtide;
    if (run.rotatorHoldLeft > 0) {
      this.el['crystal-chip'].textContent =
        '◐ Tideglass · turning walls held open · ' + Math.ceil(run.rotatorHoldLeft) + 's';
      this.el['crystal-chip'].classList.add('show');
    } else if (run.anchorLeft > 0) {
      this.el['crystal-chip'].textContent =
        '⚓ Tide anchored · clock + wardens frozen · ' + Math.ceil(run.anchorLeft) + 's';
      this.el['crystal-chip'].classList.add('show');
    } else if (run.crystalLeft > 0) {
      this.el['crystal-chip'].textContent =
        '❄ Wardens frozen · gates wide · ' + Math.ceil(run.crystalLeft) + 's';
      this.el['crystal-chip'].classList.add('show');
    } else {
      this.el['crystal-chip'].classList.remove('show');
    }
    if (totals && totals.steps > 0) {
      this.el['level-sub'].textContent =
        cfg.subtitle + ' · Run ' + formatClock(totals.elapsed) + ' · ' + totals.steps + ' steps';
    }
    this.drawChart(run);
  }

  drawChart(run) {
    const level = run.level;
    const cfg = level.cfg;
    const ctx = this.mapCtx;
    const size = this.map.width;
    const cell = size / Math.max(cfg.width, cfg.height);
    const ox = (size - cell * cfg.width) / 2;
    const oy = (size - cell * cfg.height) / 2;
    ctx.fillStyle = '#07202e';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < cfg.height; y++) {
      for (let x = 0; x < cfg.width; x++) {
        const key = cellKey(x, y);
        if (!run.seen.has(key)) continue;
        ctx.fillStyle = run.visited.has(key) ? '#ffb703' : '#274b63';
        ctx.fillRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2);
      }
    }
    ctx.strokeStyle = 'rgba(253,246,227,0.9)';
    ctx.lineWidth = Math.max(1.4, cell * 0.15);
    ctx.beginPath();
    for (let y = 0; y < cfg.height; y++) {
      for (let x = 0; x < cfg.width; x++) {
        if (!run.seen.has(cellKey(x, y))) continue;
        const walls = level.cells[y][x];
        const px = ox + x * cell;
        const py = oy + y * cell;
        if (walls.n) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
        if (walls.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
        if (walls.s) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
        if (walls.e) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
      }
    }
    ctx.stroke();
    const dot = (x, y, radius, fill, stroke) => {
      ctx.beginPath();
      ctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
    };
    if (level.switchCell && run.seen.has(cellKey(level.switchCell.x, level.switchCell.y))) {
      dot(level.switchCell.x, level.switchCell.y, cell * 0.3, run.switchOn ? '#7bc47f' : '#ffd98a');
    }
    if (level.keyCell && !run.hasKey && run.seen.has(cellKey(level.keyCell.x, level.keyCell.y))) {
      dot(level.keyCell.x, level.keyCell.y, cell * 0.36, '#ffd23e', '#8a5a00');
    }
    if (level.crystalCell && !run.crystalTaken && run.seen.has(cellKey(level.crystalCell.x, level.crystalCell.y))) {
      dot(level.crystalCell.x, level.crystalCell.y, cell * 0.34, '#54e0ff');
    }
    for (const guard of run.guards) {
      const fill = guard.kind === 'patrol' ? '#f2b134' : guard.kind === 'ambush' ? '#ff5c7a' : '#b388ff';
      dot(guard.x, guard.y, cell * 0.34, fill, '#2a1450');
    }
    dot(level.exit.x, level.exit.y, cell * 0.44, '#ff9d7a', '#d64533');
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 ' + Math.max(9, cell * 0.52) + 'px Georgia, serif';
    ctx.textAlign = 'center';
    const exitLabelY = level.exit.y === 0
      ? oy + (level.exit.y + 0.5) * cell + cell * 1.05
      : oy + (level.exit.y + 0.5) * cell - cell * 0.55;
    ctx.fillText('EXIT', Math.min(size - 20, ox + (level.exit.x + 0.5) * cell), exitLabelY);
    dot(run.player.x, run.player.y, cell * 0.38, '#ffffff', '#c23b2a');
  }

  showPanel(html, side = false) {
    this.el.toast.classList.remove('show');
    this.toastTimer = 0;
    this.el['panel-card'].innerHTML = html;
    this.el.panel.classList.toggle('side', side);
    document.body.classList.toggle('panel-side', side);
    this.el.panel.classList.add('show');
  }

  hidePanel() {
    this.el.panel.classList.remove('show');
    this.el.panel.classList.remove('side');
    document.body.classList.remove('panel-side');
  }

  get panelOpen() {
    return this.el.panel.classList.contains('show');
  }
}

export { formatClock };
