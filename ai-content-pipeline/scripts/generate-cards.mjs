import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const workspaceRoot = path.resolve(projectRoot, '..');
const gameDir = path.join(workspaceRoot, 'sanguo-fortune');
const artifactsDir = path.join(projectRoot, 'artifacts');

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const DEFAULT_MODEL = 'deepseek-chat';
const MAX_RETRIES = 3;
const MAX_ATTEMPTS = MAX_RETRIES + 1;

const ALLOWED_DECKS = ['chance', 'fortune'];
const CARD_FIELDS = ['id', 'deck', 'title', 'icon', 'text', 'effect'];
const BANNED_TERMS = ['民宅', '城防', '设施', '房屋', '地产', '房产'];
const REPAIRS_TEXT_TEMPLATE = (house, hotel) => `每座营寨支付 ${house} 两，每座主城支付 ${hotel} 两修缮费`;
const FREE_BUILD_TEXT_TEMPLATE = (count) => `免费筑起 ${count} 座营寨（仅限可合法营建的封地）`;
const expandedV2Dir = path.join(artifactsDir, 'expanded-v2');
const themesFile = path.join(projectRoot, 'config', 'themes.json');
const CALL_INTERVAL_MS = 1000;

/* 每种 effect.type 的参数约束；引擎支持的类型以 engine.js 解析结果为准 */
const EFFECT_RULES = {
  gain: {
    required: ['amount'],
    fields: { amount: { min: 100, max: 5000, multiple: 100 } }
  },
  lose: {
    required: ['amount'],
    fields: { amount: { min: 100, max: 5000, multiple: 100 } }
  },
  jailCard: { required: [], fields: {} },
  goToJail: { required: [], fields: {} },
  goToStart: { required: [], fields: {} },
  moveTo: { required: ['tile'], fields: {} },
  moveNearest: { required: ['tileType'], fields: {} },
  moveBack: {
    required: ['steps'],
    fields: { steps: { min: 1, max: 6 } }
  },
  repairs: {
    required: ['house', 'hotel'],
    fields: {
      house: { min: 100, max: 2000, multiple: 100 },
      hotel: { min: 100, max: 3000, multiple: 100 }
    }
  },
  gainRepairs: {
    required: ['house', 'hotel'],
    fields: {
      house: { min: 100, max: 2000, multiple: 100 },
      hotel: { min: 100, max: 3000, multiple: 100 }
    }
  },
  freeRedeem: { required: [], fields: {} },
  freeBuild: {
    required: ['count'],
    fields: { count: { min: 1, max: 4 } }
  }
};

const MOVE_TO_ALLOWED_TILE_TYPES = ['city', 'transport', 'utility', 'parking'];
const MOVE_NEAREST_ALLOWED_TILE_TYPES = ['city', 'transport', 'utility', 'tax', 'parking', 'jail'];
const CARD_ICON_HINTS = [
  'horse', 'scroll', 'people', 'grain', 'heart', 'edict', 'hammer', 'build',
  'parking', 'start', 'key', 'water', 'compass', 'jail', 'goToJail', 'gift',
  'chart', 'coin', 'money', 'building', 'house', 'hotel', 'ticket', 'sparkle',
  'crown', 'trophy', 'bolt', 'salt', 'train', 'tax', 'luxury', 'wheel',
  'fortune', 'chance', 'receipt', 'card', 'info', 'warning', 'rules', 'swap', 'lock', 'check'
];

function parseDotEnv(text) {
  const env = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) env[key] = value;
  }
  return env;
}

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  return parseDotEnv(fs.readFileSync(filePath, 'utf8'));
}

function loadGameContext() {
  const require = createRequire(import.meta.url);
  const data = require(path.join(gameDir, 'data.js'));
  if (!data || !Array.isArray(data.cards) || !Array.isArray(data.tiles)) {
    throw new Error('无法从 sanguo-fortune/data.js 读取 cards / tiles 数据');
  }

  const engineSource = fs.readFileSync(path.join(gameDir, 'engine.js'), 'utf8');
  const effectStart = engineSource.indexOf('_applyCardEffect(');
  // 用下一个方法定义（_repairTotal 定义行）作为 _applyCardEffect 的结束位置，避免被方法内部的 this._repairTotal(...) 调用截断
  const nextMethod = effectStart === -1 ? null : engineSource.slice(effectStart).match(/\n    _repairTotal\(/);
  if (effectStart === -1 || !nextMethod) {
    throw new Error('无法从 sanguo-fortune/engine.js 解析 _applyCardEffect 支持的效果类型');
  }
  const effectBlock = engineSource.slice(effectStart, effectStart + nextMethod.index);
  const supportedEffectTypes = [...effectBlock.matchAll(/case '([A-Za-z]+)':/g)].map((m) => m[1]);
  if (supportedEffectTypes.length === 0) {
    throw new Error('engine.js 中没有解析到任何 effect.type');
  }

  const iconsSource = fs.readFileSync(path.join(gameDir, 'icons.js'), 'utf8');
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(iconsSource, sandbox);
  const icons = sandbox.GAME_ICONS && sandbox.GAME_ICONS.ICONS;
  if (!icons || typeof icons !== 'object') {
    throw new Error('无法从 sanguo-fortune/icons.js 读取图标集合');
  }
  const iconNames = Object.keys(icons);

  return {
    data,
    existingCardIds: new Set(data.cards.map((card) => card.id)),
    existingCardTitles: new Set(data.cards.map((card) => card.title)),
    supportedEffectTypes,
    iconNames
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeTextForMatch(text) {
  return String(text)
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/[（(]/g, '（')
    .replace(/[）)]/g, '）')
    .replace(/\s+/g, '')
    .replace(/[。．.!！]+$/g, '');
}

function findBannedTerms(value) {
  const text = String(value || '');
  return BANNED_TERMS.filter((term) => text.includes(term));
}

function validateCards(cards, ctx) {
  const errors = [];

  if (!Array.isArray(cards)) {
    return ['输出必须是 JSON 数组（顶层不能是对象或其他类型）'];
  }
  if (cards.length !== 2) {
    errors.push(`必须恰好生成 2 张卡，实际为 ${cards.length} 张`);
  }

  const deckCounts = { chance: 0, fortune: 0 };
  const seenIds = new Map();
  const seenTitles = new Map();

  cards.forEach((card, index) => {
    const label = `第 ${index + 1} 张卡`;
    if (!isPlainObject(card)) {
      errors.push(`${label}: 必须是 JSON 对象`);
      return;
    }

    const prefix = card.id ? `${label}（id=${JSON.stringify(card.id)}）` : label;

    for (const field of CARD_FIELDS) {
      if (!(field in card)) errors.push(`${prefix}: 缺少字段 ${field}`);
    }
    for (const key of Object.keys(card)) {
      if (!CARD_FIELDS.includes(key)) errors.push(`${prefix}: 包含未定义字段 ${key}`);
    }

    // id
    if (typeof card.id !== 'string' || card.id.trim() === '') {
      errors.push(`${prefix}.id: 必须是非空字符串`);
    } else {
      const id = card.id.trim();
      if (id.length > 32 || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(id)) {
        errors.push(`${prefix}.id: 只能包含字母、数字、下划线或连字符，且以字母开头、长度不超过 32，实际为 ${JSON.stringify(id)}`);
      }
      if (ctx.existingCardIds.has(id)) {
        errors.push(`${prefix}.id: 与现有 28 张卡重复（${id}），请使用新 id`);
      }
      if (seenIds.has(id)) {
        errors.push(`${prefix}.id: 与第 ${seenIds.get(id) + 1} 张卡重复（${id}）`);
      } else {
        seenIds.set(id, index);
      }
      if (ctx.batchRegistry && ctx.batchRegistry.usedIds.has(id)) {
        const owner = ctx.batchRegistry.usedIds.get(id);
        errors.push(
          `${prefix}.id: 与已生成题材“${owner.theme}”的卡牌 id 重复（${id}），同批 id 必须全局唯一，请换一个全新 id`
        );
      }
    }

    // deck
    if (typeof card.deck !== 'string' || !ALLOWED_DECKS.includes(card.deck)) {
      errors.push(`${prefix}.deck: 只能是 "chance" 或 "fortune"，实际为 ${JSON.stringify(card.deck)}`);
    } else {
      deckCounts[card.deck] += 1;
    }

    // title
    if (typeof card.title !== 'string' || card.title.trim() === '') {
      errors.push(`${prefix}.title: 必须是非空字符串`);
    } else {
      const title = card.title.trim();
      if (title.length < 2 || title.length > 12) {
        errors.push(`${prefix}.title: 长度需在 2~12 个字符之间，实际为 ${title.length}`);
      }
      const bannedInTitle = findBannedTerms(title);
      if (bannedInTitle.length > 0) {
        errors.push(
          `${prefix}.title: 包含禁用词 ${bannedInTitle.map((t) => `“${t}”`).join('、')}，必须使用游戏术语“营寨、主城”`
        );
      }
      if (ctx.existingCardTitles.has(title)) {
        errors.push(`${prefix}.title: 与现有 28 张卡标题重复（${title}），请创作新标题`);
      }
      if (seenTitles.has(title)) {
        errors.push(`${prefix}.title: 与第 ${seenTitles.get(title) + 1} 张卡标题重复（${title}）`);
      } else {
        seenTitles.set(title, index);
      }
      if (ctx.batchRegistry && ctx.batchRegistry.usedTitles.has(title)) {
        const owner = ctx.batchRegistry.usedTitles.get(title);
        errors.push(
          `${prefix}.title: 与已生成题材“${owner.theme}”的卡牌标题重复（${title}），同批标题必须全局唯一，请创作全新标题`
        );
      }
    }

    // icon
    if (typeof card.icon !== 'string' || card.icon.trim() === '') {
      errors.push(`${prefix}.icon: 必须是非空字符串`);
    } else if (!ctx.iconNames.includes(card.icon)) {
      errors.push(`${prefix}.icon: 图标 ${JSON.stringify(card.icon)} 不存在于 icons.js，可选图标见系统提示`);
    }

    // text
    if (typeof card.text !== 'string' || card.text.trim() === '') {
      errors.push(`${prefix}.text: 必须是非空字符串`);
    } else {
      const text = card.text.trim();
      if (text.length < 4 || text.length > 80) {
        errors.push(`${prefix}.text: 长度需在 4~80 个字符之间，实际为 ${text.length}`);
      }
      const bannedInText = findBannedTerms(text);
      if (bannedInText.length > 0) {
        errors.push(
          `${prefix}.text: 包含禁用词 ${bannedInText.map((t) => `“${t}”`).join('、')}，必须使用游戏术语“营寨、主城”`
        );
      }
    }

    // effect
    if (!isPlainObject(card.effect)) {
      errors.push(`${prefix}.effect: 必须是对象`);
      return;
    }
    const effect = card.effect;
    if (typeof effect.type !== 'string' || effect.type.trim() === '') {
      errors.push(`${prefix}.effect.type: 必须是非空字符串`);
      return;
    }
    if (!ctx.supportedEffectTypes.includes(effect.type)) {
      errors.push(
        `${prefix}.effect.type: ${JSON.stringify(effect.type)} 不在 engine.js 支持的类型中，可选：${ctx.supportedEffectTypes.join(', ')}`
      );
      return;
    }

    const rule = EFFECT_RULES[effect.type] || { required: [], fields: {} };
    const allowedKeys = ['type', ...rule.required];
    for (const key of Object.keys(effect)) {
      if (!allowedKeys.includes(key)) {
        errors.push(`${prefix}.effect: 类型 ${effect.type} 不允许字段 ${key}`);
      }
    }
    for (const key of rule.required) {
      if (!(key in effect)) {
        errors.push(`${prefix}.effect: 类型 ${effect.type} 缺少参数 ${key}`);
      }
    }

    for (const [key, constraint] of Object.entries(rule.fields)) {
      if (!(key in effect)) continue;
      const value = effect[key];
      const fieldLabel = `${prefix}.effect.${key}`;
      if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        errors.push(`${fieldLabel}: 必须是整数，实际为 ${JSON.stringify(value)}`);
        continue;
      }
      if (value < constraint.min || value > constraint.max) {
        errors.push(`${fieldLabel}: 必须在 ${constraint.min}~${constraint.max} 之间，实际为 ${value}`);
      } else if (constraint.multiple && value % constraint.multiple !== 0) {
        errors.push(`${fieldLabel}: 必须是 ${constraint.multiple} 的倍数，实际为 ${value}`);
      }
    }

    if (effect.type === 'repairs' && typeof card.text === 'string') {
      const house = effect.house;
      const hotel = effect.hotel;
      if (Number.isInteger(house) && Number.isInteger(hotel)) {
        const expected = REPAIRS_TEXT_TEMPLATE(house, hotel);
        if (normalizeTextForMatch(card.text) !== normalizeTextForMatch(expected)) {
          errors.push(
            `${prefix}.text: repairs 卡文案必须严格写成“${expected}”，实际为 ${JSON.stringify(card.text)}`
          );
        }
      }
    }

    if (effect.type === 'freeBuild' && typeof card.text === 'string') {
      const count = effect.count;
      if (Number.isInteger(count)) {
        const expected = FREE_BUILD_TEXT_TEMPLATE(count);
        if (normalizeTextForMatch(card.text) !== normalizeTextForMatch(expected)) {
          errors.push(
            `${prefix}.text: freeBuild 卡文案必须严格写成“${expected}”，实际为 ${JSON.stringify(card.text)}`
          );
        }
      }
    }

    if (effect.type === 'moveTo' && 'tile' in effect) {
      const tile = effect.tile;
      if (typeof tile !== 'number' || !Number.isInteger(tile)) {
        errors.push(`${prefix}.effect.tile: 必须是整数，实际为 ${JSON.stringify(tile)}`);
      } else if (tile < 0 || tile >= ctx.data.tiles.length) {
        errors.push(`${prefix}.effect.tile: 必须在 0~${ctx.data.tiles.length - 1} 之间，实际为 ${tile}`);
      } else {
        const target = ctx.data.tiles[tile];
        if (!MOVE_TO_ALLOWED_TILE_TYPES.includes(target.type)) {
          errors.push(
            `${prefix}.effect.tile: 目标格 ${tile}（${target.name}）类型为 ${target.type}，moveTo 只能指向 city/transport/utility/parking 格`
          );
        }
      }
    }

    if (effect.type === 'moveNearest' && 'tileType' in effect) {
      const tileType = effect.tileType;
      if (typeof tileType !== 'string' || tileType.trim() === '') {
        errors.push(`${prefix}.effect.tileType: 必须是非空字符串`);
      } else if (!MOVE_NEAREST_ALLOWED_TILE_TYPES.includes(tileType)) {
        errors.push(
          `${prefix}.effect.tileType: 只能是 ${MOVE_NEAREST_ALLOWED_TILE_TYPES.join(' / ')} 之一，实际为 ${JSON.stringify(tileType)}`
        );
      } else if (!ctx.data.tiles.some((t) => t.type === tileType)) {
        errors.push(`${prefix}.effect.tileType: 棋盘上不存在类型为 ${tileType} 的格子`);
      }
    }
  });

  if (deckCounts.chance !== 1 || deckCounts.fortune !== 1) {
    errors.push(
      `卡牌分布必须为 1 张 chance + 1 张 fortune，实际为 chance=${deckCounts.chance}、fortune=${deckCounts.fortune}`
    );
  }

  // 本次题材指定的目标 effect 校验（从 themes.json 读取，不再写死）
  const expected = ctx.expectedEffects || {};
  for (let index = 0; index < cards.length; index += 1) {
    const card = cards[index];
    if (!isPlainObject(card) || !isPlainObject(card.effect)) continue;
    if (card.deck === 'chance' && expected.chance && card.effect.type !== expected.chance) {
      errors.push(
        `第 ${index + 1} 张卡: 本次题材“${ctx.theme}”要求 chance 卡使用 ${expected.chance} 效果，实际为 ${JSON.stringify(card.effect.type)}`
      );
    }
    if (card.deck === 'fortune' && expected.fortune && card.effect.type !== expected.fortune) {
      errors.push(
        `第 ${index + 1} 张卡: 本次题材“${ctx.theme}”要求 fortune 卡使用 ${expected.fortune} 效果，实际为 ${JSON.stringify(card.effect.type)}`
      );
    }
  }

  return errors;
}

function parseJsonArray(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return { ok: false, error: '模型返回内容为空（content 为空）' };
  const stripped = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return { ok: true, value: JSON.parse(stripped) };
  } catch (firstError) {
    const start = stripped.indexOf('[');
    const end = stripped.lastIndexOf(']');
    if (start !== -1 && end > start) {
      try {
        return { ok: true, value: JSON.parse(stripped.slice(start, end + 1)) };
      } catch (secondError) {
        return { ok: false, error: secondError.message };
      }
    }
    return { ok: false, error: firstError.message };
  }
}

function describeEffectRules(effectTypes) {
  const lines = {
    gain: "gain: { type: 'gain', amount }，amount 为 100~5000 的整数且为 100 的倍数",
    lose: "lose: { type: 'lose', amount }，amount 为 100~5000 的整数且为 100 的倍数",
    jailCard: "jailCard: { type: 'jailCard' }",
    goToJail: "goToJail: { type: 'goToJail' }",
    goToStart: "goToStart: { type: 'goToStart' }",
    moveTo: "moveTo: { type: 'moveTo', tile }，tile 为 0~39 的整数，目标格必须是 city/transport/utility/parking 类型",
    moveNearest: "moveNearest: { type: 'moveNearest', tileType }，tileType 只能是 city/transport/utility/tax/parking/jail 之一",
    moveBack: "moveBack: { type: 'moveBack', steps }，steps 为 1~6 的整数",
    repairs: "repairs: { type: 'repairs', house, hotel }，house 为 100~2000、hotel 为 100~3000 的整数且均为 100 的倍数",
    gainRepairs: "gainRepairs: { type: 'gainRepairs', house, hotel }，house 为 100~2000、hotel 为 100~3000 的整数且均为 100 的倍数",
    freeRedeem: "freeRedeem: { type: 'freeRedeem' }",
    freeBuild: "freeBuild: { type: 'freeBuild', count }，count 为 1~4 的整数"
  };
  const unique = [...new Set(effectTypes)];
  return unique.map((type) => lines[type] || `${type}: 需符合引擎参数约束`).join('\n- ');
}

function buildMoveToTileReference(ctx) {
  return ctx.data.tiles
    .filter((tile) => MOVE_TO_ALLOWED_TILE_TYPES.includes(tile.type))
    .map((tile) => `${tile.id}=${tile.name}(${tile.type})`)
    .join('，');
}

function buildSystemPrompt(ctx, themeConfig, themeIndex) {
  const { theme, chanceEffect, fortuneEffect } = themeConfig;
  const samples = ctx.data.cards
    .filter((card) => ['ch_11', 'fo_14'].includes(card.id))
    .map((card) => JSON.stringify(card));
  const iconList = CARD_ICON_HINTS.filter((name) => ctx.iconNames.includes(name));
  const targetEffects = [chanceEffect, fortuneEffect];
  const idHint = `ch_t${String(themeIndex + 1).padStart(2, '0')}_01 / fo_t${String(themeIndex + 1).padStart(2, '0')}_01`;
  const extraRules = [];

  if (targetEffects.includes('repairs')) {
    extraRules.push(
      'repairs 卡 text 必须严格写成：每座营寨支付 X 两，每座主城支付 Y 两修缮费（X = effect.house，Y = effect.hotel，金额不加千分位逗号）。'
    );
  }
  if (targetEffects.includes('freeBuild')) {
    extraRules.push(
      'freeBuild 卡 text 必须严格写成：免费筑起 N 座营寨（仅限可合法营建的封地）（N = effect.count）。'
    );
  }
  if (targetEffects.includes('moveTo')) {
    extraRules.push(`moveTo 目标格参考（id=名称(类型)）：${buildMoveToTileReference(ctx)}`);
  }

  return [
    '你是卡牌游戏《群雄争霸》的卡牌策划。请严格按现有卡牌结构生成新卡。',
    `本次题材：${theme}。`,
    `本次目标 effect：chance 卡必须使用 effect.type="${chanceEffect}"，fortune 卡必须使用 effect.type="${fortuneEffect}"。`,
    '',
    '现有卡牌 few-shot 示例（ch_11、fo_14，取自 data.js；仅参考结构，不要照搬标题、文案或 id）：',
    ...samples.map((line) => `- ${line}`),
    '注意：ch_11 的旧标题/旧文案里含有已禁用的“城防”一词，新卡绝对不要照搬；新卡必须改用游戏术语“营寨、主城”。',
    '',
    '只输出 JSON 数组，不要输出解释文字，不要使用 Markdown 代码块。',
    '数组必须恰好包含 2 张卡：1 张 deck="chance"（锦囊），1 张 deck="fortune"（天命）。',
    '每张卡只能包含 6 个字段：id、deck、title、icon、text、effect。',
    '',
    '本次生成的语义硬性要求：',
    '1. 禁止使用“民宅、城防、设施、房屋、地产、房产”等非游戏术语，title 和 text 中都不得出现；涉及相关概念时必须使用游戏术语“营寨、主城”。',
    `2. 标题必须体现起因/动作：标题不能是空泛名词，要能看出具体事件、起因或动作，并贴合题材“${theme}”。`,
    '3. 标题、文案、effect、icon 语义一致：四者必须相互呼应；文案描述的结果必须与 effect 类型和参数完全一致，icon 要匹配动作或主题。',
    '4. 禁止套用同一个模板：同批两张卡之间以及跨题材都不得套用相同句式或固定模板，避免标题都写成“XX令”“XX修葺”“XX筑寨”等同一格式（repairs/freeBuild 的规则固定文案模板除外）。',
    '5. 同批标题和 id 全局唯一：本批所有题材中标题不能重复、id 不能重复，也不要与现有 28 张卡重复；建议使用带题材序号的新 id，例如 ' + idHint + '。',
    '6. title 长度 2~12 个字符，text 长度 4~80 个字符；文案要自然贴合题材，同时保持游戏规则术语准确。',
    '',
    `可用图标（icon 必须取自 icons.js 已有键，推荐使用）：${iconList.join(', ')}`,
    '',
    '本次涉及的目标 effect 参数约束（只能使用这两种类型，不要自创或替换）：',
    `- ${describeEffectRules(targetEffects)}`,
    ...extraRules.map((rule) => `- ${rule}`),
    '',
    '其他硬性要求：',
    '1. deck 只能是 "chance" 或 "fortune"，且两张卡必须各占一个。',
    '2. icon 必须是 icons.js 中真实存在的图标名。',
    '3. effect 对象只能包含 type 和该类型必需的参数，不要添加额外字段。',
    '4. 数值必须符合约束且合理；effect.type 必须与上方对应 deck 的目标 effect 完全一致。'
  ].join('\n');
}

function buildUserPrompt(themeConfig, themeIndex) {
  const { theme, chanceEffect, fortuneEffect } = themeConfig;
  return [
    `题材：${theme}`,
    `chanceEffect：${chanceEffect}`,
    `fortuneEffect：${fortuneEffect}`,
    `请生成 2 张全新的锦囊/天命卡：1 张 chance 卡必须使用 effect.type="${chanceEffect}"，1 张 fortune 卡必须使用 effect.type="${fortuneEffect}"。`,
    '标题要体现起因/动作并贴合题材；标题、文案、effect、icon 必须语义一致；禁止套用同一个模板；标题和 id 在本批所有题材中必须全局唯一。',
    `建议使用带题材序号的新 id，例如 ch_t${String(themeIndex + 1).padStart(2, '0')}_01 / fo_t${String(themeIndex + 1).padStart(2, '0')}_01。`,
    '只输出 JSON 数组。'
  ].join('\n');
}

function buildRetryPrompt(errors, themeConfig) {
  const { theme, chanceEffect, fortuneEffect } = themeConfig;
  const lines = [
    '上一次输出未通过校验，具体错误如下：',
    ...errors.map((err) => `- ${err}`),
    '',
    `请逐条修正上述错误，仍须遵守：题材“${theme}”，chance 使用 ${chanceEffect}，fortune 使用 ${fortuneEffect}；禁用“民宅、城防、设施、房屋、地产、房产”，使用“营寨、主城”；标题体现起因/动作；标题/文案/effect/icon 语义一致；禁止套用同一个模板；同批标题和 id 全局唯一。`
  ];
  if ([chanceEffect, fortuneEffect].includes('repairs')) {
    lines.push('repairs 文案模板为“每座营寨支付 X 两，每座主城支付 Y 两修缮费”。');
  }
  if ([chanceEffect, fortuneEffect].includes('freeBuild')) {
    lines.push('freeBuild 文案模板为“免费筑起 N 座营寨（仅限可合法营建的封地）”。');
  }
  lines.push(
    '只输出修正后的完整 JSON 数组（仍然必须是 2 张卡：1 张 chance、1 张 fortune，且每张卡只含 6 个规定字段），不要输出解释或 Markdown 代码块。'
  );
  return lines.join('\n');
}

async function callChatCompletions({ baseUrl, apiKey, model, messages }) {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const startedAt = Date.now();
  let response;
  let rawText = '';
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.8,
        max_tokens: 4096,
        stream: false
      }),
      signal: AbortSignal.timeout(120000)
    });
    rawText = await response.text();
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: `请求异常: ${error && error.message ? error.message : String(error)}`
    };
  }

  const latencyMs = Date.now() - startedAt;
  let payload = null;
  try {
    payload = JSON.parse(rawText);
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message = payload && payload.error && payload.error.message
      ? payload.error.message
      : rawText.slice(0, 500);
    return {
      ok: false,
      latencyMs,
      status: response.status,
      error: `API 返回 ${response.status}: ${message}`
    };
  }

  const choice = payload && Array.isArray(payload.choices) ? payload.choices[0] : null;
  const message = choice && choice.message ? choice.message : {};
  return {
    ok: true,
    latencyMs,
    content: typeof message.content === 'string' ? message.content : '',
    reasoningContent: typeof message.reasoning_content === 'string' ? message.reasoning_content : '',
    finishReason: choice ? choice.finish_reason : null,
    responseModel: payload && payload.model ? payload.model : model,
    usage: payload && payload.usage ? payload.usage : null
  };
}

function nowIso() {
  return new Date().toISOString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadThemes(supportedEffectTypes) {
  if (!fs.existsSync(themesFile)) {
    throw new Error(`缺少题材配置文件: ${path.relative(projectRoot, themesFile)}`);
  }
  const raw = JSON.parse(fs.readFileSync(themesFile, 'utf8'));
  const list = Array.isArray(raw) ? raw : Array.isArray(raw && raw.themes) ? raw.themes : null;
  if (!list || list.length === 0) {
    throw new Error('config/themes.json 必须是非空数组（或 { themes: [...] }）');
  }
  return list.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new Error(`config/themes.json 第 ${idx + 1} 项必须是对象 { theme, chanceEffect, fortuneEffect }`);
    }
    const theme = typeof item.theme === 'string' ? item.theme.trim() : '';
    const chanceEffect = typeof item.chanceEffect === 'string' ? item.chanceEffect.trim() : '';
    const fortuneEffect = typeof item.fortuneEffect === 'string' ? item.fortuneEffect.trim() : '';
    if (!theme) throw new Error(`config/themes.json 第 ${idx + 1} 项缺少 theme`);
    if (!chanceEffect || !fortuneEffect) {
      throw new Error(`config/themes.json 第 ${idx + 1} 项（${theme}）缺少 chanceEffect 或 fortuneEffect`);
    }
    if (!supportedEffectTypes.includes(chanceEffect)) {
      throw new Error(`config/themes.json 第 ${idx + 1} 项（${theme}）chanceEffect 不支持: ${chanceEffect}`);
    }
    if (!supportedEffectTypes.includes(fortuneEffect)) {
      throw new Error(`config/themes.json 第 ${idx + 1} 项（${theme}）fortuneEffect 不支持: ${fortuneEffect}`);
    }
    return { theme, chanceEffect, fortuneEffect };
  });
}

function themeDirName(index, theme) {
  return `${String(index + 1).padStart(2, '0')}-${theme}`;
}

function categorizeErrors(errors) {
  const types = new Set();
  for (const raw of errors || []) {
    const err = String(raw);
    if (err.startsWith('JSON 解析失败') || err.includes('finish_reason=length') || err.includes('reasoning_content')) {
      types.add('json_parse');
    } else if (err.includes('模型返回内容为空')) {
      types.add('empty_output');
    } else if (err.includes('API 返回') || err.includes('请求异常')) {
      types.add('api_error');
    } else if (err.includes('禁用词')) {
      types.add('banned_term');
    } else if (err.includes('必须严格写成')) {
      types.add('text_template');
    } else if (err.includes('缺少字段') || err.includes('未定义字段')) {
      types.add('schema_fields');
    } else if (err.includes('.id:')) {
      types.add('id_invalid_or_duplicate');
    } else if (err.includes('.deck:')) {
      types.add('deck_invalid');
    } else if (err.includes('.icon:')) {
      types.add('icon_invalid');
    } else if (err.includes('.title:')) {
      types.add('title_invalid');
    } else if (err.includes('.text:')) {
      types.add('text_invalid');
    } else if (err.includes('.effect.type:')) {
      types.add('effect_type_unsupported');
    } else if (err.includes('.effect')) {
      types.add('effect_params');
    } else if (err.includes('卡牌分布')) {
      types.add('deck_distribution');
    } else if (err.includes('本次要求')) {
      types.add('deck_effect_mismatch');
    } else {
      types.add('other');
    }
  }
  return [...types];
}

function csvEscape(value) {
  const s = String(value == null ? '' : value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let themeArg = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--theme') {
      themeArg = args[i + 1] == null ? '' : args[i + 1];
      i += 1;
    } else if (arg.startsWith('--theme=')) {
      themeArg = arg.slice('--theme='.length);
    } else if (arg === '--all') {
      themeArg = null;
    }
  }
  return { themeArg };
}

let lastApiCallAt = 0;
async function callModelWithRateLimit({ baseUrl, apiKey, model, messages }) {
  if (lastApiCallAt > 0) {
    const elapsed = Date.now() - lastApiCallAt;
    if (elapsed < CALL_INTERVAL_MS) await sleep(CALL_INTERVAL_MS - elapsed);
  }
  try {
    return await callChatCompletions({ baseUrl, apiKey, model, messages });
  } finally {
    lastApiCallAt = Date.now();
  }
}

async function generateTheme({ themeConfig, index, ctx, batchRegistry, apiKey, baseUrl, model }) {
  const { theme, chanceEffect, fortuneEffect } = themeConfig;
  const startedAt = nowIso();
  const themeStartMs = Date.now();
  const dirName = themeDirName(index, theme);
  const themeOutDir = path.join(expandedV2Dir, dirName);
  const relativeDir = `artifacts/expanded-v2/${dirName}`;
  const themeCtx = {
    ...ctx,
    theme,
    expectedEffects: { chance: chanceEffect, fortune: fortuneEffect },
    batchRegistry
  };
  const messages = [
    { role: 'system', content: buildSystemPrompt(ctx, themeConfig, index) },
    { role: 'user', content: buildUserPrompt(themeConfig, index) }
  ];
  const attempts = [];
  let finalCards = null;
  let lastErrors = [];

  console.log(
    `\n[theme ${index + 1}/10] ${theme}（chance=${chanceEffect}, fortune=${fortuneEffect}） -> ${relativeDir}`
  );

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const attemptStartedAt = nowIso();
    console.log(`[theme ${theme}][attempt ${attempt}/${MAX_ATTEMPTS}] 调用模型生成卡牌...`);
    const result = await callModelWithRateLimit({ baseUrl, apiKey, model, messages });

    if (!result.ok) {
      const errors = [result.error];
      attempts.push({
        attempt,
        isRetry: attempt > 1,
        startedAt: attemptStartedAt,
        latencyMs: result.latencyMs,
        status: 'api_error',
        valid: false,
        errors,
        errorTypes: categorizeErrors(errors),
        rawOutput: null,
        parsed: null,
        usage: null
      });
      lastErrors = errors;
      console.log(`[theme ${theme}][attempt ${attempt}/${MAX_ATTEMPTS}] API 失败（${result.latencyMs}ms）：${result.error}`);
      if (attempt < MAX_ATTEMPTS) {
        messages.push({ role: 'user', content: `上一次请求失败：${result.error}。请直接重新输出符合要求的 JSON 数组。` });
      }
      continue;
    }

    const rawOutput = result.content;
    const parsedResult = parseJsonArray(rawOutput);
    let parsed = null;
    let errors = [];

    if (!parsedResult.ok) {
      errors = [`JSON 解析失败: ${parsedResult.error}`];
      if (result.finishReason === 'length') {
        errors.push('模型输出因达到 max_tokens 被截断（finish_reason=length）');
      }
      if (!rawOutput.trim() && result.reasoningContent) {
        errors.push('模型只返回了 reasoning_content，没有返回最终 content');
      }
    } else {
      parsed = parsedResult.value;
      errors = validateCards(parsed, themeCtx);
    }

    const valid = errors.length === 0;
    attempts.push({
      attempt,
      isRetry: attempt > 1,
      startedAt: attemptStartedAt,
      latencyMs: result.latencyMs,
      responseModel: result.responseModel,
      finishReason: result.finishReason,
      usage: result.usage,
      rawOutput,
      parsed,
      valid,
      errors,
      errorTypes: categorizeErrors(errors),
      status: valid ? 'success' : 'validation_failed'
    });

    if (valid) {
      finalCards = parsed.map((card) => ({ ...card, humanReview: 'pending' }));
      console.log(`[theme ${theme}][attempt ${attempt}/${MAX_ATTEMPTS}] 校验通过（${result.latencyMs}ms）`);
      break;
    }

    lastErrors = errors;
    console.log(`[theme ${theme}][attempt ${attempt}/${MAX_ATTEMPTS}] 校验失败（${result.latencyMs}ms）：`);
    for (const err of errors) console.log(`  - ${err}`);

    if (attempt < MAX_ATTEMPTS) {
      messages.push({ role: 'assistant', content: rawOutput || '(空响应)' });
      messages.push({ role: 'user', content: buildRetryPrompt(errors, themeConfig) });
    }
  }

  const finishedAt = nowIso();
  const durationMs = Date.now() - themeStartMs;
  const success = Array.isArray(finalCards);
  const totalAttempts = attempts.length;
  const retryCount = Math.max(0, totalAttempts - 1);
  const errorTypes = [...new Set(attempts.flatMap((a) => a.errorTypes || []))];
  const tokenUsage = attempts.reduce(
    (acc, a) => {
      const u = a.usage || {};
      acc.promptTokens += Number(u.prompt_tokens) || 0;
      acc.completionTokens += Number(u.completion_tokens) || 0;
      acc.totalTokens += Number(u.total_tokens) || 0;
      return acc;
    },
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  );

  const runLog = {
    runId: startedAt,
    theme,
    themeIndex: index + 1,
    startedAt,
    finishedAt,
    durationMs,
    config: {
      baseUrl,
      model,
      maxRetries: MAX_RETRIES,
      maxAttempts: MAX_ATTEMPTS,
      callIntervalMs: CALL_INTERVAL_MS
    },
    target: {
      theme,
      count: 2,
      decks: ['chance', 'fortune'],
      deckEffects: { chance: chanceEffect, fortune: fortuneEffect }
    },
    validationContext: {
      existingCardCount: ctx.data.cards.length,
      iconCount: ctx.iconNames.length,
      supportedEffectTypes: ctx.supportedEffectTypes
    },
    attempts,
    result: {
      success,
      firstPass: success && totalAttempts === 1,
      totalAttempts,
      retryCount,
      retriesUsed: retryCount,
      errorTypes,
      tokenUsage,
      errors: success ? [] : lastErrors,
      cardsFile: success ? `${relativeDir}/cards.json` : null,
      cards: success ? finalCards : null
    }
  };

  fs.mkdirSync(themeOutDir, { recursive: true });
  const runLogPath = path.join(themeOutDir, 'run-log.json');
  fs.writeFileSync(runLogPath, `${JSON.stringify(runLog, null, 2)}\n`, 'utf8');
  console.log(`[saved] ${path.relative(projectRoot, runLogPath)}`);

  const cardsPath = path.join(themeOutDir, 'cards.json');
  if (success) {
    fs.writeFileSync(cardsPath, `${JSON.stringify(finalCards, null, 2)}\n`, 'utf8');
    console.log(`[saved] ${path.relative(projectRoot, cardsPath)}`);
    console.log(`[done] ${theme}: 尝试 ${totalAttempts} 次，重试 ${retryCount} 次，耗时 ${durationMs}ms`);
  } else {
    if (fs.existsSync(cardsPath)) fs.unlinkSync(cardsPath);
    console.error(`[failed] ${theme}: 经过 ${totalAttempts} 次尝试仍未通过校验`);
  }

  if (success) {
    for (const card of finalCards) {
      batchRegistry.usedIds.set(card.id, { theme });
      batchRegistry.usedTitles.set(card.title, { theme });
    }
  }

  const summaryRow = {
    index: index + 1,
    theme,
    chanceEffect,
    fortuneEffect,
    directory: relativeDir,
    success,
    firstPass: success && totalAttempts === 1,
    attempts: totalAttempts,
    retries: retryCount,
    errorTypes,
    durationMs,
    tokenUsage,
    cardsFile: success ? `${relativeDir}/cards.json` : null,
    runLogFile: `${relativeDir}/run-log.json`,
    lastErrors: success ? [] : lastErrors
  };

  const reviewRows = success
    ? finalCards.map((card) => ({
        theme,
        card: `${card.id} ${card.title}（${card.deck}）`,
        humanReview: card.humanReview,
        issueReason: ''
      }))
    : [{ theme, card: '(生成失败，无卡牌)', humanReview: 'pending', issueReason: lastErrors.join('; ') }];

  return { summaryRow, reviewRows };
}

async function main() {
  const runStartMs = Date.now();
  const dotEnv = loadDotEnv(path.join(projectRoot, '.env'));
  const apiKey = dotEnv.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY || '';
  const baseUrl = dotEnv.DEEPSEEK_BASE_URL || process.env.DEEPSEEK_BASE_URL || DEFAULT_BASE_URL;
  const model = dotEnv.DEEPSEEK_MODEL || process.env.DEEPSEEK_MODEL || DEFAULT_MODEL;

  if (!apiKey) {
    throw new Error('缺少 DEEPSEEK_API_KEY：请在 ai-content-pipeline/.env 中配置（可参考 .env.example）');
  }

  const ctx = loadGameContext();
  const themes = loadThemes(ctx.supportedEffectTypes);
  const { themeArg } = parseCliArgs(process.argv);
  let selected = themes.map((themeConfig, index) => ({ themeConfig, index }));

  if (themeArg != null) {
    const num = Number(themeArg);
    if (Number.isInteger(num) && num >= 1 && num <= themes.length) {
      selected = [selected[num - 1]];
    } else {
      const found = selected.find((item) => item.themeConfig.theme === themeArg);
      if (!found) {
        throw new Error(`找不到题材 ${JSON.stringify(themeArg)}；可用序号 1~${themes.length} 或题材名`);
      }
      selected = [found];
    }
  }

  console.log(
    `[config] baseUrl=${baseUrl} model=${model} maxRetries=${MAX_RETRIES} maxAttempts=${MAX_ATTEMPTS} callIntervalMs=${CALL_INTERVAL_MS}`
  );
  console.log(
    `[context] 现有卡牌=${ctx.data.cards.length} 张，图标=${ctx.iconNames.length} 个，题材总数=${themes.length}，本次运行=${selected.length} 个`
  );
  console.log(
    `[themes] ${selected
      .map((s) => `${s.index + 1}-${s.themeConfig.theme}(${s.themeConfig.chanceEffect}/${s.themeConfig.fortuneEffect})`)
      .join(' | ')}`
  );

  const batchRegistry = { usedIds: new Map(), usedTitles: new Map() };
  const summaryRows = [];
  const reviewRows = [];

  for (const item of selected) {
    const { summaryRow, reviewRows: rows } = await generateTheme({
      themeConfig: item.themeConfig,
      index: item.index,
      ctx,
      batchRegistry,
      apiKey,
      baseUrl,
      model
    });
    summaryRows.push(summaryRow);
    reviewRows.push(...rows);
  }

  fs.mkdirSync(expandedV2Dir, { recursive: true });
  const summary = {
    generatedAt: nowIso(),
    outputDir: 'artifacts/expanded-v2',
    durationMs: Date.now() - runStartMs,
    config: {
      baseUrl,
      model,
      maxRetries: MAX_RETRIES,
      maxAttempts: MAX_ATTEMPTS,
      callIntervalMs: CALL_INTERVAL_MS
    },
    totalThemes: summaryRows.length,
    successCount: summaryRows.filter((r) => r.success).length,
    firstPassCount: summaryRows.filter((r) => r.firstPass).length,
    totalAttempts: summaryRows.reduce((sum, r) => sum + r.attempts, 0),
    totalRetries: summaryRows.reduce((sum, r) => sum + r.retries, 0),
    totalTokenUsage: summaryRows.reduce(
      (acc, r) => {
        acc.promptTokens += r.tokenUsage.promptTokens;
        acc.completionTokens += r.tokenUsage.completionTokens;
        acc.totalTokens += r.tokenUsage.totalTokens;
        return acc;
      },
      { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
    ),
    themes: summaryRows
  };

  const summaryPath = path.join(expandedV2Dir, 'summary.json');
  fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(`[saved] ${path.relative(projectRoot, summaryPath)}`);

  const csvLines = [['题材', '卡牌', 'humanReview', '问题原因'].join(',')];
  for (const row of reviewRows) {
    csvLines.push([row.theme, row.card, row.humanReview, row.issueReason].map(csvEscape).join(','));
  }
  const reviewPath = path.join(expandedV2Dir, 'review-v2.csv');
  fs.writeFileSync(reviewPath, `\uFEFF${csvLines.join('\r\n')}\r\n`, 'utf8');
  console.log(`[saved] ${path.relative(projectRoot, reviewPath)}`);

  console.log(
    `[summary] 成功 ${summary.successCount}/${summary.totalThemes}，首次通过 ${summary.firstPassCount}/${summary.totalThemes}，总尝试 ${summary.totalAttempts}，总重试 ${summary.totalRetries}，总耗时 ${summary.durationMs}ms`
  );
  if (summary.successCount !== summary.totalThemes) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`[error] ${error && error.stack ? error.stack : String(error)}`);
  process.exitCode = 1;
});
