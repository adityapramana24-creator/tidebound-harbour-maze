// TIDEBOUND heads-up display: title, tide clock, step counter, pearl
// purse, objective card, and the harbour chart that fills as you walk.

import { ZONE_NAMES, zoneOf } from './levels.js';
import { cellKey } from './logic.js';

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
      'level-name', 'level-sub', 'stat-time', 'stat-steps', 'stat-pearls',
      'stat-hearts', 'tide-fill', 'objective', 'toast', 'panel', 'panel-card',
      'crystal-chip', 'zone-chip',
    ]) {
      this.el[id] = root.querySelector('#' + id);
    }
    this.map = root.querySelector('#minimap');
    this.mapCtx = this.map.getContext('2d');
    this.toastTimer = 0;
  }

  setLevel(cfg) {
    this.el['level-name'].textContent = 'Level ' + cfg.id + ' · ' + cfg.name;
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
    this.el['stat-time'].textContent = formatClock(run.timeLeft);
    this.el['stat-time'].classList.toggle('danger', run.timeLeft < 25 && run.status === 'playing');
    this.el['stat-steps'].textContent = String(run.steps);
    this.el['stat-pearls'].textContent = run.pearls + ' / ' + run.level.pearls.size;
    this.el['stat-hearts'].textContent = run.guards.length
      ? '♥'.repeat(Math.max(0, run.hearts)) + '♡'.repeat(Math.max(0, 3 - run.hearts))
      : '';
    const tideShare = 1 - run.timeLeft / cfg.tideSeconds;
    this.el['tide-fill'].style.width = Math.round(tideShare * 100) + '%';
    this.el['zone-chip'].textContent = ZONE_NAMES[zoneOf(cfg, run.player.x, run.player.y)];
    if (run.crystalLeft > 0) {
      this.el['crystal-chip'].textContent = '❄ Wardens frozen · gates wide · ' + Math.ceil(run.crystalLeft) + 's';
      this.el['crystal-chip'].classList.add('show');
    } else {
      this.el['crystal-chip'].classList.remove('show');
    }
    if (totals) {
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
        ctx.fillStyle = run.visited.has(key) ? '#2fae8f' : '#33586a';
        ctx.fillRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2);
      }
    }
    // Walls of charted water, so the chart reads as a maze, not a blob.
    ctx.strokeStyle = 'rgba(253,246,227,0.85)';
    ctx.lineWidth = Math.max(1.4, cell * 0.14);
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
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    };
    if (level.switchCell && run.seen.has(cellKey(level.switchCell.x, level.switchCell.y))) {
      dot(level.switchCell.x, level.switchCell.y, cell * 0.3, run.switchOn ? '#7bc47f' : '#ffd98a');
    }
    if (level.crystalCell && !run.crystalTaken && run.seen.has(cellKey(level.crystalCell.x, level.crystalCell.y))) {
      dot(level.crystalCell.x, level.crystalCell.y, cell * 0.34, '#54e0ff');
    }
    for (const guard of run.guards) {
      dot(guard.x, guard.y, cell * 0.32, guard.kind === 'patrol' ? '#f2b134' : '#b388ff', '#2a1450');
    }
    dot(level.exit.x, level.exit.y, cell * 0.42, '#ff9d7a', '#d64533');
    dot(run.player.x, run.player.y, cell * 0.36, '#ffffff', '#c23b2a');
  }

  showPanel(html) {
    this.el.toast.classList.remove('show');
    this.toastTimer = 0;
    this.el['panel-card'].innerHTML = html;
    this.el.panel.classList.add('show');
  }

  hidePanel() {
    this.el.panel.classList.remove('show');
  }

  get panelOpen() {
    return this.el.panel.classList.contains('show');
  }
}

export { formatClock };
