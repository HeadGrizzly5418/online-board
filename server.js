import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.BOARD_DATA_DIR || path.join(__dirname, 'data', 'rooms');
const PORT = Number(process.env.PORT ?? 3000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function send(res, code, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(body);
}

function sendJson(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(data));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => size > limit ? reject(new Error('payload too large')) : resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const ID_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

function generateRoomId() {
  let out = '';
  const buf = crypto.getRandomValues(new Uint8Array(9));
  for (let i = 0; i < 9; i++) out += ID_CHARS[buf[i] % ID_CHARS.length];
  return out;
}

async function listBoards(ids) {
  await flushAllRooms();
  const out = [];
  try {
    const files = ids ? ids.map((id) => id + '.json') : await fsp.readdir(DATA_DIR);
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const id = f.slice(0, -5);
      if (!roomIdOk(id)) continue;
      try {
        const raw = await fsp.readFile(path.join(DATA_DIR, f), 'utf8');
        const data = JSON.parse(raw);
        out.push({
          id,
          name: typeof data.meta?.name === 'string' ? data.meta.name : 'Новая доска',
          updatedAt: Number(data.updatedAt) || 0,
          elements: Array.isArray(data.elements) ? data.elements.length : 0
        });
      } catch {}
    }
  } catch {}
  out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out.slice(0, 30);
}

async function handleApi(req, res, pathname) {
  if (pathname === '/api/boards' && req.method === 'GET') {
    const query = new URL(req.url, 'http://localhost').searchParams.get('ids');
    const ids = query === null ? null : [...new Set(query.split(',').filter(roomIdOk))].slice(0, 24);
    sendJson(res, 200, { boards: await listBoards(ids) });
    return;
  }
  if (pathname === '/api/boards' && req.method === 'POST') {
    try {
      const body = await readBody(req, 8 * 1024 * 1024);
      const data = JSON.parse(body || '{}');
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad request');
      if (data.elements !== undefined && (!Array.isArray(data.elements) || data.elements.length > 3000 || !data.elements.every(validElement))) throw new Error('invalid elements');
      const id = generateRoomId();
      const room = await getRoom(id);
      const name = String(data.name || '').trim().slice(0, 80);
      if (name) room.meta.name = name;
      const elements = data.elements || [];
      for (const el of elements) {
        if (validElement(el)) {
          room.elements.set(el.id, el);
          if (!room.order.includes(el.id)) room.order.push(el.id);
        }
      }
      room.dirty = true;
      clearTimeout(room.saveTimer);
      if (!await saveRoom(room)) throw new Error('save failed');
      if (!room.clients.size) rooms.delete(id);
      sendJson(res, 200, { id });
    } catch (err) {
      sendJson(res, err.message === 'save failed' ? 503 : err.message === 'payload too large' ? 413 : 400, { error: err.message });
    }
    return;
  }
  sendJson(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
    let pathname2 = pathname;
    if (pathname2 === '/') pathname2 = '/index.html';
    else if (pathname2 === '/board' || pathname2.startsWith('/b/')) pathname2 = '/board.html';
    const filePath = path.normalize(path.join(PUBLIC_DIR, pathname2));
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
    let stat;
    try {
      stat = await fsp.stat(filePath);
    } catch {
      return send(res, 404, '<h1>404</h1><p>Страница не найдена. <a href="/">На главную</a></p>', 'text/html; charset=utf-8');
    }
    if (stat.isDirectory()) return send(res, 404, 'Not Found');
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
  } catch (err) {
    console.error('[http]', err);
    send(res, 500, 'Internal Server Error');
  }
});

const COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#8b5cf6', '#0ea5e9'];

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 * 1024 });
const rooms = new Map();
const loadingRooms = new Map();

const ELEMENT_TYPES = new Set(['pen', 'text', 'line', 'arrow', 'rect', 'ellipse', 'diamond', 'sticky', 'image', 'solid3d']);
function validElement(el) {
  if (!el || typeof el !== 'object' || typeof el.id !== 'string' || !el.id.length || el.id.length > 128 || !ELEMENT_TYPES.has(el.type)) return false;
  for (const key of ['x', 'y', 'w', 'h', 'fontSize']) {
    if (el[key] !== undefined && (typeof el[key] !== 'number' || !Number.isFinite(el[key]) || Math.abs(el[key]) > 1e8)) return false;
  }
  if (!Number.isFinite(el.x) || !Number.isFinite(el.y)) return false;
  if (el.text !== undefined && typeof el.text !== 'string') return false;
  if (el.type === 'pen' && (!Array.isArray(el.points) || el.points.length > 100000 || !el.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e8)))) return false;
  if (!['pen', 'text'].includes(el.type) && (!Number.isFinite(el.w) || !Number.isFinite(el.h))) return false;
  if (el.style != null && (typeof el.style !== 'object' || Array.isArray(el.style))) return false;
  if (el.type === 'image' && (typeof el.src !== 'string' || !/^data:image\/(png|jpe?g|gif|webp|svg\+xml|avif|bmp|x-icon);/i.test(el.src))) return false;
  return true;
}

function roomIdOk(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(id);
}

function roomFile(id) {
  return path.join(DATA_DIR, id + '.json');
}

async function loadRoom(id) {
  const room = {
    id,
    clients: new Map(),
    meta: { name: 'Новая доска' },
    elements: new Map(),
    order: [],
    dirty: false,
    saveTimer: null,
    saving: null,
    awaitingSaves: new Map(),
    savedBatches: new Set()
  };
  try {
    const raw = await fsp.readFile(roomFile(id), 'utf8');
    const data = JSON.parse(raw);
    room.savedBatches = new Set((Array.isArray(data.batches) ? data.batches : []).filter(id => typeof id === 'string').slice(-5000));
    for (const el of Array.isArray(data.elements) ? data.elements : []) {
      if (validElement(el)) room.elements.set(el.id, el);
    }
    const seen = new Set();
    for (const eid of Array.isArray(data.order) ? data.order : []) {
      if (room.elements.has(eid) && !seen.has(eid)) {
        seen.add(eid);
        room.order.push(eid);
      }
    }
    for (const eid of room.elements.keys()) {
      if (!seen.has(eid)) room.order.push(eid);
    }
    if (data.meta && typeof data.meta === 'object' && typeof data.meta.name === 'string') {
      room.meta.name = data.meta.name.slice(0, 80);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return room;
}

async function getRoom(id) {
  if (rooms.has(id)) return rooms.get(id);
  if (!loadingRooms.has(id)) {
    loadingRooms.set(id, loadRoom(id).then(room => {
      rooms.set(id, room);
      return room;
    }).finally(() => loadingRooms.delete(id)));
  }
  return loadingRooms.get(id);
}

async function saveRoom(room) {
  if (room.saving) return room.saving;
  room.saving = (async () => {
    while (room.dirty) {
      room.dirty = false;
      const acks = [...room.awaitingSaves.entries()];
      try {
        await fsp.mkdir(DATA_DIR, { recursive: true });
        const data = {
          meta: { ...room.meta },
          order: room.order,
          elements: room.order.map((id) => room.elements.get(id)).filter(Boolean),
          batches: [...room.savedBatches, ...acks.map(([id]) => id)].slice(-5000),
          updatedAt: Date.now()
        };
        const tmp = roomFile(room.id) + '.tmp';
        await fsp.writeFile(tmp, JSON.stringify(data));
        await fsp.rename(tmp, roomFile(room.id));
        for (const [id, receiver] of acks) {
          room.awaitingSaves.delete(id);
          room.savedBatches.add(id);
          if (receiver.ws.readyState === 1) receiver.ws.send(JSON.stringify({ t: 'ack', id }));
        }
        while (room.savedBatches.size > 5000) room.savedBatches.delete(room.savedBatches.values().next().value);
        broadcast(room, { t: 'saved', at: data.updatedAt, name: data.meta.name });
      } catch (err) {
        room.dirty = true;
        console.error('[save]', room.id, err);
        broadcast(room, { t: 'save-error' });
        clearTimeout(room.saveTimer);
        room.saveTimer = setTimeout(() => saveRoom(room), 3000);
        return false;
      }
    }
    return true;
  })();
  try { return await room.saving; }
  finally { room.saving = null; }
}

function scheduleSave(room) {
  room.dirty = true;
  clearTimeout(room.saveTimer);
  room.saveTimer = setTimeout(() => saveRoom(room), 800);
}

async function flushAllRooms() {
  for (const room of rooms.values()) {
    clearTimeout(room.saveTimer);
    if (room.dirty || room.saving) await saveRoom(room);
  }
}

function broadcast(room, msg, exceptUserId) {
  const raw = JSON.stringify(msg);
  for (const [ws, user] of room.clients) {
    if (user.id === exceptUserId) continue;
    if (ws.readyState === 1) ws.send(raw);
  }
}

function pickColor(room) {
  const used = new Set([...room.clients.values()].map((u) => u.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[room.clients.size % COLORS.length];
}

function applyOp(room, op) {
  if (!op || typeof op !== 'object') return;
  if ((op.op === 'add' || op.op === 'update') && validElement(op.el)) {
    if (!room.elements.has(op.el.id)) room.order.push(op.el.id);
    room.elements.set(op.el.id, op.el);
  } else if (op.op === 'delete' && typeof op.id === 'string') {
    room.elements.delete(op.id);
    room.order = room.order.filter((i) => i !== op.id);
  } else if (op.op === 'order' && Array.isArray(op.ids)) {
    const seen = new Set();
    const next = [];
    for (const id of op.ids) {
      if (room.elements.has(id) && !seen.has(id)) {
        seen.add(id);
        next.push(id);
      }
    }
    for (const id of room.order) {
      if (!seen.has(id) && room.elements.has(id)) next.push(id);
    }
    room.order = next;
  }
}

wss.on('connection', async (ws, req) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    ws.close(4000, 'bad request');
    return;
  }
  const roomId = url.searchParams.get('room') || '';
  const name = (url.searchParams.get('name') || 'Гость').trim().slice(0, 40) || 'Гость';
  if (!roomIdOk(roomId)) {
    ws.close(4000, 'bad room id');
    return;
  }

  let room;
  try { room = await getRoom(roomId); }
  catch (err) {
    console.error('[load]', roomId, err);
    ws.close(1011, 'room unavailable');
    return;
  }
  if (ws.readyState !== 1) return;
  const user = {
    id: Math.random().toString(36).slice(2, 10),
    name,
    color: pickColor(room),
    cursor: null,
    selection: []
  };
  room.clients.set(ws, user);
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  const state = {
    meta: room.meta,
    order: room.order,
    elements: room.order.map((id) => room.elements.get(id)).filter(Boolean)
  };
  ws.send(JSON.stringify({
    t: 'init',
    you: { id: user.id, name: user.name, color: user.color },
    state,
    users: [...room.clients.values()].map((u) => ({ id: u.id, name: u.name, color: u.color }))
  }));
  broadcast(room, { t: 'user-joined', user: { id: user.id, name: user.name, color: user.color } }, user.id);

  ws.on('message', (raw) => {
    if (raw.length > 32 * 1024 * 1024) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'ops': {
        const batchId = typeof msg.id === 'string' && msg.id.length <= 128 ? msg.id : null;
        if (batchId && room.savedBatches.has(batchId)) {
          ws.send(JSON.stringify({ t: 'ack', id: batchId }));
          return;
        }
        if (batchId && room.awaitingSaves.has(batchId)) {
          room.awaitingSaves.get(batchId).ws = ws;
          return;
        }
        const ops = Array.isArray(msg.ops) ? msg.ops.slice(0, 5000).filter(op => op && ((['add', 'update'].includes(op.op) && validElement(op.el)) || (op.op === 'delete' && typeof op.id === 'string') || (op.op === 'order' && Array.isArray(op.ids) && op.ids.every(id => typeof id === 'string')))) : [];
        if (!ops.length) return;
        if (batchId) room.awaitingSaves.set(batchId, { ws });
        for (const op of ops) applyOp(room, op);
        scheduleSave(room);
        broadcast(room, { t: 'ops', ops }, user.id);
        break;
      }
      case 'cursor': {
        const x = Number(msg.x) || 0;
        const y = Number(msg.y) || 0;
        user.cursor = { x, y };
        broadcast(room, { t: 'cursor', id: user.id, x, y }, user.id);
        break;
      }
      case 'laser': {
        broadcast(room, { t: 'laser', id: user.id, x: Number(msg.x) || 0, y: Number(msg.y) || 0 }, user.id);
        break;
      }
      case 'select': {
        const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, 1000).filter((s) => typeof s === 'string') : [];
        user.selection = ids;
        broadcast(room, { t: 'select', id: user.id, ids }, user.id);
        break;
      }
      case 'name': {
        const newName = String(msg.name || '').trim().slice(0, 40);
        if (newName) {
          user.name = newName;
          broadcast(room, { t: 'name', id: user.id, name: user.name });
        }
        break;
      }
      case 'meta': {
        const newName = String(msg.name || '').trim().slice(0, 80);
        if (newName) {
          room.meta.name = newName;
          scheduleSave(room);
          broadcast(room, { t: 'meta', name: room.meta.name }, user.id);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    room.clients.delete(ws);
    broadcast(room, { t: 'user-left', id: user.id });
    if (room.clients.size === 0) {
      clearTimeout(room.saveTimer);
      saveRoom(room).then(ok => {
        if (ok && !room.clients.size && !room.dirty && rooms.get(room.id) === room) rooms.delete(room.id);
      });
    }
  });

  ws.on('error', () => {
    try {
      ws.terminate();
    } catch {}
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {}
  }
}, 30000);
heartbeat.unref?.();

async function shutdown() {
  clearInterval(heartbeat);
  for (const room of rooms.values()) {
    clearTimeout(room.saveTimer);
    await saveRoom(room);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  console.log(`Доска запущена: http://localhost:${server.address().port}`);
});
