/* 群雄争霸 · 三国题材地产策略原型 — 静态数据
 * 说明：为保持规则引擎与旧测试稳定，内部字段（GAME_DATA、type、id、deck、effect）
 * 仍沿用原项目的命名；玩家可见的名称、文案与货币单位已全部三国化。
 */
(function (root, factory) {
  'use strict';
  const data = factory();
  root.GAME_DATA = data;
  if (typeof module === 'object' && module.exports) module.exports = data;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const groups = [
    { id: 'xibei', name: '西凉', color: '#9b6a45', dark: '#5a3b24', houseCost: 500 },
    { id: 'dongbei', name: '淮南', color: '#7fa7b8', dark: '#315e70', houseCost: 500 },
    { id: 'zhongyuan', name: '河北', color: '#b77b8c', dark: '#6d3348', houseCost: 1000 },
    { id: 'changjiang', name: '荆楚', color: '#c88f50', dark: '#7a4c18', houseCost: 1000 },
    { id: 'xinan', name: '巴蜀', color: '#b65345', dark: '#6f2118', houseCost: 1500 },
    { id: 'dongnan', name: '江东', color: '#cbb35b', dark: '#746018', houseCost: 1500 },
    { id: 'wanqu', name: '中原', color: '#5a8a70', dark: '#254f3e', houseCost: 2000 },
    { id: 'guoji', name: '王畿', color: '#3f5f86', dark: '#1c314c', houseCost: 2000 }
  ];

  // 同一州域的城池采用“八方交错”布阵，尽量分散在棋盘各处，避免同州连片
  const cities = {
    1: { name: '武威', group: 'xibei', price: 600, rent: [20, 100, 300, 900, 1600, 2500] },
    3: { name: '寿春', group: 'dongbei', price: 1000, rent: [60, 300, 900, 2700, 4000, 5500] },
    6: { name: '南皮', group: 'zhongyuan', price: 1400, rent: [100, 500, 1500, 4500, 6250, 7500] },
    8: { name: '襄阳', group: 'changjiang', price: 1800, rent: [140, 700, 2000, 5500, 7500, 9500] },
    9: { name: '汉中', group: 'xinan', price: 2200, rent: [180, 900, 2500, 7000, 8750, 10500] },
    11: { name: '建业', group: 'dongnan', price: 2600, rent: [220, 1100, 3300, 8000, 9750, 11500] },
    13: { name: '许昌', group: 'wanqu', price: 3000, rent: [260, 1300, 3900, 9000, 11000, 12750] },
    14: { name: '洛阳', group: 'guoji', price: 3500, rent: [350, 1750, 5000, 11000, 13000, 15000] },
    16: { name: '天水', group: 'xibei', price: 600, rent: [20, 100, 300, 900, 1600, 2500] },
    18: { name: '合肥', group: 'dongbei', price: 1000, rent: [60, 300, 900, 2700, 4000, 5500] },
    19: { name: '平原', group: 'zhongyuan', price: 1400, rent: [100, 500, 1500, 4500, 6250, 7500] },
    21: { name: '江陵', group: 'changjiang', price: 1800, rent: [140, 700, 2000, 5500, 7500, 9500] },
    23: { name: '成都', group: 'xinan', price: 2200, rent: [180, 900, 2500, 7000, 8750, 10500] },
    24: { name: '吴郡', group: 'dongnan', price: 2600, rent: [220, 1100, 3300, 8000, 9750, 11500] },
    26: { name: '邺城', group: 'wanqu', price: 3000, rent: [260, 1300, 3900, 9000, 11000, 12750] },
    27: { name: '长安', group: 'guoji', price: 4000, rent: [500, 2000, 6000, 14000, 17000, 20000] },
    29: { name: '汝南', group: 'dongbei', price: 1200, rent: [80, 400, 1000, 3000, 4500, 6000] },
    31: { name: '北海', group: 'zhongyuan', price: 1600, rent: [120, 600, 1800, 5000, 7000, 9000] },
    32: { name: '长沙', group: 'changjiang', price: 2000, rent: [160, 800, 2200, 6000, 8000, 10000] },
    34: { name: '江州', group: 'xinan', price: 2400, rent: [200, 1000, 3000, 7500, 9250, 11000] },
    37: { name: '会稽', group: 'dongnan', price: 2800, rent: [240, 1200, 3600, 8500, 10250, 12000] },
    39: { name: '宛城', group: 'wanqu', price: 3200, rent: [280, 1500, 4500, 10000, 12000, 14000] }
  };

  const tiles = [];
  for (let id = 0; id < 40; id += 1) {
    if (cities[id]) {
      const c = cities[id];
      const g = groups.find((x) => x.id === c.group);
      tiles.push({
        id,
        type: 'city',
        name: c.name,
        group: c.group,
        groupName: g.name,
        price: c.price,
        rent: c.rent,
        houseCost: g.houseCost,
        subtitle: g.name
      });
      continue;
    }
    const special = {
      0: { type: 'go', name: '起兵', subtitle: '经过领取 2,000 两', icon: 'start' },
      2: { type: 'chance', name: '锦囊', subtitle: '抽一张锦囊', icon: 'chance' },
      4: { type: 'tax', name: '赋税', subtitle: '缴纳军资的 10%', icon: 'tax', taxType: 'income' },
      5: { type: 'transport', name: '虎牢关', subtitle: '关隘', icon: 'train', price: 2000 },
      7: { type: 'fortune', name: '天命', subtitle: '抽一张天命', icon: 'fortune' },
      10: { type: 'jail', name: '天牢', subtitle: '仅探监', icon: 'jail' },
      12: { type: 'utility', name: '官渡粮仓', subtitle: '粮仓产业', icon: 'grain', price: 1500 },
      15: { type: 'transport', name: '潼关', subtitle: '关隘', icon: 'train', price: 2000 },
      17: { type: 'fortune', name: '天命', subtitle: '抽一张天命', icon: 'fortune' },
      20: { type: 'parking', name: '诸侯会盟', subtitle: '稍作休整', icon: 'parking' },
      22: { type: 'chance', name: '锦囊', subtitle: '抽一张锦囊', icon: 'chance' },
      25: { type: 'transport', name: '剑阁', subtitle: '关隘', icon: 'train', price: 2000 },
      28: { type: 'utility', name: '盐铁官营', subtitle: '盐铁产业', icon: 'salt', price: 1500 },
      30: { type: 'goToJail', name: '下狱', subtitle: '直接押入天牢', icon: 'goToJail' },
      33: { type: 'wheel', name: '天命轮', subtitle: '转动天命轮', icon: 'wheel' },
      35: { type: 'transport', name: '阳平关', subtitle: '关隘', icon: 'train', price: 2000 },
      36: { type: 'chance', name: '锦囊', subtitle: '抽一张锦囊', icon: 'chance' },
      38: { type: 'tax', name: '军饷', subtitle: '支付 1,000 两', icon: 'luxury', taxType: 'luxury' }
    }[id];
    if (!special) throw new Error('缺少格子数据: ' + id);
    tiles.push(Object.assign({ id }, special));
  }

  const players = [
    { name: '曹操', color: '#3e7fc4', dark: '#1c3e6b', token: '魏' },
    { name: '刘备', color: '#c24f3f', dark: '#6f241c', token: '蜀' },
    { name: '孙权', color: '#3f8f68', dark: '#1d4c35', token: '吴' },
    { name: '袁绍', color: '#b58732', dark: '#6a4a12', token: '袁' },
    { name: '吕布', color: '#7f68c4', dark: '#3f2f73', token: '吕' },
    { name: '董卓', color: '#7a574b', dark: '#412a22', token: '董' }
  ];

  const cards = [
    /* 锦囊 */
    {
      id: 'ch_01', deck: 'chance', title: '千里走单骑', icon: 'horse',
      text: '单骑千里，前往长安；若经过起兵处，领取 2,000 两。',
      effect: { type: 'moveTo', tile: 27 }
    },
    {
      id: 'ch_02', deck: 'chance', title: '驿马传书', icon: 'horse',
      text: '前往顺时针方向最近的关隘。',
      effect: { type: 'moveNearest', tileType: 'transport' }
    },
    {
      id: 'ch_03', deck: 'chance', title: '军纪涣散', icon: 'scroll',
      text: '军纪不严，被罚 500 两。',
      effect: { type: 'lose', amount: 500 }
    },
    {
      id: 'ch_04', deck: 'chance', title: '得遇名士', icon: 'people',
      text: '得遇名士相投，获得 1,000 两。',
      effect: { type: 'gain', amount: 1000 }
    },
    {
      id: 'ch_05', deck: 'chance', title: '屯田丰收', icon: 'grain',
      text: '屯田丰收，获得 1,500 两。',
      effect: { type: 'gain', amount: 1500 }
    },
    {
      id: 'ch_06', deck: 'chance', title: '误入歧途', icon: 'compass',
      text: '误入歧途，后退 3 格。',
      effect: { type: 'moveBack', steps: 3 }
    },
    {
      id: 'ch_07', deck: 'chance', title: '鸿门宴', icon: 'jail',
      text: '赴鸿门宴，直接押入天牢；不经过起兵处，也不能领取 2,000 两。',
      effect: { type: 'goToJail' }
    },
    {
      id: 'ch_08', deck: 'chance', title: '免罪金牌', icon: 'edict',
      text: '获得一道「免罪金牌」，可在下狱时使用。',
      effect: { type: 'jailCard' }
    },
    {
      id: 'ch_09', deck: 'chance', title: '赈济灾民', icon: 'heart',
      text: '赈济灾民，支出 800 两。',
      effect: { type: 'lose', amount: 800 }
    },
    {
      id: 'ch_10', deck: 'chance', title: '会盟休整', icon: 'parking',
      text: '前往诸侯会盟处；若开启会盟赏金，可领取全部赏金。',
      effect: { type: 'moveTo', tile: 20 }
    },
    {
      id: 'ch_11', deck: 'chance', title: '修缮城防', icon: 'hammer',
      text: '每座营寨支付 200 两，每座主城支付 800 两，用于修缮城防。',
      effect: { type: 'repairs', house: 200, hotel: 800 }
    },
    {
      id: 'ch_12', deck: 'chance', title: '直取洛阳', icon: 'horse',
      text: '兵锋直指洛阳；若经过起兵处，领取 2,000 两。',
      effect: { type: 'moveTo', tile: 14 }
    },
    {
      id: 'ch_13', deck: 'chance', title: '班师回朝', icon: 'start',
      text: '班师回朝，回到起兵处，领取 2,000 两。',
      effect: { type: 'goToStart' }
    },
    {
      id: 'ch_14', deck: 'chance', title: '献图有功', icon: 'scroll',
      text: '献上舆图有功，获得 800 两。',
      effect: { type: 'gain', amount: 800 }
    },
    /* 天命 */
    {
      id: 'fo_01', deck: 'fortune', title: '屯田令', icon: 'grain',
      text: '颁布屯田令，获得 2,000 两。',
      effect: { type: 'gain', amount: 2000 }
    },
    {
      id: 'fo_02', deck: 'fortune', title: '开凿运河', icon: 'water',
      text: '漕运畅通，获得 1,000 两。',
      effect: { type: 'gain', amount: 1000 }
    },
    {
      id: 'fo_03', deck: 'fortune', title: '三顾茅庐', icon: 'people',
      text: '求得贤才，获得 1,500 两。',
      effect: { type: 'gain', amount: 1500 }
    },
    {
      id: 'fo_04', deck: 'fortune', title: '百姓拥戴', icon: 'heart',
      text: '民心所向，获得 500 两。',
      effect: { type: 'gain', amount: 500 }
    },
    {
      id: 'fo_05', deck: 'fortune', title: '天子赦令', icon: 'edict',
      text: '获得一道「免罪金牌」，可在下狱时使用。',
      effect: { type: 'jailCard' }
    },
    {
      id: 'fo_06', deck: 'fortune', title: '开仓放粮', icon: 'grain',
      text: '开仓放粮，获得 1,200 两。',
      effect: { type: 'gain', amount: 1200 }
    },
    {
      id: 'fo_07', deck: 'fortune', title: '奇货可居', icon: 'key',
      text: '免费赎回一处已质押的封地；若没有已质押封地则无事发生。',
      effect: { type: 'freeRedeem' }
    },
    {
      id: 'fo_08', deck: 'fortune', title: '加固城防', icon: 'hammer',
      text: '每座营寨获得 200 两、每座主城获得 800 两的加固补贴。',
      effect: { type: 'gainRepairs', house: 200, hotel: 800 }
    },
    {
      id: 'fo_09', deck: 'fortune', title: '诸侯会盟', icon: 'parking',
      text: '前往诸侯会盟处；若开启会盟赏金，可领取全部赏金。',
      effect: { type: 'moveTo', tile: 20 }
    },
    {
      id: 'fo_10', deck: 'fortune', title: '衣锦还乡', icon: 'start',
      text: '回到起兵处，领取 2,000 两。',
      effect: { type: 'goToStart' }
    },
    {
      id: 'fo_11', deck: 'fortune', title: '轻骑驰援', icon: 'horse',
      text: '前往顺时针方向最近的关隘。',
      effect: { type: 'moveNearest', tileType: 'transport' }
    },
    {
      id: 'fo_12', deck: 'fortune', title: '问鼎中原', icon: 'horse',
      text: '兵临洛阳；若经过起兵处，领取 2,000 两。',
      effect: { type: 'moveTo', tile: 14 }
    },
    {
      id: 'fo_13', deck: 'fortune', title: '逐鹿中原', icon: 'horse',
      text: '前往宛城；若经过起兵处，领取 2,000 两。',
      effect: { type: 'moveTo', tile: 39 }
    },
    {
      id: 'fo_14', deck: 'fortune', title: '筑城令', icon: 'build',
      text: '免费筑起 1 座营寨（仅限可合法营建的封地）。',
      effect: { type: 'freeBuild', count: 1 }
    }
  ];

  const wheel = [
    { id: 'w1', label: '大获全胜 · +5,000 两', short: '+5,000', type: 'gain', amount: 5000, tone: 'good' },
    { id: 'w2', label: '小胜一仗 · +2,000 两', short: '+2,000', type: 'gain', amount: 2000, tone: 'good' },
    { id: 'w3', label: '折损军资 · -1,000 两', short: '-1,000', type: 'lose', amount: 1000, tone: 'bad' },
    { id: 'w4', label: '缴获辎重 · +1,000 两', short: '+1,000', type: 'gain', amount: 1000, tone: 'good' },
    { id: 'w5', label: '府库充盈 · 军资变为 10,000 两', short: '军资1万', type: 'setCash', amount: 10000, tone: 'special' },
    { id: 'w6', label: '损兵折将 · -2,000 两', short: '-2,000', type: 'lose', amount: 2000, tone: 'bad' },
    { id: 'w7', label: '纳贡求和 · 交出 20% 军资', short: '纳贡20%', type: 'percent', rate: 0.2, tone: 'bad' },
    { id: 'w8', label: '赎回旧地 · 免费赎回一处质押封地', short: '免费赎回', type: 'freeRedeem', tone: 'good' },
    { id: 'w9', label: '筑城令 · 免费筑 2 座营寨', short: '筑城×2', type: 'freeBuild', count: 2, tone: 'good' },
    { id: 'w10', label: '赈济弱小 · 向最穷诸侯支付 1,000 两', short: '济弱1,000', type: 'payPoorest', amount: 1000, tone: 'bad' },
    { id: 'w11', label: '诸侯会盟 · 前往会盟处', short: '去会盟', type: 'goParking', tone: 'special' },
    { id: 'w12', label: '打入天牢 · 直接下狱', short: '下狱', type: 'jail', tone: 'bad' }
  ];

  return {
    meta: {
      title: '群雄争霸',
      titleCn: '群雄争霸',
      edition: '三国争霸版',
      tagline: '六人同屏 · 乱世争霸',
      currency: '两'
    },
    rules: {
      startCash: 15000,
      startCashOptions: [15000, 25000],
      goSalary: 2000,
      jailBail: 1000,
      jailMaxTurns: 3,
      maxHouses: 5,
      auctionStartRate: 0.1,
      auctionMinStart: 100,
      auctionStep: 100,
      mortgageInterestRate: 0.1,
      transportRent: [250, 500, 1000, 2000],
      utilityMultiplier: [40, 100],
      incomeTaxRate: 0.1,
      luxuryTax: 1000,
      defaultParkingJackpot: true,
      // 开局竞拍限制：firstRound = 所有诸侯首轮只竞拍；firstTurn = 仅先手首回合；off = 不限制
      openingAuctionMode: 'firstRound'
    },
    groups,
    tiles,
    players,
    cards,
    wheel,
    playerDefaults: {
      minPlayers: 2,
      maxPlayers: 6,
      defaultPlayers: 6
    }
  };
});
