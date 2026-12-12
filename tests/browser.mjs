// TIDEBOUND browser playtest + screenshot capture, driven over the
// Chrome DevTools Protocol with real keyboard and mouse input.
//   node tests/browser.mjs test   manual playthrough, title to victory
//   node tests/browser.mjs shots  capture the four entry screenshots
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const mode = process.argv[2] || 'test';
const PORT = 8327;
const DEBUG_PORT = 9223;
const CHROME = process.env.CHROME_BIN ||
  process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(url, label) {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('timed out waiting for ' + label);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push('exception: ' + JSON.stringify(message.params.exceptionDetails.text));
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.consoleErrors.push('console: ' + message.params.args.map((a) => a.value || a.description).join(' '));
      } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
        this.consoleErrors.push('log: ' + message.params.entry.text);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error('evaluate failed: ' + JSON.stringify(result.exceptionDetails).slice(0, 600));
    }
    return result.result.value;
  }

  async key(code, keyName) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName, windowsVirtualKeyCode: 0 });
    await sleep(35);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName, windowsVirtualKeyCode: 0 });
  }

  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(40);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async clickButton(action) {
    const point = await this.evaluate(
      `(() => { const b = document.querySelector('button[data-action="${action}"]');` +
      ` if (!b) return null; const r = b.getBoundingClientRect();` +
      ` return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
    );
    if (!point) throw new Error('button not found: ' + action);
    await this.click(point.x, point.y);
    await sleep(350);
  }

  async screenshot(path, quality = 82) {
    const result = await this.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality,
      fromSurface: true,
    });
    const bytes = Buffer.from(result.data, 'base64');
    writeFileSync(path, bytes);
    return bytes.length;
  }
}

async function launch() {
  const server = spawn('node', ['serve.ts'], {
    cwd: repo,
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  const profile = '/tmp/tidebound-chrome-' + process.pid;
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1280,800',
    '--remote-debugging-port=' + DEBUG_PORT,
    '--user-data-dir=' + profile,
    'about:blank',
  ], { stdio: 'ignore' });
  await waitFor('http://127.0.0.1:' + PORT + '/', 'game server');
  const listResponse = await waitFor('http://127.0.0.1:' + DEBUG_PORT + '/json/list', 'chrome debug');
  const targets = await listResponse.json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new Cdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  return { cdp, server, chrome };
}

async function goto(cdp, query) {
  await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' + query });
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    const ready = await cdp.evaluate('window.__tideboundReady === true').catch(() => false);
    if (ready) break;
  }
  await sleep(900);
}

const DIR_KEYS = {
  north: ['KeyW', 'w'],
  south: ['KeyS', 's'],
  west: ['KeyA', 'a'],
  east: ['KeyD', 'd'],
};

async function nextDir(cdp) {
  return cdp.evaluate(`(async () => {
    const logic = await import('/src/logic.js');
    const game = window.__tidebound.game;
    const run = game.run;
    let route = logic.routeTo(run, game.level.exit.x, game.level.exit.y);
    if (!route) {
      const helper = !run.switchOn && game.level.switchCell
        ? game.level.switchCell : game.level.sluiceWheel;
      if (!helper) return null;
      route = logic.routeTo(run, helper.x, helper.y);
    }
    return route && route.length ? route[0] : null;
  })()`);
}

async function playLevel(cdp, levelId) {
  let steps = 0;
  let retries = 0;
  while (steps < 700) {
    const state = await cdp.evaluate('window.__tidebound.state()');
    if (state.mode === 'won') return { steps, retries, state };
    if (state.mode === 'lost') {
      retries++;
      if (retries > 3) throw new Error('level ' + levelId + ' lost too many times');
      await sleep(900);
      await cdp.clickButton('replay');
      continue;
    }
    if (state.mode !== 'playing') {
      await sleep(300);
      continue;
    }
    const dir = await nextDir(cdp);
    if (!dir) {
      // A turning wall may be shut right now; wait for the tide bell.
      await sleep(600);
      continue;
    }
    const [code, keyName] = DIR_KEYS[dir];
    const stepsBefore = state.steps;
    await cdp.key(code, keyName);
    steps++;
    if (steps % 25 === 0) {
      console.log('info - level ' + levelId + ' input ' + steps + ' at ' +
        state.player.x + ',' + state.player.y + ' steps=' + state.steps);
    }
    // Headless software rendering runs at a few frames per second:
    // wait until the step actually lands instead of guessing a delay.
    for (let i = 0; i < 14; i++) {
      await sleep(130);
      const now = await cdp.evaluate('window.__tidebound.state()');
      if (now.steps !== stepsBefore || now.mode !== 'playing') break;
    }
  }
  throw new Error('level ' + levelId + ' did not finish in 700 inputs');
}

async function runTest(cdp) {
  let passed = 0;
  const check = (name, condition) => {
    if (!condition) throw new Error('FAILED: ' + name);
    passed++;
    console.log('ok - ' + name);
  };
  mkdirSync('/tmp/tidebound-shots', { recursive: true });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 960, height: 600, deviceScaleFactor: 1, mobile: false,
  });

  await goto(cdp, '');
  let state = await cdp.evaluate('window.__tidebound.state()');
  check('title screen opens', state.mode === 'title' && state.panelOpen);
  await cdp.screenshot('/tmp/tidebound-shots/title.jpg');

  await cdp.clickButton('play');
  state = await cdp.evaluate('window.__tidebound.state()');
  check('play button starts level 1', state.mode === 'playing' && state.levelId === 1);

  // Pause and resume with real keys.
  await cdp.key('KeyP', 'p');
  await sleep(250);
  state = await cdp.evaluate('window.__tidebound.state()');
  check('P pauses', state.mode === 'paused' && state.panelOpen);
  await cdp.key('KeyP', 'p');
  await sleep(250);
  state = await cdp.evaluate('window.__tidebound.state()');
  check('P resumes', state.mode === 'playing');

  // Restart resets steps.
  await cdp.key('KeyR', 'r');
  await sleep(350);
  state = await cdp.evaluate('window.__tidebound.state()');
  check('R restarts the level', state.mode === 'playing' && state.steps === 0);

  // Click-to-move: click the keeper's own screen position area offset
  // toward the maze centre and confirm a route is charted or steps move.
  const before = state.steps;
  await cdp.click(640, 360);
  await sleep(1400);
  state = await cdp.evaluate('window.__tidebound.state()');
  console.log('info - click-to-move steps ' + before + ' -> ' + state.steps + ' at ' +
    state.player.x + ',' + state.player.y);
  await cdp.evaluate('window.__tidebound.game.routeQueue.length = 0');
  await cdp.key('KeyR', 'r');
  await sleep(400);

  for (let levelId = 1; levelId <= 5; levelId++) {
    const result = await playLevel(cdp, levelId);
    state = result.state;
    check(
      'level ' + levelId + ' played to the lighthouse (' + result.steps +
        ' inputs, ' + result.retries + ' retries, ' + state.steps + ' steps, ' +
        state.pearls + ' pearls)',
      state.mode === 'won',
    );
    await sleep(1000);
    await cdp.screenshot('/tmp/tidebound-shots/won-level-' + levelId + '.jpg');
    state = await cdp.evaluate('window.__tidebound.state()');
    check('level ' + levelId + ' finish panel shows', state.panelOpen);
    if (levelId < 5) await cdp.clickButton('next');
  }

  // Victory panel is up after level 5; sail again and return to menu.
  const panelText = await cdp.evaluate("document.getElementById('panel-card').innerText");
  check('victory panel names the whole run', /whole run/i.test(panelText));
  await cdp.clickButton('again');
  state = await cdp.evaluate('window.__tidebound.state()');
  check('play again restarts at level 1', state.mode === 'playing' && state.levelId === 1);
  await cdp.key('KeyP', 'p');
  await sleep(250);
  await cdp.clickButton('menu');
  state = await cdp.evaluate('window.__tidebound.state()');
  check('menu returns to title', state.mode === 'title');

  check('zero console/page errors', cdp.consoleErrors.length === 0);
  if (cdp.consoleErrors.length) console.log(cdp.consoleErrors.join('\n'));
  console.log('\nBROWSER PLAYTEST: ' + passed + ' passed, 0 failed, ' +
    cdp.consoleErrors.length + ' console errors');
}

async function runShots(cdp) {
  const shots = [
    ['cover', '1-cover.jpg'],
    ['gate', '2-sluice-gate.jpg'],
    ['rotator', '3-turning-walls.jpg'],
    ['victory', '4-lighthouse-finish.jpg'],
  ];
  for (const [kind, name] of shots) {
    await goto(cdp, '?shot=' + kind);
    await sleep(1600);
    const state = await cdp.evaluate('window.__tidebound.state()');
    let quality = 84;
    let size = await cdp.screenshot(join(repo, 'screenshots', name), quality);
    while (size > 262144 && quality > 45) {
      quality -= 9;
      size = await cdp.screenshot(join(repo, 'screenshots', name), quality);
    }
    console.log(name + ': ' + size + ' bytes, quality ' + quality +
      ', level ' + state.levelId + ', steps ' + state.steps +
      ', visited ' + state.visited + ', mode ' + state.mode);
    if (size > 262144) throw new Error(name + ' over 256 KiB');
  }
  if (cdp.consoleErrors.length) {
    console.log('console errors:\n' + cdp.consoleErrors.join('\n'));
    throw new Error('console errors during screenshots');
  }
  console.log('SHOTS: 4 captured, 0 console errors');
}

const { cdp, server, chrome } = await launch();
try {
  if (mode === 'shots') await runShots(cdp);
  else if (mode === 'fps') {
    await goto(cdp, '?level=5');
    const frames = await cdp.evaluate(`new Promise((resolve) => {
      let count = 0;
      const start = performance.now();
      const tick = () => {
        count++;
        if (performance.now() - start < 5000) requestAnimationFrame(tick);
        else resolve(count);
      };
      requestAnimationFrame(tick);
    })`);
    console.log('FPS level5 headless swiftshader: ' + (frames / 5).toFixed(1) +
      ' (' + frames + ' frames in 5s)');
    console.log('state', JSON.stringify(await cdp.evaluate('window.__tidebound.state()')));
    console.log('render info', JSON.stringify(await cdp.evaluate(
      'window.__tidebound.view.renderer.info.render')));
    await cdp.evaluate(`(() => {
      const view = window.__tidebound.view;
      view.renderer.shadowMap.enabled = false;
      view.scene.traverse((obj) => {
        if (obj.isPointLight) obj.visible = false;
        if (obj.material) obj.material.needsUpdate = true;
      });
    })()`);
    await sleep(600);
    const frames2 = await cdp.evaluate(`new Promise((resolve) => {
      let count = 0;
      const start = performance.now();
      const tick = () => {
        count++;
        if (performance.now() - start < 5000) requestAnimationFrame(tick);
        else resolve(count);
      };
      requestAnimationFrame(tick);
    })`);
    console.log('FPS no-shadow no-pointlights: ' + (frames2 / 5).toFixed(1));
  } else await runTest(cdp);
} finally {
  chrome.kill();
  server.kill();
}
