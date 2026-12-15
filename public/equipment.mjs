function weapon(type, name, points, group, [basic, light, heavy, jump], traits = {}) {
  const range = group === 'ranged' ? 'far' : 'near';
  const damage = { basic, light, heavy, jump };
  const reach = group === 'pole' ? 2 : group !== 'ranged' ? 1 : type === 'rider_bow' ? 4 : ['crossbow', 'qin_crossbow'].includes(type) ? 6 : 5;
  const summary = `攻击距离 ${range === 'far' ? '2' : '1'}–${reach}。` + (range === 'near'
    ? `近身轻击 ${light}，重击 ${heavy}，跃击 ${jump}。`
    : `远距轻击 ${light}，重击 ${heavy}。`);
  const effects = [
    traits.interrupt && '近身轻击可打断普通重击。',
    traits.leap && '在射程外 1 点可跃击，成功接近 1 点并闪避目标的普通远射。回合移动先结算。',
    traits.intercept && '重击可拦截目标的跃击或冲锋。',
    traits.charge && '装备坐骑且未受阻时，重击可冲锋，额外距离为移动力减 1。',
    traits.aim && '远距重击可拦截目标的跃击。',
    traits.reload && `每次攻击后冷却 ${traits.reload} 回合。`,
    traits.armorPierce && `重击削减目标 ${traits.armorPierce} 点被动护甲减伤。`,
  ];
  return { type, name, points, kind: 'weapon', group, note: summary + effects.filter(Boolean).join(''), weapon: { range, reach, damage, ...traits } };
}

function shield(type, name, points, normal, heavy) {
  const effect = heavy ? `遇重击时额外抵消 ${heavy} 点` : '遇重击时额外减伤失效';
  return { type, name, points, kind: 'armor', group: 'shield', note: `防守额外抵消 ${normal} 点伤害，${effect}。`, shield: { normal, heavy } };
}

function armor(type, name, points, protection, note) {
  return { type, name, points, kind: 'armor', group: 'armor', note, armor: protection };
}

function mount(type, name, points, damage, closes) {
  const move = type === 'horse' ? 3 : 2;
  const adjustment = damage === 0 ? '' : `，冲锋伤害 ${damage > 0 ? '＋' : '−'}${Math.abs(damage)}`;
  const landing = closes ? '，成功冲锋后接近 1 点' : '，成功冲锋后距离不变';
  return { type, name, points, kind: 'mount', group: 'mount', note: `移动力 ${move}；可配合马槊冲锋${adjustment}${landing}。`, ride: { damage, closes, move } };
}

export const EQUIPMENT_GROUPS = [
  { id: 'blade', label: '刀剑' },
  { id: 'pole', label: '长兵' },
  { id: 'impact', label: '斧锤棍锏' },
  { id: 'ranged', label: '弓弩' },
  { id: 'shield', label: '盾牌' },
  { id: 'armor', label: '护甲' },
  { id: 'mount', label: '坐骑' },
];

export const EQUIPMENT = [
  weapon('sword', '轻剑', 1, 'blade', [2, 4, 7, 4], { interrupt: true, leap: true }),
  weapon('dagger', '短刀', 1, 'blade', [2, 4, 7, 4]),
  weapon('stiletto', '匕首', 1, 'blade', [2, 5, 5, 4]),
  weapon('willow_saber', '柳叶刀', 2, 'blade', [2, 6, 6, 4]),
  weapon('ring_pommel', '环首刀', 2, 'blade', [2, 3, 8, 5]),
  weapon('goose_saber', '雁翎刀', 2, 'blade', [2, 5, 7, 5]),
  weapon('bronze_sword', '青铜剑', 1, 'blade', [3, 3, 6, 4], { interrupt: true }),
  weapon('yue_sword', '越王剑', 2, 'blade', [2, 4, 6, 5], { leap: true }),
  weapon('waist_saber', '腰刀', 1, 'blade', [3, 4, 6, 3]),
  weapon('long_saber', '长刀', 2, 'blade', [3, 4, 8, 3]),

  weapon('spear', '长枪', 2, 'pole', [2, 4, 7, 4], { intercept: true }),
  weapon('lance', '马槊', 2, 'pole', [2, 4, 7, 4], { charge: true }),
  weapon('bronze_spear', '青铜矛', 1, 'pole', [2, 3, 6, 3], { intercept: true }),
  weapon('dagger_axe', '铜戈', 1, 'pole', [2, 3, 6, 5]),
  weapon('halberd', '青铜戟', 2, 'pole', [2, 3, 7, 5], { intercept: true }),
  weapon('iron_spear', '铁矛', 2, 'pole', [3, 3, 8, 4]),
  weapon('moon_blade', '偃月刀', 2, 'pole', [2, 3, 9, 3]),
  weapon('tang', '镗', 2, 'pole', [2, 3, 8, 2], { intercept: true }),

  weapon('axe', '战斧', 2, 'impact', [2, 4, 7, 4], { armorPierce: 1 }),
  weapon('bronze_axe', '铜钺', 2, 'impact', [1, 4, 8, 4], { armorPierce: 1 }),
  weapon('hammer', '铁锤', 2, 'impact', [2, 3, 7, 3], { armorPierce: 2 }),
  weapon('mace', '铁锏', 1, 'impact', [2, 4, 6, 3], { armorPierce: 1 }),
  weapon('staff', '木棍', 1, 'impact', [3, 4, 5, 4]),

  weapon('bow', '弓', 2, 'ranged', [2, 3, 6, 0], { aim: true }),
  weapon('horn_bow', '角弓', 2, 'ranged', [2, 4, 5, 0], { aim: true }),
  weapon('rider_bow', '骑弓', 1, 'ranged', [2, 3, 5, 0]),
  weapon('crossbow', '弩', 2, 'ranged', [2, 3, 6, 0], { reload: 1 }),
  weapon('qin_crossbow', '秦弩', 2, 'ranged', [2, 3, 8, 0], { reload: 2 }),

  shield('shield', '盾牌', 1, 3, 0),
  shield('rattan_shield', '藤牌', 1, 2, 1),
  shield('round_shield', '圆盾', 2, 4, 0),
  shield('iron_shield', '铁盾', 2, 3, 2),
  armor('cloth', '布甲', 1, { all: 1 }, '每次受击减免 1 点伤害。'),
  armor('mail', '锁甲', 2, { all: 2 }, '每次受击减免 2 点伤害。'),
  armor('plate', '札甲', 2, { all: 1, heavy: 3 }, '重击伤害减免 3 点，其他攻击减免 1 点。'),
  armor('hide_armor', '皮甲', 1, { light: 2, jump: 2 }, '轻击和跃击伤害减免 2 点。'),
  armor('helmet', '兜鍪', 1, { heavy: 2 }, '重击伤害减免 2 点。'),

  mount('horse', '快马', 2, 0, true),
  mount('packhorse', '驮马', 1, -1, true),
  mount('warhorse', '战马', 2, 1, false),
];

export const PACK_PRESETS = [
  { name: '均衡', types: ['sword', 'shield', 'cloth', 'halberd', 'bow', 'crossbow', 'lance', 'horse', 'mail'] },
  { name: '近战', types: ['stiletto', 'bronze_spear', 'rattan_shield', 'ring_pommel', 'moon_blade', 'lance', 'warhorse', 'plate', 'hammer'] },
  { name: '远射', types: ['sword', 'rider_bow', 'helmet', 'spear', 'horn_bow', 'qin_crossbow', 'iron_shield', 'mail', 'yue_sword'] },
];
