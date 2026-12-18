/* 生成 README 预览图：真实页面 + 一局进行中的六人局 + 租金转移弹窗。用法： node tests/showcase.mjs */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9500 + Math.floor(Math.random() * 200);
const WIDTH = 1600;
const HEIGHT = 1000;
const profile = mkdtempSync(join(tmpdir(), 'rf-showcase-'));
mkdirSync(join(ROOT, 'tests', 'shots'), { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-crash-reporter', '--disable-breakpad',
  '--hide-scrollbars', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, 'about:blank'
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
let nextId = 1;
const pending = new Map();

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
    throw new Error(res.exceptionDetails.exception ? res.exceptionDetails.exception.description : JSON.stringify(res.exceptionDetails));
  }
  return res.result ? res.result.value : undefined;
}

async function main() {
  let page;
  for (let i = 0; i < 60 && !page; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === 'page');
    } catch (err) { /* retry */ }
    if (!page) await sleep(250);
  }
  if (!page) throw new Error('no page target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolveP, rejectP } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rejectP(new Error(msg.error.message)); else resolveP(msg.result);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.navigate', { url: pathToFileURL(join(ROOT, 'index.html')).href + '?debug=1' });
  await sleep(1200);
  await evalJS(`(() => {
    const D = GameDebug;
    D.engine.newGame({ playerCount: 6, names: ['曹操', '刘备', '孙权', '袁绍', '吕布', '董卓'], startCash: 15000, parkingJackpot: true });
    D.enterGame();
    const s = D.engine.state;
    const set = (id, owner, houses, mortgaged) => {
      s.tiles[id].owner = owner;
      s.tiles[id].houses = houses || 0;
      s.tiles[id].mortgaged = !!mortgaged;
    };
    // 曹操：西凉、王畿
    set(1, 0, 5); set(16, 0, 4); set(14, 0, 2); set(27, 0, 2);
    // 刘备：巴蜀，并据寿春、剑阁
    set(9, 1, 1); set(23, 1, 2); set(34, 1, 1); set(3, 1, 1); set(25, 1, 0, false);
    // 孙权：江东，并据合肥、盐铁官营
    set(11, 2, 2); set(24, 2, 2); set(37, 2, 1); set(18, 2, 1); set(28, 2, 0, false);
    // 袁绍：河北，并据汝南、质押潼关
    set(6, 3, 2); set(19, 3, 1); set(31, 3, 1); set(29, 3, 1); set(15, 3, 0, true);
    // 吕布：中原与阳平关
    set(13, 4, 2); set(26, 4, 1); set(39, 4, 1); set(35, 4, 0, false);
    // 董卓：荆楚
    set(8, 5, 1); set(21, 5, 1); set(32, 5, 1);
    // 曹操据虎牢关、官渡粮仓
    set(5, 0, 0, false); set(12, 0, 0, false);
    const cash = [23550, 18900, 11200, 7300, 4100, 15600];
    const pos = [14, 23, 24, 19, 13, 21];
    s.players.forEach((p, i) => { p.cash = cash[i]; p.pos = pos[i]; });
    s.players[3].jailCards = 1;
    s.current = 0; s.stage = 'await_end'; s.dice = [6, 3]; s.rollWasDouble = false; s.doublesCount = 0; s.pending = null;
    s.parkingPot = 1000;
    s.stats = { turns: 22, rolls: 51, purchases: 31, trades: 2 };
    s.log = []; s.logSeq = 0;
    D.engine.log('欢迎来到 群雄争霸！', 'special');
    D.engine.log('刘备 集齐【巴蜀】同州封地，可以开始营建了！', 'good', 1);
    D.engine.log('吕布 向 袁绍 支付【平原】租金 500 两。', 'pay', 4);
    D.engine.log('孙权 在【吴郡】加建 1 座营寨，花费 1,500 两。', 'build', 2);
    D.engine.log('袁绍 质押【潼关】，获得 1,000 两。', 'money', 3);
    D.engine.log('袁绍 向 曹操 支付【洛阳】租金 5,000 两。', 'pay', 3);
    D.engine.log('轮到 曹操 行动。', 'turn', 0);
    D.engine.log('曹操 掷出 6 + 3 = 9。', 'info', 0);
    D.ui.lastLogId = s.log[0].id;
    D.renderAll({ instant: true });
  })()`);
  await sleep(900);
  const res = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(ROOT, 'preview.png'), Buffer.from(res.data, 'base64'));
  console.log('preview saved:', join(ROOT, 'preview.png'));

  // 第二张：默认诸侯的租金转移弹窗（刘备向城主曹操支付长安租金）
  await evalJS(`(() => {
    GameDebug.closeModal();
    GameDebug.engine.newGame({ playerCount: 2, startCash: 15000, parkingJackpot: true });
    GameDebug.enterGame();
    const s = GameDebug.engine.state;
    s.stats.turns = 2;
    s.current = 1;
    s.tiles[14].owner = 0; s.tiles[27].owner = 0;
    s.players[1].pos = 24;
    GameDebug.engine.setRng((() => { const q = [${(1 - 1) / 6 + 0.01}, ${(2 - 1) / 6 + 0.01}]; let i = 0; return () => q[Math.min(i++, q.length - 1)]; })());
    GameDebug.renderAll();
    document.getElementById('primaryBtn').click();
  })()`);
  await sleep(900);
  const resRent = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(ROOT, 'preview-settlement.png'), Buffer.from(resRent.data, 'base64'));
  console.log('rent preview saved:', join(ROOT, 'preview-settlement.png'));
  try { await send('Browser.close'); } catch (err) { /* ignore */ }
  try { chrome.kill(); } catch (err) { /* ignore */ }
  try { rmSync(profile, { recursive: true, force: true }); } catch (err) { /* ignore */ }
}

main().catch((err) => {
  console.error('SHOWCASE FAILED:', err);
  try { chrome.kill(); } catch (e) { /* ignore */ }
  process.exitCode = 1;
});
