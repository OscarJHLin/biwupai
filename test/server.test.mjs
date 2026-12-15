import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { EQUIPMENT } from '../lib/duel-state.mjs';
import { Readable } from 'node:stream';

function roomClient() {
  const app = createApp();
  async function request(path, body, token) {
    return new Promise(resolve => {
      const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
        method: body ? 'POST' : 'GET',
        url: path,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      const res = {
        writeHead(status, headers) { this.status = status; this.headers = headers; },
        end(data) {
          const json = this.headers['Content-Type']?.includes('application/json');
          resolve({ status: this.status, data: json ? JSON.parse(data) : data });
        },
      };
      app.emit('request', req, res);
    });
  }
  return request;
}

test('authenticated room plays from equipment draft through first blood to result', async () => {
  const request = roomClient();
  for (const asset of ['/', '/app.js', '/style.css', '/duel.css', '/duel.js', '/public/equipment.mjs', '/lib/duel-state.mjs', '/equipment.mjs']) {
    assert.equal((await request(asset)).status, 200, asset);
  }
  assert.equal((await request('/lib/story.mjs')).status, 404);
  assert.equal((await request('/api/rooms', { mode: 'story', name: '甲' })).status, 400);
  const host = (await request('/api/rooms', { mode: 'duel', name: '甲' })).data;
  assert.equal(host.room.minSeats, 2);
  assert.equal(host.room.seats, 10);
  const path = '/api/rooms/' + host.room.code;
  const act = (seat, action, payload) => request(path + '/act', { action, payload }, seat.token);
  const get = async seat => (await request(path, undefined, seat.token)).data.duel;
  const own = (duel, seat) => duel.fighters.find(player => player.id === seat.playerId);

  assert.equal((await request(path)).status, 403);
  assert.equal((await act(host, 'start')).status, 400);
  const guest = (await request(path + '/join', { name: '乙远' })).data;
  assert.equal((await act(guest, 'start')).status, 400);
  assert.equal((await act(host, 'start')).data.duel.phase, 'pack');
  assert.equal((await request(path + '/join', { name: '迟到' })).status, 400);
  assert.equal((await act(host, 'contribute', { types: [] })).status, 400);
  const types = ['sword', 'cloth', 'helmet', 'round_shield', 'iron_shield', 'mail', 'plate', 'horse', 'warhorse'];
  assert.equal((await act(host, 'contribute', { types })).data.duel.phase, 'pack');
  assert.equal((await act(guest, 'contribute', { types })).data.duel.phase, 'equip');

  const hostDraft = await get(host);
  const guestDraft = await get(guest);
  const hostWeapon = own(hostDraft, host).equipmentDraw.find(card => card.kind === 'weapon');
  const weaponRules = EQUIPMENT.find(card => card.type === 'sword').weapon;
  const guestWeapon = own(guestDraft, guest).equipmentDraw.find(card => card.kind === 'weapon');
  for (const [draft, self, other] of [[hostDraft, host, guest], [guestDraft, guest, host]]) {
    assert.equal(own(draft, self).equipmentDraw.reduce((sum, card) => sum + card.points, 0), 10);
    for (const key of ['equipmentDraw', 'equipment', 'hand', 'contribution', 'options']) {
      assert.equal(Object.hasOwn(own(draft, other), key), false);
    }
    assert.deepEqual(own(draft, self).hand, []);
  }
  assert.equal((await act(host, 'equip', { round: 1, gearId: hostWeapon.id })).status, 400);
  assert.deepEqual(own((await act(host, 'readyEquipment', {})).data.duel, host).hand, []);
  const battle = (await act(guest, 'readyEquipment', {})).data.duel;
  assert.equal(battle.phase, 'battle');
  assert.deepEqual(battle.fighters.map(player => player.handCount), [4, 4]);
  assert.deepEqual(battle.fighters.map(player => player.publicEquipment), [[], []]);
  assert.equal(own(battle, host).name, '甲');
  assert.equal(own(battle, guest).name, '乙远');
  assert.equal(own(battle, host).distance, 5);

  assert.equal((await act(host, 'selectWeapon', { weaponId: hostWeapon.id, round: 1 })).status, 400);
  assert.equal((await act(host, 'equip', { gearId: guestWeapon.id, round: 1 })).status, 400);
  assert.equal((await act(host, 'move', { targetId: guest.playerId, direction: 'toward', round: 1 })).status, 200);
  assert.equal((await act(host, 'equip', { gearId: hostWeapon.id, round: 1 })).status, 200);
  const guestPending = await get(guest);
  assert.equal(own(guestPending, host).ready, true);
  assert.deepEqual(own(guestPending, host).publicEquipment, []);
  assert.equal(Object.hasOwn(own(guestPending, host), 'movement'), false);
  assert.equal(Object.hasOwn(own(guestPending, host), 'pending'), false);

  assert.equal((await act(guest, 'guard', { round: 1 })).status, 200);
  let duel = await get(host);
  assert.equal(own(duel, guest).distance, 4);
  assert.equal(own(duel, host).equipmentDraw.some(card => card.id === hostWeapon.id), false);
  assert.equal(own(await get(guest), host).publicEquipment[0].id, hostWeapon.id);

  let attack;
  for (let attempt = 0; attempt < 12; attempt++) {
    const round = duel.round;
    const projected = own(duel, guest).distance;
    if (projected > 1) {
      const move = await act(host, 'move', { targetId: guest.playerId, direction: 'toward', round });
      assert.equal(move.status, 200);
      duel = move.data.duel;
    }
    const self = own(duel, host);
    attack = self.options.find(option => option.action === 'play' && option.payload.weaponId === hostWeapon.id &&
      option.payload.targetId === guest.playerId && option.available !== false && projected <= 2);
    if (attack) break;
    const discard = self.options.find(option => option.action === 'play' && !option.payload.weaponId);
    assert.equal((await act(host, discard?.action || 'guard', discard?.payload || { round })).status, 200);
    assert.equal((await act(guest, 'guard', { round })).status, 200);
    duel = await get(host);
  }
  assert.ok(attack, 'an offensive card reached the sword’s range');
  const openingRound = duel.round;
  const actionCard = own(duel, host).hand.find(card => card.id === attack.payload.cardId);
  assert.equal((await act(host, 'play', attack.payload)).status, 400);
  assert.equal((await act(host, 'selectWeapon', { weaponId: hostWeapon.id, round: openingRound })).status, 200);
  const lit = own(await get(guest), host);
  assert.equal(lit.highlightedWeaponId, hostWeapon.id);
  assert.equal(lit.ready, false);
  assert.equal(Object.hasOwn(lit, 'hand'), false);
  assert.equal((await act(host, 'play', { ...attack.payload, targetId: host.playerId })).status, 400);
  assert.equal((await act(host, 'play', attack.payload)).status, 200);
  assert.equal(own(await get(guest), host).ready, true);
  duel = (await act(guest, 'guard', { round: openingRound })).data.duel;
  assert.deepEqual(duel.firstBloodIds, [host.playerId]);
  const damage = weaponRules.damage[actionCard.type] - 3;
  assert.ok(own(duel, guest).hp <= 30 - damage);
  assert.equal(own(duel, host).highlightedWeaponId, null);
  assert.equal((await act(host, 'guard', { round: openingRound })).status, 400);

  for (let i = 0; i < 30 && duel.phase === 'battle'; i++) {
    assert.equal((await act(host, 'guard', { round: duel.round })).status, 200);
    const result = await act(guest, 'guard', { round: duel.round });
    assert.equal(result.status, 200);
    duel = result.data.duel;
  }
  assert.equal(duel.phase, 'done');
  assert.equal(duel.winnerId, host.playerId);
});

test('ten players can join and the eleventh is refused', async () => {
  const request = roomClient();
  const host = (await request('/api/rooms', { mode: 'duel', name: '房主' })).data;
  const path = '/api/rooms/' + host.room.code;
  for (let index = 2; index <= 10; index++) {
    const joined = await request(path + '/join', { name: `玩家${index}` });
    assert.equal(joined.status, 201);
    assert.equal(joined.data.room.players.length, index);
  }
  assert.equal((await request(path + '/join', { name: '玩家11' })).status, 400);
  assert.equal((await request(path + '/act', { action: 'start' }, host.token)).data.duel.fighters.length, 10);
});
