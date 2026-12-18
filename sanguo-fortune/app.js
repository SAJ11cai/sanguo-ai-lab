/* =========================================================
 * 群雄争霸 · 三国题材地产策略原型
 * 界面层：热座大厅、棋盘、动画、弹窗与交互
 * ========================================================= */
(function () {
  'use strict';

  const DATA = window.GAME_DATA;
  const BUNDLE = window.GAME_ICONS;
  if (!DATA || !BUNDLE || !window.GameEngine) {
    document.body.innerHTML = '<p style="padding:32px;color:#fff;font-family:sans-serif">游戏数据加载失败，请确认 data.js、engine.js、icons.js 与 index.html 位于同一目录。</p>';
    return;
  }
  const { ICONS, SKYLINE, icon } = BUNDLE;
  const CURRENCY = (DATA.meta && DATA.meta.currency) || '两';
  const GROUP_BY_ID = {};
  DATA.groups.forEach((g) => { GROUP_BY_ID[g.id] = g; });
  const CORNER_TYPES = ['go', 'jail', 'parking', 'goToJail'];
  const CHINESE_NUM = { 2: '二', 3: '三', 4: '四', 5: '五', 6: '六' };
  const STAGE_MODALS = ['purchase', 'auction', 'debt', 'gameover'];
  const MANAGE_STAGES = ['await_roll', 'await_jail', 'await_end'];

  const SAVE_KEY = 'sanguo-fortune-cn-save-v1';
  const SETUP_KEY = 'sanguo-fortune-cn-setup-v1';
  const SOUND_KEY = 'sanguo-fortune-cn-sound-v1';

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function fmtMoney(value) {
    const num = Math.round(Number(value) || 0);
    return `${num < 0 ? '-' : ''}${Math.abs(num).toLocaleString('en-US')} ${CURRENCY}`;
  }

  function fmtInt(value) {
    return Math.round(Number(value) || 0).toLocaleString('en-US');
  }

  function prettyText(value) {
    return String(value == null ? '' : value)
      .replace(/¥\s?(\d+)/g, (match, digits) => `${Number(digits).toLocaleString('en-US')} ${CURRENCY}`)
      .replace(/(\d[\d,]*)\s*两/g, (match, digits) => `${Number(String(digits).replace(/,/g, '')).toLocaleString('en-US')} ${CURRENCY}`);
  }

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function readJSON(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeJSON(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function removeStored(key) {
    try { window.localStorage.removeItem(key); } catch (err) { /* ignore */ }
  }

  const engine = new window.GameEngine(DATA);

  const ui = {
    screen: 'lobby',
    busy: false,
    transient: false,
    modalType: null,
    modalDismissible: false,
    modalOnDismiss: null,
    soundOn: true,
    lobbyCount: DATA.playerDefaults.defaultPlayers,
    lobbyNames: DATA.players.map((p) => p.name),
    cash: DATA.rules.startCash,
    parkingJackpot: DATA.rules.defaultParkingJackpot,
    resumeDismissed: false,
    lastLogId: 0,
    tokenEls: [],
    tileEls: [],
    els: {},
    trade: null,
    storageOk: true
  };

  /* =========================================================
   * 合成音效
   * ========================================================= */
  const Sound = (() => {
    let ctx = null;

    function audio() {
      if (!ui.soundOn) return null;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!ctx) ctx = new AC();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return ctx;
      } catch (err) {
        return null;
      }
    }

    function tone(freq, dur, type, gain, startDelay, endFreq) {
      const ac = audio();
      if (!ac) return;
      const t0 = ac.currentTime + (startDelay || 0);
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain || 0.04, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }

    function noise(dur, gain, startDelay, band) {
      const ac = audio();
      if (!ac) return;
      const length = Math.max(1, Math.floor(ac.sampleRate * (dur || 0.06)));
      const buffer = ac.createBuffer(1, length, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      }
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const filterNode = ac.createBiquadFilter();
      filterNode.type = 'bandpass';
      filterNode.frequency.value = band || 1200;
      filterNode.Q.value = 0.9;
      const g = ac.createGain();
      g.gain.value = gain || 0.05;
      src.connect(filterNode);
      filterNode.connect(g);
      g.connect(ac.destination);
      src.start(ac.currentTime + (startDelay || 0));
    }

    return {
      unlock() { audio(); },
      click() { tone(520, 0.04, 'triangle', 0.022); },
      dice() {
        noise(0.06, 0.07, 0, 1700);
        noise(0.055, 0.055, 0.09, 1200);
        noise(0.055, 0.045, 0.18, 900);
        tone(170, 0.06, 'square', 0.022, 0.27);
      },
      move() { tone(340, 0.032, 'triangle', 0.015); },
      cash() { tone(784, 0.08, 'sine', 0.038); tone(1175, 0.12, 'sine', 0.032, 0.07); },
      pay() { tone(330, 0.1, 'triangle', 0.038); tone(247, 0.17, 'triangle', 0.03, 0.09); },
      build() { tone(523, 0.06, 'triangle', 0.032); tone(659, 0.1, 'triangle', 0.032, 0.06); },
      jail() { tone(220, 0.18, 'sawtooth', 0.03); tone(164, 0.26, 'sawtooth', 0.026, 0.14); },
      card() { noise(0.16, 0.035, 0, 2300); tone(880, 0.08, 'sine', 0.018, 0.04); },
      wheel() { tone(392, 0.07, 'triangle', 0.02); },
      turn() { tone(392, 0.07, 'sine', 0.02); },
      win() {
        [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.045, i * 0.12));
      },
      lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.24, 'triangle', 0.035, i * 0.11)); }
    };
  })();

  /* =========================================================
   * 初始化
   * ========================================================= */

  function boot() {
    try {
      window.localStorage.setItem('__rf_test__', '1');
      window.localStorage.removeItem('__rf_test__');
    } catch (err) {
      ui.storageOk = false;
    }
    loadPreferences();
    injectStaticIcons();
    buildBoard();
    bindEvents();
    updateSoundUI();
    renderLobby();
    if (new URLSearchParams(window.location.search).has('debug')) {
      window.GameDebug = {
        engine, ui, data: DATA,
        startNewGameFromLobby, goLobby, enterGame, renderAll, renderLobby, saveGame,
        syncStageModals, closeModal, openAssetsModal, openTradeFlow, openRulesModal,
        openDebtModal, openAuctionModal, openPurchaseModal, openResultModal, confirmDialog
      };
    }
  }

  function loadPreferences() {
    const setup = readJSON(SETUP_KEY);
    if (setup && typeof setup === 'object') {
      if (Number.isFinite(Number(setup.count))) {
        ui.lobbyCount = Math.max(DATA.playerDefaults.minPlayers, Math.min(DATA.playerDefaults.maxPlayers, Number(setup.count)));
      }
      if (Array.isArray(setup.names)) {
        ui.lobbyNames = DATA.players.map((def, i) => {
          const n = setup.names[i] == null ? '' : String(setup.names[i]).trim().slice(0, 10);
          return n || def.name;
        });
      }
      if (DATA.rules.startCashOptions.includes(Number(setup.cash))) ui.cash = Number(setup.cash);
      if (typeof setup.parkingJackpot === 'boolean') ui.parkingJackpot = setup.parkingJackpot;
    }
    try {
      const storedSound = window.localStorage.getItem(SOUND_KEY);
      if (storedSound === '0') ui.soundOn = false;
      if (storedSound === '1') ui.soundOn = true;
    } catch (err) { /* ignore */ }
  }

  function saveSetup() {
    writeJSON(SETUP_KEY, {
      count: ui.lobbyCount,
      names: ui.lobbyNames.slice(0, ui.lobbyCount),
      cash: ui.cash,
      parkingJackpot: ui.parkingJackpot
    });
  }

  function injectStaticIcons() {
    const set = (id, name) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = ICONS[name] || '';
    };
    set('lobbyLogo', 'logo');
    set('gameLogo', 'logo');
    set('lobbyRulesIco', 'rules');
    set('lobbySkyline', '');
    const sky = document.getElementById('lobbySkyline');
    if (sky) sky.innerHTML = SKYLINE;
    set('heroTipIcon', 'sparkle');
    set('startBtnArrow', 'arrowRight');
    set('rulesIco', 'rules');
    set('exitIco', 'exit');
    set('potIco', 'parking');
    set('rulesBtnIcon', 'rules');
  }

  function bindEvents() {
    const countSelector = document.getElementById('countSelector');
    const cashSelector = document.getElementById('cashSelector');
    const playerSetup = document.getElementById('playerSetup');
    const parkingToggle = document.getElementById('parkingToggle');

    countSelector.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-count]');
      if (!btn) return;
      ui.lobbyCount = Math.max(DATA.playerDefaults.minPlayers, Math.min(DATA.playerDefaults.maxPlayers, Number(btn.dataset.count)));
      renderCountSelector();
      renderLobbyPlayers();
      updateLobbyLabels();
    });

    cashSelector.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-cash]');
      if (!btn) return;
      ui.cash = Number(btn.dataset.cash);
      renderCashSelector();
    });

    playerSetup.addEventListener('input', (ev) => {
      const input = ev.target.closest('input[data-name-index]');
      if (!input) return;
      const index = Number(input.dataset.nameIndex);
      ui.lobbyNames[index] = input.value;
    });

    parkingToggle.addEventListener('change', () => {
      ui.parkingJackpot = parkingToggle.checked;
    });

    document.getElementById('startBtn').addEventListener('click', () => {
      Sound.unlock();
      startNewGameFromLobby();
    });

    document.getElementById('lobbyRulesBtn').addEventListener('click', () => openRulesModal());
    document.getElementById('aboutBtn').addEventListener('click', () => {
      if (ui.busy || isModalOpen()) return;
      openAboutModal();
    });
    document.getElementById('lobbySoundBtn').addEventListener('click', toggleSound);
    document.getElementById('soundBtn').addEventListener('click', toggleSound);

    const resumeBanner = document.getElementById('resumeBanner');
    resumeBanner.addEventListener('click', (ev) => {
      if (ev.target.closest('#resumeBtn')) {
        const saved = readSavedGame();
        if (!saved) {
          renderResumeBanner();
          return;
        }
        continueSavedGame(saved);
      } else if (ev.target.closest('#resumeDismiss')) {
        ui.resumeDismissed = true;
        renderResumeBanner();
      }
    });

    document.getElementById('primaryBtn').addEventListener('click', primaryAction);
    document.getElementById('assetsBtn').addEventListener('click', () => {
      if (ui.busy || isModalOpen()) return;
      openAssetsModal();
    });
    document.getElementById('tradeBtn').addEventListener('click', () => {
      if (ui.busy || isModalOpen()) return;
      openTradeFlow();
    });
    const jailActions = document.getElementById('hubJailActions');
    jailActions.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-jail-action]');
      if (!btn || btn.disabled || ui.busy || isModalOpen()) return;
      handleJailAction(btn.dataset.jailAction);
    });

    document.getElementById('rulesBtn').addEventListener('click', () => {
      if (ui.busy || isModalOpen()) return;
      openRulesModal();
    });
    document.getElementById('exitBtn').addEventListener('click', () => {
      if (ui.busy || isModalOpen()) return;
      handleExitToLobby();
    });

    document.getElementById('boardGrid').addEventListener('click', (ev) => {
      const tileEl = ev.target.closest('.tile');
      if (!tileEl) return;
      if (ui.busy || isModalOpen() || ui.screen !== 'game') return;
      openPropertyModal(Number(tileEl.dataset.index));
    });

    const modalRoot = document.getElementById('modalRoot');
    modalRoot.addEventListener('click', (ev) => {
      if (ev.target === modalRoot && ui.modalDismissible) dismissModal();
    });

    document.addEventListener('keydown', handleGlobalKeydown);
    document.addEventListener('pointerdown', () => Sound.unlock(), { once: true, passive: true });
  }

  /* =========================================================
   * 大厅渲染
   * ========================================================= */

  function renderLobby() {
    ui.screen = 'lobby';
    document.body.classList.remove('mode-game', 'modal-open');
    document.body.classList.add('mode-lobby');
    document.getElementById('lobby').classList.remove('hidden');
    document.getElementById('game').classList.add('hidden');
    renderCountSelector();
    renderCashSelector();
    renderLobbyPlayers();
    renderResumeBanner();
    updateSoundUI();
    const toggle = document.getElementById('parkingToggle');
    toggle.checked = ui.parkingJackpot;
    updateLobbyLabels();
  }

  function renderCountSelector() {
    const root = document.getElementById('countSelector');
    let html = '';
    for (let n = DATA.playerDefaults.minPlayers; n <= DATA.playerDefaults.maxPlayers; n += 1) {
      html += `<button type="button" data-count="${n}" class="${n === ui.lobbyCount ? 'is-active' : ''}" aria-pressed="${n === ui.lobbyCount}">${n}人</button>`;
    }
    root.innerHTML = html;
  }

  function renderCashSelector() {
    const root = document.getElementById('cashSelector');
    root.innerHTML = DATA.rules.startCashOptions.map((value) => {
      const label = value === DATA.rules.startCash ? '标准' : '富庶';
      return `<button type="button" data-cash="${value}" class="${value === ui.cash ? 'is-active' : ''}" aria-pressed="${value === ui.cash}">${fmtMoney(value)} · ${label}</button>`;
    }).join('');
  }

  function renderLobbyPlayers() {
    const root = document.getElementById('playerSetup');
    let html = '';
    for (let i = 0; i < DATA.players.length; i += 1) {
      const def = DATA.players[i];
      const isOn = i < ui.lobbyCount;
      const value = ui.lobbyNames[i] == null ? '' : ui.lobbyNames[i];
      html += `<label class="player-setup-row ${isOn ? '' : 'is-empty'}" style="--pcolor:${def.color}">
        <span class="seat-token" aria-hidden="true">${escapeHtml(def.token)}</span>
        <span class="seat-no">${i + 1}</span>
        <input type="text" data-name-index="${i}" maxlength="10" value="${escapeHtml(value)}" placeholder="${escapeHtml(def.name)}" aria-label="第 ${i + 1} 路诸侯名称" autocomplete="off" spellcheck="false">
      </label>`;
    }
    root.innerHTML = html;
  }

  function readSavedGame() {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || saved.version !== 1 || saved.phase !== 'playing') return null;
      if (!Array.isArray(saved.players) || saved.players.length < 2) return null;
      if (!Array.isArray(saved.tiles) || saved.tiles.length !== DATA.tiles.length) return null;
      if (!saved.players[saved.current]) return null;
      return saved;
    } catch (err) {
      return null;
    }
  }

  function savedSummary(saved) {
    const active = saved.players.filter((p) => !p.bankrupt);
    const current = saved.players[saved.current];
    const turnNo = ((saved.stats && saved.stats.turns) || 0) + 1;
    return `${active.length} 路诸侯 · ${current ? current.name : '未知诸侯'} 行动中 · 第 ${turnNo} 回合`;
  }

  function renderResumeBanner() {
    const root = document.getElementById('resumeBanner');
    const saved = readSavedGame();
    if (!saved || ui.resumeDismissed) {
      root.hidden = true;
      root.innerHTML = '';
      return;
    }
    root.hidden = false;
    root.innerHTML = `<div class="resume-copy">
        <strong>发现未完成的对局</strong>
        <small>${escapeHtml(savedSummary(saved))}</small>
      </div>
      <button class="btn btn-primary" type="button" id="resumeBtn">继续上局</button>
      <button class="resume-dismiss" type="button" id="resumeDismiss" aria-label="忽略这局存档">${icon('close')}</button>`;
  }

  function updateLobbyLabels() {
    const label = document.getElementById('startBtnLabel');
    if (label) label.textContent = `开始争霸 · ${CHINESE_NUM[ui.lobbyCount] || ui.lobbyCount}人同屏`;
  }

  function startNewGameFromLobby() {
    ui.lobbyNames = DATA.players.map((def, i) => {
      const raw = ui.lobbyNames[i] == null ? '' : String(ui.lobbyNames[i]).replace(/\s+/g, ' ').trim().slice(0, 10);
      return raw || def.name;
    });
    saveSetup();
    engine.newGame({
      playerCount: ui.lobbyCount,
      names: ui.lobbyNames.slice(0, ui.lobbyCount),
      startCash: ui.cash,
      parkingJackpot: ui.parkingJackpot
    });
    ui.resumeDismissed = false;
    enterGame();
  }

  function continueSavedGame(saved) {
    try {
      engine.loadState(saved);
    } catch (err) {
      removeStored(SAVE_KEY);
      toast(err.message || '存档已损坏，无法继续', 'bad');
      renderLobby();
      return;
    }
    ui.lobbyCount = engine.state.players.length;
    ui.lobbyNames = DATA.players.map((def, i) => (engine.state.players[i] ? engine.state.players[i].name : def.name));
    ui.cash = engine.state.settings.startCash;
    ui.parkingJackpot = !!engine.state.settings.parkingJackpot;
    enterGame();
  }

  function toggleSound() {
    ui.soundOn = !ui.soundOn;
    try { window.localStorage.setItem(SOUND_KEY, ui.soundOn ? '1' : '0'); } catch (err) { /* ignore */ }
    updateSoundUI();
    if (ui.soundOn) { Sound.unlock(); Sound.click(); }
  }

  function updateSoundUI() {
    const label = ui.soundOn ? '音效 开' : '音效 关';
    $$('.sound-label').forEach((el) => { el.textContent = label; });
    ['lobbySoundBtn', 'soundBtn'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.setAttribute('aria-pressed', String(ui.soundOn));
    });
    ['lobbySoundIco', 'soundIco'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = ui.soundOn ? ICONS.soundOn : ICONS.soundOff;
    });
  }

  /* =========================================================
   * 进入与退出游戏
   * ========================================================= */

  function enterGame() {
    closeModal();
    ui.screen = 'game';
    ui.busy = false;
    ui.transient = false;
    ui.resumeDismissed = false;
    document.body.classList.remove('mode-lobby', 'modal-open');
    document.body.classList.add('mode-game');
    document.getElementById('lobby').classList.add('hidden');
    document.getElementById('game').classList.remove('hidden');
    ensureTokens(true);
    ui.lastLogId = engine.state.log.length ? engine.state.log[0].id : 0;
    renderAll({ instant: true });
    saveGame();
    syncStageModals();
    window.scrollTo(0, 0);
  }

  function goLobby() {
    closeModal();
    ui.busy = false;
    ui.transient = false;
    renderLobby();
    window.scrollTo(0, 0);
  }

  async function handleExitToLobby() {
    if (engine.state && engine.state.phase === 'playing') {
      const ok = await confirmDialog({
        kicker: 'LEAVE GAME',
        title: '返回大厅？',
        text: '当前对局已自动保存。返回大厅后，可以点击“继续上局”从当前进度接着玩；开始新游戏会覆盖这份存档。',
        confirmLabel: '返回大厅',
        cancelLabel: '继续对局'
      });
      if (!ok) return;
    }
    saveGame();
    goLobby();
  }

  function saveGame() {
    if (!ui.storageOk) return;
    try {
      if (engine.state && engine.state.phase === 'playing') {
        window.localStorage.setItem(SAVE_KEY, JSON.stringify(engine.serialize()));
      } else {
        window.localStorage.removeItem(SAVE_KEY);
      }
    } catch (err) {
      ui.storageOk = false;
    }
  }

  /* =========================================================
   * 棋盘构建
   * ========================================================= */

  function gridPos(index) {
    if (index === 0) return { row: 11, col: 11 };
    if (index < 10) return { row: 11, col: 11 - index };
    if (index === 10) return { row: 11, col: 1 };
    if (index < 20) return { row: 11 - (index - 10), col: 1 };
    if (index === 20) return { row: 1, col: 1 };
    if (index < 30) return { row: 1, col: 1 + (index - 20) };
    if (index === 30) return { row: 1, col: 11 };
    return { row: 1 + (index - 30), col: 11 };
  }

  function hubMarkup() {
    return `<div class="hub" id="hub">
      <div class="hub-skyline" aria-hidden="true">${SKYLINE}</div>
      <div class="hub-content">
        <div class="hub-brand">三国策略原型 <span>· 六人热座</span></div>
        <div class="hub-title">群雄<span>争霸</span></div>
        <div class="hub-turn" id="hubTurn">
          <span class="hub-token" id="hubToken">魏</span>
          <span class="hub-turn-copy">
            <span class="hub-turn-label">当前回合</span>
            <strong class="hub-turn-name" id="hubPlayerName">曹操</strong>
          </span>
          <span class="hub-cash" id="hubCash">15,000 两<small>军资</small></span>
        </div>
        <div class="dice-row" id="diceRow" aria-hidden="true">
          <div class="die is-empty" id="die0">?</div>
          <div class="die is-empty" id="die1">?</div>
        </div>
        <div class="hub-prompt" id="hubPrompt">点击「掷骰子」开始你的回合。</div>
        <div class="hub-actions">
          <button class="btn btn-primary btn-hub" id="primaryBtn" type="button">掷骰子</button>
          <div class="hub-jail-actions hidden" id="hubJailActions"></div>
          <div class="hub-secondary">
            <button class="btn-hub-ghost" id="assetsBtn" type="button">势力经营</button>
            <button class="btn-hub-ghost" id="tradeBtn" type="button">发起结盟</button>
          </div>
        </div>
        <div class="hub-hint">空格键 = 主要操作 · 进度自动保存</div>
      </div>
    </div>`;
  }

  function buildBoard() {
    const grid = document.getElementById('boardGrid');
    const tokens = document.getElementById('tokenLayer');
    tokens.innerHTML = '';
    let html = '';
    DATA.tiles.forEach((tile) => {
      const pos = gridPos(tile.id);
      html += `<button class="tile" type="button" data-index="${tile.id}" style="grid-row:${pos.row};grid-column:${pos.col}" aria-label="${escapeHtml(tile.name)}"></button>`;
    });
    html += hubMarkup();
    grid.innerHTML = html;
    ui.tileEls = $$('.tile', grid);
    ui.els = {
      hubSkyline: $('#hubSkyline'),
      hubTurn: $('#hubTurn'),
      hubToken: $('#hubToken'),
      hubPlayerName: $('#hubPlayerName'),
      hubCash: $('#hubCash'),
      diceRow: $('#diceRow'),
      die0: $('#die0'),
      die1: $('#die1'),
      hubPrompt: $('#hubPrompt'),
      primaryBtn: $('#primaryBtn'),
      hubJailActions: $('#hubJailActions'),
      assetsBtn: $('#assetsBtn'),
      tradeBtn: $('#tradeBtn')
    };
  }

  function bandColor(tile) {
    if (tile.type === 'city') {
      const g = GROUP_BY_ID[tile.group];
      return g ? g.color : '#6f7b74';
    }
    if (tile.type === 'transport') return '#5b3b2b';
    if (tile.type === 'utility') return '#6e4c28';
    return '#56686a';
  }

  function tileSubtitle(tile) {
    const s = engine.state;
    switch (tile.type) {
      case 'go': return '+2,000 两';
      case 'jail': return '仅探监';
      case 'parking':
        if (s.settings.parkingJackpot && s.parkingPot > 0) return `赏金 ${fmtMoney(s.parkingPot)}`;
        return s.settings.parkingJackpot ? '稍作休整' : '未开赏金';
      case 'goToJail': return '直接前往';
      case 'tax': return tile.taxType === 'income' ? '军资 10%' : fmtMoney(DATA.rules.luxuryTax);
      case 'chance':
      case 'fortune':
      case 'wheel': return '';
      default: return tile.subtitle || '';
    }
  }

  function tileGlyph(tile) {
    if (tile.type === 'city') return 'building';
    if (tile.type === 'transport') return 'train';
    if (tile.type === 'utility') return tile.icon || 'bolt';
    return tile.icon || 'sparkle';
  }

  function tileAriaLabel(tile) {
    const ts = engine.state.tiles[tile.id];
    const owner = ts.owner == null ? null : engine.player(ts.owner);
    const parts = [tile.name];
    if (tile.type === 'city') {
      parts.push(`${GROUP_BY_ID[tile.group].name}城池封地`, `价格${fmtMoney(tile.price)}`);
      if (owner) parts.push(`城主${owner.name}`);
      if (ts.houses === DATA.rules.maxHouses) parts.push('有主城');
      else if (ts.houses > 0) parts.push(`${ts.houses} 层营寨`);
    } else if (tile.type === 'transport' || tile.type === 'utility') {
      parts.push(tile.type === 'transport' ? '关隘' : '产业', `价格${fmtMoney(tile.price)}`);
      if (owner) parts.push(`城主${owner.name}`);
    } else {
      parts.push(tile.subtitle || '');
    }
    if (ts.mortgaged) parts.push('已质押');
    if (tile.type === 'parking' && engine.state.settings.parkingJackpot) parts.push(`赏金${fmtMoney(engine.state.parkingPot)}`);
    return parts.filter(Boolean).join('，');
  }

  function bannerRowHtml(level) {
    const max = DATA.rules.maxHouses;
    const cells = Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('');
    return `<span class="tile-banners${level >= max ? ' is-full' : ''}" data-level="${level}" aria-hidden="true">${cells}</span>`;
  }

  function tileHtml(tile) {
    const ts = engine.state.tiles[tile.id];
    const group = tile.group ? GROUP_BY_ID[tile.group] : null;
    const owner = ts.owner == null ? null : engine.player(ts.owner);
    const isCorner = CORNER_TYPES.includes(tile.type);
    let cls = 'tile';
    if (tile.type === 'city') cls += ' tile-city has-band';
    else if (tile.type === 'transport') cls += ' tile-transport has-band';
    else if (tile.type === 'utility') cls += ' tile-utility has-band';
    else cls += ` tile-${tile.type.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
    if (isCorner) cls += ' tile-corner';
    if (ts.mortgaged) cls += ' is-mortgaged';
    if (tile.type === 'city' && owner && engine.ownsGroup(owner.id, tile.group)) cls += ' is-group-complete';

    let band = '';
    if (tile.type === 'city') {
      band = `<span class="tile-band" style="background:${group.color}"></span>`;
    } else if (tile.type === 'transport' || tile.type === 'utility') {
      band = `<span class="tile-band tile-band--icon" style="background:${bandColor(tile)}">${icon(tile.icon)}</span>`;
    }

    let main;
    if (tile.type === 'city' || tile.type === 'transport' || tile.type === 'utility') {
      main = `<span class="tile-main"><span class="tile-name">${escapeHtml(tile.name)}</span><span class="tile-price">${fmtMoney(tile.price)}</span></span>`;
    } else {
      const sub = tileSubtitle(tile);
      main = `<span class="tile-main"><span class="tile-icon">${icon(tileGlyph(tile))}</span><span class="tile-name">${escapeHtml(tile.name)}</span>${sub ? `<span class="tile-sub">${escapeHtml(sub)}</span>` : ''}</span>`;
    }

    let houses = '';
    if (tile.type === 'city' && ts.houses > 0) {
      houses = bannerRowHtml(ts.houses);
    }
    const ownerChip = owner ? `<span class="tile-owner" style="--owner:${owner.color}">${escapeHtml(owner.token)}</span>` : '';
    const flag = ts.mortgaged ? '<span class="tile-flag">押</span>' : '';
    return { className: cls, html: band + main + houses + ownerChip + flag };
  }

  function renderBoard() {
    DATA.tiles.forEach((tile) => {
      const el = ui.tileEls[tile.id];
      if (!el) return;
      const info = tileHtml(tile);
      el.className = info.className;
      el.innerHTML = info.html;
      const label = tileAriaLabel(tile);
      el.setAttribute('aria-label', label);
      el.title = label;
    });
  }

  /* =========================================================
   * 棋子
   * ========================================================= */

  function ensureTokens(force) {
    const state = engine.state;
    if (!state) return;
    const layer = document.getElementById('tokenLayer');
    if (force || ui.tokenEls.length !== state.players.length) {
      layer.innerHTML = state.players.map((p) => `<div class="token" data-player="${p.id}" style="--pcolor:${p.color}" aria-hidden="true">${escapeHtml(p.token)}</div>`).join('');
      ui.tokenEls = $$('.token', layer);
    }
  }

  function tokenCenter(pos) {
    const cell = 100 / 11;
    const gp = gridPos(pos);
    return {
      x: (gp.col - 0.5) * cell,
      y: (gp.row - 0.5) * cell
    };
  }

  function renderTokens(opts) {
    const state = engine.state;
    if (!state) return;
    const options = opts || {};
    const groups = new Map();
    state.players.forEach((p) => {
      if (p.bankrupt) return;
      if (!groups.has(p.pos)) groups.set(p.pos, []);
      groups.get(p.pos).push(p);
    });
    const instant = !!options.instant;
    state.players.forEach((p) => {
      const el = ui.tokenEls[p.id];
      if (!el) return;
      if (instant) el.style.transition = 'none';
      el.style.display = p.bankrupt ? 'none' : '';
      if (p.bankrupt) return;
      const bucket = groups.get(p.pos) || [];
      const slot = bucket.findIndex((x) => x.id === p.id);
      const count = bucket.length;
      const cols = Math.min(3, Math.max(1, count));
      const rows = Math.ceil(count / cols);
      const rowIdx = Math.floor(slot / cols);
      const colIdx = slot % cols;
      const inRow = rowIdx === rows - 1 ? count - rowIdx * cols : cols;
      const xOffset = count === 1 ? 0 : (colIdx - (inRow - 1) / 2) * 2.2;
      const yOffset = (rowIdx - (rows - 1) / 2) * 2.0 + 0.65;
      const c = tokenCenter(p.pos);
      el.style.left = `${c.x + xOffset}%`;
      el.style.top = `${c.y + yOffset}%`;
      el.dataset.pos = String(p.pos);
      el.classList.toggle('is-current', state.phase === 'playing' && state.current === p.id);
      el.classList.toggle('in-jail', !!p.inJail);
      el.textContent = p.token;
      el.style.setProperty('--pcolor', p.color);
    });
    if (instant) {
      window.requestAnimationFrame(() => {
        ui.tokenEls.forEach((el) => { el.style.transition = ''; });
      });
    }
  }

  /* =========================================================
   * 诸侯、日志、操作台
   * ========================================================= */

  function renderPlayers() {
    const state = engine.state;
    if (!state) return;
    const root = document.getElementById('playersList');
    root.innerHTML = state.players.map((p) => {
      const isCurrent = state.current === p.id && state.phase === 'playing';
      const worth = engine.netWorth(p.id);
      const chips = [];
      if (isCurrent) chips.push('<span class="status-chip status-chip--active">行动中</span>');
      if (p.inJail) chips.push(`<span class="status-chip status-chip--jail">天牢${p.jailTurns ? ` ${p.jailTurns}/${DATA.rules.jailMaxTurns}` : ''}</span>`);
      if (p.jailCards > 0) chips.push(`<span class="status-chip status-chip--jailcard">免罪金牌 ×${p.jailCards}</span>`);
      if (p.bankrupt) chips.push('<span class="status-chip status-chip--out">已覆灭</span>');
      return `<div class="player-card ${isCurrent ? 'is-active' : ''} ${p.bankrupt ? 'is-bankrupt' : ''}" style="--pcolor:${p.color}">
        <span class="player-token" aria-hidden="true">${escapeHtml(p.token)}</span>
        <span class="player-main">
          <span class="player-name">${escapeHtml(p.name)}</span>
          <span class="player-sub"><span>封地 ${engine.propertyCount(p.id)}</span>${chips.join('')}</span>
        </span>
        <span class="player-cash">${fmtMoney(p.cash)}<small>${p.bankrupt ? '已覆灭' : `总身家 ${fmtMoney(worth)}`}</small></span>
      </div>`;
    }).join('');
    document.getElementById('playerCountPill').textContent = `${state.players.length} 路诸侯`;
    const potLine = document.getElementById('potLine');
    potLine.classList.toggle('is-off', !state.settings.parkingJackpot);
    document.getElementById('potAmount').textContent = fmtMoney(state.parkingPot);
    const potSmall = potLine.querySelector('.pot-copy small');
    if (potSmall) potSmall.textContent = state.settings.parkingJackpot ? '停在诸侯会盟领取' : '本局未开启';
  }

  function logToneColor(tone) {
    switch (tone) {
      case 'bad':
      case 'warn': return '#b4534a';
      case 'good':
      case 'money':
      case 'build': return '#3f9b76';
      case 'pay': return '#c4924d';
      case 'turn':
      case 'win':
      case 'special':
      case 'card':
      case 'wheel':
      case 'auction': return '#d0a24f';
      default: return 'rgba(244,236,217,0.18)';
    }
  }

  function renderLog() {
    const state = engine.state;
    if (!state) return;
    const root = document.getElementById('logList');
    const previousTop = ui.lastLogId;
    const entries = state.log.slice(0, 110);
    if (entries.length === 0) {
      root.innerHTML = '<div class="log-empty">战报未起，且掷下第一枚骰子。</div>';
      return;
    }
    root.innerHTML = entries.map((entry) => {
      const player = entry.playerId == null ? null : engine.player(entry.playerId);
      const borderColor = player ? player.color : logToneColor(entry.tone);
      return `<div class="log-item tone-${escapeHtml(entry.tone || 'info')} ${entry.id > previousTop ? 'is-new' : ''}" style="border-left-color:${borderColor}">${escapeHtml(prettyText(entry.text))}</div>`;
    }).join('');
    ui.lastLogId = entries[0].id;
  }

  function diceHtml(value) {
    const pipsMap = {
      1: [4],
      2: [0, 8],
      3: [0, 4, 8],
      4: [0, 2, 6, 8],
      5: [0, 2, 4, 6, 8],
      6: [0, 2, 3, 5, 6, 8]
    };
    if (!value) return '<span>?</span>';
    const active = pipsMap[value] || [];
    let html = '';
    for (let i = 0; i < 9; i += 1) {
      html += active.includes(i) ? '<span class="pip"></span>' : '<span></span>';
    }
    return html;
  }

  function setDie(el, value, rolling) {
    if (!el) return;
    el.className = `die${value ? '' : ' is-empty'}${rolling ? ' rolling' : ''}`;
    el.innerHTML = diceHtml(value);
  }

  function hubPrompt() {
    const s = engine.state;
    const p = engine.currentPlayer;
    if (ui.busy) return '行动中…';
    if (s.phase === 'gameover') return '天下已定，点击查看最终结局。';
    const openingNote = engine.isOpeningAuctionOnly()
      ? ` ${engine.openingAuctionLabel()}：无主封地直接进入公开竞拍。`
      : '';
    switch (s.stage) {
      case 'await_roll':
        return (s.rollWasDouble ? '掷出双数！再行动一次。' : '点击「掷骰子」，开启你的回合。') + openingNote;
      case 'await_jail':
        return `你在天牢中（已尝试 ${p.jailTurns}/${DATA.rules.jailMaxTurns}）。掷出双数、缴赎金，或使用免罪金牌。`;
      case 'await_end':
        if (p.inJail) return '本回合留在天牢。点击「结束回合」交给下一位诸侯。';
        return '本回合行动完成。可管理身家或发起结盟，然后结束回合。';
      case 'await_purchase': return '请先决定是否拿下脚下的封地。';
      case 'await_auction': return '公开竞拍进行中…';
      case 'await_debt': return '军资告急，需筹措款项…';
      default: return '正在结算…';
    }
  }

  function renderHub() {
    const s = engine.state;
    const p = engine.currentPlayer;
    const els = ui.els;
    if (!s || !p || !els.primaryBtn) return;
    els.hubToken.textContent = p.token;
    els.hubToken.style.setProperty('--pcolor', p.color);
    els.hubPlayerName.textContent = p.name;
    els.hubCash.innerHTML = `${fmtMoney(p.cash)}<small>${s.phase === 'gameover' ? '胜者' : '军资'}</small>`;
    els.hubPrompt.textContent = hubPrompt();

    const dice = s.dice || [0, 0];
    const rolling = false;
    if (!ui.busy) {
      setDie(els.die0, dice[0], rolling);
      setDie(els.die1, dice[1], rolling);
    }

    let label = '掷骰子';
    let disabled = false;
    if (ui.busy) {
      label = '行动中…';
      disabled = true;
    } else if (s.phase === 'gameover') {
      label = '查看结果';
    } else if (s.stage === 'await_roll') {
      label = s.rollWasDouble ? '再掷一次' : '掷骰子';
    } else if (s.stage === 'await_jail') {
      label = '掷骰求双';
    } else if (s.stage === 'await_end') {
      label = '结束回合';
    } else {
      label = '请完成当前操作';
      disabled = true;
    }
    els.primaryBtn.textContent = label;
    els.primaryBtn.disabled = disabled;

    const canManage = s.phase === 'playing' && !ui.busy && MANAGE_STAGES.includes(s.stage);
    els.assetsBtn.disabled = !canManage;
    els.tradeBtn.disabled = !canManage || engine.aliveCount() < 2;

    const canJail = s.phase === 'playing' && !ui.busy && s.stage === 'await_jail';
    if (canJail) {
      els.hubJailActions.classList.remove('hidden');
      const bail = DATA.rules.jailBail;
      const canPay = p.cash >= bail;
      const cards = p.jailCards || 0;
      els.hubJailActions.innerHTML = `
        <button type="button" class="btn-hub-ghost" data-jail-action="bail" ${canPay ? '' : 'disabled'} title="${canPay ? '缴纳赎金并脱困，本回合可正常掷骰' : '军资不足'}">缴赎金 ${fmtMoney(bail)}</button>
        ${cards > 0 ? `<button type="button" class="btn-hub-ghost" data-jail-action="card">使用免罪金牌 ×${cards}</button>` : ''}`;
    } else {
      els.hubJailActions.classList.add('hidden');
      els.hubJailActions.innerHTML = '';
    }
    if (els.hubTurn) els.hubTurn.style.setProperty('--pcolor', p.color);
  }

  function updateTopbar() {
    const s = engine.state;
    if (!s) return;
    const p = engine.currentPlayer;
    document.getElementById('turnPill').textContent = s.phase === 'gameover' ? '天下已定' : `第 ${(s.stats.turns || 0) + 1} 回合`;
    let seat = s.phase === 'gameover'
      ? '天下已定'
      : `${p ? p.name : ''} · ${s.stage === 'await_jail' ? '天牢回合' : s.stage === 'await_end' ? '结束回合' : s.stage === 'await_roll' ? '掷骰阶段' : '结算中'}`;
    if (s.phase === 'playing' && engine.isOpeningAuctionOnly()) {
      seat += ` · ${engine.openingAuctionLabel()}`;
    }
    document.getElementById('turnSeat').textContent = seat;
  }

  function renderAll(opts) {
    if (!engine.state) return;
    renderBoard();
    renderTokens(opts || {});
    renderPlayers();
    renderLog();
    renderHub();
    updateTopbar();
  }

  function setBusyUI(busy) {
    const els = ui.els;
    if (!els.primaryBtn) return;
    if (busy) {
      els.primaryBtn.disabled = true;
      els.primaryBtn.textContent = '行动中…';
      els.assetsBtn.disabled = true;
      els.tradeBtn.disabled = true;
      els.hubJailActions.querySelectorAll('button').forEach((btn) => { btn.disabled = true; });
    }
  }

  /* =========================================================
   * 主要操作
   * ========================================================= */

  function primaryAction() {
    if (ui.busy || ui.screen !== 'game' || isModalOpen()) return;
    const s = engine.state;
    if (!s) return;
    if (s.stage === 'gameover') {
      syncStageModals();
      return;
    }
    if (s.stage === 'await_roll' || s.stage === 'await_jail') {
      handleRollAction();
      return;
    }
    if (s.stage === 'await_end') {
      handleEndTurn();
    }
  }

  function handleEndTurn() {
    if (ui.busy || isModalOpen()) return;
    try {
      engine.endTurn();
    } catch (err) {
      toast(err.message, 'bad');
      return;
    }
    Sound.turn();
    renderAll({ instant: false });
    syncStageModals();
    saveGame();
  }

  function handleJailAction(action) {
    if (ui.busy || isModalOpen()) return;
    try {
      if (action === 'bail') engine.payBail();
      else if (action === 'card') engine.useJailCard();
    } catch (err) {
      toast(err.message, 'bad');
      return;
    }
    Sound.cash();
    renderAll();
    syncStageModals();
    saveGame();
  }

  async function handleRollAction() {
    if (ui.busy || isModalOpen()) return;
    const playerId = engine.currentPlayer.id;
    let events;
    ui.busy = true;
    setBusyUI(true);
    try {
      events = engine.roll();
    } catch (err) {
      ui.busy = false;
      renderAll();
      toast(err.message, 'bad');
      return;
    }
    saveGame();

    const rollEvent = events.find((ev) => ev.type === 'roll');
    await animateDice(rollEvent ? rollEvent.dice : [0, 0]);
    if (rollEvent && rollEvent.walkPath && rollEvent.walkPath.length > 0) {
      await walkToken(playerId, rollEvent.walkPath);
    }
    const jailTeleport = events.find((ev) => ev.type === 'sendToJail' && ev.animate);
    if (jailTeleport) await teleportTokenToJail(playerId);

    ui.busy = false;
    renderAll();
    playRollOutcome(events);

    await presentEvents(events);
    syncStageModals();
    saveGame();
  }

  function playRollOutcome(events) {
    const types = events.map((ev) => ev.type);
    if (types.includes('sendToJail')) Sound.jail();
    else if (types.includes('jailRelease')) { if (events.some((ev) => ev.type === 'jailRelease' && ev.reason === 'doubles')) Sound.cash(); }
    else if (types.includes('rent') || types.includes('tax') || types.includes('parkingBonus')) {
      const rentTransfer = events.some((ev) => ev.type === 'rent' && !ev.paused);
      if (types.includes('parkingBonus')) Sound.cash();
      else if (!rentTransfer) Sound.pay();
    }
    if (types.includes('card')) Sound.card();
  }

  /* =========================================================
   * 动画
   * ========================================================= */

  async function animateDice(finalDice) {
    const dice = [ui.els.die0, ui.els.die1];
    if (!dice[0] || !dice[1]) return;
    Sound.dice();
    const reduce = prefersReducedMotion();
    const totalMs = reduce ? 180 : 620;
    const interval = setInterval(() => {
      setDie(ui.els.die0, 1 + Math.floor(Math.random() * 6), true);
      setDie(ui.els.die1, 1 + Math.floor(Math.random() * 6), true);
    }, 70);
    await delay(totalMs);
    clearInterval(interval);
    setDie(ui.els.die0, finalDice[0], false);
    setDie(ui.els.die1, finalDice[1], false);
    await delay(reduce ? 20 : 130);
  }

  async function walkToken(playerId, path) {
    if (prefersReducedMotion()) return;
    const el = ui.tokenEls[playerId];
    if (!el || !path || path.length === 0) return;
    const startPos = (path[0] + 39) % 40;
    const start = tokenCenter(startPos);
    el.classList.add('walking');
    el.style.transition = 'none';
    el.style.left = `${start.x}%`;
    el.style.top = `${start.y}%`;
    // 强制一次回流，让起兵处立即生效
    void el.offsetWidth;
    const stepMs = path.length > 7 ? 105 : 128;
    const cell = 100 / 11;
    for (const pos of path) {
      const gp = gridPos(pos);
      el.style.transition = `left ${stepMs - 20}ms ease, top ${stepMs - 20}ms ease`;
      el.style.left = `${(gp.col - 0.5) * cell}%`;
      el.style.top = `${(gp.row - 0.5) * cell}%`;
      Sound.move();
      await delay(stepMs);
    }
    el.classList.remove('walking');
    el.style.transition = '';
  }

  async function teleportTokenToJail(playerId) {
    if (prefersReducedMotion()) { Sound.jail(); return; }
    const el = ui.tokenEls[playerId];
    if (!el) { Sound.jail(); return; }
    const jail = tokenCenter(10);
    el.classList.add('walking', 'leaving');
    el.style.transition = 'left 380ms cubic-bezier(0.3, 0.1, 0.2, 1), top 380ms cubic-bezier(0.3, 0.1, 0.2, 1)';
    el.style.left = `${jail.x}%`;
    el.style.top = `${jail.y}%`;
    Sound.jail();
    await delay(410);
    el.classList.remove('walking', 'leaving');
    el.style.transition = '';
  }

  async function presentEvents(events) {
    ui.transient = true;
    try {
      for (const ev of events) {
        if (ev.type === 'card') await showCardModal(ev);
        else if (ev.type === 'wheel') await showWheelModal(ev);
        else if (ev.type === 'rent' && !ev.paused && ev.ownerId != null) await showRentTransfer(ev);
      }
    } finally {
      ui.transient = false;
    }
  }

  /* =========================================================
   * 模态框基础
   * ========================================================= */

  function isModalOpen() {
    return !document.getElementById('modalRoot').classList.contains('hidden');
  }

  function modalLabel(type) {
    return {
      purchase: '拿下封地', auction: '公开竞拍', debt: '筹措军资', gameover: '天下大势',
      assets: '势力经营', trade: '发起结盟', property: '封地档案', rules: '争霸规则',
      about: '关于本作', card: '抽取锦囊', wheel: '天命轮', rent: '支付租金', confirm: '确认操作'
    }[type] || '对话框';
  }

  function openModal(opts) {
    const root = document.getElementById('modalRoot');
    ui.modalType = opts.type;
    ui.modalDismissible = !!opts.dismissible;
    ui.modalOnDismiss = opts.onDismiss || null;
    root.classList.remove('hidden', 'is-closing');
    root.classList.add('is-open');
    root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    const classes = ['modal'];
    if (opts.className) classes.push(opts.className);
    if (opts.dismissible) classes.push('modal--dismissible');
    const closeBtn = opts.dismissible
      ? `<button class="modal-close" type="button" data-modal-close aria-label="关闭">${icon('close')}</button>`
      : '';
    const style = opts.animate === false ? ' style="animation:none"' : '';
    root.innerHTML = `<div class="${classes.join(' ')}" role="dialog" aria-modal="true" aria-label="${escapeHtml(opts.label || modalLabel(opts.type))}"${style}>${closeBtn}${opts.html}</div>`;
    const modal = root.firstElementChild;
    const close = modal.querySelector('[data-modal-close]');
    if (close) close.addEventListener('click', dismissModal);
    if (typeof opts.onMount === 'function') opts.onMount(modal);
    if (opts.focus !== false) {
      const auto = $$('[data-autofocus], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([data-modal-close])', modal)
        .find((el) => !el.disabled && el.offsetParent !== null) || modal.querySelector('[data-modal-close]');
      if (auto) {
        window.requestAnimationFrame(() => {
          try { auto.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
        });
      }
    }
    return modal;
  }

  function closeModal() {
    const root = document.getElementById('modalRoot');
    if (!root) return;
    root.classList.add('hidden');
    root.classList.remove('is-open', 'is-closing');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    ui.modalType = null;
    ui.modalDismissible = false;
    ui.modalOnDismiss = null;
    document.body.classList.remove('modal-open');
  }

  function dismissModal() {
    if (!ui.modalDismissible || !isModalOpen()) return;
    const callback = ui.modalOnDismiss;
    closeModal();
    if (callback) callback();
  }

  function modalScrollTop() {
    const modal = document.querySelector('#modalRoot .modal');
    return modal ? modal.scrollTop : 0;
  }

  function applyModalScroll(top) {
    const modal = document.querySelector('#modalRoot .modal');
    if (modal) modal.scrollTop = top;
  }

  function toast(message, tone) {
    const root = document.getElementById('toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast${tone === 'bad' ? ' toast--bad' : tone === 'good' ? ' toast--good' : ''}`;
    el.textContent = prettyText(message);
    root.appendChild(el);
    window.setTimeout(() => {
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 240);
    }, 2600);
  }

  function syncStageModals() {
    if (ui.busy || ui.transient) return;
    if (!engine.state || ui.screen !== 'game') return;
    const stage = engine.state.stage;
    if (stage === 'await_purchase') {
      if (ui.modalType !== 'purchase') openPurchaseModal();
      return;
    }
    if (stage === 'await_auction') {
      if (ui.modalType !== 'auction') openAuctionModal();
      return;
    }
    if (stage === 'await_debt') {
      if (ui.modalType !== 'debt') openDebtModal();
      return;
    }
    if (stage === 'gameover' || engine.state.phase === 'gameover') {
      if (ui.modalType !== 'gameover') openResultModal();
      return;
    }
    if (ui.modalType && STAGE_MODALS.includes(ui.modalType)) {
      closeModal();
    }
  }

  function handleGlobalKeydown(ev) {
    const root = document.getElementById('modalRoot');
    const modalOpen = root && !root.classList.contains('hidden');
    if (modalOpen) {
      if (ev.key === 'Escape') {
        if (ui.modalDismissible) {
          ev.preventDefault();
          dismissModal();
        }
        return;
      }
      if (ev.key === 'Tab') {
        const modal = root.querySelector('.modal');
        if (!modal) return;
        const focusable = $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', modal).filter((el) => el.offsetParent !== null);
        if (focusable.length === 0) { ev.preventDefault(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!modal.contains(document.activeElement)) {
          ev.preventDefault();
          first.focus();
        } else if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (ui.screen !== 'game') return;
    const target = ev.target;
    const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable)) return;
    if (target && target.closest && target.closest('button, a')) return;
    if (ev.code === 'Space' || ev.key === ' ') {
      ev.preventDefault();
      primaryAction();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      primaryAction();
    }
  }

  /* =========================================================
   * 启动
   * ========================================================= */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  /* =========================================================
   * 封地 / 格子信息组件
   * ========================================================= */

  function rentRow(label, value, cls) {
    return `<div class="rent-row ${cls || ''}"><span class="rent-label">${escapeHtml(label)}</span><span class="rent-value">${escapeHtml(value)}</span></div>`;
  }

  function rentTableHtml(tile) {
    const ts = engine.state.tiles[tile.id];
    const owner = ts.owner == null ? null : engine.player(ts.owner);
    const active = !!owner && !ts.mortgaged;
    let rows = '';
    if (tile.type === 'city') {
      const full = !!owner && engine.ownsGroup(owner.id, tile.group);
      rows += rentRow('基础租金', fmtMoney(tile.rent[0]), active && ts.houses === 0 && !full ? 'is-active' : '');
      rows += rentRow('同州双倍租金', fmtMoney(tile.rent[0] * 2), `is-double${active && ts.houses === 0 && full ? ' is-active' : ''}`);
      for (let level = 1; level <= 4; level += 1) {
        rows += rentRow(`${level} 座营寨`, fmtMoney(tile.rent[level]), active && ts.houses === level ? 'is-active' : '');
      }
      rows += rentRow('主城（5 座营寨）', fmtMoney(tile.rent[5]), active && ts.houses === 5 ? 'is-active' : '');
      if (ts.mortgaged) {
        rows = `<div class="rent-row"><span class="rent-label">当前状态</span><span class="rent-value" style="color:#f3b5aa">已质押，不收租</span></div>` + rows;
      }
    } else if (tile.type === 'transport') {
      const count = owner
        ? DATA.tiles.filter((t) => t.type === 'transport' && engine.state.tiles[t.id].owner === owner.id).length
        : 0;
      for (let n = 1; n <= 4; n += 1) {
        rows += rentRow(`拥有 ${n} 座关隘`, fmtMoney(DATA.rules.transportRent[n - 1]), active && count === n ? 'is-active' : '');
      }
    } else if (tile.type === 'utility') {
      const count = owner
        ? DATA.tiles.filter((t) => t.type === 'utility' && engine.state.tiles[t.id].owner === owner.id).length
        : 0;
      rows += rentRow('拥有 1 座产业', `骰子点数 × ${DATA.rules.utilityMultiplier[0]}`, active && count === 1 ? 'is-active' : '');
      rows += rentRow('拥有 2 座产业', `骰子点数 × ${DATA.rules.utilityMultiplier[1]}`, active && count >= 2 ? 'is-active' : '');
    }
    return `<div class="rent-table">${rows}</div>`;
  }

  function propertyHeroHtml(tile) {
    const group = tile.group ? GROUP_BY_ID[tile.group] : null;
    const subtitle = tile.type === 'city'
      ? group.name
      : tile.type === 'transport' ? '关隘'
        : tile.type === 'utility' ? '产业'
          : (tile.subtitle || '');
    return `<div class="prop-hero" style="--band:${bandColor(tile)}">
      <div class="prop-band"></div>
      <div class="prop-hero-inner">
        <div class="prop-title-row">
          <span class="prop-glyph">${icon(tileGlyph(tile))}</span>
          <div>
            <div class="prop-name">${escapeHtml(tile.name)}</div>
            <div class="prop-sub">${escapeHtml(subtitle)}</div>
          </div>
        </div>
        <div class="prop-price">${fmtMoney(tile.price)}<small>价格</small></div>
      </div>
    </div>`;
  }

  function propertyMetaHtml(tile) {
    const ts = engine.state.tiles[tile.id];
    const owner = ts.owner == null ? null : engine.player(ts.owner);
    const group = tile.group ? GROUP_BY_ID[tile.group] : null;
    const chips = [];
    if (group) chips.push(`<span class="prop-chip">${escapeHtml(group.name)}</span>`);
    if (tile.type === 'transport') chips.push('<span class="prop-chip">关隘</span>');
    if (tile.type === 'utility') chips.push('<span class="prop-chip">产业</span>');
    if (tile.type === 'city') chips.push(`<span class="prop-chip">营寨造价 <strong>${fmtMoney(tile.houseCost)}</strong></span>`);
    chips.push(`<span class="prop-chip">质押价 <strong>${fmtMoney(Math.floor(tile.price / 2))}</strong></span>`);
    chips.push(owner
      ? `<span class="prop-chip"><span class="owner-dot" style="--owner:${owner.color}"></span>城主 <strong>${escapeHtml(owner.name)}</strong></span>`
      : '<span class="prop-chip">城主 <strong>无主</strong></span>');
    if (tile.type === 'city') {
      const built = ts.houses >= DATA.rules.maxHouses ? '主城' : ts.houses > 0 ? `${ts.houses} 座营寨` : '未建';
      chips.push(`<span class="prop-chip">营寨 <strong>${built}</strong></span>`);
    }
    if (ts.mortgaged) chips.push('<span class="prop-chip">状态 <strong>已质押</strong></span>');
    return `<div class="prop-meta">${chips.join('')}</div>`;
  }

  function specialDescription(tile) {
    const s = engine.state;
    switch (tile.type) {
      case 'go':
        return `经过或停在起兵处，领取 ${fmtMoney(DATA.rules.goSalary)}。`;
      case 'jail':
        return `停在天牢时只是探监，不受影响。下狱的诸侯需要掷出双数、缴纳 ${fmtMoney(DATA.rules.jailBail)} 赎金或使用「免罪金牌」；连续 ${DATA.rules.jailMaxTurns} 次未掷出双数则自动获释，但本回合不再移动。`;
      case 'parking':
        if (s.settings.parkingJackpot) {
          return `本局已开启会盟赏金。目前赏金中有 ${fmtMoney(s.parkingPot)}；停在诸侯会盟即可全部领取。${fmtMoney(DATA.rules.luxuryTax)} 军饷与赋税会进入这里。`;
        }
        return '本局未开启会盟赏金。停在诸侯会盟只会稍作休息，赋税不会进入赏金。';
      case 'goToJail':
        return '直接进入天牢：不经过起兵处、不领取过路收入，本回合不再掷骰。';
      case 'chance':
        return `抽一张锦囊卡并立即执行。牌堆中还有 ${s.decks.chance.length} 张锦囊卡；用完后会自动重新洗牌。`;
      case 'fortune':
        return `抽一张天命卡并立即执行。牌堆中还有 ${s.decks.fortune.length} 张天命卡；用完后会自动重新洗牌。`;
      case 'wheel':
        return '转动 12 格「天命轮」，并按指针指向的结果执行：可能获得或失去军资、免费加建、免费赎回，甚至直接下狱。';
      case 'tax': {
        if (tile.taxType === 'income') {
          return `缴纳当前军资的 ${Math.round(DATA.rules.incomeTaxRate * 100)}%（四舍五入到百位）。${s.settings.parkingJackpot ? '本局开启会盟赏金，赋税会进入赏金。' : '本局未开启会盟赏金，赋税归府库。'}`;
        }
        return `缴纳军饷 ${fmtMoney(DATA.rules.luxuryTax)}。${s.settings.parkingJackpot ? '本局开启会盟赏金，赋税会进入赏金。' : '本局未开启会盟赏金，赋税归府库。'}`;
      }
      default:
        return tile.subtitle || '';
    }
  }

  /* =========================================================
   * 拿下封地
   * ========================================================= */

  function openPurchaseModal() {
    const state = engine.state;
    const pending = state.pending;
    if (!pending || pending.type !== 'purchase') return;
    const tile = DATA.tiles[pending.tileId];
    const player = engine.player(pending.playerId);
    const after = player.cash - tile.price;
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('building')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">TAKE THE LAND</div>
          <h2 class="modal-title">要拿下这块封地吗？</h2>
          <div class="modal-subtitle">${escapeHtml(player.name)} 兵临无主封地，立即拿下或让它进入公开竞拍。</div>
        </div>
      </div>
      <div class="modal-body">
        ${propertyHeroHtml(tile)}
        ${rentTableHtml(tile)}
        <div class="buy-summary">
          <span>拿下后剩余军资</span>
          <strong>${fmtMoney(after)}</strong>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-buy data-autofocus ${player.cash < tile.price ? 'disabled' : ''}>拿下 · ${fmtMoney(tile.price)}</button>
          <button type="button" class="btn btn-ghost" data-auction>放弃并进入竞拍</button>
        </div>
        <p class="modal-note">放弃后进入<strong>公开竞拍</strong>：所有诸侯（包括你）轮流出价，价高者得。</p>
      </div>`;
    openModal({
      type: 'purchase',
      className: 'modal--medium',
      dismissible: false,
      label: `拿下 ${tile.name}`,
      html,
      onMount(modal) {
        const buyBtn = modal.querySelector('[data-buy]');
        const auctionBtn = modal.querySelector('[data-auction]');
        if (buyBtn) {
          buyBtn.addEventListener('click', () => {
            try {
              engine.buyProperty();
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            Sound.cash();
            closeModal();
            renderAll();
            syncStageModals();
            saveGame();
          });
        }
        if (auctionBtn) {
          auctionBtn.addEventListener('click', () => {
            try {
              engine.declinePurchase();
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            renderAll();
            syncStageModals();
            saveGame();
          });
        }
      }
    });
  }

  /* =========================================================
   * 公开竞拍
   * ========================================================= */

  function openAuctionModal(opts) {
    const options = opts || {};
    const state = engine.state;
    const auction = state.pending;
    if (!auction || auction.type !== 'auction') return;
    const tile = DATA.tiles[auction.tileId];
    const highBidder = auction.highBidder == null ? null : engine.player(auction.highBidder);
    const current = engine.player(auction.currentBidder);
    const minimum = auction.highBid > 0 ? auction.highBid + DATA.rules.auctionStep : auction.startBid;
    const amounts = [minimum];
    if (auction.highBid > 0) {
      amounts.push(auction.highBid + 500, auction.highBid + 1000);
    } else {
      amounts.push(auction.startBid + 500, auction.startBid + 1000);
    }
    const quickAmounts = Array.from(new Set(amounts)).sort((a, b) => a - b);
    const canBid = current.cash >= minimum;
    const chips = auction.order.map((id) => {
      const p = engine.player(id);
      let status = '等待';
      let cls = '';
      if (auction.highBidder === id) { status = '领先'; cls = 'is-high'; }
      else if (auction.passed.includes(id)) { status = '已放弃'; cls = 'is-passed'; }
      else if (auction.currentBidder === id) { status = '出价中'; cls = 'is-current'; }
      return `<span class="auction-player-chip ${cls}" style="--pcolor:${p.color}">
        <span class="tiny-dot">${escapeHtml(p.token)}</span>${escapeHtml(p.name)} · ${status}
      </span>`;
    }).join('');
    const quickHtml = quickAmounts.map((amount, index) => `
      <button type="button" class="btn ${index === 0 ? 'btn-primary' : 'btn-ghost'} btn-sm" data-bid="${amount}" ${canBid && amount <= current.cash ? '' : 'disabled'}>出价 ${fmtMoney(amount)}</button>
    `).join('');
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('hammer')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">OPEN BIDDING</div>
          <h2 class="modal-title">公开竞拍 · ${escapeHtml(tile.name)}</h2>
          <div class="modal-subtitle">所有诸侯轮流出价。放弃后不能再次出价，最后领先者获得封地。</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="auction-property" style="--band:${bandColor(tile)}">
          <span class="prop-glyph">${icon(tileGlyph(tile))}</span>
          <div>
            <div class="auction-property-name">${escapeHtml(tile.name)}</div>
            <div class="auction-property-sub">${escapeHtml(tile.type === 'city' ? GROUP_BY_ID[tile.group].name : tile.subtitle || '')} · 每次加价 ${fmtMoney(DATA.rules.auctionStep)}</div>
          </div>
          <div class="auction-property-price">${fmtMoney(auction.highBid || auction.startBid)}<small>${auction.highBid ? '当前最高价' : '起拍价'}</small></div>
        </div>
        <div class="auction-stage">
          <div class="auction-bid-panel">
            <div class="auction-bid-label">最高出价</div>
            <div class="auction-high-bid">${auction.highBid ? fmtMoney(auction.highBid) : '等待出价'}</div>
            <div class="auction-high-bidder">
              ${highBidder
                ? `<span class="mini-token" style="--pcolor:${highBidder.color}">${escapeHtml(highBidder.token)}</span><span>${escapeHtml(highBidder.name)} 领先</span>`
                : '<span>还没有人出价</span>'}
            </div>
          </div>
          <div class="auction-current">
            <div class="auction-current-head">
              <span class="mini-token" style="--pcolor:${current.color}">${escapeHtml(current.token)}</span>
              <span class="auction-current-name">${escapeHtml(current.name)}</span>
              <span class="auction-current-cash">${fmtMoney(current.cash)}</span>
            </div>
            <div class="auction-current-copy">
              ${canBid ? `轮到你出价，最低出价为 <strong>${fmtMoney(minimum)}</strong>。` : `军资不足最低出价 ${fmtMoney(minimum)}，只能放弃。`}
            </div>
            <div class="auction-quick-bids">${quickHtml}</div>
          </div>
        </div>
        <div class="auction-turns">${chips}</div>
        <div class="auction-rules-line">起拍价按封地价格的 10% 计算（四舍五入到百位，最低 ${fmtMoney(DATA.rules.auctionMinStart)}）。放弃出价后不可重新加入本场竞拍。</div>
        <div class="modal-actions">
          <button type="button" class="btn btn-quiet" data-pass>放弃出价</button>
        </div>
      </div>`;
    openModal({
      type: 'auction',
      className: 'modal--wide',
      dismissible: false,
      label: '公开竞拍',
      html,
      animate: options.animate !== false,
      onMount(modal) {
        modal.querySelectorAll('[data-bid]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const amount = Number(btn.dataset.bid);
            try {
              engine.auctionBid(amount);
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            Sound.cash();
            renderAll();
            if (engine.state.stage === 'await_auction') {
              openAuctionModal({ animate: false });
            } else {
              closeModal();
              syncStageModals();
            }
            saveGame();
          });
        });
        const passBtn = modal.querySelector('[data-pass]');
        if (passBtn) {
          passBtn.addEventListener('click', () => {
            try {
              engine.auctionPass();
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            Sound.click();
            renderAll();
            if (engine.state.stage === 'await_auction') {
              openAuctionModal({ animate: false });
            } else {
              closeModal();
              syncStageModals();
            }
            saveGame();
          });
        }
      }
    });
  }

  /* =========================================================
   * 格子 / 封地档案
   * ========================================================= */

  function openPropertyModal(tileId) {
    const tile = DATA.tiles[tileId];
    if (!tile) return;
    const isProperty = ['city', 'transport', 'utility'].includes(tile.type);
    const title = isProperty ? '封地档案' : '九州图志';
    const subtitle = isProperty
      ? (tile.type === 'city' ? GROUP_BY_ID[tile.group].name : tile.type === 'transport' ? '关隘' : '产业')
      : '棋盘要略';
    let content = '';
    if (isProperty) {
      content = `${propertyHeroHtml(tile)}${rentTableHtml(tile)}${propertyMetaHtml(tile)}`;
    } else {
      content = `${propertyHeroHtml(tile)}<div class="modal-note">${escapeHtml(specialDescription(tile))}</div>`;
    }
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon(tileGlyph(tile))}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">${isProperty ? 'FIEF RECORD' : 'REALM RECORD'}</div>
          <h2 class="modal-title">${title} · ${escapeHtml(tile.name)}</h2>
          <div class="modal-subtitle">${escapeHtml(subtitle)}</div>
        </div>
      </div>
      <div class="modal-body">
        ${content}
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-close data-autofocus>关闭</button>
        </div>
      </div>`;
    openModal({
      type: 'property',
      className: 'modal--medium',
      dismissible: true,
      label: title,
      html,
      onMount(modal) {
        const close = modal.querySelector('[data-close]');
        if (close) close.addEventListener('click', closeModal);
      }
    });
  }

  /* =========================================================
   * 通用确认框
   * ========================================================= */

  function confirmDialog(opts) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(value);
      };
      const options = opts || {};
      const html = `
        <div class="modal-head">
          <div class="modal-icon ${options.danger ? 'is-tone-bad' : ''}">${icon(options.danger ? 'warning' : 'info')}</div>
          <div class="modal-head-copy">
            <div class="modal-kicker">${escapeHtml(options.kicker || 'CONFIRM')}</div>
            <h2 class="modal-title">${escapeHtml(options.title || '确认操作')}</h2>
          </div>
        </div>
        <div class="modal-body">
          <p class="modal-note" style="margin-top:0">${escapeHtml(options.text || '')}</p>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" data-cancel data-autofocus>${escapeHtml(options.cancelLabel || '取消')}</button>
            <button type="button" class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${escapeHtml(options.confirmLabel || '确定')}</button>
          </div>
        </div>`;
      openModal({
        type: 'confirm',
        className: 'modal--compact',
        dismissible: true,
        label: options.title || '确认操作',
        html,
        onDismiss() {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        },
        onMount(modal) {
          modal.querySelector('[data-confirm]').addEventListener('click', () => finish(true));
          modal.querySelector('[data-cancel]').addEventListener('click', () => finish(false));
        }
      });
    });
  }

  /* =========================================================
   * 规则说明
   * ========================================================= */

  /* 合规声明：大厅常驻一行 + 规则弹窗内联一段 + 「关于本作」完整版 */
  function creditNoteHtml() {
    return `<div class="credit-note">
      <strong>关于本作</strong>：这是基于经典地产交易类桌游规则制作的<strong>非商业、非官方</strong>网页原型，
      仅供私人试玩与学习展示。规则原型参考 Rento Fortune 及同类经典规则，
      Rento Fortune、大富翁等相关名称与商标归各自权利人所有；本作与其权利人无关联，亦未获授权。
    </div>`;
  }

  function openAboutModal() {
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('rules')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">ABOUT THIS PROTOTYPE</div>
          <h2 class="modal-title">关于本作 · 来源与授权</h2>
          <div class="modal-subtitle">群雄争霸 · 三国题材地产策略原型</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="modal-note">
          本作是基于经典地产交易类桌游规则制作的<strong>非商业、非官方</strong>网页原型，
          用于私人试玩、规则验证与学习展示；不是任何商业作品的官方版本。
        </div>
        <ul class="credit-list">
          <li><strong>规则来源</strong>：规则原型参考 Rento Fortune 及同类经典地产交易规则。Rento Fortune、大富翁等相关名称与商标归各自权利人所有；本作与其权利人无关联、未获授权，也未使用任何官方美术、Logo、UI 或角色造型。</li>
          <li><strong>原创资产</strong>：界面、棋盘、图标、文案与音效均由本项目原创生成（CSS / 内联 SVG / Web Audio 实时合成），不依赖外部图片、字体、音频、CDN 或第三方美术素材。</li>
          <li><strong>用途边界</strong>：不含账号、联网、内购、排行榜或任何商业服务；进度仅保存在本机浏览器 localStorage，不上传网络。</li>
          <li><strong>商业化边界</strong>：本作定位为非商业学习作品；若拟商业化发行、投稿参赛或进行 IP 改编，需另行完成名称与规则授权核查；若后续接入 AI 生成美术，需按平台要求标注 AI 生成内容。</li>
        </ul>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-close data-autofocus>明白</button>
        </div>
      </div>`;
    openModal({
      type: 'about',
      className: 'modal--medium',
      dismissible: true,
      label: '关于本作 · 来源与授权',
      html,
      onDismiss: syncStageModals,
      onMount(modal) {
        const close = modal.querySelector('[data-close]');
        if (close) close.addEventListener('click', dismissModal);
      }
    });
  }

  function ruleCard(iconName, title, body, wide) {
    return `<div class="rule-card${wide ? ' rule-card--wide' : ''}">
      <h3><span class="rule-ico">${icon(iconName)}</span>${title}</h3>${body}
    </div>`;
  }

  function openRulesModal() {
    const r = DATA.rules;
    const cards = [
      ruleCard('wheel', '起兵与回合', `<ul>
        <li>每位诸侯依次掷两颗骰子，按点数顺时针前进，落在什么格子就结算什么。</li>
        <li>经过或停在起兵处领取 <strong>${fmtMoney(r.goSalary)}</strong>；被押入天牢时不领取。</li>
        <li>掷出双数可再掷一次；连续三次双数则策马过急，直接押入天牢并结束回合。</li>
      </ul>`),
      ruleCard('building', '封地与租金', `<ul>
        ${engine.openingAuctionMode() === 'off' ? '' : `<li>${escapeHtml(engine.openingAuctionText())}</li>`}
        <li>落在无主封地可以按标价拿下；放弃后进入<strong>公开竞拍</strong>，所有诸侯都能出价。</li>
        <li>同一州域的城池分散在棋盘各处，彼此间隔较远，避免同州连片。</li>
        <li>起拍价为封地价格的 10%（四舍五入到百位，最低 ${fmtMoney(r.auctionMinStart)}），每次加价 ${fmtMoney(r.auctionStep)}。</li>
        <li>集齐同州且未筑营寨时，该州未筑封地的基础租金翻倍。</li>
        <li>关隘按拥有数量收租（${r.transportRent.map(fmtMoney).join(' / ')}）；粮仓、盐铁产业按骰子点数 ×${r.utilityMultiplier[0]}（1 处）或 ×${r.utilityMultiplier[1]}（2 处）。</li>
      </ul>`),
      ruleCard('house', '筑城与主城', `<ul>
        <li>必须集齐同州且该州没有质押封地才能营建；营寨须在同州内<strong>平均</strong>加筑。</li>
        <li>营寨造价从 ${fmtMoney(500)} 到 ${fmtMoney(2000)} 不等；第 5 座营寨为主城。</li>
        <li>棋盘格底部的五面小旌旗显示营寨层数；每筑一层点亮一面，满 5 面为主城金色满旗。</li>
        <li>拆除营寨按造价的一半回收，同样需要从营寨最多的封地开始拆除。</li>
      </ul>`),
      ruleCard('money', '质押、赎回与结盟', `<ul>
        <li>质押封地可获得价格的一半；赎回需支付质押金的 10% 利息。</li>
        <li>有营寨的同州封地不能质押或结盟，需先拆空营寨。</li>
        <li>你可以在自己的行动阶段与任意未覆灭诸侯结盟易地、交换封地与军资；对方接受后立即生效。</li>
      </ul>`),
      ruleCard('jail', '天牢', `<ul>
        <li>下狱后不能正常移动：可缴纳 <strong>${fmtMoney(r.jailBail)}</strong> 赎金、使用「免罪金牌」，或尝试掷出双数。</li>
        <li>掷出双数立即脱困并按点数移动，但不会因此再掷一次；未掷出双数则留在天牢。</li>
        <li>连续 ${r.jailMaxTurns} 次未掷出双数自动获释，但本回合不再移动。天牢中仍可经营封地与结盟。</li>
      </ul>`),
      ruleCard('coin', '赋税、军饷与会盟赏金', `<ul>
        <li>赋税为军资的 10%，四舍五入到百位；军饷固定 ${fmtMoney(r.luxuryTax)}。</li>
        <li>${r.defaultParkingJackpot ? '默认开启' : '可选开启'}“会盟赏金”：赋税与军饷进入赏金，停在诸侯会盟处即可领取全部赏金。</li>
        <li>关闭赏金时，赋税与军饷归府库，诸侯会盟处无赏金。开关在“群雄集结”的“进阶设置”中选择。</li>
      </ul>`),
      ruleCard('warning', '军资不足与覆灭', `<ul>
        <li>付不起租金、赋税或军饷时，必须先拆除营寨或质押封地筹款；筹足后才能支付。</li>
        <li>若无力或不愿支付，可宣告势力覆灭并退出对局：名下封地全部收归府库，剩余军资交给债主。</li>
        <li>最后一位没有覆灭的诸侯成为天下共主。</li>
      </ul>`),
      ruleCard('sparkle', '锦囊、天命与天命轮', `<ul>
        <li>锦囊与天命各有 14 张牌；牌堆用尽会自动重新洗牌。</li>
        <li>停在天命轮会转动 12 格转盘，可能获得赏金、被罚军资、免费赎地、筑城、济弱、会盟甚至下狱。</li>
        <li>牌与转盘可能改变你的位置，并触发新格子的结算。</li>
      </ul>`),
      ruleCard('parking', '本局设置', `<p>初始军资 <strong>${fmtMoney(engine.state ? engine.state.settings.startCash : r.startCash)}</strong> · 诸侯 <strong>${engine.state ? engine.state.players.length : ui.lobbyCount} 路</strong> · 会盟赏金 <strong>${engine.state ? (engine.state.settings.parkingJackpot ? '开启' : '关闭') : '大厅选择'}</strong>。首位诸侯先手。</p>`, true)
    ].join('');
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('rules')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">HOW TO PLAY</div>
          <h2 class="modal-title">争霸规则</h2>
          <div class="modal-subtitle">群雄争霸 · 三国题材地产策略原型</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="rules-layout">${cards}</div>
        <div class="shortcut-line">
          <span class="kbd">空格</span> / <span class="kbd">Enter</span> 执行主要操作
          <span class="kbd">Esc</span> 关闭可关闭的弹窗
          点击棋盘格子可查看封地档案
        </div>
        ${creditNoteHtml()}
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-close data-autofocus>明白</button>
        </div>
      </div>`;
    openModal({
      type: 'rules',
      className: 'modal--wide',
      dismissible: true,
      label: '争霸规则',
      html,
      onDismiss: syncStageModals,
      onMount(modal) {
        const close = modal.querySelector('[data-close]');
        if (close) close.addEventListener('click', dismissModal);
      }
    });
  }

  /* =========================================================
   * 欠款 / 覆灭
   * ========================================================= */

  function ownedTiles(playerId) {
    return DATA.tiles.filter((t) => engine.state.tiles[t.id].owner === playerId && engine.isPropertyTile(t.id));
  }

  function debtAssetRowHtml(playerId, tile) {
    const ts = engine.state.tiles[tile.id];
    const sell = tile.type === 'city' ? engine.sellInfo(playerId, tile.id) : { ok: false, reason: '', refund: 0 };
    const mortgage = engine.mortgageInfo(playerId, tile.id);
    const tags = [];
    if (tile.type === 'city') {
      if (ts.houses >= DATA.rules.maxHouses) tags.push('<span class="asset-tag asset-tag--built">主城</span>');
      else if (ts.houses > 0) tags.push(`<span class="asset-tag asset-tag--built">${ts.houses} 座营寨</span>`);
    }
    if (ts.mortgaged) tags.push('<span class="asset-tag asset-tag--mortgage">已质押</span>');
    const sub = [];
    if (tile.type === 'city') sub.push(ts.houses > 0 ? '拆除营寨按造价一半回收' : '尚未营建');
    sub.push(ts.mortgaged ? '已经质押，暂无更多变现空间' : `质押可筹 ${fmtMoney(Math.floor(tile.price / 2))}`);
    let actions = '';
    if (tile.type === 'city' && ts.houses > 0) {
      actions += `<button type="button" class="mini-btn mini-btn--gold" data-sell="${tile.id}" ${sell.ok ? '' : 'disabled'} title="${escapeHtml(sell.reason || '拆除一座营寨')}">拆营寨 +${fmtMoney(sell.refund)}</button>`;
    }
    if (!ts.mortgaged) {
      actions += `<button type="button" class="mini-btn" data-mortgage="${tile.id}" ${mortgage.ok ? '' : 'disabled'} title="${escapeHtml(mortgage.reason || '质押封地')}">质押 +${fmtMoney(mortgage.value)}</button>`;
    }
    return `<div class="asset-row">
      <span class="asset-row-info">
        <span class="asset-row-name">${escapeHtml(tile.name)} ${tags.join('')}</span>
        <span class="asset-row-sub">${escapeHtml(sub.join(' · '))}</span>
      </span>
      <span class="asset-row-actions">${actions || '<span class="asset-row-sub">暂无操作</span>'}</span>
    </div>`;
  }

  function liquidationAssetsHtml(playerId) {
    const owned = ownedTiles(playerId);
    if (owned.length === 0) {
      return '<div class="asset-empty">名下没有可变现的封地。<br>若无法筹足欠款，只能宣告覆灭。</div>';
    }
    return `<div class="debt-assets"><div class="asset-group" style="margin-top:0">${owned.map((tile) => debtAssetRowHtml(playerId, tile)).join('')}</div></div>`;
  }

  function openDebtModal(opts) {
    const options = opts || {};
    const state = engine.state;
    const debt = state.pending;
    if (!debt || debt.type !== 'debt') return;
    const player = engine.currentPlayer;
    const enough = player.cash >= debt.amount;
    const ratio = Math.min(100, Math.round((player.cash / debt.amount) * 100));
    const creditorText = typeof debt.creditor === 'number'
      ? `支付给 ${engine.player(debt.creditor).name}`
      : debt.pot ? '支付给府库 · 计入会盟赏金' : '支付给府库';
    const html = `
      <div class="modal-head">
        <div class="modal-icon is-tone-bad">${icon('warning')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">NEED PROVISIONS</div>
          <h2 class="modal-title">需要筹措军资</h2>
          <div class="modal-subtitle">${escapeHtml(player.name)} 的军资不足。拆除营寨或质押封地来筹款，筹足后即可支付。</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="debt-hero">
          <div class="debt-line">
            <div>
              <div class="debt-label">应付项目</div>
              <div class="debt-reason">${escapeHtml(debt.reason)}</div>
            </div>
            <div class="debt-amount">${fmtMoney(debt.amount)}</div>
          </div>
          <div class="debt-meter"><div class="debt-meter-fill" style="width:${ratio}%"></div></div>
          <div class="debt-meter-copy">
            <span>手头军资 <strong>${fmtMoney(player.cash)}</strong> / 需支付 ${fmtMoney(debt.amount)}</span>
            <span class="${enough ? 'is-ready' : ''}">${enough ? '已筹足，可以支付' : `还差 ${fmtMoney(debt.amount - player.cash)}`}</span>
          </div>
          <div class="debt-reason" style="margin-top:8px;color:var(--muted)">${escapeHtml(creditorText)}</div>
        </div>
        <div class="debt-section-title">可变现封地 <small>每次操作立即生效</small></div>
        ${liquidationAssetsHtml(player.id)}
        <div class="modal-note">
          拆除营寨按造价的一半回收；质押获得价格的一半。带营寨的同州封地需先清空营寨才能质押。
          筹足后点击“结清欠款”；若无力或不愿支付，将宣告覆灭并退出对局。
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-pay-debt ${enough ? '' : 'disabled'} data-autofocus>结清欠款 ${fmtMoney(debt.amount)}</button>
          <button type="button" class="btn btn-danger" data-bankrupt>宣告覆灭</button>
        </div>
      </div>`;
    openModal({
      type: 'debt',
      className: 'modal--medium',
      dismissible: false,
      label: '筹措军资',
      animate: options.animate !== false,
      html,
      focus: options.animate !== false,
      onMount(modal) {
        modal.querySelectorAll('[data-sell]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tileId = Number(btn.dataset.sell);
            const scroll = modalScrollTop();
            try {
              engine.sellBuilding(tileId);
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            Sound.cash();
            renderAll();
            openDebtModal({ animate: false });
            applyModalScroll(scroll);
            saveGame();
          });
        });
        modal.querySelectorAll('[data-mortgage]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tileId = Number(btn.dataset.mortgage);
            const scroll = modalScrollTop();
            try {
              engine.mortgage(tileId);
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            Sound.cash();
            renderAll();
            openDebtModal({ animate: false });
            applyModalScroll(scroll);
            saveGame();
          });
        });
        const payBtn = modal.querySelector('[data-pay-debt]');
        if (payBtn) {
          payBtn.addEventListener('click', () => {
            try {
              engine.payDebt();
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            Sound.cash();
            closeModal();
            renderAll();
            syncStageModals();
            saveGame();
          });
        }
        const bankBtn = modal.querySelector('[data-bankrupt]');
        if (bankBtn) {
          bankBtn.addEventListener('click', async () => {
            const confirmed = await confirmDialog({
              kicker: 'BANKRUPTCY',
              title: '确认宣告覆灭？',
              text: '覆灭后你将失去名下全部封地并退出对局，无法再行动。确认要宣告覆灭吗？',
              confirmLabel: '确认覆灭',
              cancelLabel: '再想想',
              danger: true
            });
            if (!confirmed) {
              syncStageModals();
              return;
            }
            try {
              engine.declareBankruptcy();
            } catch (err) {
              toast(err.message, 'bad');
              syncStageModals();
              return;
            }
            Sound.lose();
            closeModal();
            renderAll();
            syncStageModals();
            saveGame();
          });
        }
      }
    });
  }

  /* =========================================================
   * 势力经营
   * ========================================================= */

  function assetRowHtml(playerId, tile) {
    const ts = engine.state.tiles[tile.id];
    const player = engine.player(playerId);
    const tags = [];
    if (tile.type === 'city') {
      if (ts.houses >= DATA.rules.maxHouses) tags.push('<span class="asset-tag asset-tag--built">主城</span>');
      else if (ts.houses > 0) tags.push(`<span class="asset-tag asset-tag--built">${ts.houses} 座营寨</span>`);
    }
    if (ts.mortgaged) tags.push('<span class="asset-tag asset-tag--mortgage">已质押</span>');
    const sub = [];
    if (tile.type === 'city') {
      sub.push(ts.houses > 0 ? `当前 ${ts.houses >= DATA.rules.maxHouses ? '主城' : `${ts.houses} 座营寨`}` : `营寨造价 ${fmtMoney(tile.houseCost)}`);
    }
    if (ts.mortgaged) sub.push('赎回需付质押金 + 10% 利息');
    else sub.push(`质押可得 ${fmtMoney(Math.floor(tile.price / 2))}`);

    let actions = '';
    const build = engine.buildInfo(playerId, tile.id);
    const sell = engine.sellInfo(playerId, tile.id);
    const mortgage = engine.mortgageInfo(playerId, tile.id);
    const redeem = engine.redeemInfo(playerId, tile.id);
    if (ts.mortgaged) {
      const canRedeem = redeem.ok && player.cash >= redeem.cost;
      actions += `<button type="button" class="mini-btn mini-btn--gold" data-asset-action="redeem" data-tile="${tile.id}" ${canRedeem ? '' : 'disabled'} title="${escapeHtml(redeem.reason || (!canRedeem ? '军资不足' : '赎回封地'))}">赎回 -${fmtMoney(redeem.cost)}</button>`;
    } else {
      if (tile.type === 'city' && ts.houses < DATA.rules.maxHouses) {
        const label = ts.houses === 4 ? '筑主城' : '筑营';
        actions += `<button type="button" class="mini-btn mini-btn--gold" data-asset-action="build" data-tile="${tile.id}" ${build.ok ? '' : 'disabled'} title="${escapeHtml(build.reason || '加建一座营寨')}">${label} -${fmtMoney(build.cost)}</button>`;
      }
      if (tile.type === 'city' && ts.houses > 0) {
        actions += `<button type="button" class="mini-btn" data-asset-action="sell" data-tile="${tile.id}" ${sell.ok ? '' : 'disabled'} title="${escapeHtml(sell.reason || '拆除一座营寨')}">拆营寨 +${fmtMoney(sell.refund)}</button>`;
      }
      actions += `<button type="button" class="mini-btn" data-asset-action="mortgage" data-tile="${tile.id}" ${mortgage.ok ? '' : 'disabled'} title="${escapeHtml(mortgage.reason || '质押封地')}">质押 +${fmtMoney(mortgage.value)}</button>`;
    }
    return `<div class="asset-row">
      <span class="asset-row-info">
        <span class="asset-row-name">${escapeHtml(tile.name)} ${tags.join('')}</span>
        <span class="asset-row-sub">${escapeHtml(sub.join(' · '))}</span>
      </span>
      <span class="asset-row-actions">${actions}</span>
    </div>`;
  }

  function assetGroupsHtml(playerId) {
    let html = '';
    DATA.groups.forEach((group) => {
      const ids = engine.groupTileIds(group.id);
      const owned = ids.filter((id) => engine.state.tiles[id].owner === playerId);
      if (owned.length === 0) return;
      const complete = engine.ownsGroup(playerId, group.id);
      const hasMortgage = ids.some((id) => engine.state.tiles[id].mortgaged);
      let status = `${owned.length}/${ids.length} 块`;
      let statusCls = '';
      if (complete) {
        status = hasMortgage ? '已集齐 · 有质押' : '已集齐 · 可营建';
        statusCls = hasMortgage ? '' : ' is-complete';
      }
      html += `<div class="asset-group">
        <div class="asset-group-head" style="--gcolor:${group.color}">
          <span class="group-dot"></span>${escapeHtml(group.name)}
          <span class="asset-group-status${statusCls}">${status}</span>
        </div>
        ${owned.map((id) => assetRowHtml(playerId, DATA.tiles[id])).join('')}
      </div>`;
    });
    const utilities = ownedTiles(playerId).filter((t) => t.type !== 'city');
    if (utilities.length > 0) {
      html += `<div class="asset-group">
        <div class="asset-group-head" style="--gcolor:#3f8f82">
          <span class="group-dot"></span>关隘与产业
          <span class="asset-group-status">${utilities.length} 处</span>
        </div>
        ${utilities.map((t) => assetRowHtml(playerId, t)).join('')}
      </div>`;
    }
    return html;
  }

  function openAssetsModal(opts) {
    const options = opts || {};
    if (!engine.state || engine.state.phase !== 'playing') return;
    if (!MANAGE_STAGES.includes(engine.state.stage)) return;
    const player = engine.currentPlayer;
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('building')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">DOMAINS</div>
          <h2 class="modal-title">势力经营</h2>
          <div class="modal-subtitle">${escapeHtml(player.name)} · 总身家 ${fmtMoney(engine.netWorth(player.id))}</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="asset-summary"><span>当前军资</span><strong>${fmtMoney(player.cash)}</strong></div>
        ${assetGroupsHtml(player.id) || '<div class="asset-empty">你还没有封地。<br>落在无主封地上时拿下它，或通过竞拍、结盟获得。</div>'}
        <p class="asset-help">营建需要集齐整个同州，且该组封地全部未质押；同州内必须平均营建。第 5 座营寨为主城。拆除营寨按造价一半回收，拆除顺序同样需要平均。</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-close>完成</button>
        </div>
      </div>`;
    openModal({
      type: 'assets',
      className: 'modal--medium',
      dismissible: true,
      label: '势力经营',
      animate: options.animate !== false,
      html,
      focus: options.animate !== false,
      onMount(modal) {
        const close = modal.querySelector('[data-close]');
        if (close) close.addEventListener('click', closeModal);
        modal.querySelectorAll('[data-asset-action]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const action = btn.dataset.assetAction;
            const tileId = Number(btn.dataset.tile);
            const scroll = modalScrollTop();
            try {
              if (action === 'build') engine.build(tileId);
              else if (action === 'sell') engine.sellBuilding(tileId);
              else if (action === 'mortgage') engine.mortgage(tileId);
              else if (action === 'redeem') engine.redeem(tileId);
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            if (action === 'build') Sound.build();
            else if (action === 'redeem' || action === 'mortgage') Sound.pay();
            else Sound.cash();
            renderAll();
            openAssetsModal({ animate: false });
            applyModalScroll(scroll);
            saveGame();
          });
        });
      }
    });
  }

  /* =========================================================
   * 诸侯结盟
   * ========================================================= */

  function tradeableOptionsHtml(ownerId, inputName) {
    const owned = ownedTiles(ownerId);
    if (owned.length === 0) return '<div class="trade-empty">没有可用于结盟的封地。</div>';
    return owned.map((tile) => {
      const ts = engine.state.tiles[tile.id];
      const canTrade = engine.canTradeTile(tile.id);
      let tag = fmtMoney(tile.price);
      if (ts.mortgaged) tag = '质押中';
      else if (!canTrade) tag = '带营寨不可结盟';
      return `<label class="trade-option ${canTrade ? '' : 'is-disabled'}">
        <input type="checkbox" name="${inputName}" value="${tile.id}" ${canTrade ? '' : 'disabled'}>
        <span style="width:9px;height:9px;border-radius:3px;background:${bandColor(tile)};flex:0 0 auto"></span>
        <span class="trade-opt-name">${escapeHtml(tile.name)}</span>
        <span class="trade-opt-tag">${escapeHtml(tag)}</span>
      </label>`;
    }).join('');
  }

  function quoteItemsHtml(ids, cash) {
    let html = '';
    ids.forEach((id) => {
      const tile = DATA.tiles[id];
      if (!tile) return;
      html += `<span class="trade-quote-item"><span style="width:9px;height:9px;border-radius:3px;background:${bandColor(tile)};flex:0 0 auto"></span>${escapeHtml(tile.name)}</span>`;
    });
    if (cash > 0) html += `<span class="trade-quote-item is-cash">${fmtMoney(cash)}</span>`;
    return html || '<span class="trade-quote-empty">无</span>';
  }

  function openTradeFlow() {
    if (!engine.state || engine.state.phase !== 'playing') return;
    if (!MANAGE_STAGES.includes(engine.state.stage)) {
      toast('请先完成当前操作，再发起结盟。', 'bad');
      return;
    }
    if (engine.aliveCount() < 2) {
      toast('没有其他可结盟的诸侯。', 'bad');
      return;
    }
    ui.trade = { step: 'compose', partnerId: null, proposal: null };
    openTradeModal();
  }

  function openTradeModal(opts) {
    const options = opts || {};
    const trade = ui.trade;
    if (!trade) return;
    const player = engine.currentPlayer;

    if (trade.step === 'handoff' || trade.step === 'quote') {
      const partner = engine.player(trade.partnerId);
      const proposal = trade.proposal;
      if (!partner || !proposal) {
        closeModal();
        ui.trade = null;
        return;
      }
      if (trade.step === 'handoff') {
        const html = `
          <div class="modal-head">
            <div class="modal-icon">${icon('swap')}</div>
            <div class="modal-head-copy">
              <div class="modal-kicker">PASS THE DEVICE</div>
              <h2 class="modal-title">请把设备交给 ${escapeHtml(partner.name)}</h2>
              <div class="modal-subtitle">${escapeHtml(player.name)} 已经发出结盟书。</div>
            </div>
          </div>
          <div class="modal-body">
            <div class="handoff">
              <div class="handoff-icon">${icon('lock')}</div>
              <div class="handoff-title">${escapeHtml(partner.name)}，有一份盟书等你确认</div>
              <div class="handoff-text">请确认设备已交到 ${escapeHtml(partner.name)} 手中，再打开盟书内容。</div>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn btn-primary" data-trade-view data-autofocus>让 ${escapeHtml(partner.name)} 查看盟书</button>
              <button type="button" class="btn btn-quiet" data-trade-cancel>取消结盟</button>
            </div>
          </div>`;
        openModal({
          type: 'trade', className: 'modal--medium', dismissible: true, label: '结盟书', animate: options.animate !== false, html,
          onMount(modal) {
            modal.querySelector('[data-trade-view]').addEventListener('click', () => {
              if (!ui.trade) return;
              ui.trade.step = 'quote';
              openTradeModal({ animate: false });
            });
            modal.querySelector('[data-trade-cancel]').addEventListener('click', () => {
              closeModal();
              ui.trade = null;
            });
          }
        });
        return;
      }
      const html = `
        <div class="modal-head">
          <div class="modal-icon">${icon('swap')}</div>
          <div class="modal-head-copy">
            <div class="modal-kicker">TRADE PROPOSAL</div>
            <h2 class="modal-title">${escapeHtml(partner.name)}，请确认盟书</h2>
            <div class="modal-subtitle">盟书来自 ${escapeHtml(player.name)}。接受后结盟立即生效。</div>
          </div>
        </div>
        <div class="modal-body">
          <div class="trade-quote">
            <div class="trade-quote-side">
              <h4>你将获得</h4>
              <div class="trade-quote-items">${quoteItemsHtml(proposal.giveTileIds, proposal.giveCash)}</div>
            </div>
            <div class="trade-quote-side">
              <h4>你将付出</h4>
              <div class="trade-quote-items">${quoteItemsHtml(proposal.getTileIds, proposal.getCash)}</div>
            </div>
          </div>
          <p class="modal-note">请确认封地、军资与方向无误。盟书被接受后不可撤销；拒绝后，发起方需要重新发起结盟。</p>
          <div class="modal-actions">
            <button type="button" class="btn btn-primary" data-trade-accept data-autofocus>接受结盟</button>
            <button type="button" class="btn btn-ghost" data-trade-reject>拒绝</button>
          </div>
        </div>`;
      openModal({
        type: 'trade', className: 'modal--medium', dismissible: true, label: '结盟书', animate: options.animate !== false, html,
        onMount(modal) {
          modal.querySelector('[data-trade-accept]').addEventListener('click', () => {
            const partnerId = ui.trade.partnerId;
            const proposal = ui.trade.proposal;
            try {
              engine.trade(partnerId, proposal);
            } catch (err) {
              toast(err.message, 'bad');
              return;
            }
            closeModal();
            ui.trade = null;
            Sound.cash();
            renderAll();
            syncStageModals();
            saveGame();
            toast('结盟达成。', 'good');
          });
          modal.querySelector('[data-trade-reject]').addEventListener('click', () => {
            closeModal();
            ui.trade = null;
            toast(`${partner.name} 拒绝了这笔结盟。`, 'bad');
          });
        }
      });
      return;
    }

    const partner = trade.partnerId == null ? null : engine.player(trade.partnerId);
    const partners = engine.activePlayers().filter((p) => p.id !== player.id);
    const partnersHtml = partners.map((p) => `<button type="button" class="trade-partner ${partner && partner.id === p.id ? 'is-selected' : ''}" data-partner="${p.id}" style="--pcolor:${p.color}">
        <span class="mini-token">${escapeHtml(p.token)}</span>${escapeHtml(p.name)}
      </button>`).join('');
    let bodyHtml = '';
    if (partner) {
      bodyHtml = `
        <div class="trade-grid">
          <div class="trade-col">
            <div class="trade-col-head">你出让 <span>${escapeHtml(player.name)} · ${fmtMoney(player.cash)}</span></div>
            <div class="trade-list">${tradeableOptionsHtml(player.id, 'tradeGive')}</div>
            <div class="trade-cash"><label for="tradeGiveCash">支付军资</label><input id="tradeGiveCash" type="number" min="0" step="100" value="0" inputmode="numeric" aria-label="你支付的军资"></div>
          </div>
          <div class="trade-col">
            <div class="trade-col-head">${escapeHtml(partner.name)} 出让 <span>${fmtMoney(partner.cash)}</span></div>
            <div class="trade-list">${tradeableOptionsHtml(partner.id, 'tradeGet')}</div>
            <div class="trade-cash"><label for="tradeGetCash">支付军资</label><input id="tradeGetCash" type="number" min="0" step="100" value="0" inputmode="numeric" aria-label="对方支付的军资"></div>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-trade-send>发出盟书</button>
          <button type="button" class="btn btn-quiet" data-trade-cancel>取消</button>
        </div>
        <p class="modal-note">带营寨的同州封地不可结盟；已质押封地可以结盟，质押状态随封地转移。结盟内容不能为空。</p>`;
    } else {
      bodyHtml = `<div class="asset-empty" style="margin-top:12px">先选择一位对手，再挑选双方愿意交换的封地与军资。</div>
        <div class="modal-actions"><button type="button" class="btn btn-quiet" data-trade-cancel>取消</button></div>`;
    }
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('swap')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">TRADE OFFER</div>
          <h2 class="modal-title">发起结盟${partner ? ` · 与 ${escapeHtml(partner.name)}` : ''}</h2>
          <div class="modal-subtitle">双方可以交换封地与军资。发出后由对方确认；对方拒绝则结盟取消。</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="section-title">结盟对象 <small>点击切换对象</small></div>
        <div class="trade-partners">${partnersHtml}</div>
        ${bodyHtml}
      </div>`;
    openModal({
      type: 'trade',
      className: 'modal--medium',
      dismissible: true,
      label: '发起结盟',
      animate: options.animate !== false,
      html,
      onMount(modal) {
        modal.querySelectorAll('[data-partner]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!ui.trade) return;
            ui.trade.partnerId = Number(btn.dataset.partner);
            ui.trade.step = 'compose';
            ui.trade.proposal = null;
            openTradeModal({ animate: false });
          });
        });
        const cancelBtn = modal.querySelector('[data-trade-cancel]');
        if (cancelBtn) {
          cancelBtn.addEventListener('click', () => {
            closeModal();
            ui.trade = null;
          });
        }
        const sendBtn = modal.querySelector('[data-trade-send]');
        if (sendBtn) {
          sendBtn.addEventListener('click', () => {
            if (!ui.trade || ui.trade.partnerId == null) return;
            const giveIds = $$('input[name="tradeGive"]:checked', modal).map((i) => Number(i.value));
            const getIds = $$('input[name="tradeGet"]:checked', modal).map((i) => Number(i.value));
            const giveInput = modal.querySelector('#tradeGiveCash');
            const getInput = modal.querySelector('#tradeGetCash');
            const giveCash = Math.max(0, Math.round(Number(giveInput ? giveInput.value : 0) || 0));
            const getCash = Math.max(0, Math.round(Number(getInput ? getInput.value : 0) || 0));
            const check = engine.validateTrade(ui.trade.partnerId, {
              giveTileIds: giveIds, getTileIds: getIds, giveCash, getCash
            });
            if (!check.ok) {
              toast(check.reason, 'bad');
              return;
            }
            ui.trade.proposal = {
              giveTileIds: check.giveTileIds,
              getTileIds: check.getTileIds,
              giveCash: check.giveCash,
              getCash: check.getCash
            };
            ui.trade.step = 'handoff';
            openTradeModal({ animate: false });
          });
        }
      }
    });
  }

  /* =========================================================
   * 租金转移
   * ========================================================= */

  function tweenRentCash(el, from, to, instant) {
    if (!el) return;
    if (instant || from === to) {
      el.textContent = fmtMoney(to);
      return;
    }
    const start = performance.now();
    const duration = 650;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      el.textContent = fmtMoney(Math.round(from + (to - from) * t));
      if (t < 1) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }

  function animateRentCoins(modal, payerEl, ownerEl, instant) {
    if (instant || !payerEl || !ownerEl) return;
    const layer = document.createElement('div');
    layer.className = 'rent-coin-layer';
    modal.appendChild(layer);
    const layerRect = layer.getBoundingClientRect();
    const from = payerEl.getBoundingClientRect();
    const to = ownerEl.getBoundingClientRect();
    const size = 18;
    const startX = from.left + from.width / 2 - layerRect.left;
    const startY = from.top + from.height / 2 - layerRect.top;
    const endX = to.left + to.width / 2 - layerRect.left;
    const endY = to.top + to.height / 2 - layerRect.top;
    const dx = endX - startX;
    const dy = endY - startY;
    for (let i = 0; i < 5; i += 1) {
      const coin = document.createElement('span');
      coin.className = 'rent-coin';
      coin.style.left = `${startX - size / 2}px`;
      coin.style.top = `${startY - size / 2}px`;
      layer.appendChild(coin);
      if (typeof coin.animate === 'function') {
        const lift = 42 + i * 7;
        coin.animate([
          { transform: 'translate(0, 0) scale(0.55)', opacity: 0, offset: 0 },
          { transform: `translate(${dx * 0.16}px, ${-lift}px) scale(1)`, opacity: 1, offset: 0.24 },
          { transform: `translate(${dx * 0.62}px, ${dy * 0.35 - lift * 1.15}px) scale(1)`, opacity: 1, offset: 0.62 },
          { transform: `translate(${dx}px, ${dy}px) scale(0.7)`, opacity: 0, offset: 1 }
        ], {
          duration: 640 + i * 40,
          delay: i * 55,
          easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
          fill: 'forwards'
        });
      }
    }
  }

  function showRentTransfer(ev) {
    return new Promise((resolve) => {
      const payer = engine.player(ev.playerId);
      const owner = engine.player(ev.ownerId);
      const tile = DATA.tiles[ev.tileId];
      if (!payer || !owner || !tile) {
        resolve();
        return;
      }
      const amount = Number(ev.amount) || 0;
      const payerBefore = Number.isFinite(ev.payerCashBefore) ? ev.payerCashBefore : payer.cash + amount;
      const payerAfter = Number.isFinite(ev.payerCashAfter) ? ev.payerCashAfter : payer.cash;
      const ownerBefore = Number.isFinite(ev.ownerCashBefore) ? ev.ownerCashBefore : Math.max(0, owner.cash - amount);
      const ownerAfter = Number.isFinite(ev.ownerCashAfter) ? ev.ownerCashAfter : owner.cash;
      const role = tile.type === 'city' ? '城主' : tile.type === 'transport' ? '关隘之主' : '产业之主';
      const html = `
        <div class="modal-head">
          <div class="modal-icon">${icon('coin')}</div>
          <div class="modal-head-copy">
            <div class="modal-kicker">RENT TRANSFER</div>
            <h2 class="modal-title">支付租金</h2>
            <div class="modal-subtitle">${escapeHtml(payer.name)} 向 ${escapeHtml(owner.name)} 支付【${escapeHtml(tile.name)}】租金</div>
          </div>
        </div>
        <div class="modal-body">
          <div class="rent-transfer">
            <div class="rent-party rent-party--payer" style="--pcolor:${payer.color}">
              <span class="rent-party-token">${escapeHtml(payer.token)}</span>
              <div class="rent-party-info">
                <span class="rent-party-role">支付方</span>
                <span class="rent-party-name">${escapeHtml(payer.name)}</span>
                <span class="rent-party-cash" data-rent-cash="payer">${fmtMoney(payerBefore)}</span>
              </div>
            </div>
            <div class="rent-transfer-core">
              <span class="rent-transfer-arrow">${icon('arrowRight')}</span>
              <strong class="rent-transfer-amount">${fmtMoney(amount)}</strong>
              <span class="rent-transfer-label">租金</span>
            </div>
            <div class="rent-party rent-party--owner" style="--pcolor:${owner.color}">
              <span class="rent-party-token">${escapeHtml(owner.token)}</span>
              <div class="rent-party-info">
                <span class="rent-party-role">${role}</span>
                <span class="rent-party-name">${escapeHtml(owner.name)}</span>
                <span class="rent-party-cash" data-rent-cash="owner">${fmtMoney(ownerBefore)}</span>
              </div>
            </div>
          </div>
          <p class="modal-note">军资将从 ${escapeHtml(payer.name)} 转给 ${escapeHtml(owner.name)}。点击「支付租金」完成转移后即可继续本回合。</p>
          <div class="modal-actions">
            <button type="button" class="btn btn-primary" data-pay-rent data-autofocus>支付 ${fmtMoney(amount)}</button>
          </div>
        </div>`;
      openModal({
        type: 'rent',
        className: 'modal--medium',
        dismissible: false,
        label: '支付租金',
        html,
        onMount(modal) {
          const payBtn = modal.querySelector('[data-pay-rent]');
          if (!payBtn) {
            resolve();
            return;
          }
          payBtn.addEventListener('click', async () => {
            if (payBtn.disabled) return;
            payBtn.disabled = true;
            payBtn.textContent = '军资转移中…';
            modal.classList.add('is-paying');
            Sound.pay();
            const reduce = prefersReducedMotion();
            const payerToken = modal.querySelector('.rent-party--payer .rent-party-token');
            const ownerToken = modal.querySelector('.rent-party--owner .rent-party-token');
            animateRentCoins(modal, payerToken, ownerToken, reduce);
            tweenRentCash(modal.querySelector('[data-rent-cash="payer"]'), payerBefore, payerAfter, reduce);
            tweenRentCash(modal.querySelector('[data-rent-cash="owner"]'), ownerBefore, ownerAfter, reduce);
            await delay(reduce ? 160 : 1050);
            closeModal();
            resolve();
          });
        }
      });
    });
  }

  /* =========================================================
   * 牌弹窗
   * ========================================================= */

  function showCardModal(ev) {
    return new Promise((resolve) => {
      const card = ev.card;
      const player = engine.player(ev.playerId) || engine.currentPlayer;
      const isChance = card.deck === 'chance';
      const deckName = isChance ? '锦囊' : '天命';
      const html = `
        <div class="draw-card draw-card--${isChance ? 'chance' : 'fortune'}">
          <div class="draw-card-top">
            <span class="draw-card-kicker">${escapeHtml(player.name)} · ${isChance ? '锦囊妙计' : '天命所归'}</span>
            <span class="draw-card-deck">${deckName}</span>
          </div>
          <div class="draw-card-icon">${icon(card.icon || 'sparkle')}</div>
          <div class="draw-card-title">${escapeHtml(card.title)}</div>
          <div class="draw-card-rule"></div>
          <div class="draw-card-text">${escapeHtml(card.text)}</div>
          <div class="draw-card-mark">${icon(card.icon || 'sparkle')}</div>
          <div class="draw-card-foot">
            <button type="button" class="btn" data-continue data-autofocus>继续</button>
          </div>
        </div>`;
      openModal({
        type: 'card',
        className: 'modal--draw',
        dismissible: false,
        label: deckName,
        html,
        onMount(modal) {
          const btn = modal.querySelector('[data-continue]');
          btn.addEventListener('click', () => {
            closeModal();
            resolve();
          });
        }
      });
    });
  }

  /* =========================================================
   * 天命轮
   * ========================================================= */

  function drawWheel(canvas) {
    const size = 700;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const slices = DATA.wheel;
    const n = slices.length;
    const seg = (Math.PI * 2) / n;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 8;
    const dark = '#5a2118';
    const light = '#ead9b8';
    const darkText = '#2a1a12';
    const lightText = '#fbefd8';

    for (let i = 0; i < n; i += 1) {
      const start = -Math.PI / 2 - seg / 2 + i * seg;
      const end = start + seg;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? dark : light;
      ctx.fill();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI / 2 + i * seg);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = slices[i].short;
      const fontSize = label.length > 7 ? 32 : 36;
      ctx.font = `700 ${fontSize}px "STKaiti", "KaiTi", "Kaiti SC", "Microsoft YaHei", serif`;
      ctx.fillStyle = i % 2 === 0 ? lightText : darkText;
      ctx.fillText(label, radius * 0.63, 0);
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + radius * Math.cos(start), cy + radius * Math.sin(start));
      ctx.strokeStyle = 'rgba(10, 26, 23, 0.36)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(10, 26, 23, 0.48)';
    ctx.lineWidth = 8;
    ctx.stroke();
  }

  function showWheelModal(ev) {
    return new Promise((resolve) => {
      const player = engine.player(ev.playerId) || engine.currentPlayer;
      const html = `
        <div class="modal-head">
          <div class="modal-icon">${icon('wheel')}</div>
          <div class="modal-head-copy">
            <div class="modal-kicker">MANDATE OF HEAVEN</div>
            <h2 class="modal-title">天命轮</h2>
            <div class="modal-subtitle">${escapeHtml(player.name)} 转动了天命轮，指针所指的结果即将揭晓。</div>
          </div>
        </div>
        <div class="modal-body">
          <div class="wheel-stage">
            <div class="wheel-area">
              <div class="wheel-pointer" aria-hidden="true">
                <svg viewBox="0 0 34 44"><path d="M17 43 2 12h30L17 43Z" fill="currentColor"/></svg>
              </div>
              <div class="wheel-rim">
                <div class="wheel-rotor" id="wheelRotor"><canvas id="wheelCanvas"></canvas></div>
              </div>
              <div class="wheel-cap" aria-hidden="true">命</div>
            </div>
            <div class="wheel-result" id="wheelResult">
              <div class="wheel-result-kicker">天命所归</div>
              <div class="wheel-result-title">${escapeHtml(ev.slice.label)}</div>
              <div class="wheel-result-text">${escapeHtml(prettyText(ev.outcome || ''))}</div>
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-primary" id="wheelContinue" disabled data-autofocus>天机运转中…</button>
          </div>
        </div>`;
      openModal({
        type: 'wheel',
        className: 'modal--wheel',
        dismissible: false,
        label: '天命轮',
        focus: false,
        html,
        onMount(modal) {
          const canvas = modal.querySelector('#wheelCanvas');
          const rotor = modal.querySelector('#wheelRotor');
          const result = modal.querySelector('#wheelResult');
          const btn = modal.querySelector('#wheelContinue');
          drawWheel(canvas);
          const reduce = prefersReducedMotion();
          const duration = reduce ? 220 : 4200;
          const targetRotation = 360 * 6 - ev.sliceIndex * 30;
          const finish = () => {
            result.classList.add('is-visible');
            btn.disabled = false;
            btn.textContent = '领受天命';
            Sound.cash();
            try { btn.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
          };
          window.setTimeout(() => {
            rotor.style.transition = `transform ${duration}ms cubic-bezier(0.12, 0.72, 0.13, 1)`;
            rotor.style.transform = `rotate(${targetRotation}deg)`;
            Sound.wheel();
            window.setTimeout(finish, duration + 80);
          }, 220);
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            closeModal();
            resolve();
          });
        }
      });
    });
  }

  /* =========================================================
   * 天下大势
   * ========================================================= */

  function openResultModal() {
    if (!engine.state || engine.state.phase !== 'gameover') return;
    const state = engine.state;
    const winner = state.winner == null ? null : engine.player(state.winner);
    const ranked = state.players.slice().sort((a, b) => {
      if (a.id === state.winner && b.id !== state.winner) return -1;
      if (b.id === state.winner && a.id !== state.winner) return 1;
      if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
      return engine.netWorth(b.id) - engine.netWorth(a.id) || a.id - b.id;
    });
    const ranking = ranked.map((p, index) => {
      const isWinner = p.id === state.winner;
      const worth = engine.netWorth(p.id);
      return `<div class="ranking-row ${isWinner ? 'is-winner' : ''}" style="${p.bankrupt ? 'opacity:.52' : ''}">
        <span class="ranking-no">${index + 1}</span>
        <span class="ranking-token" style="--pcolor:${p.color}">${escapeHtml(p.token)}</span>
        <span class="ranking-name">${escapeHtml(p.name)}</span>
        <span class="ranking-status">${isWinner ? '天下共主' : p.bankrupt ? '已覆灭' : '偏安一隅'}</span>
        <span class="ranking-worth">${fmtMoney(worth)}</span>
      </div>`;
    }).join('');
    const stats = state.stats || {};
    const html = `
      <div class="modal-head">
        <div class="modal-icon">${icon('trophy')}</div>
        <div class="modal-head-copy">
          <div class="modal-kicker">THE REALM UNITED</div>
          <h2 class="modal-title">天下大势</h2>
          <div class="modal-subtitle">${state.players.length} 路诸侯 · 三国争霸版</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="result-hero">
          <div class="result-laurel">${icon('crown')}</div>
          <div class="result-kicker">MANDATE OF HEAVEN</div>
          <div class="result-title">${winner ? `${escapeHtml(winner.name)} 成为天下共主！` : '本局结束！'}</div>
          <div class="result-sub">所有对手都已覆灭，万里江山尽归最后的赢家。</div>
          ${winner ? `<div class="result-winner" style="--pcolor:${winner.color}">
            <span class="result-token">${escapeHtml(winner.token)}</span>
            <span><strong>${escapeHtml(winner.name)}</strong><small>最终身家 ${fmtMoney(engine.netWorth(winner.id))}</small></span>
          </div>` : ''}
          <div class="result-stats">
            <div class="result-stat"><strong>${fmtInt((stats.turns || 0) + 1)}</strong><span>回合数</span></div>
            <div class="result-stat"><strong>${fmtInt(stats.rolls || 0)}</strong><span>掷骰次数</span></div>
            <div class="result-stat"><strong>${fmtInt(stats.purchases || 0)}</strong><span>封地成交</span></div>
          </div>
        </div>
        <div class="section-title" style="margin-top:18px">群雄座次 <small>按总身家排序</small></div>
        <div class="ranking-list">${ranking}</div>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-rematch data-autofocus>再启乱世</button>
          <button type="button" class="btn btn-ghost" data-lobby>返回大厅</button>
        </div>
      </div>`;
    openModal({
      type: 'gameover',
      className: 'modal--medium',
      dismissible: false,
      label: '对局结果',
      html,
      onMount(modal) {
        modal.querySelector('[data-rematch]').addEventListener('click', () => {
          const names = state.players.map((p) => p.name);
          const count = state.players.length;
          const cash = state.settings.startCash;
          const parking = !!state.settings.parkingJackpot;
          closeModal();
          engine.newGame({ playerCount: count, names, startCash: cash, parkingJackpot: parking });
          ui.lobbyCount = count;
          ui.lobbyNames = names.slice();
          ui.cash = cash;
          ui.parkingJackpot = parking;
          saveSetup();
          Sound.click();
          enterGame();
        });
        modal.querySelector('[data-lobby]').addEventListener('click', () => {
          closeModal();
          saveGame();
          goLobby();
        });
      }
    });
    Sound.win();
  }

})();
