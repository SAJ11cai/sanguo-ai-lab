/* 浏览器场景测试：覆盖购买、拍卖、卡牌、命运之轮、交易、资产、欠款、破产与终局。
 * 用法： node tests/browser-scenarios.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9700 + Math.floor(Math.random() * 200);
const WIDTH = 1440;
const HEIGHT = 960;
const profile = mkdtempSync(join(tmpdir(), 'rf-cdp-'));
const shotsDir = join(ROOT, 'tests', 'shots');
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

async function waitFor(expression, timeout = 6000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evalJS(expression)) return true;
    await sleep(90);
  }
  throw new Error('waitFor timeout: ' + expression);
}

async function screenshot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(shotsDir, name), Buffer.from(res.data, 'base64'));
  console.log('shot:', name);
}

function die(value) { return (value - 1) / 6 + 0.01; }
function sliceRand(index) { return (index + 0.5) / 12; }
function rngExpr(values) {
  return `GameDebug.engine.setRng((() => { const q = ${JSON.stringify(values)}; let i = 0; return () => q[Math.min(i++, q.length - 1)]; })())`;
}

const logs = [];
function step(name, extra) {
  logs.push(name);
  console.log('  ok  ' + name + (extra ? ' — ' + extra : ''));
}

async function setupGame(count, names) {
  await evalJS(`(() => {
    GameDebug.closeModal();
    GameDebug.engine.newGame({ playerCount: ${count}, names: ${JSON.stringify(names)}, startCash: 15000, parkingJackpot: true });
    GameDebug.enterGame();
    GameDebug.engine.state.stats.turns = GameDebug.engine.state.players.length;
    GameDebug.renderAll();
  })()`);
  await sleep(160);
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
  await send('Page.navigate', { url: pathToFileURL(join(ROOT, 'index.html')).href + '?debug=1' });
  await waitFor('!!window.GameDebug', 6000);
  await sleep(500);

  /* ---------- 0. 大厅设置 ---------- */
  await evalJS(`(() => {
    document.querySelector('[data-count="4"]').click();
    const nameInput = document.querySelector('input[data-name-index="0"]');
    nameInput.value = '阿明';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-cash="25000"]').click();
    const parking = document.getElementById('parkingToggle');
    parking.click();
  })()`);
  const lobbySetup = await evalJS("JSON.stringify({visibleRows:document.querySelectorAll('#playerSetup .player-setup-row:not(.is-empty)').length,label:document.getElementById('startBtnLabel').textContent,parking:document.getElementById('parkingToggle').checked})");
  await evalJS("document.getElementById('startBtn').click()");
  await waitFor("GameDebug.engine.state && GameDebug.engine.state.players.length === 4");
  const lobbyStarted = await evalJS("JSON.stringify({count:GameDebug.engine.state.players.length,name0:GameDebug.engine.state.players[0].name,cash:GameDebug.engine.state.players[0].cash,pot:GameDebug.engine.state.settings.parkingJackpot})");
  step('大厅设置人数、玩家名、起始资金与奖池', lobbySetup + ' / ' + lobbyStarted);
  if (!lobbyStarted.includes('"count":4') || !lobbyStarted.includes('"name0":"阿明"') || !lobbyStarted.includes('"cash":25000') || !lobbyStarted.includes('"pot":false')) {
    throw new Error('大厅设置未正确传入游戏: ' + lobbyStarted);
  }

  /* ---------- 0.5 开局首轮只竞拍 ---------- */
  await evalJS(`(() => {
    GameDebug.closeModal();
    GameDebug.engine.newGame({ playerCount: 2, names: ['阿明', '小雅'], startCash: 15000, parkingJackpot: true });
    GameDebug.enterGame();
  })()`);
  await sleep(160);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'auction'", 6000);
  await screenshot('scenario-00-opening-auction.png');
  const openingInfo = await evalJS("JSON.stringify({modal:GameDebug.ui.modalType,stage:GameDebug.engine.state.stage,pending:GameDebug.engine.state.pending.type,topbar:document.getElementById('turnSeat').textContent})");
  if (!openingInfo.includes('"pending":"auction"') || !openingInfo.includes('首轮只竞拍')) {
    throw new Error('开局首轮只竞拍未生效: ' + openingInfo);
  }
  // 首轮第二位诸侯也应进入公开竞拍
  await evalJS(`(() => {
    GameDebug.closeModal();
    GameDebug.engine.newGame({ playerCount: 2, names: ['阿明', '小雅'], startCash: 15000, parkingJackpot: true });
    GameDebug.enterGame();
    GameDebug.engine.state.stats.turns = 1;
    GameDebug.engine.state.current = 1;
    GameDebug.renderAll();
  })()`);
  await sleep(160);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'auction'", 6000);
  const secondInfo = await evalJS("JSON.stringify({modal:GameDebug.ui.modalType,pending:GameDebug.engine.state.pending.type,topbar:document.getElementById('turnSeat').textContent})");
  step('开局首轮落在无主封地只能公开竞拍', openingInfo + ' / ' + secondInfo);
  if (!secondInfo.includes('"pending":"auction"') || !secondInfo.includes('首轮只竞拍')) {
    throw new Error('开局首轮第二位诸侯未进入公开竞拍: ' + secondInfo);
  }

  /* ---------- 0.55 阶段弹窗期间打开/关闭规则不会丢失阶段弹窗 ---------- */
  await evalJS("document.getElementById('rulesBtn').click()");
  await sleep(150);
  const rulesGuard = await evalJS("JSON.stringify({modal:GameDebug.ui.modalType,stage:GameDebug.engine.state.stage,auctionVisible:!!document.querySelector('[data-pass]')})");
  if (rulesGuard.includes('"modal":"rules"') || !rulesGuard.includes('"modal":"auction"')) {
    throw new Error('竞拍弹窗期间规则按钮不应覆盖弹窗: ' + rulesGuard);
  }
  await evalJS("GameDebug.openRulesModal()");
  await waitFor("GameDebug.ui.modalType === 'rules'");
  await screenshot('scenario-00b-rules-over-auction.png');
  await evalJS("document.querySelector('.modal [data-close]').click()");
  await waitFor("GameDebug.ui.modalType === 'auction'", 5000);
  const rulesRestored = await evalJS("JSON.stringify({modal:GameDebug.ui.modalType,stage:GameDebug.engine.state.stage,auctionVisible:!!document.querySelector('[data-pass]')})");
  step('竞拍弹窗期间规则不覆盖，关闭规则后恢复阶段弹窗', rulesGuard + ' / ' + rulesRestored);
  if (!rulesRestored.includes('"modal":"auction"') || !rulesRestored.includes('"auctionVisible":true')) {
    throw new Error('关闭规则后未恢复竞拍弹窗: ' + rulesRestored);
  }

  /* ---------- 0.6 踩到他人封地：租金转移 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(`(() => {
    const s = GameDebug.engine.state;
    s.tiles[14].owner = 1; s.tiles[27].owner = 1;
    s.players[0].pos = 24;
    GameDebug.renderAll();
  })()`);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'rent'", 6000);
  await screenshot('scenario-01a-rent-transfer.png');
  const rentBefore = await evalJS("JSON.stringify({modal:GameDebug.ui.modalType,title:document.querySelector('.modal-title').textContent,payBtn:document.querySelector('[data-pay-rent]').textContent,payerCash:document.querySelector('[data-rent-cash=\"payer\"]').textContent,ownerCash:document.querySelector('[data-rent-cash=\"owner\"]').textContent})");
  await evalJS("document.querySelector('[data-pay-rent]').click()");
  if (process.env.NO_REDUCE === '1') {
    await sleep(280);
    await screenshot('scenario-01a-rent-transfer-coins.png');
    await sleep(900);
  }
  await waitFor("GameDebug.ui.modalType === null", 5000);
  const rentAfter = await evalJS("JSON.stringify({cash0:GameDebug.engine.player(0).cash,cash1:GameDebug.engine.player(1).cash,stage:GameDebug.engine.state.stage})");
  step('踩到他人封地：租金转移交互', rentBefore + ' / ' + rentAfter);
  if (!rentBefore.includes('"modal":"rent"') || !rentBefore.includes('"payBtn":"支付 1,000 两"') || !rentBefore.includes('"payerCash":"15,000 两"') || !rentAfter.includes('"cash0":14000') || !rentAfter.includes('"cash1":16000')) {
    throw new Error('租金转移交互错误: ' + rentBefore + ' / ' + rentAfter);
  }

  /* ---------- 1. 购买 -> 拍卖 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'purchase'");
  await evalJS("document.querySelector('[data-auction]').click()");
  await waitFor("GameDebug.ui.modalType === 'auction'");
  await screenshot('scenario-01-auction.png');
  const auctionStart = await evalJS("JSON.stringify({bidder:GameDebug.engine.state.pending.currentBidder,bid:GameDebug.engine.state.pending.highBid,order:GameDebug.engine.state.pending.order})");
  step('购买阶段可进入公开拍卖', auctionStart);
  await evalJS("document.querySelector('[data-bid]').click()");
  await waitFor("GameDebug.engine.state.pending && GameDebug.engine.state.pending.highBid === 100");
  await waitFor("GameDebug.ui.modalType === 'auction'");
  await evalJS("document.querySelector('[data-pass]').click()");
  await waitFor("GameDebug.engine.state.stage === 'await_end'");
  const auctionEnd = await evalJS("JSON.stringify({owner:GameDebug.engine.state.tiles[3].owner,cash:GameDebug.engine.player(1).cash,modal:GameDebug.ui.modalType})");
  step('拍卖出价与放弃，价高者得', auctionEnd);
  if (!auctionEnd.includes('"owner":1')) throw new Error('拍卖赢家不正确: ' + auctionEnd);

  /* ---------- 2. 福运卡 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS("GameDebug.engine.state.decks.fortune = ['fo_01']");
  await evalJS(rngExpr([die(3), die(4)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'card'", 6000);
  await screenshot('scenario-02-card-fortune.png');
  const cardInfo = await evalJS("JSON.stringify({title:document.querySelector('.draw-card-title').textContent,player:GameDebug.engine.player(0).pos})");
  await evalJS("document.querySelector('[data-continue]').click()");
  await waitFor("GameDebug.ui.modalType === null");
  const cardResult = await evalJS("JSON.stringify({cash:GameDebug.engine.player(0).cash,pos:GameDebug.engine.player(0).pos,stage:GameDebug.engine.state.stage})");
  step('福运卡抽卡与结算', cardInfo + ' / ' + cardResult);
  if (!cardResult.includes('17000')) throw new Error('福运卡现金结算错误: ' + cardResult);

  /* ---------- 3. 机遇卡 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS("GameDebug.engine.state.decks.chance = ['ch_05']");
  await evalJS(rngExpr([die(1), die(1)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'card'", 6000);
  await screenshot('scenario-03-card-chance.png');
  await evalJS("document.querySelector('[data-continue]').click()");
  await waitFor("GameDebug.ui.modalType === null");
  const chanceResult = await evalJS("JSON.stringify({cash:GameDebug.engine.player(0).cash,stage:GameDebug.engine.state.stage,superText:document.getElementById('primaryBtn').textContent})");
  step('机遇卡抽卡与双数额外行动', chanceResult);

  /* ---------- 4. 命运之轮 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS("GameDebug.engine.player(0).pos = 29");
  await evalJS(rngExpr([die(1), die(3), sliceRand(0)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'wheel'", 6000);
  await waitFor("!!document.querySelector('#wheelContinue') && !document.querySelector('#wheelContinue').disabled", 6000);
  await sleep(150);
  await screenshot('scenario-04-wheel.png');
  const wheelInfo = await evalJS("JSON.stringify({title:document.querySelector('.wheel-result-title').textContent,text:document.querySelector('.wheel-result-text').textContent})");
  await evalJS("document.getElementById('wheelContinue').click()");
  await waitFor("GameDebug.ui.modalType === null");
  const wheelResult = await evalJS("JSON.stringify({cash:GameDebug.engine.player(0).cash,pos:GameDebug.engine.player(0).pos,stage:GameDebug.engine.state.stage})");
  step('命运之轮旋转与结算', wheelInfo + ' / ' + wheelResult);
  if (!wheelResult.includes('20000')) throw new Error('转盘奖金结算错误: ' + wheelResult);

  /* ---------- 5. 交易 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(`(() => {
    const s = GameDebug.engine.state;
    s.tiles[1].owner = 0; s.tiles[16].owner = 0; s.tiles[6].owner = 1;
    GameDebug.renderAll();
    document.getElementById('tradeBtn').click();
  })()`);
  await waitFor("GameDebug.ui.modalType === 'trade'");
  await evalJS("document.querySelector('[data-partner=\"1\"]').click()");
  await waitFor("!!document.querySelector('input[name=\"tradeGive\"][value=\"1\"]')");
  await screenshot('scenario-05-trade-compose.png');
  await evalJS(`(() => {
    document.querySelector('input[name="tradeGive"][value="1"]').click();
    const cash = document.getElementById('tradeGetCash');
    cash.value = '500';
    document.querySelector('[data-trade-send]').click();
  })()`);
  await waitFor("!!document.querySelector('[data-trade-view]')");
  await screenshot('scenario-06-trade-handoff.png');
  await evalJS("document.querySelector('[data-trade-view]').click()");
  await waitFor("!!document.querySelector('[data-trade-accept]')");
  await screenshot('scenario-07-trade-quote.png');
  await evalJS("document.querySelector('[data-trade-accept]').click()");
  await waitFor("GameDebug.ui.modalType === null");
  const tradeResult = await evalJS("JSON.stringify({tile1:GameDebug.engine.state.tiles[1].owner,cash0:GameDebug.engine.player(0).cash,cash1:GameDebug.engine.player(1).cash})");
  step('发起交易、交接设备、报价确认', tradeResult);
  if (!tradeResult.includes('"tile1":1') || !tradeResult.includes('"cash0":15500')) throw new Error('交易结果错误: ' + tradeResult);

  /* ---------- 6. 资产管理建造 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(`(() => {
    const s = GameDebug.engine.state;
    s.tiles[1].owner = 0; s.tiles[16].owner = 0;
    GameDebug.renderAll();
    document.getElementById('assetsBtn').click();
  })()`);
  await waitFor("GameDebug.ui.modalType === 'assets'");
  await evalJS("document.querySelector('[data-asset-action=\"build\"][data-tile=\"1\"]').click()");
  await waitFor("GameDebug.engine.state.tiles[1].houses === 1");
  await screenshot('scenario-08-assets-built.png');
  const buildInfo = await evalJS("JSON.stringify({houses:GameDebug.engine.state.tiles[1].houses,cash:GameDebug.engine.player(0).cash,modal:GameDebug.ui.modalType})");
  const bannerInfo = await evalJS("JSON.stringify({cells:document.querySelectorAll('.tile[data-index=\"1\"] .tile-banners i').length,lit:document.querySelectorAll('.tile[data-index=\"1\"] .tile-banners i.on').length,full:document.querySelector('.tile[data-index=\"1\"] .tile-banners').classList.contains('is-full')})");
  step('势力经营中筑营 · 棋盘旌旗格', buildInfo + ' / ' + bannerInfo);
  if (!bannerInfo.includes('"cells":5') || !bannerInfo.includes('"lit":1') || !bannerInfo.includes('"full":false')) {
    throw new Error('棋盘旌旗格显示错误: ' + bannerInfo);
  }
  await evalJS("document.querySelector('.modal-close').click()");
  await waitFor("GameDebug.ui.modalType === null");
  await sleep(150);
  await screenshot('scenario-08b-banners.png');

  /* ---------- 7. 欠款筹款 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(`(() => {
    const s = GameDebug.engine.state;
    s.tiles[14].owner = 1; s.tiles[27].owner = 1;
    s.tiles[1].owner = 0; s.tiles[16].owner = 0;
    s.players[0].cash = 500; s.players[0].pos = 24;
    GameDebug.renderAll();
  })()`);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'debt'", 6000);
  await screenshot('scenario-09-debt.png');
  await evalJS("document.querySelector('[data-mortgage=\"1\"]').click()");
  await waitFor("GameDebug.engine.state.tiles[1].mortgaged === true");
  await waitFor("GameDebug.ui.modalType === 'debt'");
  await evalJS("document.querySelector('[data-mortgage=\"16\"]').click()");
  await waitFor("GameDebug.engine.state.tiles[16].mortgaged === true");
  await waitFor("GameDebug.ui.modalType === 'debt'");
  const debtReady = await evalJS("JSON.stringify({cash:GameDebug.engine.player(0).cash,payEnabled:!document.querySelector('[data-pay-debt]').disabled})");
  await evalJS("document.querySelector('[data-pay-debt]').click()");
  await waitFor("GameDebug.ui.modalType === null");
  const debtResult = await evalJS("JSON.stringify({cash0:GameDebug.engine.player(0).cash,cash1:GameDebug.engine.player(1).cash,stage:GameDebug.engine.state.stage})");
  step('欠款阶段抵押筹款并支付', debtReady + ' / ' + debtResult);
  if (!debtResult.includes('"cash0":100') || !debtResult.includes('"cash1":16000')) throw new Error('欠款结算错误: ' + debtResult);

  /* ---------- 8. 破产与终局 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(`(() => {
    const s = GameDebug.engine.state;
    s.tiles[14].owner = 1; s.tiles[27].owner = 1;
    s.players[0].cash = 100; s.players[0].pos = 24;
    GameDebug.renderAll();
  })()`);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'debt'", 6000);
  await evalJS("document.querySelector('[data-bankrupt]').click()");
  await waitFor("GameDebug.ui.modalType === 'confirm'");
  await screenshot('scenario-10-bankrupt-confirm.png');
  await evalJS("document.querySelector('[data-confirm]').click()");
  await waitFor("GameDebug.ui.modalType === 'gameover'", 6000);
  await sleep(250);
  await screenshot('scenario-11-result.png');
  const gameOverInfo = await evalJS("JSON.stringify({phase:GameDebug.engine.state.phase,winner:GameDebug.engine.state.winner,title:document.querySelector('.result-title').textContent})");
  step('破产确认与终局结算', gameOverInfo);
  await evalJS("document.querySelector('[data-rematch]').click()");
  await waitFor("GameDebug.engine.state.phase === 'playing' && GameDebug.ui.modalType === null", 5000);
  const rematch = await evalJS("JSON.stringify({current:GameDebug.engine.state.current,players:GameDebug.engine.state.players.length,cash:GameDebug.engine.state.players[0].cash})");
  step('再来一局', rematch);

  /* ---------- 9. 监狱回合操作 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(`(() => {
    const s = GameDebug.engine.state;
    s.players[0].inJail = true; s.players[0].pos = 10; s.players[0].jailTurns = 0;
    s.stage = 'await_jail';
    GameDebug.renderAll();
  })()`);
  await sleep(150);
  await screenshot('scenario-12-jail-turn.png');
  const jailUI = await evalJS("JSON.stringify({primary:document.getElementById('primaryBtn').textContent,jailActions:document.querySelectorAll('#hubJailActions button').length})");
  await evalJS("document.querySelector('[data-jail-action=\"bail\"]').click()");
  await sleep(200);
  const jailDone = await evalJS("JSON.stringify({inJail:GameDebug.engine.player(0).inJail,stage:GameDebug.engine.state.stage,cash:GameDebug.engine.player(0).cash})");
  step('监狱回合缴纳保释金', jailUI + ' / ' + jailDone);

  /* ---------- 10. 地产档案（点击格子） ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS("document.querySelector('.tile[data-index=\"39\"]').click()");
  await waitFor("GameDebug.ui.modalType === 'property'");
  await screenshot('scenario-13-property-detail.png');
  await evalJS("document.querySelector('.modal-close').click()");
  await waitFor("GameDebug.ui.modalType === null");
  step('点击棋盘格子查看地产档案');

  /* ---------- 11. 自动存档与刷新后继续 ---------- */
  await setupGame(2, ['阿明', '小雅']);
  await evalJS(rngExpr([die(1), die(2)]));
  await evalJS("document.getElementById('primaryBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'purchase'");
  await send('Page.reload', { ignoreCache: true });
  await waitFor("!!window.GameDebug", 8000);
  await waitFor("!document.getElementById('resumeBanner').hidden", 5000);
  const resumeInfo = await evalJS("document.querySelector('#resumeBanner small').textContent");
  await screenshot('scenario-14-resume-banner.png');
  await evalJS("document.getElementById('resumeBtn').click()");
  await waitFor("GameDebug.ui.modalType === 'purchase'", 5000);
  const restored = await evalJS("JSON.stringify({stage:GameDebug.engine.state.stage,pending:GameDebug.engine.state.pending.tileId,pos:GameDebug.engine.player(0).pos,players:GameDebug.engine.state.players.length})");
  step('刷新后从存档继续（恢复到购买阶段）', resumeInfo + ' / ' + restored);
  if (!restored.includes('await_purchase') || !restored.includes('"pending":3')) throw new Error('存档恢复错误: ' + restored);
  await evalJS("document.querySelector('[data-buy]').click()");
  await waitFor("GameDebug.engine.state.stage === 'await_end'");
  await waitFor("GameDebug.ui.modalType === null");
  step('存档恢复后继续操作');

  console.log('\n场景测试完成：' + logs.length + ' 项');
  console.log('exceptions:', exceptions.length, exceptions.slice(0, 5));
  console.log('consoleErrors:', consoleErrors.length, consoleErrors.slice(0, 5));
  try { await send('Browser.close'); } catch (err) { /* ignore */ }
  try { chrome.kill(); } catch (err) { /* ignore */ }
  try { rmSync(profile, { recursive: true, force: true }); } catch (err) { /* ignore */ }
  if (exceptions.length || consoleErrors.length) process.exitCode = 1;
}

main().catch(async (err) => {
  console.error('SCENARIO FAILED:', err);
  try { chrome.kill(); } catch (e) { /* ignore */ }
  process.exitCode = 1;
});
