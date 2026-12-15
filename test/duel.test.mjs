import test from 'node:test';
import assert from 'node:assert/strict';
import { EQUIPMENT, PACK_PRESETS, startDuel, duelAction, duelView } from '../lib/duel-state.mjs';
const item = (type, id) => ({ ...EQUIPMENT.find(c => c.type === type), id });
const card = (type, id) => ({ id, type, name: type, kind: 'action', note: '' });
const room = (n = 2) => { const r = { players: Array.from({ length: n }, (_, i) => ({ id: String(i), name: `P${i}` })), status: 'waiting' }; startDuel(r); return r; };
const pack = r => { for (const p of r.players) duelAction(r, p.id, 'contribute', { types: PACK_PRESETS[0].types }); };
const battle = (n = 2) => { const r = room(n); pack(r); for (const p of r.players) duelAction(r, p.id, 'readyEquipment', {}); return r; };
const act = (r, id, action, payload = {}) => duelAction(r, id, action, { round: r.duel.round, ...payload });
const dist = (r, a, b, n) => { r.duel.distances[a][b] = r.duel.distances[b][a] = n; };
const select = (r, id, weaponId) => act(r, id, 'selectWeapon', { weaponId });
const attack = (r, id, cardId, weaponId, targetId, more = {}) => act(r, id, 'play', { cardId, weaponId, targetId, ...more });

test('equipment reserves private and no action cards until confirmation', () => {
  const r = room(10); pack(r);
  for (const p of r.duel.fighters) { assert.equal(p.equipmentDraw.length, 6); assert.equal(p.equipmentDraw.reduce((n, c) => n + c.points, 0), 10); assert.equal(p.equipment.length, 0); assert.equal(p.hand.length, 0); }
  const view = duelView(r, '0'); assert(!('equipmentDraw' in view.fighters[1])); assert.equal(view.distances[0][1], 5);
  for (const p of r.players.slice(0, 9)) duelAction(r, p.id, 'readyEquipment', {});
  assert.equal(r.duel.fighters[0].hand.length, 0); duelAction(r, '9', 'readyEquipment', {});
  for (const p of r.duel.fighters) { assert.equal(p.hand.length, 4); }
});

test('deployment consumes a main order and activates after resolution with cap and reserve privacy', () => {
  const r = battle(), [a, b] = r.duel.fighters; a.equipmentDraw = [item('sword', 's'), item('mail', 'm'), item('plate', 'p'), item('shield', 'x')];
  assert(!duelView(r, '0').fighters[0].options.some(o => o.payload.weaponId));
  assert.throws(() => select(r, '0', 's'));
  act(r, '0', 'equip', { gearId: 's' }); assert.equal(a.equipment.length, 0); assert(!('equipmentDraw' in duelView(r, '1').fighters[0]));
  act(r, '1', 'guard'); assert.deepEqual(a.equipment.map(c => c.id), ['s']); assert.deepEqual(duelView(r, '1').fighters[0].publicEquipment.map(c => c.id), ['s']);
  act(r, '0', 'equip', { gearId: 'm' }); act(r, '1', 'guard');
  act(r, '0', 'equip', { gearId: 'p' }); act(r, '1', 'guard');
  const before = JSON.stringify(r); assert.throws(() => act(r, '0', 'equip', { gearId: 'x' })); assert.equal(JSON.stringify(r), before);
});

test('public weapon announcement and hidden order and movement', () => {
  const r = battle(), [a] = r.duel.fighters; a.equipment = [item('bow', 'bow')]; a.publicEquipment = [...a.equipment]; a.hand = [card('light', 'c')];
  act(r, '0', 'move', { targetId: '1', direction: 'toward' }); select(r, '0', 'bow');
  const view = duelView(r, '1'); assert.equal(view.fighters[0].highlightedWeaponId, 'bow'); assert(!('movement' in view.fighters[0]));
  attack(r, '0', 'c', 'bow', '1'); const pending = duelView(r, '1').fighters[0]; assert(!('pending' in pending)); assert(!('hand' in pending));
  act(r, '1', 'guard'); assert.equal(duelView(r, '1').fighters[0].highlightedWeaponId, null); assert.equal(duelView(r, '1').fighters[0].lastWeaponId, 'bow');
});

test('opposite movement sums before range check, unavailable attacks are rejected', () => {
  const r = battle(), [a, b] = r.duel.fighters; a.equipment = [item('sword', 's')]; a.hand = [card('light', 'l')]; b.equipment = [item('horse', 'h')];
  select(r, '0', 's'); let option = duelView(r, '0').fighters[0].options.find(o => o.payload.cardId === 'l'); assert.equal(option.available, false);
  const before = JSON.stringify(r); assert.throws(() => attack(r, '0', 'l', 's', '1')); assert.equal(JSON.stringify(r), before);
  act(r, '0', 'move', { targetId: '1', direction: 'toward' }); act(r, '1', 'move', { targetId: '0', direction: 'toward' });
  // Own projected position remains too far; sword leap would be eligible at distance 2.
  assert.equal(duelView(r, '0').fighters[0].options.find(o => o.payload.cardId === 'l').available, false);
  act(r, '0', 'guard'); act(r, '1', 'guard'); assert.equal(r.duel.distances[0][1], 1);
  a.hand = [card('light', 'l2')]; select(r, '0', 's'); attack(r, '0', 'l2', 's', '1'); act(r, '1', 'guard'); assert.equal(b.hp, 29);
});

test('movement away after submission can take target out of range', () => {
  const r = battle(), [a, b] = r.duel.fighters; dist(r, 0, 1, 5); a.equipment = [item('bow', 'w')]; a.hand = [card('light', 'l')];
  select(r, '0', 'w'); attack(r, '0', 'l', 'w', '1'); act(r, '1', 'move', { targetId: '0', direction: 'away' }); act(r, '1', 'guard');
  assert.equal(r.duel.distances[0][1], 6); assert.equal(b.hp, 30);
});

test('mount damage stalls only next round, does not cause HP loss or first blood', () => {
  const r = battle(), [a, b] = r.duel.fighters; a.equipment = [item('bow', 'w')]; a.hand = [card('heavy', 'h')]; b.equipment = [item('horse', 'horse')]; b.publicEquipment = [...b.equipment];
  select(r, '0', 'w'); attack(r, '0', 'h', 'w', '1', { mountId: 'horse' }); act(r, '1', 'guard');
  assert.equal(b.hp, 30); assert.deepEqual(r.duel.firstBloodIds, []); assert.equal(duelView(r, '0').fighters[1].stalled, true); assert.equal(duelView(r, '0').fighters[1].movePoints, 0);
  assert.throws(() => act(r, '1', 'move', { targetId: '0', direction: 'toward' })); act(r, '0', 'guard'); act(r, '1', 'guard');
  assert.equal(duelView(r, '0').fighters[1].stalled, false); assert.equal(duelView(r, '0').fighters[1].movePoints, 3);
});

test('spear intercepts charging lance and bow aim catches sword leap', () => {
  const r = battle(), [a, b] = r.duel.fighters; dist(r, 0, 1, 4);
  a.equipment = [item('spear', 's')]; b.equipment = [item('lance', 'l'), item('horse', 'h')]; a.hand = [card('heavy', 'ha')]; b.hand = [card('heavy', 'hb')];
  select(r, '0', 's'); select(r, '1', 'l'); attack(r, '0', 'ha', 's', '1'); attack(r, '1', 'hb', 'l', '0'); assert.equal(a.hp, 30); assert.equal(b.hp, 23); assert.equal(r.duel.distances[0][1], 4);
  const t = battle(), [x, y] = t.duel.fighters; dist(t, 0, 1, 2); x.equipment = [item('bow', 'b')]; y.equipment = [item('sword', 's')]; x.hand = [card('heavy', 'hx')]; y.hand = [card('jump', 'jy')];
  select(t, '0', 'b'); select(t, '1', 's'); attack(t, '0', 'hx', 'b', '1'); attack(t, '1', 'jy', 's', '0'); assert.equal(x.hp, 30); assert.equal(y.hp, 24); assert.equal(t.duel.distances[0][1], 2);
});

test('2–10 player constraint and all 40 types can be included in pack', () => {
  assert.equal(EQUIPMENT.length, 40); assert.equal(new Set(EQUIPMENT.map(c => c.type)).size, 40);
  for (const choice of EQUIPMENT) { const selected = [choice]; if (choice.kind !== 'weapon') selected.push(EQUIPMENT.find(c => c.kind === 'weapon' && c.points === 1));
    for (const points of [1, 2]) for (const c of EQUIPMENT.filter(c => c.points === points)) { if (selected.filter(x => x.points === points).length >= (points === 1 ? 3 : 6)) break; if (!selected.includes(c)) selected.push(c); }
    const r = room(); duelAction(r, '0', 'contribute', { types: selected.map(c => c.type) }); assert(r.duel.fighters[0].contribution.includes(choice.type));
  }
  assert.throws(() => room(1)); assert.throws(() => room(11));
});

test('simultaneous hits reward first blood and shield applies to each hit', () => {
  const r = battle(), [a, b] = r.duel.fighters; dist(r, 0, 1, 1);
  a.equipment = [item('sword', 'a')]; b.equipment = [item('sword', 'b')]; a.hand = [card('light', 'la')]; b.hand = [card('light', 'lb')];
  select(r, '0', 'a'); select(r, '1', 'b'); attack(r, '0', 'la', 'a', '1'); attack(r, '1', 'lb', 'b', '0');
  assert.deepEqual(r.duel.firstBloodIds, ['0', '1']); assert.deepEqual([a.hp, b.hp], [26, 26]);
});

test('deployed defenses activate only after attacks of same round', () => {
  const r = battle(), [a, b] = r.duel.fighters; a.equipment = [item('bow', 'bow')]; a.hand = [card('heavy', 'h')]; b.equipmentDraw = [item('mail', 'mail')];
  select(r, '0', 'bow'); attack(r, '0', 'h', 'bow', '1'); act(r, '1', 'equip', { gearId: 'mail' });
  assert.equal(b.hp, 24); assert.equal(b.equipment[0].id, 'mail');
});

test('three player targeted damage isolates others, eliminated fighter spectates and play continues', () => {
  const r = battle(3), [a, b, c] = r.duel.fighters;
  a.equipment = [item('bow', 'a')]; a.hand = [card('heavy', 'ha')]; c.hp = 5;
  select(r, '0', 'a'); attack(r, '0', 'ha', 'a', '2'); act(r, '1', 'guard'); act(r, '2', 'guard');
  assert.deepEqual([a.hp, b.hp, c.hp], [30, 30, 2]); assert.equal(r.duel.round, 2);
  a.hand = [card('heavy', 'ha2')]; select(r, '0', 'a'); attack(r, '0', 'ha2', 'a', '2'); act(r, '1', 'guard'); act(r, '2', 'guard');
  assert.equal(c.hp, 0); assert.equal(r.status, 'playing'); assert.equal(r.duel.round, 3);
  assert.deepEqual(duelView(r, '2').fighters[2].options, []);
  const before = JSON.stringify(r); assert.throws(() => act(r, '2', 'guard')); assert.equal(JSON.stringify(r), before);
  act(r, '0', 'guard'); act(r, '1', 'guard'); assert.equal(r.duel.round, 4);
});

test('crossbow cooldown is per weapon and respects two full rounds', () => {
  const r = battle(), [a, b] = r.duel.fighters;
  a.equipment = [item('qin_crossbow', 'q'), item('bow', 'b')]; a.hand = [card('light', 'x')];
  select(r, '0', 'q'); attack(r, '0', 'x', 'q', '1'); act(r, '1', 'guard');
  for (let i = 0; i < 2; i++) { assert.throws(() => select(r, '0', 'q')); select(r, '0', 'b'); act(r, '0', 'guard'); act(r, '1', 'guard'); }
  select(r, '0', 'q'); assert.equal(duelView(r, '1').fighters[0].highlightedWeaponId, 'q');
});

test('strongest passive armor applies and piercing reduces armor without reducing guard', () => {
  const r = battle(), [a, b] = r.duel.fighters; dist(r, 0, 1, 1);
  a.equipment = [item('hammer', 'hammer')]; a.hand = [card('heavy', 'heavy')];
  b.equipment = [item('cloth', 'cloth'), item('plate', 'plate'), item('shield', 'shield')];
  select(r, '0', 'hammer'); attack(r, '0', 'heavy', 'hammer', '1'); act(r, '1', 'guard');
  // 7 heavy, 3 guard, strongest heavy armor 3 less 2 piercing, shield gives no heavy bonus.
  assert.equal(b.hp, 27);
});

test('a renewed mount hit does not clear current round stall during simultaneous combat', () => {
  const r = battle(), [a, b] = r.duel.fighters; dist(r, 0, 1, 2);
  a.equipment = [item('bow', 'bow')]; a.hand = [card('heavy', 'a')];
  b.equipment = [item('lance', 'lance'), item('horse', 'horse')]; b.hand = [card('heavy', 'b')]; b.stallUntil = r.duel.round;
  act(r, '0', 'move', { targetId: '1', direction: 'away' });
  select(r, '0', 'bow'); select(r, '1', 'lance'); attack(r, '0', 'a', 'bow', '1', { mountId: 'horse' }); attack(r, '1', 'b', 'lance', '0');
  assert.equal(a.hp, 30); assert.equal(b.stallUntil, 2); assert.equal(r.duel.distances[0][1], 3);
});
