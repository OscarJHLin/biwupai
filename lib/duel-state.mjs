import { EQUIPMENT, PACK_PRESETS } from '../public/equipment.mjs';
export { EQUIPMENT, PACK_PRESETS };
const MAX_HP = 30, MAX_ROUNDS = 30, HAND_LIMIT = 8;
const ACTIONS = [
  ['light', '轻击', 'action', '轻击伤害和特殊效果由所用武器决定。'],
  ['heavy', '重击', 'action', '重击伤害和特殊效果由所用武器决定。'],
  ['jump', '跳跃', 'action', '跳跃伤害和特殊效果由所用武器决定。'],
  ['guard', '防守', 'action', '本回合抵消 4 点伤害。'],
  ['support', '支援', 'special', '额外抽两张行动牌。'],
  ['heal', '治疗', 'special', '恢复 4 点生命，最高 30。'],
  ['drum', '擂鼓', 'special', '下一次攻击增加 3 点伤害。'],
];
const byType = type => EQUIPMENT.find(c => c.type === type);
function shuffle(items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function say(d, message) { d.log.unshift(message); d.log = d.log.slice(0, 20); }
function draw(d, p, count = 1, attackOnly = false) {
  for (let i = 0; i < count; i++) {
    if (!attackOnly && p.hand.length >= HAND_LIMIT) break;
    if (!d.deck.length && d.discard.length) { d.deck = shuffle(d.discard); d.discard = []; }
    let index = attackOnly ? d.deck.findIndex(c => ['light', 'heavy', 'jump'].includes(c.type)) : d.deck.length - 1;
    if (index < 0 && attackOnly && d.discard.some(c => ['light', 'heavy', 'jump'].includes(c.type))) {
      d.deck = shuffle([...d.deck, ...d.discard]); d.discard = [];
      index = d.deck.findIndex(c => ['light', 'heavy', 'jump'].includes(c.type));
    }
    if (index < 0) break;
    p.hand.push(d.deck.splice(index, 1)[0]);
  }
}
function dealEquipment(d) {
  const pool = shuffle(d.fighters.flatMap(p => p.contribution.map(type => ({ ...byType(type), id: `e${d.nextId++}` }))));
  // Deal one weapon to each player before filling either hand.
  for (const p of shuffle(d.fighters)) {
    const index = pool.findIndex(c => c.kind === 'weapon');
    p.equipmentDraw.push(pool.splice(index, 1)[0]);
  }
  for (const points of [1, 2]) {
    for (const p of shuffle(d.fighters)) {
      while (p.equipmentDraw.filter(c => c.points === points).length < (points === 1 ? 2 : 4)) {
        const index = pool.findIndex(c => c.points === points);
        p.equipmentDraw.push(pool.splice(index, 1)[0]);
      }
    }
  }
  d.phase = 'equip';
  say(d, '所有人已贡献装备，各自抽取 10 点装备。');
}
function weapons(p, d) { return p.equipment.filter(c => c.kind === 'weapon' && (p.cooldowns[c.id] || 0) < d.round); }
function bestMount(p) { return p.equipment.filter(c => c.ride).sort((a, b) => b.ride.damage - a.ride.damage)[0]; }
function publicCard(c) { const { id, type, name, points, kind, group, note } = c; return { id, type, name, points, kind, group, note }; }
function distanceBetween(d, a, b) { return d.distances[d.fighters.indexOf(a)][d.fighters.indexOf(b)]; }
function setDistance(d, a, b, value) { const i = d.fighters.indexOf(a), j = d.fighters.indexOf(b); d.distances[i][j] = d.distances[j][i] = Math.max(1, Math.min(8, value)); }
function movePoints(d, p) { return p.stallUntil === d.round ? 0 : Math.max(1, ...p.equipment.filter(c => c.ride).map(c => c.ride.move)); }
function projected(d, p, target) { const m = p.movement; return Math.max(1, Math.min(8, distanceBetween(d, p, target) + (m?.targetId === target.id ? (m.direction === 'toward' ? -m.points : m.points) : 0))); }
function attackRange(p, w, type, distance) {
  const min = w.weapon.range === 'far' ? 2 : 1, reach = w.weapon.reach;
  const mount = type === 'heavy' && w.weapon.charge && p.stallUntil !== p.currentRound ? bestMount(p) : null;
  const leap = type === 'jump' && w.weapon.leap && distance === reach + 1;
  const charge = mount && distance > reach && distance <= reach + mount.ride.move - 1;
  const conditional = type === 'heavy' && w.weapon.intercept && distance > reach && distance <= reach + 2;
  return { available: !(type === 'jump' && w.weapon.range === 'far') && ((distance >= min && distance <= reach) || leap || !!charge || conditional), conditional, leap, charge: !!charge, mount };
}
function options(d, p) {
  if (d.phase !== 'battle' || p.pending || p.hp <= 0) return [];
  const round = d.round, result = [{ action: 'guard', payload: { round }, label: '防守', note: '抵消每次来袭 3 点伤害，盾具可额外抵消。', available: true }];
  const used = p.equipment.reduce((n, c) => n + c.points, 0);
  for (const gear of p.equipmentDraw) {
    const available = used + gear.points <= 5 && !p.equipment.some(c => c.type === gear.type);
    result.push({ action: 'equip', payload: { round, gearId: gear.id }, label: `装备${gear.name}`, note: available ? '本回合结算后生效。' : '装备类型重复或超过 5 点上限。', available });
  }
  for (const c of p.hand) {
    if (!['light', 'heavy', 'jump'].includes(c.type)) { result.push({ action: 'play', payload: { round, cardId: c.id }, label: c.name, note: c.note, available: true }); continue; }
    for (const w of weapons(p, d)) for (const target of d.fighters.filter(f => f !== p && f.hp > 0)) {
      const distance = projected(d, p, target), state = attackRange({ ...p, currentRound: round }, w, c.type, distance);
      const damage = w.weapon.damage[c.type] + (state.charge ? state.mount.ride.damage : 0);
      const detail = [`基础伤害 ${damage}`, `射程 ${w.weapon.range === 'far' ? 2 : 1}–${w.weapon.reach}`, `预计距离 ${distance}`];
      if (c.type === 'light' && w.weapon.interrupt) detail.push('可打断目标普通重击');
      if (c.type === 'heavy' && w.weapon.aim) detail.push('可瞄准拦截跃击');
      if (c.type === 'heavy' && w.weapon.armorPierce) detail.push(`忽略 ${w.weapon.armorPierce} 点护甲`);
      if (w.weapon.reload) detail.push(`冷却 ${w.weapon.reload} 回合`);
      if (state.conditional) detail.push('仅拦截目标向自己发起并能进入射程的跃击或冲锋');
      if (state.leap) detail.push('跃击可接近 1 点，瞄准或架枪可拦截');
      if (state.charge) detail.push(state.mount.ride.closes ? '冲锋可接近 1 点' : '冲锋保持距离');
      if (!state.available) detail.push(c.type === 'jump' && w.weapon.range === 'far' ? '远程武器不能跃击' : '超出射程');
      const label = `${w.name} · ${state.conditional ? '架枪' : state.charge ? '冲锋' : c.type === 'jump' ? '跃击' : c.type === 'heavy' && w.weapon.aim ? '瞄准' : c.name}`;
      for (const mount of [null, ...target.equipment.filter(e => e.ride)]) {
        result.push({ action: 'play', payload: { round, cardId: c.id, weaponId: w.id, targetId: target.id, ...(mount ? { mountId: mount.id } : {}) }, label, note: detail.join('。') + (mount ? `。目标坐骑 ${mount.name}` : '') + '。', available: state.available });
      }
    }
  }
  return result;
}
function matches(a, b) { return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]); }
function resolve(room) {
  const d = room.duel, fighters = d.fighters.filter(p => p.hp > 0), exchange = [];
  const record = text => exchange.push(text), fighter = id => fighters.find(p => p.id === id);
  const orders = new Map(fighters.map(p => {
    const o = p.pending; p.lastWeaponId = o.weaponId || null;
    const card = o.cardId ? p.hand.find(c => c.id === o.cardId) : null, weapon = o.weaponId ? p.equipment.find(c => c.id === o.weaponId) : null;
    if (card) { p.hand.splice(p.hand.indexOf(card), 1); d.discard.push(card); }
    if (weapon?.weapon.reload) p.cooldowns[weapon.id] = d.round + weapon.weapon.reload;
    return [p.id, { ...o, card, weapon, type: card?.type || o.action }];
  }));
  for (let i = 0; i < fighters.length; i++) for (let j = i + 1; j < fighters.length; j++) {
    const a = fighters[i], b = fighters[j];
    const delta = (p, target) => p.movement?.targetId === target.id ? (p.movement.direction === 'toward' ? -p.movement.points : p.movement.points) : 0;
    const old = distanceBetween(d, a, b); setDistance(d, a, b, old + delta(a, b) + delta(b, a));
    if (old !== distanceBetween(d, a, b)) record(`${a.name}与${b.name}距离变为 ${distanceBetween(d, a, b)}。`);
  }
  for (const p of fighters) {
    const o = orders.get(p.id);
    if (o.type === 'heal') { const n = Math.min(4, MAX_HP - p.hp); p.hp += n; record(`${p.name}治疗，恢复 ${n} 点生命。`); }
    if (o.type === 'support') { draw(d, p, 2); record(`${p.name}使用支援。`); }
    if (o.type === 'drum') { p.drum = true; record(`${p.name}擂鼓。`); }
  }
  const damage = new Map(fighters.map(p => [p.id, 0])), hitBy = new Set(), stalledNext = new Set(), closePairs = [];
  const stateOf = (p, o, target) => attackRange({ ...p, currentRound: d.round }, o.weapon, o.type, distanceBetween(d, p, target));
  for (const p of fighters) {
    const o = orders.get(p.id); if (!o.weapon) continue;
    const target = fighter(o.targetId), rival = orders.get(target.id), distance = distanceBetween(d, p, target), own = stateOf(p, o, target);
    const directed = rival.weapon && rival.targetId === p.id;
    const rs = directed ? stateOf(target, rival, p) : null;
    const intercept = directed && o.type === 'heavy' && o.weapon.weapon.intercept && (rs.leap || rs.charge) && distance - (rs.leap ? 1 : rs.mount.ride.move - 1) <= o.weapon.weapon.reach;
    const aim = directed && o.type === 'heavy' && o.weapon.weapon.aim && rs.leap && own.available;
    const rivalIntercept = directed && rival.type === 'heavy' && rival.weapon.weapon.intercept && (own.leap || own.charge) && distance - (own.leap ? 1 : own.mount.ride.move - 1) <= rival.weapon.weapon.reach;
    const rivalAim = directed && rival.type === 'heavy' && rival.weapon.weapon.aim && own.leap && rs.available;
    const interrupted = directed && o.type === 'heavy' && !own.charge && rival.type === 'light' && rival.weapon.weapon.interrupt && rs.available && distance <= rival.weapon.weapon.reach;
    const evaded = directed && o.weapon.weapon.range === 'far' && rs.leap && !aim && !intercept;
    if ((own.leap || own.charge) && (rivalIntercept || rivalAim)) { record(`${p.name}的进攻被${target.name}拦截。`); continue; }
    if (interrupted) { record(`${p.name}的重击被${target.name}打断。`); continue; }
    if (evaded) { record(`${p.name}的远射被${target.name}跃击闪避。`); continue; }
    if (!own.available || (own.conditional && !intercept)) { record(`${p.name}攻击未命中：距离或拦截条件不满足。`); continue; }
    if (own.leap || (own.charge && own.mount.ride.closes)) closePairs.push([p, target]);
    let amount = o.weapon.weapon.damage[o.type] + (own.charge ? own.mount.ride.damage : 0);
    if (p.drum) { amount += 3; p.drum = false; }
    let block = rival.type === 'guard' ? (rival.action === 'guard' ? 3 : 4) : 0;
    const shield = block && target.equipment.filter(c => c.shield).sort((x, y) => (y.shield[o.type === 'heavy' ? 'heavy' : 'normal'] || 0) - (x.shield[o.type === 'heavy' ? 'heavy' : 'normal'] || 0))[0];
    block += shield?.shield?.[o.type === 'heavy' ? 'heavy' : 'normal'] || 0;
    const armor = target.equipment.filter(c => c.armor).sort((x, y) => (y.armor[o.type] ?? y.armor.all ?? 0) - (x.armor[o.type] ?? x.armor.all ?? 0))[0];
    block += armor ? Math.max(0, (armor.armor[o.type] ?? armor.armor.all ?? 0) - (o.type === 'heavy' ? o.weapon.weapon.armorPierce || 0 : 0)) : 0;
    const hit = Math.max(0, amount - block);
    if (o.mountId) { if (hit > 0) stalledNext.add(target.id); const mount = target.equipment.find(c => c.id === o.mountId); record(`${p.name}使用${o.weapon.name}${o.card.name}攻击${target.name}的${mount.name}，造成 ${hit} 点冲击${hit ? '，下回合无法移动' : ''}。`); }
    else { damage.set(target.id, damage.get(target.id) + hit); if (hit > 0) hitBy.add(p.id); record(`${p.name}使用${o.weapon.name}${o.card.name}攻击${target.name}：伤害 ${hit} 点。`); }
  }
  for (const p of fighters) if (stalledNext.has(p.id)) p.stallUntil = d.round + 1;
  for (const [p, target] of closePairs) setDistance(d, p, target, distanceBetween(d, p, target) - 1);
  fighters.forEach(p => { const loss = Math.min(p.hp, damage.get(p.id)); p.hp -= loss; if (loss) record(`${p.name}本回合生命减少 ${loss} 点。`); });
  if (!d.firstBloodIds.length && hitBy.size) { d.firstBloodIds = fighters.filter(p => hitBy.has(p.id)).map(p => p.id); for (const p of fighters.filter(p => hitBy.has(p.id))) draw(d, p, 1, true); record(`首伤奖励：${d.firstBloodIds.length} 人各抽取一张攻击牌。`); }
  for (const p of fighters) {
    if (p.pending.action === 'equip') { const i = p.equipmentDraw.findIndex(c => c.id === p.pending.gearId), gear = p.equipmentDraw.splice(i, 1)[0]; p.equipment.push(gear); p.publicEquipment.push(gear); record(`${p.name}装备了${gear.name}。`); }
    p.pending = null; p.movement = null; p.highlightedWeaponId = null;
  }
  const alive = fighters.filter(p => p.hp > 0);
  if (alive.length <= 1 || d.round >= MAX_ROUNDS) {
    d.phase = 'done'; room.status = 'done'; const top = Math.max(...d.fighters.map(p => p.hp)), leaders = d.fighters.filter(p => p.hp === top);
    d.winnerId = leaders.length === 1 ? leaders[0].id : null; record(d.winnerId ? `${leaders[0].name}获胜。` : '对战平局。');
  } else { d.round++; alive.forEach(p => draw(d, p)); }
  d.exchange = exchange.length ? exchange : ['所有人防守，生命未变。']; d.log = [...d.exchange].reverse().concat(d.log).slice(0, 20);
}
export function startDuel(room) {
  if (!room || !Array.isArray(room.players) || room.players.length < 2 || room.players.length > 10 || new Set(room.players.map(p => p.id)).size !== room.players.length) throw new Error('对战需要 2 至 10 名不同的玩家');
  let id = 1; const deck = shuffle(Array.from({ length: room.players.length * 3 }, () => ACTIONS.map(([type, name, kind, note]) => ({ id: `a${id++}`, type, name, kind, note }))).flat());
  room.duel = { phase: 'pack', fighters: room.players.map(p => ({ id: p.id, name: p.name, hp: MAX_HP, contribution: [], equipmentDraw: [], equipment: [], publicEquipment: [], hand: [], pending: null, cooldowns: {}, drum: false, movement: null, highlightedWeaponId: null, lastWeaponId: null, stallUntil: 0 })), deck, discard: [], nextId: 1, round: 1, distances: room.players.map((_, i) => room.players.map((_, j) => i === j ? null : 5)), winnerId: null, firstBloodIds: [], exchange: [], log: ['请选择入池装备。'] };
  room.status = 'playing'; return room.duel;
}
export function duelAction(room, playerId, action, payload = {}) {
  const d = room?.duel;
  if (!d || room.status !== 'playing' || d.phase === 'done') throw new Error('对战尚未开始或已经结束');
  const p = d.fighters.find(f => f.id === playerId);
  if (!p || p.pending || (d.phase === 'battle' && p.hp <= 0)) throw new Error('玩家无效、已淘汰或已经提交');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('行动格式不正确。');
  if (d.phase === 'pack') {
    const types = payload.types;
    if (action !== 'contribute' || !Array.isArray(types) || types.length !== 9 || new Set(types).size !== 9 || types.some(t => !byType(t)) || types.filter(t => byType(t).points === 1).length !== 3 || types.filter(t => byType(t).points === 2).length !== 6 || !types.some(t => byType(t).kind === 'weapon')) throw new Error('选 3 张 1 点牌和 6 张 2 点牌，至少带一件武器，装备类型不能重复。');
    p.contribution = [...types]; p.pending = { action };
    if (d.fighters.every(f => f.pending)) { d.fighters.forEach(f => { f.pending = null; }); dealEquipment(d); }
  } else if (d.phase === 'equip') {
    if (action !== 'readyEquipment' || Object.keys(payload).length) throw new Error('请确认装备抽取。');
    p.pending = { action };
    if (d.fighters.every(f => f.pending)) {
      for (const f of d.fighters) { f.pending = null; draw(d, f, 4); }
      d.phase = 'battle'; say(d, '所有人确认完毕，战斗开始。');
    }
  } else if (d.phase === 'battle') {
    if (payload.round !== d.round) throw new Error('行动已过期。');
    if (action === 'move') {
      if (Object.keys(payload).length !== 3 || !['toward', 'away'].includes(payload.direction) || !d.fighters.some(f => f.id === payload.targetId && f !== p && f.hp > 0) || !movePoints(d, p)) throw new Error('移动无效。');
      p.movement = { targetId: payload.targetId, direction: payload.direction, points: movePoints(d, p) };
    } else if (action === 'clearMove') {
      if (Object.keys(payload).length !== 1) throw new Error('移动无效。'); p.movement = null;
    } else if (action === 'selectWeapon') {
      if (Object.keys(payload).length !== 2 || (payload.weaponId !== null && !weapons(p, d).some(w => w.id === payload.weaponId))) throw new Error('武器不可用。'); p.highlightedWeaponId = payload.weaponId;
    } else {
      const option = options(d, p).find(o => o.action === action && o.available && matches(o.payload, payload));
      if (!option || (payload.weaponId && payload.weaponId !== p.highlightedWeaponId)) throw new Error('无效、未亮出武器或不可用的行动');
      p.pending = { action, ...option.payload };
      if (d.fighters.filter(f => f.hp > 0).every(f => f.pending)) resolve(room);
    }
  } else throw new Error('无效阶段');
  return duelView(room, playerId);
}
export function duelView(room, playerId) {
  const d = room?.duel; if (!d) return null; const viewer = d.fighters.find(p => p.id === playerId);
  return { phase: d.phase, round: d.round, distances: d.distances.map(row => [...row]), winnerId: d.winnerId, firstBloodIds: [...d.firstBloodIds], deckCount: d.phase === 'pack' || d.phase === 'equip' ? 0 : d.deck.length, exchange: [...d.exchange], log: [...d.log], fighters: d.fighters.map(p => ({ id: p.id, name: p.name, hp: p.hp, ...(viewer && viewer !== p ? { distance: distanceBetween(d, viewer, p) } : {}), ready: !!p.pending, handCount: p.hand.length, highlightedWeaponId: p.highlightedWeaponId, lastWeaponId: p.lastWeaponId, movePoints: movePoints(d, p), stalled: p.stallUntil === d.round, publicEquipment: p.publicEquipment.map(publicCard), ...(p.id === playerId ? { contribution: [...p.contribution], equipmentDraw: p.equipmentDraw.map(publicCard), equipment: p.equipment.map(publicCard), hand: p.hand.map(c => ({ ...c })), movement: p.movement ? { ...p.movement } : null, options: options(d, p).map(o => ({ ...o, payload: { ...o.payload } })) } : {}) })) };
}
