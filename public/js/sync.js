import { store } from './store.js';
import { throttle, uid } from './util.js';

let ws = null;
let connectParams = null;
let attempts = 0;
let closedByUser = false;
let pending = [];
let pendingIndex = new Map();
let pendingTimer = null;
let ready = false;
let reconnectTimer = null;
let inFlight = new Map();
let pendingMeta = null;
let persistenceTimer = null;
let persistenceWarning = false;
let sentBatches = new Set();

function schedulePersistence() {
  if (!persistenceTimer) persistenceTimer = setTimeout(persistQueue, 120);
}

function persistQueue() {
  clearTimeout(persistenceTimer);
  persistenceTimer = null;
  if (!connectParams) return;
  const key = 'board:outbox:' + connectParams.roomId;
  try {
    if (pending.length || inFlight.size || pendingMeta !== null) {
      localStorage.setItem(key, JSON.stringify({ pending, batches: [...inFlight], meta: pendingMeta }));
    } else localStorage.removeItem(key);
    persistenceWarning = false;
  } catch {
    if (!persistenceWarning) store.emit('toast', 'Не удалось сохранить резервную копию правок в браузере. Оставьте вкладку открытой до сохранения.');
    persistenceWarning = true;
  }
}

function emitPending() {
  store.emit('sync-pending', pending.length > 0 || inFlight.size > 0 || pendingMeta !== null);
}

function raw(obj) {
  if (ready && ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {}
  }
  return false;
}

function ensureUser(id) {
  let user = store.users.get(id);
  if (!user) {
    user = { id, name: 'Участник', color: '#94a3b8', cursor: null, selection: [] };
    store.users.set(id, user);
  }
  return user;
}

function mergeOp(op) {
  if (op.op === 'order') {
    const idx = pendingIndex.get('__order');
    if (idx === undefined) {
      pendingIndex.set('__order', pending.length);
      pending.push(op);
    } else {
      pending[idx] = op;
    }
    return;
  }
  const id = op.el?.id ?? op.id;
  if (!id) return;
  const idx = pendingIndex.get(id);
  if (idx === undefined) {
    pendingIndex.set(id, pending.length);
    pending.push(op);
    return;
  }
  const cur = pending[idx];
  if (cur.op === 'delete' && op.op === 'delete') return;
  pending[idx] = op;
}

function flushQueue() {
  if (!ready) return;
  if (pending.length) {
    // Keep batches below the server's operation limit; retain until disk acknowledgement.
    for (let i = 0; i < pending.length; i += 5000) inFlight.set(uid(24), pending.slice(i, i + 5000));
    pending = [];
    pendingIndex = new Map();
    schedulePersistence();
  }
  for (const [id, ops] of inFlight) {
    if (!sentBatches.has(id) && raw({ t: 'ops', id, ops })) sentBatches.add(id);
  }
  if (pendingMeta !== null) raw({ t: 'meta', name: pendingMeta });
  emitPending();
}

function queueOps(ops) {
  for (const op of ops) mergeOp(op);
  schedulePersistence();
  emitPending();
  if (!pendingTimer) {
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      flushQueue();
    }, 40);
  }
}

function handle(msg) {
  switch (msg.t) {
    case 'init': {
      store.me.id = msg.you.id;
      store.me.name = connectParams.name;
      store.me.color = msg.you.color;
      store.users.clear();
      for (const u of msg.users || []) store.users.set(u.id, { ...u, cursor: null, selection: [] });
      if (msg.state?.meta?.name) store.roomName = msg.state.meta.name;
      store.loadState(msg.state);
      for (const ops of inFlight.values()) store.applyOps(ops, { remote: true });
      if (pending.length) store.applyOps(pending, { remote: true });
      if (pendingMeta !== null) store.roomName = pendingMeta;
      ready = true;
      attempts = 0;
      store.emit('meta');
      store.emit('ready');
      store.emit('status', { state: 'online' });
      raw({ t: 'name', name: connectParams.name });
      raw({ t: 'select', ids: [...store.selection] });
      flushQueue();
      break;
    }
    case 'ops':
      store.applyOps(msg.ops, { remote: true });
      break;
    case 'cursor': {
      ensureUser(msg.id).cursor = { x: msg.x, y: msg.y };
      store.emit('remote-cursor');
      break;
    }
    case 'laser': {
      let arr = store.laser.get(msg.id);
      if (!arr) {
        arr = [];
        store.laser.set(msg.id, arr);
      }
      arr.push({ x: msg.x, y: msg.y, t: Date.now() });
      if (arr.length > 120) arr.splice(0, arr.length - 120);
      store.emit('laser');
      break;
    }
    case 'select': {
      ensureUser(msg.id).selection = Array.isArray(msg.ids) ? msg.ids : [];
      store.emit('users');
      break;
    }
    case 'name': {
      const user = store.users.get(msg.id);
      if (user) user.name = msg.name;
      store.emit('users');
      break;
    }
    case 'user-joined': {
      store.users.set(msg.user.id, { ...msg.user, cursor: null, selection: [] });
      store.emit('users');
      break;
    }
    case 'user-left': {
      store.users.delete(msg.id);
      store.laser.delete(msg.id);
      store.emit('users');
      break;
    }
    case 'meta': {
      store.roomName = msg.name;
      store.emit('meta');
      break;
    }
    case 'saved': {
      store.savedAt = msg.at;
      if (pendingMeta === msg.name) pendingMeta = null;
      persistQueue();
      store.emit('saved', msg.at);
      emitPending();
      break;
    }
    case 'ack':
      inFlight.delete(msg.id);
      sentBatches.delete(msg.id);
      persistQueue();
      emitPending();
      break;
    case 'save-error':
      store.emit('status', { state: 'save-error' });
      break;
  }
}

function open() {
  if (!connectParams) return;
  ready = false;
  sentBatches.clear();
  store.emit('status', { state: attempts === 0 ? 'connecting' : 'reconnecting' });
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${proto}://${location.host}/ws?room=${encodeURIComponent(connectParams.roomId)}&name=${encodeURIComponent(connectParams.name)}`;
  try {
    ws = new WebSocket(url);
  } catch {
    scheduleReconnect();
    return;
  }
  ws.onopen = () => {
    // Wait for the room snapshot before sending local changes.
  };
  ws.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (msg && typeof msg.t === 'string') handle(msg);
  };
  ws.onclose = () => {
    ready = false;
    store.users.clear();
    store.emit('users');
    store.emit('status', { state: 'offline' });
    scheduleReconnect();
  };
  ws.onerror = () => {};
}

function scheduleReconnect() {
  if (closedByUser || reconnectTimer) return;
  const delay = Math.min(8000, 600 * Math.pow(1.6, attempts++));
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!closedByUser) open();
  }, delay);
}

store.on('local-ops', queueOps);
store.on('local-selection', (ids) => raw({ t: 'select', ids }));
store.on('cursor', throttle((p) => raw({ t: 'cursor', x: p.x, y: p.y }), 60));
store.on('laser', throttle((p) => { if (p) raw({ t: 'laser', x: p.x, y: p.y }); }, 40));

export const sync = {
  connect(roomId, name) {
    connectParams = { roomId, name };
    try {
      const saved = JSON.parse(localStorage.getItem('board:outbox:' + roomId) || 'null');
      if (saved && Array.isArray(saved.pending) && Array.isArray(saved.batches)) {
        inFlight = new Map(saved.batches);
        for (const op of saved.pending) mergeOp(op);
        pendingMeta = typeof saved.meta === 'string' ? saved.meta : null;
      }
    } catch {}
    open();
  },
  rename(name) {
    store.me.name = name;
    if (connectParams) connectParams.name = name;
    try {
      localStorage.setItem('board:name', name);
    } catch {}
    raw({ t: 'name', name });
    store.emit('users');
  },
  setMeta(name) {
    pendingMeta = name;
    persistQueue();
    raw({ t: 'meta', name });
    emitPending();
  },
  isOnline() {
    return !!(ready && ws && ws.readyState === WebSocket.OPEN);
  },
  hasPending() {
    return pending.length > 0 || inFlight.size > 0 || pendingMeta !== null;
  }
};

window.addEventListener('online', () => {
  if (!sync.isOnline() && ws?.readyState !== WebSocket.CONNECTING) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    open();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { flushQueue(); persistQueue(); }
});
window.addEventListener('beforeunload', (event) => {
  if (!sync.hasPending()) return;
  flushQueue();
  persistQueue();
  event.preventDefault();
  event.returnValue = '';
});
