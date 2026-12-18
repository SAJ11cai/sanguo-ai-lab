/* 群雄争霸 · 三国题材地产策略原型 — 规则引擎
 * 浏览器 / Node 通用。引擎不直接依赖 DOM。
 */
(function (root, factory) {
  'use strict';
  const GameEngine = factory();
  root.GameEngine = GameEngine;
  if (typeof module === 'object' && module.exports) module.exports = GameEngine;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PENDING_STAGES = ['await_purchase', 'await_auction', 'await_debt'];
  const PROPERTY_TYPES = ['city', 'transport', 'utility'];

  class GameEngine {
    constructor(data) {
      if (!data) throw new Error('GameEngine 需要棋盘数据');
      this.data = data;
      this.state = null;
      this.rng = Math.random;
    }

    /* =========================================================
     * 基础工具
     * ========================================================= */

    _rand() {
      const value = Number(this.rng());
      if (!Number.isFinite(value)) return 0;
      return Math.max(0, Math.min(0.999999999, value));
    }

    _die() {
      return 1 + Math.floor(this._rand() * 6);
    }

    _shuffle(list) {
      const arr = list.slice();
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(this._rand() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    _round100(value) {
      return Math.round(value / 100) * 100;
    }

    setRng(fn) {
      if (typeof fn !== 'function') throw new Error('随机函数无效');
      this.rng = fn;
      return this;
    }

    get currentPlayer() {
      return this.state.players[this.state.current];
    }

    player(id) {
      return this.state.players[id];
    }

    tileAt(pos) {
      return this.data.tiles[pos];
    }

    tileState(pos) {
      return this.state.tiles[pos];
    }

    tileOwner(tileId) {
      const owner = this.state.tiles[tileId].owner;
      return owner == null ? null : this.player(owner);
    }

    activePlayers() {
      return this.state.players.filter((p) => !p.bankrupt);
    }

    aliveCount() {
      return this.activePlayers().length;
    }

    isPropertyTile(tileId) {
      const t = this.data.tiles[tileId];
      return !!t && PROPERTY_TYPES.includes(t.type);
    }

    group(groupId) {
      return this.data.groups.find((g) => g.id === groupId) || null;
    }

    groupTileIds(groupId) {
      return this.data.tiles.filter((t) => t.group === groupId).map((t) => t.id);
    }

    ownsGroup(playerId, groupId) {
      const ids = this.groupTileIds(groupId);
      return ids.length > 0 && ids.every((id) => this.state.tiles[id].owner === playerId);
    }

    groupHasBuildings(groupId) {
      return this.groupTileIds(groupId).some((id) => this.state.tiles[id].houses > 0);
    }

    propertyCount(playerId) {
      return this.state.tiles.filter((ts) => ts.owner === playerId).length;
    }

    netWorth(playerId) {
      const p = this.player(playerId);
      if (!p) return 0;
      let total = p.cash;
      this.data.tiles.forEach((t, id) => {
        const ts = this.state.tiles[id];
        if (ts.owner !== playerId) return;
        if (t.type === 'city') {
          total += (ts.mortgaged ? Math.floor(t.price / 2) : t.price) + ts.houses * t.houseCost;
        } else if (t.type === 'transport' || t.type === 'utility') {
          total += ts.mortgaged ? Math.floor(t.price / 2) : t.price;
        }
      });
      return total;
    }

    log(text, tone = 'info', playerId = null) {
      if (!this.state) return;
      this.state.logSeq = (this.state.logSeq || 0) + 1;
      this.state.log.unshift({
        id: this.state.logSeq,
        text,
        tone,
        playerId
      });
      if (this.state.log.length > 180) this.state.log.length = 180;
    }

    /* =========================================================
     * 新游戏
     * ========================================================= */

    newGame(config = {}) {
      const data = this.data;
      const rules = data.rules;
      const count = Math.max(
        data.playerDefaults.minPlayers,
        Math.min(data.playerDefaults.maxPlayers, Number(config.playerCount) || data.playerDefaults.defaultPlayers)
      );
      const defs = data.players.slice(0, count);
      const names = Array.isArray(config.names) ? config.names : [];
      const startCash = rules.startCashOptions.includes(Number(config.startCash))
        ? Number(config.startCash)
        : rules.startCash;

      const players = defs.map((def, index) => ({
        id: index,
        name: this._sanitizeName(names[index], def.name),
        color: def.color,
        dark: def.dark,
        token: def.token,
        cash: startCash,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        jailCards: 0,
        bankrupt: false
      }));

      this.state = {
        version: 1,
        phase: 'playing',
        settings: {
          startCash,
          parkingJackpot: config.parkingJackpot === undefined
            ? rules.defaultParkingJackpot
            : !!config.parkingJackpot
        },
        players,
        tiles: data.tiles.map(() => ({ owner: null, houses: 0, mortgaged: false })),
        current: 0,
        stage: 'await_roll',
        dice: [0, 0],
        doublesCount: 0,
        rollWasDouble: false,
        pending: null,
        parkingPot: 0,
        log: [],
        logSeq: 0,
        decks: {
          chance: this._shuffle(data.cards.filter((c) => c.deck === 'chance').map((c) => c.id)),
          fortune: this._shuffle(data.cards.filter((c) => c.deck === 'fortune').map((c) => c.id))
        },
        stats: { turns: 0, rolls: 0, purchases: 0, trades: 0 },
        winner: null
      };

      this.log('欢迎来到 群雄争霸！', 'special');
      if (this.isOpeningAuctionOnly()) this.log(this.openingAuctionText(), 'special');
      this.log(`${players[0].name} 率先行动，点击骰子，起兵争夺天下。`, 'turn', players[0].id);
      return this.state;
    }

    _sanitizeName(value, fallback) {
      const name = String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 10);
      return name || fallback;
    }

    /* =========================================================
     * 序列化（用于本地存档与测试）
     * ========================================================= */

    serialize() {
      return JSON.parse(JSON.stringify(this.state));
    }

    loadState(saved) {
      if (!saved || saved.version !== 1 || saved.phase !== 'playing') {
        throw new Error('存档无效或已结束');
      }
      if (!Array.isArray(saved.players) || saved.players.length < 2) throw new Error('存档诸侯数据无效');
      if (!Array.isArray(saved.tiles) || saved.tiles.length !== this.data.tiles.length) throw new Error('存档棋盘数据无效');
      if (!Array.isArray(saved.log)) saved.log = [];
      if (!saved.decks) saved.decks = { chance: [], fortune: [] };
      if (!saved.stats) saved.stats = { turns: 0, rolls: 0, purchases: 0, trades: 0 };
      this.state = saved;
      return this.state;
    }

    /* =========================================================
     * 开局竞拍规则
     * ========================================================= */

    openingAuctionMode() {
      const mode = this.data.rules.openingAuctionMode || 'off';
      return mode === 'firstRound' || mode === 'firstTurn' ? mode : 'off';
    }

    openingAuctionLabel() {
      const mode = this.openingAuctionMode();
      if (mode === 'firstRound') return '首轮只竞拍';
      if (mode === 'firstTurn') return '首回合只竞拍';
      return '';
    }

    openingAuctionText() {
      const mode = this.openingAuctionMode();
      if (mode === 'firstRound') {
        return '开局首轮只竞拍：每位诸侯的首次行动中，无主封地不能直接拿下，只能进入公开竞拍。';
      }
      if (mode === 'firstTurn') {
        return '开局首回合只竞拍：先手诸侯的首次行动中，无主封地不能直接拿下，只能进入公开竞拍。';
      }
      return '落在无主封地时，可直接拿下，也可放弃并进入公开竞拍。';
    }

    isOpeningAuctionOnly() {
      const s = this.state;
      if (!s || s.phase !== 'playing') return false;
      const turns = s.stats.turns || 0;
      const mode = this.openingAuctionMode();
      if (mode === 'firstRound') return turns < s.players.length;
      if (mode === 'firstTurn') return turns === 0;
      return false;
    }

    /* =========================================================
     * 回合控制和掷骰
     * ========================================================= */

    _assertPlaying() {
      if (!this.state || this.state.phase !== 'playing') throw new Error('对局已经结束');
    }

    _assertStage(allowed, message) {
      this._assertPlaying();
      if (!allowed.includes(this.state.stage)) throw new Error(message || '当前阶段无法进行该操作');
    }

    _requireCurrentPlayer() {
      const p = this.currentPlayer;
      if (!p || p.bankrupt) throw new Error('当前诸侯已覆灭');
      return p;
    }

    canRoll() {
      return !!this.state && this.state.phase === 'playing' && ['await_roll', 'await_jail'].includes(this.state.stage);
    }

    roll() {
      this._assertPlaying();
      if (this.state.stage === 'await_jail') return this._jailRoll();
      if (this.state.stage !== 'await_roll') throw new Error('现在是行动或结束回合阶段，不能掷骰子');

      const s = this.state;
      const p = this._requireCurrentPlayer();
      const d1 = this._die();
      const d2 = this._die();
      const total = d1 + d2;
      const doubles = d1 === d2;

      s.dice = [d1, d2];
      s.stats.rolls += 1;

      const events = [{
        type: 'roll',
        playerId: p.id,
        dice: [d1, d2],
        double: doubles,
        total,
        walkPath: null
      }];

      this.log(`${p.name} 掷出 ${d1} + ${d2} = ${total}${doubles ? '（双数）' : ''}。`, 'info', p.id);

      if (doubles) {
        s.doublesCount += 1;
        s.rollWasDouble = true;
        if (s.doublesCount >= 3) {
          this.log(`${p.name} 连续三次掷出双数，策马过急，被押入天牢！`, 'bad', p.id);
          this._sendToJail(p.id, { animate: true, reason: 'triple', events });
          this._advanceTurn();
          return events;
        }
      } else {
        s.doublesCount = 0;
        s.rollWasDouble = false;
      }

      const move = this._moveBy(p.id, total);
      events[0].walkPath = move.path;
      events[0].moveFrom = move.from;
      events[0].moveTo = move.to;
      events[0].passedGo = move.passedGo;

      s.stage = 'resolving';
      const landing = this._landOn(p.id, { source: 'roll', rollTotal: total, wasDouble: doubles });
      events.push(...landing.events);
      if (!landing.paused) this._finishResolution();
      return events;
    }

    _jailRoll() {
      const s = this.state;
      const p = this._requireCurrentPlayer();
      const rules = this.data.rules;
      const d1 = this._die();
      const d2 = this._die();
      const total = d1 + d2;
      const doubles = d1 === d2;

      s.dice = [d1, d2];
      s.stats.rolls += 1;
      s.rollWasDouble = false;
      s.doublesCount = 0;

      const events = [{
        type: 'roll',
        playerId: p.id,
        dice: [d1, d2],
        double: doubles,
        total,
        inJail: true,
        walkPath: null
      }];

      this.log(`${p.name} 在天牢中掷出 ${d1} + ${d2} = ${total}${doubles ? '（双数）' : ''}。`, 'info', p.id);

      if (doubles) {
        p.inJail = false;
        p.jailTurns = 0;
        this.log(`${p.name} 掷出双数，成功脱困！`, 'good', p.id);
        events.push({ type: 'jailRelease', playerId: p.id, reason: 'doubles' });

        const move = this._moveBy(p.id, total);
        events[0].walkPath = move.path;
        events[0].moveFrom = move.from;
        events[0].moveTo = move.to;
        events[0].passedGo = move.passedGo;

        s.stage = 'resolving';
        const landing = this._landOn(p.id, { source: 'jailRoll', rollTotal: total, wasDouble: false });
        events.push(...landing.events);
        if (!landing.paused) this._finishResolution();
        return events;
      }

      p.jailTurns += 1;
      if (p.jailTurns >= rules.jailMaxTurns) {
        p.inJail = false;
        p.jailTurns = 0;
        this.log(`${p.name} 三次尝试未果，自动获释。`, 'info', p.id);
        events.push({ type: 'jailRelease', playerId: p.id, reason: 'served' });
      } else {
        this.log(`${p.name} 未掷出双数，本回合留在天牢（${p.jailTurns}/${rules.jailMaxTurns}）。`, 'warn', p.id);
        events.push({ type: 'jailFail', playerId: p.id, attempts: p.jailTurns });
      }
      s.stage = 'await_end';
      return events;
    }

    _advanceTurn() {
      const s = this.state;
      if (s.phase !== 'playing') return;
      const active = this.activePlayers();
      if (active.length <= 1) {
        this._endGame(active[0] ? active[0].id : null);
        return;
      }

      s.stats.turns = (s.stats.turns || 0) + 1;
      let next = s.current;
      do {
        next = (next + 1) % s.players.length;
      } while (s.players[next].bankrupt);

      s.current = next;
      s.dice = [0, 0];
      s.doublesCount = 0;
      s.rollWasDouble = false;
      s.pending = null;
      s.stage = s.players[next].inJail ? 'await_jail' : 'await_roll';
      this.log(`轮到 ${s.players[next].name} 行动。`, 'turn', next);
    }

    _endGame(winnerId) {
      const s = this.state;
      s.phase = 'gameover';
      s.stage = 'gameover';
      s.pending = null;
      s.winner = winnerId == null ? null : winnerId;
      if (winnerId != null) {
        const w = this.player(winnerId);
        this.log(`${w.name} 成为天下共主，赢得本局！`, 'win', w.id);
      } else {
        this.log('本局结束。', 'win');
      }
    }

    endTurn() {
      this._assertStage(['await_end'], '请先完成当前操作');
      this._advanceTurn();
    }

    _finishResolution() {
      const s = this.state;
      if (s.phase !== 'playing') return;
      if (PENDING_STAGES.includes(s.stage)) return;
      const p = this.currentPlayer;
      if (!p || p.bankrupt) {
        this._advanceTurn();
        return;
      }
      if (p.inJail) {
        s.stage = 'await_end';
        return;
      }
      s.stage = s.rollWasDouble ? 'await_roll' : 'await_end';
    }

    /* =========================================================
     * 天牢
     * ========================================================= */

    _sendToJail(playerId, opts = {}) {
      const s = this.state;
      const p = this.player(playerId);
      const from = p.pos;
      p.inJail = true;
      p.pos = 10;
      p.jailTurns = 0;
      s.doublesCount = 0;
      s.rollWasDouble = false;
      this.log(`${p.name} 被送进天牢。`, 'bad', playerId);
      const event = {
        type: 'sendToJail',
        playerId,
        from,
        to: 10,
        animate: !!opts.animate,
        reason: opts.reason || 'tile'
      };
      if (opts.events) opts.events.push(event);
      return event;
    }

    payBail() {
      this._assertStage(['await_jail'], '只有在天牢中才能缴纳赎金');
      const s = this.state;
      const p = this._requireCurrentPlayer();
      const bail = this.data.rules.jailBail;
      if (p.cash < bail) throw new Error(`军资不足，无法缴纳赎金 ${bail} 两`);
      p.cash -= bail;
      p.inJail = false;
      p.jailTurns = 0;
      s.rollWasDouble = false;
      s.doublesCount = 0;
      s.stage = 'await_roll';
      this.log(`${p.name} 缴纳赎金 ${bail} 两，重获自由。`, 'pay', p.id);
      return [{ type: 'bail', playerId: p.id, amount: bail }];
    }

    useJailCard() {
      this._assertStage(['await_jail'], '只有在天牢中才能使用免罪金牌');
      const s = this.state;
      const p = this._requireCurrentPlayer();
      if (p.jailCards <= 0) throw new Error('你没有免罪金牌');
      p.jailCards -= 1;
      p.inJail = false;
      p.jailTurns = 0;
      s.rollWasDouble = false;
      s.doublesCount = 0;
      s.stage = 'await_roll';
      this.log(`${p.name} 使用「免罪金牌」，重获自由。`, 'good', p.id);
      return [{ type: 'jailCardUsed', playerId: p.id }];
    }

    /* =========================================================
     * 移动
     * ========================================================= */

    _moveBy(playerId, steps) {
      const p = this.player(playerId);
      const from = p.pos;
      const path = [];
      let passedGo = false;
      for (let i = 1; i <= steps; i += 1) {
        const position = (from + i) % 40;
        path.push(position);
        if (from + i >= 40) passedGo = true;
      }
      p.pos = path.length ? path[path.length - 1] : from;
      if (passedGo) this._gain(p.id, this.data.rules.goSalary, '经过起兵处，领取');
      this.log(`${p.name} 移动到【${this.data.tiles[p.pos].name}】。`, 'move', p.id);
      return { from, to: p.pos, path, passedGo };
    }

    _moveForwardTo(playerId, target, opts = {}) {
      const p = this.player(playerId);
      const from = p.pos;
      const passedGo = target < from;
      const moved = target !== from;
      p.pos = target;
      if (moved && passedGo && opts.collectGo !== false) {
        this._gain(p.id, this.data.rules.goSalary, '经过起兵处，领取');
      }
      this.log(
        `${p.name} ${opts.reason ? opts.reason + '，' : ''}移动到【${this.data.tiles[target].name}】。`,
        'move',
        p.id
      );
      return { from, to: target, moved, passedGo };
    }

    _moveBack(playerId, steps) {
      const p = this.player(playerId);
      const from = p.pos;
      p.pos = (p.pos - steps + 400) % 40;
      this.log(`${p.name} 后退 ${steps} 格，移动到【${this.data.tiles[p.pos].name}】。`, 'move', p.id);
      return { from, to: p.pos, moved: true, passedGo: false };
    }

    _moveToStart(playerId, reason) {
      const p = this.player(playerId);
      p.pos = 0;
      this._gain(p.id, this.data.rules.goSalary, reason || '回到起兵处，领取');
      this.log(`${p.name} 回到起兵处。`, 'move', p.id);
      return { from: 0, to: 0, moved: true };
    }

    _nearestTileType(from, type) {
      for (let i = 1; i <= 40; i += 1) {
        const pos = (from + i) % 40;
        if (this.data.tiles[pos].type === type) return pos;
      }
      return null;
    }

    /* =========================================================
     * 收款与付款
     * ========================================================= */

    _gain(playerId, amount, phrase) {
      const p = this.player(playerId);
      if (!p) return;
      if (amount <= 0) return;
      p.cash += amount;
      this.log(`${p.name} ${phrase || '获得'} ${amount} 两。`, 'money', p.id);
    }

    _settlePayment(payerId, amount, opts = {}) {
      const s = this.state;
      const p = this.player(payerId);
      const reason = opts.reason ? `支付${opts.reason}` : '支付款项';
      p.cash -= amount;

      if (typeof opts.creditor === 'number') {
        const creditor = this.player(opts.creditor);
        creditor.cash += amount;
        this.log(`${p.name} 向 ${creditor.name} ${reason} ${amount} 两。`, 'pay', p.id);
      } else if (opts.pot) {
        s.parkingPot += amount;
        this.log(`${p.name} ${reason} ${amount} 两，计入会盟赏金。`, 'pay', p.id);
      } else {
        this.log(`${p.name} ${reason} ${amount} 两。`, 'pay', p.id);
      }
    }

    _charge(payerId, amount, opts = {}) {
      const s = this.state;
      const p = this.player(payerId);
      const rounded = Math.max(0, Math.round(Number(amount) || 0));
      if (rounded === 0) return { paused: false, paid: false, amount: 0 };

      if (p.cash >= rounded) {
        this._settlePayment(payerId, rounded, opts);
        return { paused: false, paid: true, amount: rounded };
      }

      s.pending = {
        type: 'debt',
        playerId: payerId,
        amount: rounded,
        creditor: opts.creditor === undefined ? null : opts.creditor,
        reason: opts.reason || '款项',
        pot: !!opts.pot
      };
      s.stage = 'await_debt';
      this.log(
        `${p.name} 军资不足，尚差 ${rounded - p.cash} 两，需要筹集 ${rounded} 两 ${opts.reason || '款项'}。`,
        'bad',
        payerId
      );
      return { paused: true, paid: false, amount: rounded };
    }

    payDebt() {
      this._assertStage(['await_debt'], '当前没有需要支付的欠款');
      const s = this.state;
      const debt = s.pending;
      const p = this._requireCurrentPlayer();
      if (!debt || debt.type !== 'debt') throw new Error('欠款数据异常');
      if (p.cash < debt.amount) throw new Error(`军资不足，还差 ${debt.amount - p.cash} 两`);

      this._settlePayment(p.id, debt.amount, {
        creditor: debt.creditor,
        pot: debt.pot,
        reason: debt.reason
      });
      s.pending = null;
      s.stage = 'resolving';
      this.log(`${p.name} 已支付欠款 ${debt.amount} 两。`, 'good', p.id);
      this._finishResolution();
      return [{ type: 'debtPaid', playerId: p.id, amount: debt.amount }];
    }

    declareBankruptcy() {
      this._assertStage(['await_debt'], '当前没有需要支付的欠款');
      const s = this.state;
      const debt = s.pending;
      const p = this._requireCurrentPlayer();
      if (!debt || debt.type !== 'debt') throw new Error('欠款数据异常');

      const leftover = p.cash;
      if (leftover > 0 && typeof debt.creditor === 'number') {
        const creditor = this.player(debt.creditor);
        creditor.cash += leftover;
        this.log(`${p.name} 将剩余军资 ${leftover} 两 交给 ${creditor.name}。`, 'pay', p.id);
      }

      p.bankrupt = true;
      p.cash = 0;
      p.inJail = false;
      p.jailTurns = 0;
      p.jailCards = 0;

      let released = 0;
      s.tiles.forEach((ts) => {
        if (ts.owner === p.id) {
          released += 1;
          ts.owner = null;
          ts.houses = 0;
          ts.mortgaged = false;
        }
      });

      s.pending = null;
      s.doublesCount = 0;
      s.rollWasDouble = false;
      this.log(`${p.name} 宣告覆灭，退出对局；名下 ${released} 处封地收归府库。`, 'bad', p.id);

      const active = this.activePlayers();
      if (active.length <= 1) {
        this._endGame(active[0] ? active[0].id : null);
      } else {
        this.log(`剩余 ${active.length} 路诸侯继续对局。`, 'info');
        this._advanceTurn();
      }
      return [{ type: 'bankrupt', playerId: p.id }];
    }

    /* =========================================================
     * 落点结算
     * ========================================================= */

    _isPaused() {
      return PENDING_STAGES.includes(this.state.stage) || this.state.stage === 'gameover';
    }

    _landOn(playerId, ctx = {}) {
      const s = this.state;
      const p = this.player(playerId);
      const tile = this.data.tiles[p.pos];
      const ts = s.tiles[p.pos];
      const events = [];
      let paused = false;

      const finish = () => paused;

      if (tile.type === 'city' || tile.type === 'transport' || tile.type === 'utility') {
        if (ts.owner == null) {
          const openingOnly = this.isOpeningAuctionOnly();
          if (p.cash >= tile.price && !openingOnly) {
            s.pending = { type: 'purchase', tileId: tile.id, playerId: p.id };
            s.stage = 'await_purchase';
            this.log(`${p.name} 抵达无主封地【${tile.name}】，价格 ${tile.price} 两。`, 'info', p.id);
            events.push({ type: 'purchase', playerId: p.id, tileId: tile.id, price: tile.price });
            paused = true;
          } else {
            if (openingOnly) {
              this.log(`${p.name} ${this.openingAuctionLabel()}，【${tile.name}】不能直接拿下，进入公开竞拍。`, 'warn', p.id);
            } else {
              this.log(`${p.name} 军资不足，无法拿下【${tile.name}】，进入公开竞拍。`, 'warn', p.id);
            }
            events.push({ type: 'auctionStart', playerId: p.id, tileId: tile.id });
            this._startAuction(tile.id, p.id);
            paused = true;
          }
        } else if (ts.owner === p.id) {
          this.log(`${p.name} 回到自己的封地【${tile.name}】。`, 'info', p.id);
          events.push({ type: 'ownProperty', playerId: p.id, tileId: tile.id });
        } else if (ts.mortgaged) {
          this.log(`【${tile.name}】处于质押状态，无需支付租金。`, 'info', p.id);
          events.push({ type: 'mortgagedSkip', playerId: p.id, tileId: tile.id });
        } else {
          const owner = this.player(ts.owner);
          const rollTotal = ctx.rollTotal || (s.dice[0] + s.dice[1]) || 7;
          let rent = this.getRent(tile.id, { rollTotal });
          if (ctx.rentMultiplier) rent = Math.round(rent * ctx.rentMultiplier);
          const payerCashBefore = p.cash;
          const ownerCashBefore = owner.cash;
          const charge = this._charge(p.id, rent, {
            creditor: owner.id,
            reason: `【${tile.name}】租金`
          });
          events.push({
            type: 'rent',
            playerId: p.id,
            ownerId: owner.id,
            tileId: tile.id,
            amount: rent,
            payerCashBefore,
            payerCashAfter: p.cash,
            ownerCashBefore,
            ownerCashAfter: owner.cash,
            paused: charge.paused
          });
          paused = charge.paused;
        }
        return { events, paused: finish() };
      }

      switch (tile.type) {
        case 'tax': {
          let amount = 0;
          let reason = tile.name;
          if (tile.taxType === 'income') {
            amount = this._round100(p.cash * this.data.rules.incomeTaxRate);
            reason = '赋税';
          } else {
            amount = this.data.rules.luxuryTax;
            reason = '军饷';
          }
          if (amount <= 0) {
            this.log(`${p.name} 无需缴纳${reason}。`, 'info', p.id);
            break;
          }
          const charge = this._charge(p.id, amount, {
            creditor: null,
            reason,
            pot: !!s.settings.parkingJackpot
          });
          events.push({ type: 'tax', playerId: p.id, taxType: tile.taxType, amount, paused: charge.paused });
          paused = charge.paused;
          break;
        }
        case 'chance':
        case 'fortune': {
          paused = this._drawCard(p.id, tile.type, events);
          break;
        }
        case 'wheel': {
          paused = this._spinWheel(p.id, events);
          break;
        }
        case 'parking': {
          if (s.settings.parkingJackpot && s.parkingPot > 0) {
            const bonus = s.parkingPot;
            s.parkingPot = 0;
            this._gain(p.id, bonus, '在诸侯会盟处领取赏金');
            events.push({ type: 'parkingBonus', playerId: p.id, amount: bonus });
          } else {
            this.log(`${p.name} 在诸侯会盟处稍作休息。`, 'info', p.id);
          }
          break;
        }
        case 'goToJail': {
          this._sendToJail(p.id, { animate: ctx.source === 'roll', reason: 'tile', events });
          break;
        }
        case 'jail': {
          this.log(`${p.name} 只是路过探监，不受影响。`, 'info', p.id);
          break;
        }
        case 'go': {
          this.log(`${p.name} 停在起兵处。`, 'info', p.id);
          break;
        }
        default:
          break;
      }

      return { events, paused: finish() };
    }

    /* =========================================================
     * 封地租金与拿下
     * ========================================================= */

    getRent(tileId, opts = {}) {
      const t = this.data.tiles[tileId];
      const ts = this.state.tiles[tileId];
      if (!t || ts.owner == null || ts.mortgaged) return 0;
      const rules = this.data.rules;

      if (t.type === 'city') {
        if (ts.houses > 0) return t.rent[ts.houses];
        const base = t.rent[0];
        return this.ownsGroup(ts.owner, t.group) ? base * 2 : base;
      }

      if (t.type === 'transport') {
        const count = this.data.tiles.filter(
          (x) => x.type === 'transport' && this.state.tiles[x.id].owner === ts.owner
        ).length;
        return rules.transportRent[Math.max(0, count - 1)] || 0;
      }

      if (t.type === 'utility') {
        const count = this.data.tiles.filter(
          (x) => x.type === 'utility' && this.state.tiles[x.id].owner === ts.owner
        ).length;
        const multiplier = count >= 2 ? rules.utilityMultiplier[1] : rules.utilityMultiplier[0];
        const dice = opts.rollTotal || (this.state.dice[0] + this.state.dice[1]) || 7;
        return multiplier * dice;
      }

      return 0;
    }

    buyProperty() {
      this._assertStage(['await_purchase'], '当前没有可拿下的封地');
      const s = this.state;
      const pending = s.pending;
      const p = this._requireCurrentPlayer();
      const tile = this.data.tiles[pending.tileId];
      if (!tile || pending.type !== 'purchase') throw new Error('拿下数据异常');
      if (p.cash < tile.price) throw new Error('军资不足，无法拿下');

      p.cash -= tile.price;
      s.tiles[tile.id].owner = p.id;
      s.tiles[tile.id].mortgaged = false;
      s.stats.purchases = (s.stats.purchases || 0) + 1;
      s.pending = null;
      s.stage = 'resolving';
      this.log(`${p.name} 以 ${tile.price} 两 拿下【${tile.name}】。`, 'good', p.id);
      this._announceGroupComplete(p.id, tile);
      this._finishResolution();
      return [{ type: 'bought', playerId: p.id, tileId: tile.id, price: tile.price }];
    }

    declinePurchase() {
      this._assertStage(['await_purchase'], '当前没有可放弃的封地');
      const s = this.state;
      const pending = s.pending;
      const p = this._requireCurrentPlayer();
      const tile = this.data.tiles[pending.tileId];
      this.log(`${p.name} 放弃拿下【${tile.name}】，进入公开竞拍。`, 'info', p.id);
      this._startAuction(tile.id, p.id);
      return [{ type: 'auctionStart', playerId: p.id, tileId: tile.id }];
    }

    _announceGroupComplete(playerId, tile) {
      if (!tile || tile.type !== 'city') return;
      if (!this.ownsGroup(playerId, tile.group)) return;
      const g = this.group(tile.group);
      if (g) this.log(`${this.player(playerId).name} 集齐【${g.name}】同州封地，可以开始营建了！`, 'good', playerId);
    }

    /* =========================================================
     * 公开竞拍
     * ========================================================= */

    _auctionStartBid(tile) {
      const r = this.data.rules;
      return Math.max(r.auctionMinStart, this._round100(tile.price * r.auctionStartRate));
    }

    _auctionMinimum(auction) {
      return auction.highBid > 0
        ? auction.highBid + this.data.rules.auctionStep
        : auction.startBid;
    }

    _startAuction(tileId, initiatorId) {
      const s = this.state;
      const tile = this.data.tiles[tileId];
      const activeIds = this.activePlayers().map((p) => p.id);
      const startIndex = activeIds.indexOf(initiatorId);
      const order = [];
      for (let i = 1; i <= activeIds.length; i += 1) {
        order.push(activeIds[(startIndex + i) % activeIds.length]);
      }
      const startBid = this._auctionStartBid(tile);
      s.pending = {
        type: 'auction',
        tileId,
        initiatorId,
        order,
        passed: [],
        highBid: 0,
        highBidder: null,
        currentBidder: order[0],
        startBid
      };
      s.stage = 'await_auction';
      this.log(`【${tile.name}】公开竞拍开始，起拍价 ${startBid} 两，加价幅度 ${this.data.rules.auctionStep} 两。`, 'auction');
    }

    _auctionNextBidder() {
      const s = this.state;
      const a = s.pending;
      if (!a || a.type !== 'auction') return;

      const remaining = a.order.filter((id) => !a.passed.includes(id));
      if (remaining.length === 0 || (a.highBidder != null && remaining.length === 1 && remaining[0] === a.highBidder)) {
        this._finishAuction();
        return;
      }

      const start = a.order.indexOf(a.currentBidder);
      for (let i = 1; i <= a.order.length; i += 1) {
        const id = a.order[(start + i) % a.order.length];
        if (a.passed.includes(id)) continue;
        if (a.highBidder != null && id === a.highBidder) continue;
        a.currentBidder = id;
        return;
      }

      const fallback = a.order.find((id) => !a.passed.includes(id) && id !== a.highBidder);
      if (fallback != null) {
        a.currentBidder = fallback;
        return;
      }
      this._finishAuction();
    }

    auctionBid(amount) {
      this._assertStage(['await_auction'], '当前没有正在进行的竞拍');
      const s = this.state;
      const a = s.pending;
      if (!a || a.type !== 'auction') throw new Error('竞拍数据异常');
      const bidder = this.player(a.currentBidder);
      if (!bidder || bidder.bankrupt) throw new Error('当前出价诸侯无效');
      const bid = Math.round(Number(amount));
      const minimum = this._auctionMinimum(a);
      if (!Number.isFinite(bid) || bid < minimum) throw new Error(`出价不能低于 ${minimum} 两`);
      if (bid > bidder.cash) throw new Error(`${bidder.name} 的军资不足，无法出价 ${bid} 两`);

      a.highBid = bid;
      a.highBidder = bidder.id;
      this.log(`${bidder.name} 出价 ${bid} 两。`, 'auction', bidder.id);
      this._auctionNextBidder();
      return [{ type: 'auctionBid', playerId: bidder.id, amount: bid }];
    }

    auctionPass() {
      this._assertStage(['await_auction'], '当前没有正在进行的竞拍');
      const s = this.state;
      const a = s.pending;
      if (!a || a.type !== 'auction') throw new Error('竞拍数据异常');
      const bidder = this.player(a.currentBidder);
      if (!a.passed.includes(bidder.id)) a.passed.push(bidder.id);
      this.log(`${bidder.name} 放弃出价。`, 'info', bidder.id);
      this._auctionNextBidder();
      return [{ type: 'auctionPass', playerId: bidder.id }];
    }

    _finishAuction() {
      const s = this.state;
      const a = s.pending;
      if (!a || a.type !== 'auction') return;
      const tile = this.data.tiles[a.tileId];

      if (a.highBidder != null) {
        const winner = this.player(a.highBidder);
        if (winner.cash >= a.highBid) {
          winner.cash -= a.highBid;
          s.tiles[tile.id].owner = winner.id;
          s.tiles[tile.id].mortgaged = false;
          s.stats.purchases = (s.stats.purchases || 0) + 1;
          this.log(`${winner.name} 以 ${a.highBid} 两 拍得【${tile.name}】。`, 'good', winner.id);
          this._announceGroupComplete(winner.id, tile);
        } else {
          this.log(`${winner.name} 军资不足，【${tile.name}】流拍。`, 'warn', winner.id);
        }
      } else {
        this.log(`【${tile.name}】无人出价，流拍。`, 'info');
      }

      s.pending = null;
      s.stage = 'resolving';
      this._finishResolution();
    }

    /* =========================================================
     * 牌与天命轮
     * ========================================================= */

    _drawCard(playerId, deckName, events) {
      const s = this.state;
      const p = this.player(playerId);
      const deck = s.decks[deckName];
      if (!Array.isArray(deck)) throw new Error('牌堆数据异常');

      if (deck.length === 0) {
        const all = this.data.cards.filter((c) => c.deck === deckName).map((c) => c.id);
        s.decks[deckName] = this._shuffle(all);
        this.log('牌堆已重新洗牌。', 'info');
      }

      const cardId = s.decks[deckName].pop();
      const card = this.data.cards.find((c) => c.id === cardId);
      if (!card) throw new Error('牌数据缺失: ' + cardId);

      events.push({
        type: 'card',
        deck: deckName,
        playerId,
        card: { id: card.id, deck: card.deck, title: card.title, text: card.text, icon: card.icon }
      });
      this.log(`${p.name} 抽到${deckName === 'chance' ? '锦囊' : '天命'}卡【${card.title}】。`, 'card', p.id);

      const paused = this._applyCardEffect(playerId, card, events);
      return paused;
    }

    _currentRollTotal() {
      const s = this.state;
      const total = (s.dice[0] || 0) + (s.dice[1] || 0);
      return total || 7;
    }

    _applyCardEffect(playerId, card, events) {
      const s = this.state;
      const p = this.player(playerId);
      const effect = card.effect || {};
      const title = card.title;

      switch (effect.type) {
        case 'gain': {
          this._gain(playerId, effect.amount, `因【${title}】获得`);
          return false;
        }
        case 'lose': {
          const charge = this._charge(playerId, effect.amount, {
            creditor: null,
            reason: `【${title}】`
          });
          return charge.paused;
        }
        case 'jailCard': {
          p.jailCards += 1;
          this.log(`${p.name} 获得一张「免罪金牌」。`, 'good', p.id);
          return false;
        }
        case 'goToJail': {
          this._sendToJail(playerId, { animate: false, reason: 'card', events });
          return false;
        }
        case 'goToStart': {
          this._moveToStart(playerId, '回到起兵处，领取');
          return false;
        }
        case 'moveTo': {
          const from = p.pos;
          this._moveForwardTo(playerId, effect.tile, { collectGo: true, reason: `因【${title}】` });
          if (from === effect.tile) {
            this.log(`${p.name} 已经在【${this.data.tiles[effect.tile].name}】。`, 'info', p.id);
          }
          const landing = this._landOn(playerId, {
            source: 'card',
            rollTotal: this._currentRollTotal(),
            cardTitle: title
          });
          events.push(...landing.events);
          return landing.paused;
        }
        case 'moveNearest': {
          const target = this._nearestTileType(p.pos, effect.tileType);
          if (target == null) return false;
          this._moveForwardTo(playerId, target, { collectGo: true, reason: `因【${title}】` });
          const landing = this._landOn(playerId, {
            source: 'card',
            rollTotal: this._currentRollTotal(),
            cardTitle: title
          });
          events.push(...landing.events);
          return landing.paused;
        }
        case 'moveBack': {
          this._moveBack(playerId, effect.steps);
          const landing = this._landOn(playerId, {
            source: 'card',
            rollTotal: this._currentRollTotal(),
            cardTitle: title
          });
          events.push(...landing.events);
          return landing.paused;
        }
        case 'repairs': {
          const total = this._repairTotal(playerId, effect.house, effect.hotel);
          if (total <= 0) {
            this.log(`${p.name} 名下没有营寨或主城，无需支付修缮费。`, 'info', p.id);
            return false;
          }
          const charge = this._charge(playerId, total, {
            creditor: null,
            reason: '营寨修缮费'
          });
          return charge.paused;
        }
        case 'gainRepairs': {
          const total = this._repairTotal(playerId, effect.house, effect.hotel);
          if (total > 0) this._gain(playerId, total, `获得【${title}】改造补贴`);
          else this.log(`${p.name} 名下没有营寨或主城，未获得改造补贴。`, 'info', p.id);
          return false;
        }
        case 'freeRedeem': {
          const redeemed = this._freeRedeemOne(playerId);
          if (redeemed) {
            this.log(`${p.name} 因【${title}】免费赎回【${redeemed.name}】。`, 'good', p.id);
          } else {
            this.log(`${p.name} 没有已质押的封地，【${title}】无事发生。`, 'info', p.id);
          }
          return false;
        }
        case 'freeBuild': {
          const added = this._freeBuild(playerId, effect.count || 1);
          if (added > 0) {
            this.log(`${p.name} 因【${title}】免费加建 ${added} 座营寨。`, 'good', p.id);
          } else {
            this.log(`${p.name} 没有可合法加建的封地，【${title}】无事发生。`, 'info', p.id);
          }
          return false;
        }
        default:
          return false;
      }
    }

    _repairTotal(playerId, houseAmount, hotelAmount) {
      let total = 0;
      this.data.tiles.forEach((t, id) => {
        const ts = this.state.tiles[id];
        if (ts.owner !== playerId || t.type !== 'city') return;
        if (ts.houses === this.data.rules.maxHouses) total += hotelAmount;
        else total += ts.houses * houseAmount;
      });
      return total;
    }

    _freeRedeemOne(playerId) {
      const candidates = this.data.tiles
        .filter((t) => {
          const ts = this.state.tiles[t.id];
          return ts.owner === playerId && ts.mortgaged;
        })
        .sort((a, b) => b.price - a.price || a.id - b.id);
      if (candidates.length === 0) return null;
      const tile = candidates[0];
      this.state.tiles[tile.id].mortgaged = false;
      return tile;
    }

    _spinWheel(playerId, events) {
      const s = this.state;
      const p = this.player(playerId);
      const slices = this.data.wheel;
      const index = Math.min(slices.length - 1, Math.floor(this._rand() * slices.length));
      const slice = slices[index];
      let outcome = '';
      let paused = false;

      this.log(`${p.name} 转动天命轮：${slice.label}。`, 'wheel', p.id);

      switch (slice.type) {
        case 'gain': {
          this._gain(playerId, slice.amount, '转动天命轮获得');
          outcome = `获得 ${slice.amount} 两`;
          break;
        }
        case 'lose': {
          const charge = this._charge(playerId, slice.amount, {
            creditor: null,
            reason: '天命轮罚款'
          });
          paused = charge.paused;
          outcome = `支付 ${slice.amount} 两`;
          break;
        }
        case 'setCash': {
          const target = slice.amount;
          if (p.cash < target) {
            const diff = target - p.cash;
            this._gain(playerId, diff, '转动天命轮补足军资至');
            outcome = `军资补足至 ${target} 两`;
          } else if (p.cash > target) {
            const diff = p.cash - target;
            this._charge(playerId, diff, {
              creditor: null,
              reason: '天命轮调整军资'
            });
            outcome = `军资调整为 ${target} 两`;
          } else {
            outcome = `军资已经是 ${target} 两`;
          }
          this.log(`${p.name} 的军资调整为 ${p.cash} 两。`, 'money', p.id);
          break;
        }
        case 'percent': {
          const amount = this._round100(p.cash * slice.rate);
          if (amount > 0) {
            const charge = this._charge(playerId, amount, {
              creditor: null,
              reason: '天命轮纳贡'
            });
            paused = charge.paused;
            outcome = `支付军资的 ${Math.round(slice.rate * 100)}%（${amount} 两）`;
          } else {
            outcome = '无需纳贡';
          }
          break;
        }
        case 'freeRedeem': {
          const redeemed = this._freeRedeemOne(playerId);
          if (redeemed) {
            this.log(`${p.name} 免费赎回【${redeemed.name}】。`, 'good', p.id);
            outcome = `免费赎回【${redeemed.name}】`;
          } else {
            this.log(`${p.name} 没有已质押的封地。`, 'info', p.id);
            outcome = '没有可赎回的质押封地';
          }
          break;
        }
        case 'freeBuild': {
          const added = this._freeBuild(playerId, slice.count || 1);
          if (added > 0) {
            this.log(`${p.name} 免费加建 ${added} 座营寨。`, 'good', p.id);
            outcome = `免费加建 ${added} 座营寨`;
          } else {
            this.log(`${p.name} 没有可合法加建的封地。`, 'info', p.id);
            outcome = '没有可加建的封地';
          }
          break;
        }
        case 'payPoorest': {
          const others = this.activePlayers().filter((x) => x.id !== playerId);
          if (others.length === 0) {
            outcome = '没有其他诸侯';
            break;
          }
          const poorest = others.slice().sort((a, b) => a.cash - b.cash || a.id - b.id)[0];
          const charge = this._charge(playerId, slice.amount, {
            creditor: poorest.id,
            reason: `天命轮（支付给 ${poorest.name}）`
          });
          paused = charge.paused;
          outcome = `向最穷诸侯 ${poorest.name} 支付 ${slice.amount} 两`;
          break;
        }
        case 'goParking': {
          this._moveForwardTo(playerId, 20, { collectGo: false, reason: '转动天命轮' });
          const landing = this._landOn(playerId, { source: 'wheel', rollTotal: this._currentRollTotal() });
          events.push(...landing.events);
          paused = landing.paused;
          outcome = '前往诸侯会盟处';
          break;
        }
        case 'jail': {
          this._sendToJail(playerId, { animate: false, reason: 'wheel', events });
          outcome = '直接进入天牢';
          break;
        }
        default:
          break;
      }

      events.push({
        type: 'wheel',
        playerId,
        sliceIndex: index,
        slice: {
          id: slice.id,
          label: slice.label,
          short: slice.short,
          type: slice.type,
          tone: slice.tone
        },
        outcome,
        paused
      });
      return paused;
    }

    /* =========================================================
     * 封地管理
     * ========================================================= */

    _buildCheck(playerId, tileId, ignoreCash) {
      const s = this.state;
      const rules = this.data.rules;
      const t = this.data.tiles[tileId];
      const ts = s.tiles[tileId];
      const fail = (reason) => ({ ok: false, reason, cost: t && t.houseCost ? t.houseCost : 0 });

      if (!t || t.type !== 'city') return fail('只有城池封地可以营建');
      if (ts.owner !== playerId) return fail('这不是你的封地');
      if (!this.ownsGroup(playerId, t.group)) return fail('需集齐同州全部封地');
      const ids = this.groupTileIds(t.group);
      if (ids.some((id) => s.tiles[id].mortgaged)) return fail('同州中有质押封地，需先赎回');
      if (ts.houses >= rules.maxHouses) return fail('已是主城，无法继续加建');

      const levels = ids.map((id) => s.tiles[id].houses);
      const min = Math.min(...levels);
      if (ts.houses > min) return fail('需平均营建，先给营寨较少的封地加建');

      if (!ignoreCash && this.player(playerId).cash < t.houseCost) return fail('军资不足');
      return { ok: true, reason: '', cost: t.houseCost };
    }

    buildInfo(playerId, tileId) {
      return this._buildCheck(playerId, tileId, false);
    }

    build(tileId) {
      this._assertStage(['await_roll', 'await_jail', 'await_end'], '当前阶段不能营建');
      const t = this.data.tiles[tileId];
      const p = this._requireCurrentPlayer();
      if (!p || p.id == null) throw new Error('当前诸侯无效');
      const check = this._buildCheck(p.id, tileId, false);
      if (!check.ok) throw new Error(check.reason);

      p.cash -= t.houseCost;
      this.state.tiles[tileId].houses += 1;
      const houses = this.state.tiles[tileId].houses;
      this.log(
        `${p.name} 在【${t.name}】${houses === this.data.rules.maxHouses ? '建成主城' : '加建 1 座营寨'}，花费 ${t.houseCost} 两。`,
        'build',
        p.id
      );
      return [{ type: 'built', playerId: p.id, tileId, houses, cost: t.houseCost }];
    }

    sellInfo(playerId, tileId) {
      const s = this.state;
      const t = this.data.tiles[tileId];
      const ts = s.tiles[tileId];
      const base = { ok: false, reason: '', refund: t && t.houseCost ? Math.floor(t.houseCost / 2) : 0 };
      if (!t || t.type !== 'city') return { ...base, reason: '只有城池封地可以拆除营寨' };
      if (ts.owner !== playerId) return { ...base, reason: '这不是你的封地' };
      if (ts.houses <= 0) return { ...base, reason: '没有可拆除的营寨' };
      const ids = this.groupTileIds(t.group);
      const max = Math.max(...ids.map((id) => s.tiles[id].houses));
      if (ts.houses < max) return { ...base, reason: '需从营寨最多的封地开始拆除' };
      return { ...base, ok: true, refund: Math.floor(t.houseCost / 2) };
    }

    sellBuilding(tileId) {
      this._assertStage(['await_roll', 'await_jail', 'await_end', 'await_debt'], '当前阶段不能拆除营寨');
      const p = this._requireCurrentPlayer();
      const check = this.sellInfo(p.id, tileId);
      if (!check.ok) throw new Error(check.reason);
      const t = this.data.tiles[tileId];
      this.state.tiles[tileId].houses -= 1;
      p.cash += check.refund;
      this.log(`${p.name} 拆除【${t.name}】的一座营寨，回收 ${check.refund} 两。`, 'money', p.id);
      return [{ type: 'soldBuilding', playerId: p.id, tileId, refund: check.refund }];
    }

    mortgageInfo(playerId, tileId) {
      const s = this.state;
      const t = this.data.tiles[tileId];
      const ts = s.tiles[tileId];
      if (!t || !this.isPropertyTile(tileId)) return { ok: false, reason: '该格子不能质押', value: 0 };
      const value = Math.floor(t.price / 2);
      if (ts.owner !== playerId) return { ok: false, reason: '这不是你的封地', value };
      if (ts.mortgaged) return { ok: false, reason: '该封地已经质押', value };
      if (t.type === 'city') {
        if (ts.houses > 0) return { ok: false, reason: '需先拆除该封地上的营寨', value };
        if (this.groupHasBuildings(t.group)) return { ok: false, reason: '需先拆除同州的所有营寨', value };
      }
      return { ok: true, reason: '', value };
    }

    mortgage(tileId) {
      this._assertStage(['await_roll', 'await_jail', 'await_end', 'await_debt'], '当前阶段不能质押封地');
      const p = this._requireCurrentPlayer();
      const check = this.mortgageInfo(p.id, tileId);
      if (!check.ok) throw new Error(check.reason);
      const t = this.data.tiles[tileId];
      this.state.tiles[tileId].mortgaged = true;
      p.cash += check.value;
      this.log(`${p.name} 质押【${t.name}】，获得 ${check.value} 两。`, 'money', p.id);
      return [{ type: 'mortgaged', playerId: p.id, tileId, value: check.value }];
    }

    redeemInfo(playerId, tileId) {
      const s = this.state;
      const t = this.data.tiles[tileId];
      const ts = s.tiles[tileId];
      if (!t || !this.isPropertyTile(tileId)) return { ok: false, reason: '该格子不能赎回', cost: 0 };
      const mortgageValue = Math.floor(t.price / 2);
      const cost = Math.ceil(mortgageValue * (1 + this.data.rules.mortgageInterestRate));
      if (ts.owner !== playerId) return { ok: false, reason: '这不是你的封地', cost };
      if (!ts.mortgaged) return { ok: false, reason: '该封地没有质押', cost };
      return { ok: true, reason: '', cost };
    }

    redeem(tileId) {
      this._assertStage(['await_roll', 'await_jail', 'await_end'], '当前阶段不能赎回封地');
      const p = this._requireCurrentPlayer();
      const check = this.redeemInfo(p.id, tileId);
      if (!check.ok) throw new Error(check.reason);
      if (p.cash < check.cost) throw new Error(`军资不足，赎回需要 ${check.cost} 两`);
      const t = this.data.tiles[tileId];
      p.cash -= check.cost;
      this.state.tiles[tileId].mortgaged = false;
      this.log(`${p.name} 赎回【${t.name}】，支付 ${check.cost} 两。`, 'pay', p.id);
      return [{ type: 'redeemed', playerId: p.id, tileId, cost: check.cost }];
    }

    _freeBuild(playerId, count) {
      let added = 0;
      for (let n = 0; n < count; n += 1) {
        const candidates = this.data.tiles.filter(
          (t) => t.type === 'city' && this._buildCheck(playerId, t.id, true).ok
        );
        if (candidates.length === 0) break;
        candidates.sort((a, b) => {
          const ha = this.state.tiles[a.id].houses;
          const hb = this.state.tiles[b.id].houses;
          return ha - hb || b.price - a.price || a.id - b.id;
        });
        const chosen = candidates[0];
        this.state.tiles[chosen.id].houses += 1;
        added += 1;
        this.log(`${this.player(playerId).name} 免费在【${chosen.name}】加建 1 座营寨。`, 'build', playerId);
      }
      return added;
    }

    /* =========================================================
     * 结盟
     * ========================================================= */

    canTradeTile(tileId) {
      const t = this.data.tiles[tileId];
      if (!t || !this.isPropertyTile(tileId)) return false;
      const ts = this.state.tiles[tileId];
      if (ts.owner == null) return false;
      if (ts.houses > 0) return false;
      if (t.type === 'city' && this.groupHasBuildings(t.group)) return false;
      return true;
    }

    validateTrade(partnerId, proposal = {}) {
      const s = this.state;
      const actor = this.currentPlayer;
      const partner = this.player(Number(partnerId));
      if (!actor || !partner) return { ok: false, reason: '诸侯无效' };
      if (!partner || partner.bankrupt) return { ok: false, reason: '对方已经覆灭' };
      if (partner.id === actor.id) return { ok: false, reason: '不能和自己结盟' };

      const giveIds = Array.isArray(proposal.giveTileIds) ? proposal.giveTileIds.map(Number) : [];
      const getIds = Array.isArray(proposal.getTileIds) ? proposal.getTileIds.map(Number) : [];
      const giveCash = Math.round(Number(proposal.giveCash) || 0);
      const getCash = Math.round(Number(proposal.getCash) || 0);

      if (giveCash < 0 || getCash < 0) return { ok: false, reason: '军资不能为负数' };
      if (giveIds.length + getIds.length + (giveCash > 0 ? 1 : 0) + (getCash > 0 ? 1 : 0) === 0) {
        return { ok: false, reason: '结盟内容为空' };
      }
      if (new Set(giveIds).size !== giveIds.length || new Set(getIds).size !== getIds.length) {
        return { ok: false, reason: '结盟列表中有重复封地' };
      }
      if (giveIds.some((id) => getIds.includes(id))) return { ok: false, reason: '同一封地不能同时出现在两边' };
      if (giveCash > actor.cash) return { ok: false, reason: '你的军资不足' };
      if (getCash > partner.cash) return { ok: false, reason: '对方的军资不足' };

      for (const id of giveIds) {
        const ts = s.tiles[id];
        if (!ts || ts.owner !== actor.id) return { ok: false, reason: '你只能出让自己的封地' };
        if (!this.canTradeTile(id)) return { ok: false, reason: '带营寨的同州封地需先拆除营寨才能结盟' };
      }
      for (const id of getIds) {
        const ts = s.tiles[id];
        if (!ts || ts.owner !== partner.id) return { ok: false, reason: '对方并不拥有该封地' };
        if (!this.canTradeTile(id)) return { ok: false, reason: '带营寨的同州封地需先拆除营寨才能结盟' };
      }

      return {
        ok: true,
        reason: '',
        partnerId: partner.id,
        giveTileIds: giveIds,
        getTileIds: getIds,
        giveCash,
        getCash
      };
    }

    trade(partnerId, proposal = {}) {
      this._assertStage(['await_roll', 'await_jail', 'await_end'], '当前阶段不能结盟');
      const actor = this._requireCurrentPlayer();
      const check = this.validateTrade(partnerId, proposal);
      if (!check.ok) throw new Error(check.reason);
      const partner = this.player(check.partnerId);
      const s = this.state;

      check.giveTileIds.forEach((id) => {
        s.tiles[id].owner = partner.id;
      });
      check.getTileIds.forEach((id) => {
        s.tiles[id].owner = actor.id;
      });
      actor.cash += check.getCash - check.giveCash;
      partner.cash += check.giveCash - check.getCash;

      const giveNames = check.giveTileIds.map((id) => this.data.tiles[id].name).join('、') || '无';
      const getNames = check.getTileIds.map((id) => this.data.tiles[id].name).join('、') || '无';
      this.log(
        `${actor.name} 与 ${partner.name} 达成结盟：${actor.name} 出让 ${giveNames}${check.giveCash ? ` 和 ${check.giveCash} 两` : ''}；${partner.name} 出让 ${getNames}${check.getCash ? ` 和 ${check.getCash} 两` : ''}。`,
        'special',
        actor.id
      );
      s.stats.trades = (s.stats.trades || 0) + 1;

      const groupsTouched = new Set();
      check.giveTileIds.concat(check.getTileIds).forEach((id) => {
        const t = this.data.tiles[id];
        if (t.type === 'city') groupsTouched.add(t.group);
      });
      groupsTouched.forEach((groupId) => {
        if (this.ownsGroup(actor.id, groupId)) {
          const g = this.group(groupId);
          if (g) this.log(`${actor.name} 集齐【${g.name}】同州封地，可以开始营建了！`, 'good', actor.id);
        }
        if (this.ownsGroup(partner.id, groupId)) {
          const g = this.group(groupId);
          if (g) this.log(`${partner.name} 集齐【${g.name}】同州封地，可以开始营建了！`, 'good', partner.id);
        }
      });

      return [{ type: 'trade', partnerId: partner.id, ...check }];
    }

    /* =========================================================
     * 只读摘要（界面辅助）
     * ========================================================= */

    summarize(playerId) {
      const p = this.player(playerId);
      if (!p) return null;
      const owned = [];
      this.state.tiles.forEach((ts, id) => {
        if (ts.owner === playerId) owned.push({ tileId: id, ...ts });
      });
      return {
        id: p.id,
        name: p.name,
        cash: p.cash,
        pos: p.pos,
        inJail: p.inJail,
        jailTurns: p.jailTurns,
        jailCards: p.jailCards,
        bankrupt: p.bankrupt,
        propertyCount: owned.length,
        netWorth: this.netWorth(playerId),
        owned
      };
    }

    stateSummary() {
      return {
        phase: this.state.phase,
        stage: this.state.stage,
        current: this.state.current,
        players: this.state.players.map((p) => this.summarize(p.id))
      };
    }
  }

  return GameEngine;
});
