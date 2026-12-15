import { mountDuel, mountDuelBot } from './duel.js';
const main = document.querySelector('#app');
const back = document.querySelector('.home-link');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let destroy, timer, routeId = 0, current, busy = false;
const sessions = new Map();
const tokenFor = code => sessions.get(code) || sessionStorage.getItem('paperroom:' + code);
const alertUser = text => { const alert = main.querySelector('[data-alert]'); if (alert) alert.textContent = text; };
async function api(path, {token, body} = {}) {
  const headers = token ? {Authorization:'Bearer ' + token} : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {method:body?'POST':'GET', headers, body:body?JSON.stringify(body):undefined, cache:'no-store'});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '连接失败，请再试一次。');
  return data;
}
function lobby(joining = false, code = '') {
  main.innerHTML = `<section class="entry"><div class="entry-head"><h1>${joining?'加入房间':'比武牌'}</h1>${joining?'':'<a class="button outline" href="#solo">与电脑对战</a>'}</div><form id="lobby-form">
  <label>昵称<input name="name" maxlength="12" required autocomplete="nickname" placeholder="怎么称呼你"></label>
  ${joining?`<label>房间码<input name="code" required maxlength="5" minlength="5" value="${esc(code)}" autocomplete="off" spellcheck="false" autocapitalize="characters" placeholder="5 位房间码"></label>`:''}
  <button class="button primary" type="submit">${joining?'入座':'开个房间'}</button>${joining?'':'<a class="secondary-text" href="#join">输入房间码</a>'}<p class="form-alert" data-alert role="alert"></p></form></section>`;
  main.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault(); const form=event.currentTarget, button=form.querySelector('button'); button.disabled=true;
    const values=Object.fromEntries(new FormData(form));
    try {
      const result=await api(joining?'/api/rooms/'+values.code.trim().toUpperCase()+'/join':'/api/rooms', {body:{...values, mode:'duel'}});
      sessions.set(result.room.code,result.token); sessionStorage.setItem('paperroom:'+result.room.code,result.token);
      location.hash='#room/'+result.room.code;
    } catch(err) { alertUser(err.message); button.disabled=false; }
  });
}
function waiting() {
  const {room,playerId}=current, canStart=room.players.length>=room.minSeats, isHost=room.hostId===playerId;
  const players=room.players.map(p=>`<li><span>${esc(p.name)}${p.id===playerId?'（你）':''}</span></li>`);
  const waitLabel = canStart ? (isHost ? '' : '，等待房主开始') : `，至少 ${room.minSeats} 人开局`;
  main.innerHTML=`<section class="entry waiting"><h1>比武牌</h1><div class="room-code"><span>房间码</span><strong>${room.code}</strong><button class="button outline" data-room="invite">复制邀请</button></div><ol class="player-strip" aria-label="座位">${players.join('')}</ol><div class="waiting-actions">${isHost?`<button class="button primary" data-room="start" ${canStart?'':'disabled'}>选装备</button>`:''}<span>已入座 ${room.players.length} / ${room.seats}${waitLabel}</span></div><p class="form-alert" data-alert role="alert"></p></section>`;
}
function renderRoom(data, force=false) {
  if (!force && current?.room.version >= data.room.version) return;
  current=data;
  if (data.room.status==='waiting') return waiting();
  mountDuel(main,data,{escape:esc,action:send});
}
async function send(action,payload={}) {
  const room=current?.room; if (!room || busy) return;
  busy=true; const visit=routeId;
  try { const data=await api('/api/rooms/'+room.code+'/act',{token:tokenFor(room.code),body:{action,payload}}); if(visit===routeId) renderRoom(data); }
  finally {busy=false;}
}
main.addEventListener('click', async event => {
  const control=event.target.closest('[data-room]'); if (!control) return;
  try {
    if (control.dataset.room==='invite') {
      const url=(current.room.inviteOrigin||location.origin)+'/#join/'+current.room.code;
      try {await navigator.clipboard.writeText(url); alertUser('邀请链接已复制。');} catch {alertUser(url);}
    } else await send(control.dataset.room);
  } catch(err) {alertUser(err.message);}
});
async function enterRoom(code,visit) {
  const token=tokenFor(code); if(!token) return lobby(true,code);
  const reload=async()=>{if(busy)return; try {const data=await api('/api/rooms/'+code,{token}); if(visit===routeId)renderRoom(data);} catch(err){if(visit!==routeId)return; if(!current){lobby(true,code);alertUser(err.message);}else alertUser('暂时连不上房间，正在重试。');}};
  await reload(); if(visit===routeId && current) timer=setInterval(reload,850);
}
function navigate() {
  const visit=++routeId; clearInterval(timer); if(destroy)destroy(); destroy=undefined; current=null;
  const [page='',code='']=location.hash.slice(1).split('/'); back.hidden=!page||page==='home';
  if(page==='solo') destroy=mountDuelBot(main);
  else if(page==='join') lobby(true,code);
  else if(page==='room'){main.innerHTML='<section class="entry"><p role="status">正在连接房间…</p></section>'; void enterRoom(code.toUpperCase(),visit);}
  else lobby();
}
window.addEventListener('hashchange',navigate); navigate();
