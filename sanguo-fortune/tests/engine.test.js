/* 群雄争霸 · 规则引擎测试（Node，无第三方依赖） */
'use strict';

const assert = require('assert');
const DATA = require('../data.js');
const GameEngine = require('../engine.js');

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (err) {
    failed += 1;
    failures.push({ name, err });
    console.log('FAIL  ' + name + '\n      ' + err.message);
  }
}

function makeGame(playerCount = 2, extra = {}) {
  const e = new GameEngine(DATA);
  e.newGame(Object.assign({ playerCount }, extra));
  // 多数规则测试聚焦中后盘；开局只竞拍由专门测试覆盖
  e.state.stats.turns = e.state.players.length;
  return e;
}

function die(value) {
  return (value - 1) / 6 + 0.01;
}

function sliceRand(index) {
  return (index + 0.5) / DATA.wheel.length;
}

function queueRng(engine, values) {
  let i = 0;
  engine.setRng(() => values[Math.min(i++, values.length - 1)]);
  return engine;
}

function give(engine, playerId, tileIds) {
  tileIds.forEach((id) => {
    engine.state.tiles[id].owner = playerId;
  });
}

function setupJail(engine, playerId) {
  const p = engine.player(playerId);
  p.inJail = true;
  p.pos = 10;
  p.jailTurns = 0;
  engine.state.stage = 'await_jail';
  engine.state.current = playerId;
}

/* ============================================================
 * 基础
 * ============================================================ */

test('数据：40 格、22 座城池、8 个州域分组、28 张卡、12 格转盘', () => {
  assert.strictEqual(DATA.tiles.length, 40);
  assert.strictEqual(DATA.tiles.filter((t) => t.type === 'city').length, 22);
  assert.strictEqual(DATA.groups.length, 8);
  assert.strictEqual(DATA.cards.filter((c) => c.deck === 'chance').length, 14);
  assert.strictEqual(DATA.cards.filter((c) => c.deck === 'fortune').length, 14);
  assert.strictEqual(DATA.wheel.length, 12);
  DATA.tiles.forEach((t, i) => assert.strictEqual(t.id, i));
  assert.ok(DATA.tiles.some((t) => t.name === '长安'));
  assert.ok(DATA.tiles.some((t) => t.name === '洛阳'));
  assert.ok(DATA.tiles.some((t) => t.name === '武威'));
  assert.strictEqual(DATA.tiles[1].group, 'xibei');
  assert.strictEqual(DATA.tiles[27].group, 'guoji');
});

test('布阵：同一州域城池分散布置，最短间隔不少于 10 格', () => {
  DATA.groups.forEach((group) => {
    const ids = DATA.tiles
      .filter((t) => t.type === 'city' && t.group === group.id)
      .map((t) => t.id);
    assert.ok(ids.length >= 2);
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const gap = Math.abs(ids[i] - ids[j]);
        const circular = Math.min(gap, DATA.tiles.length - gap);
        assert.ok(circular >= 10, `${group.name} 的 ${ids[i]} 与 ${ids[j]} 间隔过近`);
      }
    }
  });
});

test('新游戏：默认 6 名诸侯、初始 15,000 两、牌堆完整', () => {
  const e = new GameEngine(DATA);
  const s = e.newGame();
  assert.strictEqual(s.players.length, 6);
  assert.strictEqual(s.players[0].cash, 15000);
  assert.strictEqual(s.players[5].token, '董');
  assert.strictEqual(s.stage, 'await_roll');
  assert.strictEqual(s.current, 0);
  assert.strictEqual(s.decks.chance.length, 14);
  assert.strictEqual(s.decks.fortune.length, 14);
  assert.strictEqual(s.parkingPot, 0);
  assert.ok(s.settings.parkingJackpot);
  assert.strictEqual(s.tiles.filter((t) => t.owner !== null).length, 0);
});

test('新游戏：诸侯数量限制在 2–6，名称可自定义和回退', () => {
  const e = new GameEngine(DATA);
  assert.strictEqual(e.newGame({ playerCount: 1 }).players.length, 2);
  assert.strictEqual(e.newGame({ playerCount: 99 }).players.length, 6);
  const s = e.newGame({ playerCount: 3, names: ['  小明  ', '', null], startCash: 25000, parkingJackpot: false });
  assert.strictEqual(s.players[0].name, '小明');
  assert.strictEqual(s.players[1].name, '刘备');
  assert.strictEqual(s.players[2].name, '孙权');
  assert.strictEqual(s.players[0].cash, 25000);
  assert.strictEqual(s.settings.parkingJackpot, false);
});

test('开局首轮只竞拍：首轮每位诸侯落在无主封地直接进入公开竞拍', () => {
  const e = new GameEngine(DATA);
  e.newGame({ playerCount: 2 });
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_auction');
  assert.strictEqual(e.state.pending.type, 'auction');
  assert.ok(e.state.log.some((l) => l.text.includes('开局首轮只竞拍')));
  assert.ok(e.state.log.some((l) => l.text.includes('不能直接拿下')));

  // 首轮第二位诸侯同样只能公开竞拍
  const e2 = new GameEngine(DATA);
  e2.newGame({ playerCount: 2 });
  e2.state.stats.turns = 1;
  e2.state.current = 1;
  queueRng(e2, [die(1), die(2)]);
  e2.roll();
  assert.strictEqual(e2.state.stage, 'await_auction');
  assert.strictEqual(e2.state.pending.type, 'auction');
});

test('开局首轮结束后，无主封地恢复正常拿下', () => {
  const e = new GameEngine(DATA);
  e.newGame({ playerCount: 2 });
  e.state.stats.turns = 2;
  e.state.current = 0;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_purchase');
  assert.strictEqual(e.state.pending.type, 'purchase');
});

test('开局竞拍规则可设置为仅先手首回合或关闭', () => {
  const firstTurnData = JSON.parse(JSON.stringify(DATA));
  firstTurnData.rules.openingAuctionMode = 'firstTurn';
  const e = new GameEngine(firstTurnData);
  e.newGame({ playerCount: 2 });
  e.state.stats.turns = 1;
  e.state.current = 1;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_purchase');

  const openData = JSON.parse(JSON.stringify(DATA));
  openData.rules.openingAuctionMode = 'off';
  const e2 = new GameEngine(openData);
  e2.newGame({ playerCount: 2 });
  queueRng(e2, [die(1), die(2)]);
  e2.roll();
  assert.strictEqual(e2.state.stage, 'await_purchase');
});

/* ============================================================
 * 移动与掷骰
 * ============================================================ */

test('移动：经过起兵处领取 2,000 两；落到无主封地进入购买阶段', () => {
  const e = makeGame(2);
  const p = e.player(0);
  p.pos = 38;
  queueRng(e, [die(2), die(3)]);
  const events = e.roll();
  assert.strictEqual(p.pos, 3);
  assert.strictEqual(p.cash, 17000);
  assert.strictEqual(e.state.stage, 'await_purchase');
  assert.strictEqual(e.state.pending.tileId, 3);
  assert.strictEqual(events[0].passedGo, true);
  assert.deepStrictEqual(events[0].walkPath, [39, 0, 1, 2, 3]);
});

test('双数：买下封地后获得额外一次掷骰；非双数结束', () => {
  const e = makeGame(2);
  const p = e.player(0);
  p.pos = 1;
  queueRng(e, [die(1), die(1), die(2), die(3)]);
  e.roll();
  assert.strictEqual(p.pos, 3);
  assert.strictEqual(e.state.stage, 'await_purchase');
  assert.strictEqual(e.state.doublesCount, 1);
  e.buyProperty();
  assert.strictEqual(p.cash, 14000);
  assert.strictEqual(e.state.stage, 'await_roll');
  e.roll();
  assert.strictEqual(p.pos, 8);
  assert.strictEqual(e.state.stage, 'await_purchase');
  assert.strictEqual(e.state.doublesCount, 0);
  e.buyProperty();
  assert.strictEqual(e.state.stage, 'await_end');
});

test('连续三次双数：直接下狱，不移动，回合自动交给下一位', () => {
  const e = makeGame(2);
  const p = e.player(0);
  p.pos = 1;
  give(e, 0, [3, 5]); // 前两次双数落在自己的封地上，避免购买弹窗
  queueRng(e, [die(1), die(1), die(1), die(1), die(1), die(1)]);
  e.roll();
  assert.strictEqual(p.pos, 3);
  assert.strictEqual(e.state.stage, 'await_roll');
  e.roll();
  assert.strictEqual(p.pos, 5);
  assert.strictEqual(e.state.stage, 'await_roll');
  const events = e.roll();
  assert.strictEqual(p.pos, 10);
  assert.strictEqual(p.inJail, true);
  assert.strictEqual(e.state.current, 1);
  assert.strictEqual(e.state.stage, 'await_roll');
  assert.strictEqual(p.cash, 15000);
  assert.ok(events.some((ev) => ev.type === 'sendToJail' && ev.animate === true));
});

test('无主封地买不起时自动进入公开竞拍', () => {
  const e = makeGame(3);
  e.player(0).cash = 50;
  queueRng(e, [die(1), die(2)]);
  const events = e.roll();
  assert.strictEqual(e.state.stage, 'await_auction');
  assert.ok(events.some((ev) => ev.type === 'auctionStart'));
  assert.strictEqual(e.state.pending.tileId, 3);
  assert.deepStrictEqual(e.state.pending.order, [1, 2, 0]);
});

/* ============================================================
 * 购买与竞拍
 * ============================================================ */

test('购买：扣款、取得产权、离开购买阶段', () => {
  const e = makeGame(2);
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_purchase');
  e.buyProperty();
  assert.strictEqual(e.player(0).cash, 14000);
  assert.strictEqual(e.state.tiles[3].owner, 0);
  assert.strictEqual(e.state.stage, 'await_end');
});

test('放弃购买：公开竞拍，价高者得', () => {
  const e = makeGame(3);
  queueRng(e, [die(1), die(2)]);
  e.roll();
  e.declinePurchase();
  assert.strictEqual(e.state.stage, 'await_auction');
  assert.deepStrictEqual(e.state.pending.order, [1, 2, 0]);
  assert.strictEqual(e.state.pending.currentBidder, 1);
  assert.strictEqual(e.state.pending.startBid, 100);

  e.auctionBid(100);
  assert.strictEqual(e.state.pending.highBidder, 1);
  assert.strictEqual(e.state.pending.currentBidder, 2);
  e.auctionBid(200);
  assert.strictEqual(e.state.pending.highBidder, 2);
  e.auctionPass(); // 0 放弃
  assert.strictEqual(e.state.pending.currentBidder, 1);
  e.auctionBid(300);
  assert.strictEqual(e.state.pending.currentBidder, 2);
  e.auctionPass(); // 2 放弃 -> 1 获胜
  assert.strictEqual(e.state.tiles[3].owner, 1);
  assert.strictEqual(e.player(1).cash, 14700);
  assert.strictEqual(e.state.stage, 'await_end');
  assert.strictEqual(e.state.current, 0);
});

test('竞拍：所有人放弃则流拍，封地保持无主', () => {
  const e = makeGame(3);
  queueRng(e, [die(1), die(2)]);
  e.roll();
  e.declinePurchase();
  e.auctionPass(); // 1
  e.auctionPass(); // 2
  e.auctionPass(); // 0
  assert.strictEqual(e.state.tiles[3].owner, null);
  assert.strictEqual(e.state.stage, 'await_end');
  assert.strictEqual(e.state.pending, null);
});

test('竞拍：出价低于最低价或超过军资会被拒绝', () => {
  const e = makeGame(3);
  queueRng(e, [die(1), die(2)]);
  e.roll();
  e.declinePurchase();
  assert.throws(() => e.auctionBid(99), /不能低于/);
  e.player(1).cash = 50;
  assert.throws(() => e.auctionBid(100), /军资不足/);
});

test('竞拍最低价随封地价格变动', () => {
  const e = makeGame(2);
  assert.strictEqual(e._auctionStartBid(DATA.tiles[27]), 400);
  assert.strictEqual(e._auctionStartBid(DATA.tiles[1]), 100);
});

/* ============================================================
 * 租金
 * ============================================================ */

test('城池租金：基础、同州双倍、营寨等级与质押', () => {
  const e = makeGame(2);
  give(e, 1, [1]);
  assert.strictEqual(e.getRent(1), 20);
  give(e, 1, [16]);
  assert.strictEqual(e.getRent(1), 40);
  e.state.tiles[1].houses = 1;
  assert.strictEqual(e.getRent(1), 100);
  e.state.tiles[1].houses = 5;
  assert.strictEqual(e.getRent(1), 2500);
  e.state.tiles[1].mortgaged = true;
  assert.strictEqual(e.getRent(1), 0);
});

test('关隘租金按拥有数量递增，产业按骰子点数', () => {
  const e = makeGame(2);
  give(e, 1, [5]);
  assert.strictEqual(e.getRent(5), 250);
  give(e, 1, [15]);
  assert.strictEqual(e.getRent(5), 500);
  give(e, 1, [25, 35]);
  assert.strictEqual(e.getRent(5), 2000);
  give(e, 1, [12]);
  assert.strictEqual(e.getRent(12, { rollTotal: 7 }), 280);
  give(e, 1, [28]);
  assert.strictEqual(e.getRent(12, { rollTotal: 7 }), 700);
});

test('落到他人封地时支付租金；落到质押封地无需支付', () => {
  const e = makeGame(2);
  give(e, 1, [14, 27]);
  const p = e.player(0);
  p.pos = 24;
  queueRng(e, [die(1), die(2)]);
  const events = e.roll();
  const rentEvent = events.find((ev) => ev.type === 'rent');
  assert.ok(rentEvent);
  assert.strictEqual(rentEvent.amount, 1000);
  assert.strictEqual(rentEvent.payerCashBefore, 15000);
  assert.strictEqual(rentEvent.payerCashAfter, 14000);
  assert.strictEqual(rentEvent.ownerCashBefore, 15000);
  assert.strictEqual(rentEvent.ownerCashAfter, 16000);
  assert.strictEqual(p.pos, 27);
  assert.strictEqual(p.cash, 14000);
  assert.strictEqual(e.player(1).cash, 16000);
  assert.strictEqual(e.state.stage, 'await_end');

  const e2 = makeGame(2);
  give(e2, 1, [14, 27]);
  e2.state.tiles[27].mortgaged = true;
  e2.player(0).pos = 24;
  queueRng(e2, [die(1), die(2)]);
  e2.roll();
  assert.strictEqual(e2.player(0).cash, 15000);
  assert.strictEqual(e2.player(1).cash, 15000);
});

/* ============================================================
 * 营建、拆除、质押、赎回
 * ============================================================ */

test('营建规则：必须成套、平均营建、最高为主城', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  assert.strictEqual(e.buildInfo(0, 1).ok, true);
  e.build(1);
  assert.strictEqual(e.state.tiles[1].houses, 1);
  assert.strictEqual(e.player(0).cash, 14500);
  assert.strictEqual(e.buildInfo(0, 1).ok, false);
  e.build(16);
  assert.strictEqual(e.buildInfo(0, 1).ok, true);

  e.state.tiles[1].houses = 4;
  e.state.tiles[16].houses = 4;
  e.player(0).cash = 15000;
  e.build(1);
  assert.strictEqual(e.state.tiles[1].houses, 5);
  assert.match(e.buildInfo(0, 1).reason, /主城/);
});

test('营建规则：未集齐、无军资、同州有质押时不可营建', () => {
  const e = makeGame(2);
  give(e, 0, [1]);
  assert.strictEqual(e.buildInfo(0, 1).ok, false);
  give(e, 0, [16]);
  e.player(0).cash = 100;
  assert.strictEqual(e.buildInfo(0, 1).ok, false);
  e.player(0).cash = 15000;
  e.state.tiles[16].mortgaged = true;
  assert.match(e.buildInfo(0, 1).reason, /质押/);
  assert.strictEqual(e.buildInfo(0, 5).ok, false);
});

test('拆除营寨：只能从营寨最多的封地拆除，半价回收', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  e.state.tiles[1].houses = 5;
  e.state.tiles[16].houses = 3;
  assert.strictEqual(e.sellInfo(0, 16).ok, false);
  assert.strictEqual(e.sellInfo(0, 1).refund, 250);
  e.sellBuilding(1);
  assert.strictEqual(e.state.tiles[1].houses, 4);
  assert.strictEqual(e.player(0).cash, 15250);
  e.state.tiles[1].houses = 1;
  e.state.tiles[16].houses = 1;
  e.sellBuilding(1);
  e.sellBuilding(16);
  assert.strictEqual(e.state.tiles[1].houses, 0);
  assert.strictEqual(e.player(0).cash, 15750);
});

test('质押与赎回：有营寨时不可质押；赎回含 10% 利息', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  e.state.tiles[1].houses = 1;
  assert.strictEqual(e.mortgageInfo(0, 1).ok, false);
  assert.strictEqual(e.mortgageInfo(0, 16).ok, false);
  e.state.tiles[1].houses = 0;
  assert.strictEqual(e.mortgageInfo(0, 1).ok, true);
  e.mortgage(1);
  assert.strictEqual(e.state.tiles[1].mortgaged, true);
  assert.strictEqual(e.player(0).cash, 15300);
  assert.strictEqual(e.redeemInfo(0, 1).cost, 330);
  e.redeem(1);
  assert.strictEqual(e.state.tiles[1].mortgaged, false);
  assert.strictEqual(e.player(0).cash, 14970);
});

test('关隘与产业可质押、可赎回', () => {
  const e = makeGame(2);
  give(e, 0, [5, 12]);
  assert.strictEqual(e.mortgageInfo(0, 5).value, 1000);
  e.mortgage(5);
  assert.strictEqual(e.player(0).cash, 16000);
  assert.strictEqual(e.redeemInfo(0, 5).cost, 1100);
  e.redeem(5);
  assert.strictEqual(e.player(0).cash, 14900);
  assert.strictEqual(e.mortgageInfo(0, 12).value, 750);
});

test('阶段限制：购买弹窗或欠款阶段不可营建/赎回，欠款阶段可拆营和质押', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  e.state.stage = 'await_purchase';
  assert.throws(() => e.build(1), /阶段/);
  e.state.stage = 'await_debt';
  assert.throws(() => e.build(1), /阶段/);
  assert.throws(() => e.redeem(1), /阶段/);
  e.state.tiles[1].houses = 1;
  assert.strictEqual(e.sellInfo(0, 1).ok, true);
  e.player(0).cash = 0;
  e.sellBuilding(1);
  assert.strictEqual(e.player(0).cash, 250);
  assert.strictEqual(e.state.stage, 'await_debt');
  e.mortgage(1);
  assert.strictEqual(e.state.stage, 'await_debt');
});

/* ============================================================
 * 天牢
 * ============================================================ */

test('下狱：缴纳赎金或使用免罪金牌后，可正常掷骰', () => {
  const e = makeGame(2);
  setupJail(e, 0);
  e.payBail();
  assert.strictEqual(e.player(0).cash, 14000);
  assert.strictEqual(e.player(0).inJail, false);
  assert.strictEqual(e.state.stage, 'await_roll');

  const e2 = makeGame(2);
  setupJail(e2, 0);
  e2.player(0).jailCards = 1;
  e2.useJailCard();
  assert.strictEqual(e2.player(0).jailCards, 0);
  assert.strictEqual(e2.player(0).inJail, false);
  assert.strictEqual(e2.state.stage, 'await_roll');
  setupJail(e2, 0);
  assert.throws(() => e2.useJailCard(), /没有免罪金牌/);
});

test('下狱：掷出双数脱困并移动，但不再获得额外掷骰', () => {
  const e = makeGame(2);
  setupJail(e, 0);
  give(e, 0, [14]);
  queueRng(e, [die(2), die(2)]);
  const events = e.roll();
  assert.strictEqual(e.player(0).inJail, false);
  assert.strictEqual(e.player(0).pos, 14);
  assert.strictEqual(e.state.stage, 'await_end');
  assert.ok(events.some((ev) => ev.type === 'jailRelease' && ev.reason === 'doubles'));
  assert.strictEqual(e.state.doublesCount, 0);
});

test('下狱：未掷出双数留在天牢；三次失败自动获释', () => {
  const e = makeGame(2);
  setupJail(e, 0);
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.player(0).inJail, true);
  assert.strictEqual(e.player(0).jailTurns, 1);
  assert.strictEqual(e.state.stage, 'await_end');

  const e2 = makeGame(2);
  setupJail(e2, 0);
  e2.player(0).jailTurns = 2;
  queueRng(e2, [die(1), die(2)]);
  const events = e2.roll();
  assert.strictEqual(e2.player(0).inJail, false);
  assert.strictEqual(e2.player(0).jailTurns, 0);
  assert.strictEqual(e2.state.stage, 'await_end');
  assert.ok(events.some((ev) => ev.type === 'jailRelease' && ev.reason === 'served'));
});

/* ============================================================
 * 卡牌
 * ============================================================ */

test('锦囊卡：获得金钱', () => {
  const e = makeGame(2);
  e.state.decks.chance = ['ch_05'];
  queueRng(e, [die(1), die(1)]);
  const events = e.roll();
  assert.strictEqual(e.player(0).pos, 2);
  assert.strictEqual(e.player(0).cash, 16500);
  assert.strictEqual(e.state.stage, 'await_roll'); // 双数，可再掷
  assert.ok(events.some((ev) => ev.type === 'card' && ev.card.id === 'ch_05'));
});

test('锦囊卡：回到起兵处，再次领取 2,000 两', () => {
  const e = makeGame(2);
  e.state.decks.chance = ['ch_13'];
  e.player(0).pos = 39;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.player(0).pos, 0);
  assert.strictEqual(e.player(0).cash, 19000);
  assert.strictEqual(e.state.stage, 'await_end');
});

test('锦囊卡：免罪金牌、直接下狱、附近的关隘', () => {
  const e = makeGame(2);
  e.state.decks.chance = ['ch_08'];
  queueRng(e, [die(1), die(1)]);
  e.roll();
  assert.strictEqual(e.player(0).jailCards, 1);
  assert.strictEqual(e.state.stage, 'await_roll');

  const e2 = makeGame(2);
  e2.state.decks.chance = ['ch_07'];
  queueRng(e2, [die(1), die(1)]);
  e2.roll();
  assert.strictEqual(e2.player(0).inJail, true);
  assert.strictEqual(e2.player(0).pos, 10);
  assert.strictEqual(e2.state.stage, 'await_end');
  assert.strictEqual(e2.state.rollWasDouble, false);

  const e3 = makeGame(2);
  e3.state.decks.chance = ['ch_02'];
  queueRng(e3, [die(1), die(1)]);
  e3.roll();
  assert.strictEqual(e3.player(0).pos, 5);
  assert.strictEqual(e3.state.stage, 'await_purchase');
  assert.strictEqual(e3.state.pending.tileId, 5);
});

test('锦囊与天命：指向名城的卡牌随新布阵落到对应城池', () => {
  const cases = [
    { deck: 'chance', card: 'ch_01', dice: [die(1), die(1)], tileId: 27, name: '长安' },
    { deck: 'chance', card: 'ch_12', dice: [die(1), die(1)], tileId: 14, name: '洛阳' },
    { deck: 'fortune', card: 'fo_12', dice: [die(3), die(4)], tileId: 14, name: '洛阳' },
    { deck: 'fortune', card: 'fo_13', dice: [die(3), die(4)], tileId: 39, name: '宛城' }
  ];
  cases.forEach((c) => {
    const e = makeGame(2);
    e.state.decks[c.deck] = [c.card];
    queueRng(e, c.dice);
    e.roll();
    assert.strictEqual(e.state.phase, 'playing');
    assert.strictEqual(e.player(0).pos, c.tileId, c.card);
    assert.strictEqual(DATA.tiles[c.tileId].name, c.name);
    assert.strictEqual(e.state.pending.tileId, c.tileId, c.card);
  });
});

test('锦囊卡：罚款不足时进入欠款阶段；修缮费按营寨计', () => {
  const e = makeGame(2);
  e.state.decks.chance = ['ch_03'];
  e.player(0).pos = 33;
  e.player(0).cash = 100;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_debt');
  assert.strictEqual(e.state.pending.amount, 500);
  assert.strictEqual(e.state.pending.creditor, null);

  const e2 = makeGame(2);
  e2.state.decks.chance = ['ch_11'];
  give(e2, 0, [1, 16]);
  e2.state.tiles[1].houses = 1;
  e2.state.tiles[16].houses = 5;
  queueRng(e2, [die(1), die(1)]);
  e2.roll();
  assert.strictEqual(e2.player(0).cash, 15000 - 200 - 800);
  assert.strictEqual(e2.state.stage, 'await_roll');
});

test('天命卡：免费加建、免费赎回', () => {
  const e = makeGame(2);
  e.state.decks.fortune = ['fo_14'];
  give(e, 0, [1, 16]);
  queueRng(e, [die(3), die(4)]);
  e.roll();
  assert.strictEqual(e.player(0).pos, 7);
  assert.strictEqual(e.state.tiles[1].houses, 1);
  assert.strictEqual(e.player(0).cash, 15000);
  assert.strictEqual(e.state.stage, 'await_end');

  const e2 = makeGame(2);
  e2.state.decks.fortune = ['fo_07'];
  give(e2, 0, [1, 16]);
  e2.state.tiles[1].mortgaged = true;
  queueRng(e2, [die(3), die(4)]);
  e2.roll();
  assert.strictEqual(e2.state.tiles[1].mortgaged, false);
  assert.strictEqual(e2.state.tiles[16].mortgaged, false);
});

test('牌堆用尽后自动洗牌', () => {
  const e = makeGame(2);
  e.state.decks.chance = [];
  queueRng(e, [die(1), die(1)]);
  e.roll();
  assert.strictEqual(e.state.decks.chance.length, 13);
  assert.ok(e.state.log.some((entry) => entry.text.includes('牌堆已重新洗牌')));
});

/* ============================================================
 * 天命轮
 * ============================================================ */

test('天命轮：+5,000 两 / 军资变为 10,000 两', () => {
  const e = makeGame(2);
  e.player(0).pos = 29;
  queueRng(e, [die(1), die(3), sliceRand(0)]);
  const ev1 = e.roll();
  assert.strictEqual(e.player(0).pos, 33);
  assert.strictEqual(e.player(0).cash, 20000);
  assert.strictEqual(e.state.stage, 'await_end');
  assert.ok(ev1.some((ev) => ev.type === 'wheel' && ev.sliceIndex === 0));

  const e2 = makeGame(2);
  e2.player(0).pos = 29;
  e2.player(0).cash = 3000;
  queueRng(e2, [die(1), die(3), sliceRand(4)]);
  e2.roll();
  assert.strictEqual(e2.player(0).cash, 10000);
  assert.strictEqual(e2.state.stage, 'await_end');
});

test('天命轮：扣款不足进入欠款；向最贫穷诸侯付款', () => {
  const e = makeGame(2);
  e.player(0).pos = 29;
  e.player(0).cash = 500;
  queueRng(e, [die(1), die(3), sliceRand(5)]);
  const events = e.roll();
  assert.strictEqual(e.state.stage, 'await_debt');
  assert.strictEqual(e.state.pending.amount, 2000);
  assert.ok(events.some((ev) => ev.type === 'wheel' && ev.paused === true));

  const e2 = makeGame(3);
  e2.player(0).pos = 29;
  e2.player(2).cash = 8000; // 诸侯2最穷
  queueRng(e2, [die(1), die(3), sliceRand(9)]);
  e2.roll();
  assert.strictEqual(e2.player(0).cash, 14000);
  assert.strictEqual(e2.player(2).cash, 9000);
  assert.strictEqual(e2.state.stage, 'await_end');
});

test('天命轮：免费加建两栋、免费赎回、前往停车场、下狱', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  e.player(0).pos = 29;
  queueRng(e, [die(1), die(3), sliceRand(8)]);
  e.roll();
  assert.deepStrictEqual([e.state.tiles[1].houses, e.state.tiles[16].houses], [1, 1]);

  const e2 = makeGame(2);
  give(e2, 0, [1, 16]);
  e2.state.tiles[1].mortgaged = true;
  e2.state.tiles[16].mortgaged = true;
  e2.player(0).pos = 29;
  queueRng(e2, [die(1), die(3), sliceRand(7)]);
  e2.roll();
  assert.strictEqual(e2.state.tiles[1].mortgaged, false);
  assert.strictEqual(e2.state.tiles[16].mortgaged, true);

  const e3 = makeGame(2);
  e3.player(0).pos = 29;
  e3.state.parkingPot = 1200;
  queueRng(e3, [die(1), die(3), sliceRand(10)]);
  e3.roll();
  assert.strictEqual(e3.player(0).pos, 20);
  assert.strictEqual(e3.player(0).cash, 16200);
  assert.strictEqual(e3.state.parkingPot, 0);
  assert.strictEqual(e3.state.stage, 'await_end');

  const e4 = makeGame(2);
  e4.player(0).pos = 29;
  queueRng(e4, [die(1), die(3), sliceRand(11)]);
  e4.roll();
  assert.strictEqual(e4.player(0).pos, 10);
  assert.strictEqual(e4.player(0).inJail, true);
  assert.strictEqual(e4.state.current, 0);
  assert.strictEqual(e4.state.stage, 'await_end');
});

/* ============================================================
 * 税务与会盟赏金
 * ============================================================ */

test('赋税为军资的 10%（取整到百位），赋税进入会盟赏金', () => {
  const e = makeGame(2);
  queueRng(e, [die(1), die(3)]);
  e.roll();
  assert.strictEqual(e.player(0).pos, 4);
  assert.strictEqual(e.player(0).cash, 13500);
  assert.strictEqual(e.state.parkingPot, 1500);
  assert.strictEqual(e.state.stage, 'await_end');
});

test('军饷 1,000 两；诸侯会盟领取赏金；关闭赏金时赋税不进入赏金', () => {
  const e = makeGame(2);
  e.player(0).pos = 34;
  queueRng(e, [die(1), die(3)]);
  e.roll();
  assert.strictEqual(e.player(0).pos, 38);
  assert.strictEqual(e.player(0).cash, 14000);
  assert.strictEqual(e.state.parkingPot, 1000);

  const e2 = makeGame(2);
  e2.player(0).pos = 16;
  e2.state.parkingPot = 3000;
  queueRng(e2, [die(1), die(3)]);
  e2.roll();
  assert.strictEqual(e2.player(0).pos, 20);
  assert.strictEqual(e2.player(0).cash, 18000);
  assert.strictEqual(e2.state.parkingPot, 0);

  const e3 = makeGame(2, { parkingJackpot: false });
  queueRng(e3, [die(1), die(3)]);
  e3.roll();
  assert.strictEqual(e3.player(0).cash, 13500);
  assert.strictEqual(e3.state.parkingPot, 0);
});

/* ============================================================
 * 欠款与覆灭
 * ============================================================ */

test('欠款：可质押筹款后支付，付款后回合继续', () => {
  const e = makeGame(2);
  give(e, 1, [14, 27]);
  give(e, 0, [1, 16]);
  const p = e.player(0);
  p.cash = 500;
  p.pos = 24;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_debt');
  assert.strictEqual(e.state.pending.amount, 1000);
  assert.strictEqual(e.state.pending.creditor, 1);
  assert.strictEqual(p.cash, 500);
  assert.throws(() => e.payDebt(), /军资不足/);

  e.mortgage(1);
  e.mortgage(16);
  assert.strictEqual(p.cash, 1100);
  e.payDebt();
  assert.strictEqual(p.cash, 100);
  assert.strictEqual(e.player(1).cash, 16000);
  assert.strictEqual(e.state.pending, null);
  assert.strictEqual(e.state.stage, 'await_end');
  assert.strictEqual(e.state.tiles[1].owner, 0);
  assert.strictEqual(e.state.tiles[1].mortgaged, true);
});

test('欠款：双数回合支付后仍可再掷一次', () => {
  const e = makeGame(2);
  give(e, 1, [14, 27]);
  give(e, 0, [1, 16]);
  const p = e.player(0);
  p.cash = 500;
  p.pos = 25;
  queueRng(e, [die(1), die(1)]);
  e.roll();
  assert.strictEqual(p.pos, 27);
  assert.strictEqual(e.state.stage, 'await_debt');
  assert.strictEqual(e.state.rollWasDouble, true);
  e.mortgage(1);
  e.mortgage(16);
  e.payDebt();
  assert.strictEqual(e.state.stage, 'await_roll');
});

test('覆灭：封地收归府库、剩余军资归债主、两人局直接产生胜者', () => {
  const e = makeGame(2);
  give(e, 1, [14, 27]);
  give(e, 0, [1, 16]);
  const p = e.player(0);
  p.cash = 100;
  p.pos = 24;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  assert.strictEqual(e.state.stage, 'await_debt');
  e.declareBankruptcy();
  assert.strictEqual(p.bankrupt, true);
  assert.strictEqual(e.state.tiles[1].owner, null);
  assert.strictEqual(e.state.tiles[16].owner, null);
  assert.strictEqual(e.player(1).cash, 15100);
  assert.strictEqual(p.cash, 0);
  assert.strictEqual(e.state.phase, 'gameover');
  assert.strictEqual(e.state.winner, 1);
  assert.strictEqual(e.state.stage, 'gameover');
});

test('覆灭：三人局由下一位继续，覆灭者退出', () => {
  const e = makeGame(3);
  give(e, 1, [14, 27]);
  give(e, 0, [1, 16]);
  const p = e.player(0);
  p.cash = 100;
  p.pos = 24;
  queueRng(e, [die(1), die(2)]);
  e.roll();
  e.declareBankruptcy();
  assert.strictEqual(e.state.phase, 'playing');
  assert.strictEqual(e.state.current, 1);
  assert.strictEqual(e.state.stage, 'await_roll');
  assert.strictEqual(p.bankrupt, true);
  assert.strictEqual(e.activePlayers().length, 2);
  assert.strictEqual(e.state.tiles[1].owner, null);
});

test('结束回合会跳过覆灭诸侯', () => {
  const e = makeGame(3);
  e.player(1).bankrupt = true;
  e.state.stage = 'await_end';
  e.endTurn();
  assert.strictEqual(e.state.current, 2);
  assert.strictEqual(e.state.stage, 'await_roll');
  e.state.stage = 'await_end';
  e.endTurn();
  assert.strictEqual(e.state.current, 0);
});

/* ============================================================
 * 结盟
 * ============================================================ */

test('结盟：封地与军资互换，军资和产权正确转移', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  give(e, 1, [6]);
  const check = e.validateTrade(1, { giveTileIds: [1], getTileIds: [6], giveCash: 0, getCash: 500 });
  assert.strictEqual(check.ok, true);
  e.trade(1, { giveTileIds: [1], getTileIds: [6], giveCash: 0, getCash: 500 });
  assert.strictEqual(e.state.tiles[1].owner, 1);
  assert.strictEqual(e.state.tiles[6].owner, 0);
  assert.strictEqual(e.player(0).cash, 15500);
  assert.strictEqual(e.player(1).cash, 14500);
  assert.strictEqual(e.state.stats.trades, 1);
});

test('结盟：空盟书、非自有的封地、军资不足、重复封地均被拒绝', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  give(e, 1, [6]);
  assert.strictEqual(e.validateTrade(1, {}).ok, false);
  assert.strictEqual(e.validateTrade(1, { giveTileIds: [6] }).ok, false);
  assert.strictEqual(e.validateTrade(1, { giveCash: 999999 }).ok, false);
  assert.strictEqual(e.validateTrade(1, { getTileIds: [6], giveTileIds: [6] }).ok, false);
  assert.strictEqual(e.validateTrade(1, { giveTileIds: [1], getTileIds: [1] }).ok, false);
  assert.strictEqual(e.validateTrade(0, { giveTileIds: [1] }).ok, false);
});

test('结盟：同州有营寨时不可结盟相关封地', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  give(e, 1, [6]);
  e.state.tiles[1].houses = 1;
  assert.strictEqual(e.canTradeTile(1), false);
  assert.strictEqual(e.canTradeTile(16), false);
  assert.strictEqual(e.canTradeTile(6), true);
  const check = e.validateTrade(1, { giveTileIds: [16], getTileIds: [6] });
  assert.strictEqual(check.ok, false);
  assert.match(check.reason, /营寨/);
});

test('结盟：仅能在自己的行动阶段发起', () => {
  const e = makeGame(2);
  give(e, 0, [1]);
  give(e, 1, [6]);
  e.state.stage = 'await_purchase';
  assert.throws(() => e.trade(1, { giveTileIds: [1], getTileIds: [6] }), /阶段/);
});

/* ============================================================
 * 净资产、存档、辅助
 * ============================================================ */

test('净资产 = 军资 + 封地价值 + 营寨价值（质押按半价计）', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16, 5]);
  e.state.tiles[1].houses = 1;
  e.state.tiles[16].mortgaged = true;
  // 15000 + (600+500) + 300 + 2000
  assert.strictEqual(e.netWorth(0), 18400);
});

test('存档：序列化后可在新引擎中恢复并继续对局', () => {
  const e = makeGame(3);
  queueRng(e, [die(1), die(2)]);
  e.roll();
  e.buyProperty();
  const saved = JSON.parse(JSON.stringify(e.serialize()));
  const e2 = new GameEngine(DATA);
  e2.loadState(saved);
  assert.strictEqual(e2.player(0).cash, 14000);
  assert.strictEqual(e2.state.tiles[3].owner, 0);
  assert.strictEqual(e2.state.stage, 'await_end');
  e2.state.stage = 'await_end';
  e2.endTurn();
  assert.strictEqual(e2.state.current, 1);
  assert.throws(() => e2.loadState({ version: 1, phase: 'gameover', players: [], tiles: [] }), /无效/);
});

test('摘要：summarize 返回资产与状态', () => {
  const e = makeGame(2);
  give(e, 0, [1, 16]);
  const s = e.summarize(0);
  assert.strictEqual(s.id, 0);
  assert.strictEqual(s.propertyCount, 2);
  assert.strictEqual(s.netWorth, 16200);
  assert.strictEqual(s.bankrupt, false);
  assert.strictEqual(e.stateSummary().players.length, 2);
});

/* ============================================================
 * 总结
 * ============================================================ */

console.log('\n==========================================');
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
if (failed > 0) {
  failures.forEach((f) => {
    console.log('\n--- ' + f.name + ' ---');
    console.log(f.err.stack || f.err.message);
  });
  process.exitCode = 1;
}
