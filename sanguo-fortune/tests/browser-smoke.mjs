/* 浏览器冒烟测试：使用 Chrome DevTools Protocol，无第三方依赖。
 * 用法： node tests/browser-smoke.mjs [width] [height]
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9300 + Math.floor(Math.random() * 300);
const WIDTH = Number(process.argv[2] || 1440);
const HEIGHT = Number(process.argv[3] || 960);
const profile = mkdtempSync(join(tmpdir(), 'rf-cdp-'));
const shotsDir = join(ROOT, 'tests', 'shots');
import { mkdirSync } from 'node:fs';
mkdirSync(shotsDir, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-crash-reporter', '--disable-breakpad',
  '--hide-scrollbars', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch (err) { /* retry */ }
    await sleep(250);
  }
  throw new Error('Chrome DevTools target not found');
}

let ws;
let nextId = 1;
const pending = new Map();
const exceptions = [];
const consoleErrors = [];

function send(method, params = {}) {
  return new Promise((resolveP, rejectP) => {
    const id = nextId++;
    pending.set(id, { resolveP, rejectP });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJS(expression) {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    const text = res.exceptionDetails.exception && res.exceptionDetails.exception.description
      ? res.exceptionDetails.exception.description
      : JSON.stringify(res.exceptionDetails);
    throw new Error('JS exception: ' + text);
  }
  return res.result ? res.result.value : undefined;
}

async function screenshot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(shotsDir, name);
  writeFileSync(file, Buffer.from(res.data, 'base64'));
  console.log('shot:', file);
}

async function main() {
  const target = await getTarget();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveP, rejectP) => {
    ws.addEventListener('open', resolveP, { once: true });
    ws.addEventListener('error', rejectP, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolveP, rejectP } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rejectP(new Error(msg.error.message)); else resolveP(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      exceptions.push(d.exception && d.exception.description ? d.exception.description : d.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  if (process.env.NO_REDUCE !== '1') {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  }

  const url = pathToFileURL(join(ROOT, 'index.html')).href + '?debug=1';
  await send('Page.navigate', { url });
  await sleep(1400);
  console.log('title:', await evalJS('document.title'));
  console.log('debug hook:', await evalJS('!!window.GameDebug'));
  await screenshot(`${WIDTH}x${HEIGHT}-01-lobby.png`);

  // 检查“发现未完成的对局”横幅在无存档时不可见
  console.log('resume hidden:', await evalJS("document.getElementById('resumeBanner').hidden"));
  console.log('player rows:', await evalJS("document.querySelectorAll('#playerSetup .player-setup-row:not(.is-empty)').length"));
  console.log('board tiles after boot:', await evalJS("document.querySelectorAll('#boardGrid .tile').length"));

  // 开始六人游戏
  await evalJS("document.getElementById('startBtn').click()");
  await sleep(700);
  console.log('screen lobby hidden:', await evalJS("document.getElementById('lobby').classList.contains('hidden')"));
  console.log('current stage:', await evalJS('GameDebug.engine.state.stage'));
  console.log('players:', await evalJS('GameDebug.engine.state.players.map(p=>p.name).join(",")'));
  console.log('board tiles:', await evalJS("document.querySelectorAll('#boardGrid .tile').length"));
  console.log('tokens:', await evalJS("document.querySelectorAll('#tokenLayer .token').length"));
  console.log('board metrics:', await evalJS("JSON.stringify((() => { const b = document.getElementById('board').getBoundingClientRect(); const g = document.querySelector('.game-layout').getBoundingClientRect(); return { board: {x:b.x,y:b.y,w:b.width,h:b.height}, layout:{x:g.x,y:g.y,w:g.width,h:g.height}, scrollH: document.body.scrollHeight, viewport: {w: innerWidth, h: innerHeight} }; })())"));
  await screenshot(`${WIDTH}x${HEIGHT}-02-game-start.png`);

  // 跳过开局只竞拍限制（由场景测试单独验证），验证常规购买流程
  await evalJS("GameDebug.engine.state.stats.turns = GameDebug.engine.state.players.length; GameDebug.renderAll();");

  // 用确定性骰子（1+2）落到寿春（3），应出现购买弹窗
  await evalJS(`GameDebug.engine.setRng((() => { const q=[${(1-1)/6+0.01},${(2-1)/6+0.01}]; let i=0; return () => q[Math.min(i++,q.length-1)]; })())`);
  await evalJS("document.getElementById('primaryBtn').click()");
  await sleep(900);
  console.log('stage after roll:', await evalJS('GameDebug.engine.state.stage'));
  console.log('modal type:', await evalJS('GameDebug.ui.modalType'));
  console.log('player pos/cash:', await evalJS('JSON.stringify({pos:GameDebug.engine.currentPlayer.pos,cash:GameDebug.engine.currentPlayer.cash})'));
  await screenshot(`${WIDTH}x${HEIGHT}-03-purchase.png`);

  if (await evalJS("!!document.querySelector('[data-buy]')")) {
    await evalJS("document.querySelector('[data-buy]').click()");
    await sleep(400);
    console.log('stage after buy:', await evalJS('GameDebug.engine.state.stage'));
    await screenshot(`${WIDTH}x${HEIGHT}-04-after-buy.png`);

    // 打开资产管理
    await evalJS("document.getElementById('assetsBtn').click()");
    await sleep(350);
    console.log('assets modal:', await evalJS('GameDebug.ui.modalType'));
    await screenshot(`${WIDTH}x${HEIGHT}-05-assets.png`);
    await evalJS("document.querySelector('.modal-close')?.click()");
    await sleep(200);

    // 结束回合
    await evalJS("document.getElementById('primaryBtn').click()");
    await sleep(350);
    console.log('current after end:', await evalJS('GameDebug.engine.state.current'));
  }

  // 打开规则
  await evalJS("document.getElementById('rulesBtn').click()");
  await sleep(300);
  await screenshot(`${WIDTH}x${HEIGHT}-06-rules.png`);
  await evalJS("document.querySelector('.modal-close')?.click()");

  console.log('exceptions:', exceptions.length, exceptions.slice(0, 5));
  console.log('consoleErrors:', consoleErrors.length, consoleErrors.slice(0, 5));

  try { await send('Browser.close'); } catch (err) { /* ignore */ }
  try { chrome.kill(); } catch (err) { /* ignore */ }
  try { rmSync(profile, { recursive: true, force: true }); } catch (err) { /* ignore */ }
  if (exceptions.length || consoleErrors.length) process.exitCode = 1;
}

main().catch(async (err) => {
  console.error('SMOKE FAILED:', err);
  try { chrome.kill(); } catch (e) { /* ignore */ }
  process.exitCode = 1;
});
