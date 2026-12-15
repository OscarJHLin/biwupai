import { createServer as httpServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startDuel, duelAction, duelView } from './lib/duel-state.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const limits = { duel: { min: 2, max: 10 } };
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp' };
const letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function requestBody(req) {
  let chunks = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    chunks += chunk;
    if (chunks.length > 4096) throw new Error('内容太长。');
  }
  const parsed = JSON.parse(chunks || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('请求格式不正确。');
  return parsed;
}

function playerName(raw) {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 12) throw new Error('昵称需要 1 至 12 个字。');
  return name;
}

function view(room, viewer) {
  return {
    room: { code: room.code, status: room.status, mode: room.mode, hostId: room.hostId,
      players: room.players.map(({ id, name }) => ({ id, name })),
      minSeats: limits[room.mode].min, seats: limits[room.mode].max, version: room.version, inviteOrigin: process.env.PUBLIC_ORIGIN || '' },
    playerId: viewer.id,
    story: null,
    duel: duelView(room, viewer.id),
  };
}

function newPlayer(name) {
  return { id: randomBytes(8).toString('hex'), secret: randomBytes(24).toString('hex'), name: playerName(name) };
}

export function createApp() {
  const rooms = new Map();

  function makeRoom(body) {
    if (!Object.hasOwn(limits, body.mode)) throw new Error('请选择要玩的游戏。');
    const cutoff = Date.now() - 6 * 60 * 60 * 1000;
    for (const [code, room] of rooms) if (room.updated < cutoff) rooms.delete(code);
    if (rooms.size >= 200) throw new Error('房间已满，请稍后再试。');
    const host = newPlayer(body.name);
    let code;
    do { code = Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join(''); } while (rooms.has(code));
    const room = { code, mode: body.mode, sceneId: body.sceneId, status: 'waiting', hostId: host.id,
      players: [host], version: 1, updated: Date.now() };
    rooms.set(code, room);
    return { ...view(room, host), token: host.secret };
  }

  function joinRoom(room, body) {
    if (room.status !== 'waiting') throw new Error('这局已经开始。');
    if (room.players.length >= limits[room.mode].max) throw new Error('这个房间坐满了。');
    const player = newPlayer(body.name);
    room.players.push(player);
    touch(room);
    return { ...view(room, player), token: player.secret };
  }

  function touch(room) {
    room.version++;
    room.updated = Date.now();
  }

  return httpServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'POST' && pathname === '/api/rooms') return json(res, 201, makeRoom(await requestBody(req)));
      const route = pathname.match(/^\/api\/rooms\/([A-Z2-9]{5})(?:\/(join|act))?$/);
      if (route) {
        const [, code, endpoint] = route;
        const room = rooms.get(code);
        if (!room) return json(res, 404, {error:'找不到这个房间。'});
        if (endpoint === 'join' && req.method === 'POST') return json(res, 201, joinRoom(room, await requestBody(req)));
        const viewer = room.players.find(p => req.headers.authorization === `Bearer ${p.secret}`);
        if (!viewer) return json(res, 403, {error:'请先加入房间。'});
        if (!endpoint && req.method === 'GET') return json(res, 200, view(room, viewer));
        if (endpoint === 'act' && req.method === 'POST') {
          const { action, payload } = await requestBody(req);
          if (action === 'start') {
            if (room.status !== 'waiting' || viewer.id !== room.hostId) throw new Error('只有房主能开局。');
            if (room.players.length < limits[room.mode].min) throw new Error('至少 2 人入座才能开始。');
            startDuel(room);
          } else {
            duelAction(room, viewer.id, action, payload);
          }
          touch(room);
          return json(res, 200, view(room, viewer));
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 404, { error:'找不到这个地址。' });
      const asset = decodeURIComponent(pathname);
      const folder = asset.startsWith('/lib/') ? 'lib' : 'public';
      const relative = asset === '/' ? 'index.html' : asset.replace(/^\/(lib\/|public\/)?/, '');
      const directory = join(root, folder);
      const file = resolve(directory, relative);
      if (!file.startsWith(directory + sep) || !types[extname(file)] || (folder === 'lib' && file !== join(directory, 'duel-state.mjs'))) {
        return json(res, 404, { error:'找不到这个地址。' });
      }
      try {
        const data = await readFile(file);
        const type = types[extname(file)];
        res.writeHead(200, { 'Content-Type': type === 'image/webp' ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch {
        json(res, 404, { error:'找不到这个地址。' });
      }
    } catch (err) {
      json(res, 400, { error: err instanceof SyntaxError ? '请求格式不正确。' : err.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 17370);
  const host = process.env.HOST || '0.0.0.0';
  createApp().listen(port, host, () => console.log(`本机 http://localhost:${port}`));
}
