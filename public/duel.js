import { EQUIPMENT, PACK_PRESETS, startDuel, duelAction, duelView } from '../lib/duel-state.mjs';
import { EQUIPMENT_GROUPS } from './equipment.mjs';

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const selections = new WeakMap();
const groupNames = new Map(EQUIPMENT_GROUPS.map(group => [group.id, group.label]));
const points = cards => cards.reduce((sum, card) => sum + card.points, 0);
const attackTypes = ['light', 'heavy', 'jump'];
const optionKey = option => JSON.stringify([option.action, option.payload]);

export function mountDuel(root, state, api) {
  const d = state.duel, esc = api.escape || escapeHTML;
  const me = d?.fighters.find(player => player.id === state.playerId);
  const opponents = d?.fighters.filter(player => player.id !== state.playerId) || [];
  if (!me || !opponents.length) { root.innerHTML = '<section class="duel"><p role="status">等待对战开始。</p></section>'; return; }
  const seatKey = JSON.stringify([state.room.code, me.id]);
  const key = JSON.stringify([seatKey, d.phase, d.round]);
  let s = selections.get(root);
  if (s?.key !== key) {
    s = { key, seatKey, targetId: s?.seatKey === seatKey ? s.targetId : '', attackTargetId: '', selected: [], group: 'all', cardId: '', weaponId: '', mountId: '', gearId: '', option: '', pending: false, error: '' };
    selections.set(root, s);
  }
  s.currentState = state; s.currentApi = api;
  const setup = d.phase === 'pack' || d.phase === 'equip', pickingPack = d.phase === 'pack';
  const done = state.room.status === 'done', eliminated = !setup && me.hp === 0;
  const locked = me.ready || s.pending || done || eliminated;
  const targets = opponents.filter(player => player.hp > 0);
  if (!targets.some(player => player.id === s.targetId)) s.targetId = targets.length === 1 ? targets[0].id : '';
  const target = targets.find(player => player.id === s.targetId);
  if (!targets.some(player => player.id === s.attackTargetId)) s.attackTargetId = '';
  const attackTarget = targets.find(player => player.id === s.attackTargetId);
  const options = me.options || [];
  const selectedCards = EQUIPMENT.filter(card => s.selected.includes(card.type));
  const cost = points(selectedCards), lightCount = selectedCards.filter(card => card.points === 1).length, heavyCount = selectedCards.length - lightCount;
  const setupValid = cost === 15 && lightCount === 3 && heavyCount === 6 && selectedCards.some(card => card.kind === 'weapon');
  const selectedAction = me.hand?.find(card => card.id === s.cardId);
  const attacking = attackTypes.includes(selectedAction?.type);
  const matching = options.filter(option => option.action === 'play' && option.payload.cardId === s.cardId && (!attacking || (option.payload.weaponId === s.weaponId && option.payload.targetId === s.attackTargetId && (option.payload.mountId || '') === s.mountId)));
  const chosenOption = s.option ? options.find(option => optionKey(option) === s.option) : s.gearId ? options.find(option => option.action === 'equip' && option.payload.gearId === s.gearId) : matching[0];
  const status = done ? (d.winnerId ? `${d.fighters.find(p => p.id === d.winnerId)?.name || '玩家'}获胜` : '平局') : eliminated ? '你已出局，正在观战' : me.ready ? '等待其他玩家' : pickingPack ? '选入池装备' : setup ? '确认领牌' : '选择本轮动作';
  const focusChoice = root.contains(document.activeElement) ? document.activeElement.dataset.choice : '';
  const historyOpen = root.querySelector('.duel-history')?.open;
  const matrixOpen = root.querySelector('.duel-matrix')?.open;
  const reserveOpen = root.querySelector('.duel-reserve')?.open ?? !me.equipment.length;
  const rosterScroll = root.querySelector('.duel-roster')?.scrollLeft ?? 0;
  const redraw = () => mountDuel(root, s.currentState, s.currentApi);
  async function send(action, payload) {
    if (locked || s.pending) return;
    s.pending = true; s.error = ''; redraw();
    try { await api.action(action, payload); }
    catch (error) { s.error = error?.message || '提交失败，请重试。'; }
    finally { s.pending = false; if (selections.get(root) === s) redraw(); }
  }
  const cardMarkup = (card, attrs, chosen = false, disabled = false) => `<button type="button" class="duel-card${chosen ? ' is-selected' : ''}" ${attrs} data-kind="${esc(card.kind)}" aria-pressed="${chosen}" ${disabled ? 'disabled' : ''}><span class="duel-card-meta"><span>${esc(groupNames.get(card.group) || (card.kind === 'special' ? '特殊牌' : '动作牌'))}</span>${card.points ? `<span>${card.points} 点</span>` : ''}</span><strong>${esc(card.name)}</strong><span class="duel-effect">${esc(card.note)}</span></button>`;
  const setupArea = () => {
    if (!pickingPack) return `<div class="duel-section-head"><div><h2>你抽到的装备</h2><p>这是你的私有装备牌，确认领牌后等待所有玩家。战斗中再花费行动装备。</p></div><strong class="duel-budget">${points(me.equipmentDraw)} 点</strong></div><div class="duel-hand">${me.equipmentDraw.map(card => cardMarkup(card, '', false, true)).join('')}</div><div class="duel-actions"><button type="button" class="duel-play" data-ready ${locked ? 'disabled' : ''}>${me.ready ? '已确认' : '确认领牌'}</button></div>`;
    const chosen = me.ready ? me.contribution : s.selected;
    const chosenCards = EQUIPMENT.filter(card => chosen.includes(card.type));
    const shown = s.group === 'all' ? EQUIPMENT : s.group === 'selected' ? chosenCards : EQUIPMENT.filter(card => card.group === s.group);
    return `<div class="duel-section-head"><div><h2>装备库</h2><p>选 3 张 1 点牌和 6 张 2 点牌，至少带一件武器。所有人的装备会混进同一个牌堆。</p></div><strong class="duel-budget">${points(chosenCards)} / 15 点</strong></div>
    ${!me.ready ? `<div class="duel-presets" aria-label="装备预设">${PACK_PRESETS.map((preset, index) => `<button type="button" class="button outline" data-preset="${index}" data-choice="preset:${index}" aria-pressed="${preset.types.length === chosen.length && preset.types.every(type => chosen.includes(type))}">${esc(preset.name)}</button>`).join('')}</div>` : ''}
    <div class="duel-pack-controls"><div class="duel-filters" role="group" aria-label="装备分类">${[{id:'all',label:'全部'}, ...EQUIPMENT_GROUPS, {id:'selected',label:'已选'}].map(group => `<button type="button" data-filter="${esc(group.id)}" data-choice="filter:${esc(group.id)}" aria-pressed="${s.group === group.id}">${esc(group.label)} <span>${group.id === 'all' ? EQUIPMENT.length : group.id === 'selected' ? chosenCards.length : EQUIPMENT.filter(c => c.group === group.id).length}</span></button>`).join('')}</div><div class="duel-actions"><span class="duel-pack-count">1 点牌 ${chosenCards.filter(c => c.points === 1).length}/3 · 2 点牌 ${chosenCards.filter(c => c.points === 2).length}/6</span><button type="button" class="duel-play" data-contribute ${locked || !setupValid ? 'disabled' : ''}>${me.ready ? '已确认' : '确认入池'}</button></div></div>
    <div class="duel-hand">${shown.map(card => cardMarkup(card, `data-equipment="${esc(card.type)}" data-choice="equipment:${esc(card.type)}"`, chosen.includes(card.type), locked || (!chosen.includes(card.type) && (card.points === 1 ? lightCount >= 3 : heavyCount >= 6)))).join('') || '<p>还没选择装备。</p>'}</div>`;
  };
  const gearBar = (player, self = false) => {
    const cards = self ? me.equipment : player.publicEquipment;
    return `<div class="duel-gear-bar" aria-label="${esc(player.name)}的装备">${cards.map(card => {
      const highlighted = player.highlightedWeaponId === card.id, last = player.lastWeaponId === card.id;
      if (self && card.kind === 'weapon') return `<button type="button" data-weapon="${esc(card.id)}" data-choice="weapon:${esc(card.id)}" class="duel-gear${highlighted ? ' is-armed' : ''}${last ? ' was-used' : ''}${s.weaponId === card.id ? ' is-selected' : ''}" aria-pressed="${s.weaponId === card.id}" ${locked || !attacking || !options.some(o => o.action === 'play' && o.payload.cardId === s.cardId && o.payload.weaponId === card.id) ? 'disabled' : ''}>${esc(card.name)}${highlighted ? ' · 亮出' : last ? ' · 上次使用' : ''}</button>`;
      return `<span class="duel-gear${highlighted ? ' is-armed' : ''}${last ? ' was-used' : ''}">${esc(card.name)}${highlighted ? ' · 亮出' : last ? ' · 上次使用' : ''}</span>`;
    }).join('') || '<span class="duel-gear-empty">暂无装备</span>'}</div>`;
  };
  const panel = (player, self = false) => {
    const out = player.hp === 0, selected = player.id === target?.id;
    const portrait = `<span class="duel-avatar" aria-hidden="true">${esc([...player.name][0])}</span><span class="duel-player-info"><span class="duel-player-name">${esc(player.name)}${self ? ' <small>你</small>' : ''}</span><span class="duel-stats">${setup ? player.ready ? '已确认' : '选择中' : out ? '已出局' : `生命 <b>${player.hp}</b> / 30${self ? '' : ` <span class="duel-pair-distance">· 距离 ${esc(player.distance)}</span>`}`}</span>${!self && !setup ? `<span class="duel-stats">手牌 ${player.handCount} 张</span>` : ''}</span>`;
    return `<div class="duel-player-wrap"><${self ? 'div' : 'button type="button"'} class="duel-player ${self ? 'duel-player-self' : 'duel-player-opponent duel-target'}${selected ? ' is-selected' : ''}${out ? ' is-eliminated' : ''}" ${self ? '' : `data-target="${esc(player.id)}" data-choice="target:${esc(player.id)}" aria-label="选择 ${esc(player.name)}" aria-pressed="${selected}" ${setup || locked || out ? 'disabled' : ''}`}>${portrait}</${self ? 'div' : 'button'}>${!setup && !self ? gearBar(player) : ''}</div>`;
  };
  const diagram = () => {
    const n = d.fighters.length, selfIndex = d.fighters.findIndex(p => p.id === me.id), cx = 50, cy = 89;
    const positions = d.fighters.map((player, i) => {
      if (player.id === me.id) return { x: cx, y: cy };
      const angle = Math.PI * 2 * ((i - selfIndex + n) % n) / n + Math.PI / 2;
      const radius = 17 + Math.min(8, Number(player.distance) || 1) * 2.7;
      return { x: Math.max(7, Math.min(93, cx + Math.cos(angle) * radius)), y: Math.max(13, Math.min(87, 49 - Math.sin(angle) * radius * .72)) };
    });
    const picked = d.fighters.findIndex(p => p.id === target?.id), end = positions[picked];
    return `<div class="duel-map"><p>相对位置示意 · 数字为与你的规则距离</p><div class="duel-map-board"><div class="duel-map-plane"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><ellipse cx="50" cy="50" rx="47" ry="37"/><ellipse cx="50" cy="50" rx="30" ry="23"/>${end ? `<line x1="${cx}" y1="${cy}" x2="${end.x}" y2="${end.y}"/>` : ''}</svg>${d.fighters.map((p, i) => `<${p.id === me.id ? 'span' : 'button type="button"'} class="duel-map-marker${p.id === me.id ? ' is-self' : ''}${p.id === target?.id ? ' is-selected' : ''}" style="left:${positions[i].x}%;top:${positions[i].y}%" ${p.id === me.id ? '' : `data-target="${esc(p.id)}" data-choice="map:${esc(p.id)}" aria-label="选择 ${esc(p.name)}，距离 ${esc(p.distance)}" ${locked || p.hp === 0 ? 'disabled' : ''}`}><span>${esc(p.name)}</span>${p.id === me.id ? '' : `<b>${esc(p.distance)}</b>`}</${p.id === me.id ? 'span' : 'button'}>`).join('')}</div></div>${d.distances ? `<details class="duel-matrix" ${matrixOpen ? 'open' : ''}><summary>查看所有玩家间距离</summary><div class="duel-matrix-scroll"><table><thead><tr><th scope="col">玩家</th>${d.fighters.map(p => `<th scope="col">${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${d.fighters.map((p, i) => `<tr><th scope="row">${esc(p.name)}</th>${d.fighters.map((_, j) => `<td>${i === j ? '—' : esc(d.distances[i][j])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>` : ''}</div>`;
  };
  const optionButton = option => `<button type="button" class="duel-option${chosenOption === option ? ' is-selected' : ''}" data-option="${options.indexOf(option)}" data-choice="option:${options.indexOf(option)}" aria-pressed="${chosenOption === option}" ${locked || option.available === false ? 'disabled' : ''}><strong>${esc(option.label)}</strong><small>${esc(option.note)}${option.available === false ? ' · 当前不可用' : ''}</small></button>`;
  const battleArea = () => {
    if (eliminated) return '';
    const reserve = me.equipmentDraw || [];
    const equipOption = options.find(o => o.action === 'equip' && o.payload.gearId === s.gearId);
    const actionOptions = attacking ? matching : options.filter(o => o.action === 'play' && o.payload.cardId === s.cardId);
    const baseline = options.filter(o => o.action === 'guard');
    return `<div class="duel-section-head"><div><h2>你的出战装备</h2></div></div>${gearBar(me, true)}
    <details class="duel-reserve" ${reserveOpen ? 'open' : ''}><summary>私有装备牌（${reserve.length}）</summary><p>装备占用本回合出招，下回合生效。装备上限 5 点。</p><div class="duel-hand">${reserve.map(card => cardMarkup(card, `data-reserve="${esc(card.id)}" data-choice="reserve:${esc(card.id)}"`, card.id === s.gearId, locked)).join('') || '<p>没有待装备的牌。</p>'}</div>${equipOption ? `<p>${esc(equipOption.label)} · ${esc(equipOption.note)}</p>` : ''}</details>
    <div class="duel-section-head duel-hand-heading"><div><h2>你的手牌</h2><p>出招顺序：选攻击牌 → 亮出武器 → 选择玩家或坐骑 → 确认出招。自用牌无需目标。</p></div></div><div class="duel-hand duel-action-hand">${(me.hand || []).map(card => cardMarkup(card, `data-card="${esc(card.id)}" data-choice="card:${esc(card.id)}"`, card.id === s.cardId, locked)).join('') || '<p>手牌已用完。</p>'}</div>
    ${attacking ? `<p class="duel-hint">${!s.weaponId ? '请亮出武器。' : !attackTarget ? '请点击玩家头像选择攻击目标。' : `攻击目标：${esc(attackTarget.name)}${s.mountId ? '的坐骑' : '本人'}`}</p>` : ''}
    ${attacking && attackTarget && s.weaponId ? `<div class="duel-option-group"><h3>攻击目标</h3><div class="duel-option-list"><button type="button" class="duel-option${!s.mountId ? ' is-selected' : ''}" data-mount="" ${locked ? 'disabled' : ''}>${esc(attackTarget.name)}本人</button>${attackTarget.publicEquipment.filter(c => c.kind === 'mount').map(c => `<button type="button" class="duel-option${s.mountId === c.id ? ' is-selected' : ''}" data-mount="${esc(c.id)}" ${locked ? 'disabled' : ''}>${esc(attackTarget.name)}的${esc(c.name)}</button>`).join('')}</div></div>` : ''}
    ${actionOptions.length ? `<div class="duel-option-group"><h3>招式与距离</h3><div class="duel-option-list">${actionOptions.map(optionButton).join('')}</div></div>` : attacking ? '<p class="duel-hint">选择武器和目标后查看距离与招式。</p>' : ''}
    ${baseline.length ? `<div class="duel-option-group"><h3>基本行动</h3><div class="duel-option-list">${baseline.map(optionButton).join('')}</div></div>` : ''}
    ${!done ? `<div class="duel-actions"><button type="button" class="duel-play" data-submit data-choice="submit" ${locked || !chosenOption || chosenOption.available === false ? 'disabled' : ''}>${me.ready ? '已出招' : chosenOption?.action === 'equip' ? '打出装备' : '确认出招'}</button>${chosenOption && !me.ready ? `<span class="duel-order">${esc(chosenOption.label)}${chosenOption.payload.targetId ? ` → ${esc(attackTarget?.name)}` : ''}</span>` : ''}</div>` : ''}`;
  };
  const exchange = d.exchange?.length ? d.exchange : d.log[0] ? [d.log[0]] : [], history = d.log.slice(exchange.length);
  const firstBloodNames = d.fighters.filter(player => d.firstBloodIds.includes(player.id)).map(player => esc(player.name));
  root.innerHTML = `<section class="duel${setup ? ' duel--setup' : ''}"><header class="duel-header"><h1>比武牌</h1><span>${pickingPack ? '选牌入池' : setup ? '装备已发' : `第 ${d.round} 回合`}</span></header><div class="duel-table"><div class="duel-roster-head"><h2>${setup ? '对阵玩家' : '对阵玩家与目标'}</h2>${!setup ? '<span>点选玩家，设置移动或攻击目标</span>' : ''}</div><div class="duel-roster">${opponents.map(p => panel(p)).join('')}</div><div class="duel-stage"><div class="duel-stage-heading"><strong class="duel-turn" role="status">${esc(status)}</strong>${!setup && target ? `<span class="duel-distance">移动参考：${esc(target.name)} · 距离 ${esc(target.distance)}</span>` : ''}</div>${!setup ? diagram() : ''}<div class="duel-exchange">${exchange.map(line => `<p class="duel-latest">${esc(line)}</p>`).join('')}</div>${!setup ? `<p class="duel-first-blood">${firstBloodNames.length ? `首伤 · ${firstBloodNames.join('、')}` : '首伤奖励 · 抽 1 张动作牌'}</p><div class="duel-movement"><strong>移动计划</strong><span>${me.stalled ? '受阻，本回合不能移动' : `移动点数 ${me.movePoints ?? 0}`}</span><p>${me.movement ? `已计划${me.movement.direction === 'toward' ? '靠近' : '拉远'} ${esc(d.fighters.find(p => p.id === me.movement.targetId)?.name)}。尚未结算。` : '尚未计划移动。移动与出招分别操作。'}</p><div class="duel-actions"><button type="button" data-move="toward" ${locked || !target || !me.movePoints ? 'disabled' : ''}>靠近${target ? ` ${esc(target.name)}` : ''}</button><button type="button" data-move="away" ${locked || !target || !me.movePoints ? 'disabled' : ''}>拉远${target ? ` ${esc(target.name)}` : ''}</button><button type="button" data-clear-move ${locked || !me.movement ? 'disabled' : ''}>取消移动</button></div></div>` : ''}${history.length && !setup ? `<details class="duel-history" ${historyOpen ? 'open' : ''}><summary>交锋记录</summary><ol reversed>${history.map(line => `<li>${esc(line)}</li>`).join('')}</ol></details>` : ''}</div>${panel(me, true)}</div>${setup ? setupArea() : battleArea()}<p class="duel-error" role="alert">${esc(s.error)}</p>${done && api.restart ? '<button type="button" class="duel-restart" data-restart>再来一局</button>' : ''}</section>`;
  root.querySelector('.duel-roster').scrollLeft = rosterScroll;
  if (focusChoice) [...root.querySelectorAll('[data-choice]')].find(button => button.dataset.choice === focusChoice)?.focus({ preventScroll: true });
  root.querySelectorAll('[data-target]').forEach(button => button.addEventListener('click', () => { s.targetId = button.dataset.target; if (attacking && s.weaponId && me.highlightedWeaponId === s.weaponId) { s.attackTargetId = button.dataset.target; s.mountId = ''; s.option = ''; } redraw(); }));
  root.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => { s.selected = [...PACK_PRESETS[Number(button.dataset.preset)].types]; redraw(); }));
  root.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => { s.group = button.dataset.filter; redraw(); }));
  root.querySelectorAll('[data-equipment]').forEach(button => button.addEventListener('click', () => { const id = button.dataset.equipment; s.selected = s.selected.includes(id) ? s.selected.filter(item => item !== id) : [...s.selected, id]; redraw(); }));
  root.querySelectorAll('[data-card]').forEach(button => button.addEventListener('click', () => { s.cardId = button.dataset.card; s.gearId = ''; s.option = ''; s.mountId = ''; s.weaponId = ''; s.attackTargetId = ''; redraw(); }));
  root.querySelectorAll('[data-reserve]').forEach(button => button.addEventListener('click', () => { s.gearId = button.dataset.reserve; s.cardId = ''; s.option = ''; s.attackTargetId = ''; s.weaponId = ''; redraw(); }));
  root.querySelectorAll('[data-weapon]').forEach(button => button.addEventListener('click', async () => { s.weaponId = button.dataset.weapon; s.attackTargetId = ''; s.mountId = ''; s.option = ''; await send('selectWeapon', { round: d.round, weaponId: s.weaponId }); }));
  root.querySelectorAll('[data-mount]').forEach(button => button.addEventListener('click', () => { s.mountId = button.dataset.mount; s.option = ''; redraw(); }));
  root.querySelectorAll('[data-option]').forEach(button => button.addEventListener('click', () => { s.option = optionKey(options[Number(button.dataset.option)]); redraw(); }));
  root.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => send('move', { round: d.round, targetId: s.targetId, direction: button.dataset.move })));
  root.querySelector('[data-clear-move]')?.addEventListener('click', () => send('clearMove', { round: d.round }));
  root.querySelector('[data-ready]')?.addEventListener('click', () => send('readyEquipment', {}));
  root.querySelector('[data-contribute]')?.addEventListener('click', () => send('contribute', { types: s.selected }));
  root.querySelector('[data-submit]')?.addEventListener('click', () => { if (chosenOption?.available !== false && chosenOption) send(chosenOption.action, chosenOption.payload); });
  root.querySelector('[data-restart]')?.addEventListener('click', api.restart);
}

function chooseBotMove(me) {
  const legal = me.options.filter(o => o.available !== false);
  const attacks = legal.filter(o => o.action === 'play' && o.payload.weaponId);
  if (attacks.length) return attacks[Math.floor(Math.random() * attacks.length)];
  const gear = legal.filter(o => o.action === 'equip');
  const weapon = gear.find(o => me.equipmentDraw.find(c => c.id === o.payload.gearId)?.kind === 'weapon');
  if (weapon && !me.equipment.some(c => c.kind === 'weapon')) return weapon;
  const heal = legal.find(o => me.hand.find(c => c.id === o.payload.cardId)?.type === 'heal');
  if (heal && me.hp <= 24) return heal;
  const selfCard = legal.find(o => o.action === 'play');
  return gear[0] || selfCard || legal.find(o => o.action === 'guard');
}

export function mountDuelBot(root) {
  const human = 'human', bot = 'bot';
  let room, timer;
  function render() {
    mountDuel(root, { room, duel: duelView(room, human), playerId: human }, {
      restart: start,
      action: async (type, payload) => { duelAction(room, human, type, payload); render(); if (room.status === 'playing') { clearTimeout(timer); timer = setTimeout(botTurn, 400); } },
    });
  }
  function botTurn() {
    if (room.status !== 'playing') return;
    let d = duelView(room, bot), me = d.fighters.find(p => p.id === bot), opponent = d.fighters.find(p => p.id === human);
    if (me.ready || !opponent.ready) return;
    if (d.phase === 'pack') duelAction(room, bot, 'contribute', { types: PACK_PRESETS[Math.floor(Math.random() * PACK_PRESETS.length)].types });
    else if (d.phase === 'equip') duelAction(room, bot, 'readyEquipment', {});
    else {
      let option = chooseBotMove(me);
      if (!option) return;
      if (me.movePoints && !me.stalled) {
        const weapon = me.equipment.find(c => c.id === option.payload.weaponId) || me.equipment.find(c => c.kind === 'weapon');
        const profile = EQUIPMENT.find(c => c.type === weapon?.type)?.weapon;
        const distance = Number(opponent.distance);
        const direction = profile?.range === 'far' && distance < 2 ? 'away'
          : distance > (profile?.reach || 1) ? 'toward' : null;
        if (direction) {
          duelAction(room, bot, 'move', { round: d.round, targetId: human, direction });
          d = duelView(room, bot); me = d.fighters.find(p => p.id === bot);
          option = chooseBotMove(me);
          if (!option) return;
        }
      }
      if (option.payload.weaponId) duelAction(room, bot, 'selectWeapon', { round: d.round, weaponId: option.payload.weaponId });
      duelAction(room, bot, option.action, option.payload);
    }
    render();
  }
  function start() { clearTimeout(timer); selections.delete(root); room = { players: [{ id: human, name: '你' }, { id: bot, name: '电脑' }], mode: 'duel', status: 'waiting' }; startDuel(room); render(); }
  start();
  return () => { clearTimeout(timer); root.innerHTML = ''; };
}
