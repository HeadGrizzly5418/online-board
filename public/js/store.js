import { normRect, measureText, uid } from './util.js';

const STYLE_KEY = 'board:style';
const GRID_KEY = 'board:grid';
function storedName() {
  try { return localStorage.getItem('board:name') || 'Гость'; }
  catch { return 'Гость'; }
}
const DEFAULT_STYLE = {
  stroke: '#0f172a',
  fill: 'transparent',
  width: 2,
  opacity: 1,
  sticky: '#fef08a',
  fontSize: 20,
  solid3d: { type: 'cube', sides: 5 }
};

function loadStyle() {
  const style = { ...DEFAULT_STYLE };
  try {
    Object.assign(style, JSON.parse(localStorage.getItem(STYLE_KEY) || '{}'));
  } catch {}
  if (!style.solid3d || typeof style.solid3d !== 'object') style.solid3d = { ...DEFAULT_STYLE.solid3d };
  return style;
}

function loadGrid() {
  const grid = { mode: 'cells', snap: true, size: 40 };
  try {
    const saved = JSON.parse(localStorage.getItem(GRID_KEY) || '{}');
    if (['cells', 'dots', 'off'].includes(saved.mode)) grid.mode = saved.mode;
    if (typeof saved.snap === 'boolean') grid.snap = saved.snap;
    if ([10, 20, 40, 80].includes(saved.size)) grid.size = saved.size;
  } catch {}
  return grid;
}

const boundsCache = new WeakMap();

export function boundsOf(el) {
  if (!el) return { x: 0, y: 0, w: 0, h: 0 };
  const cached = boundsCache.get(el);
  if (cached) return cached;
  const b = computeBounds(el);
  boundsCache.set(el, b);
  return b;
}

function computeBounds(el) {
  const sw = (el.style?.width || 2) / 2;
  switch (el.type) {
    case 'pen': {
      const pts = el.points || [];
      if (!pts.length) return { x: el.x || 0, y: el.y || 0, w: 0, h: 0 };
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [x, y] of pts) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      return { x: minX - sw, y: minY - sw, w: maxX - minX + sw * 2, h: maxY - minY + sw * 2 };
    }
    case 'text': {
      const m = measureText(el.text, el.fontSize || 20);
      return { x: el.x, y: el.y, w: Math.max(m.w, 8), h: m.h };
    }
    case 'line':
    case 'arrow':
    case 'rect':
    case 'ellipse':
    case 'diamond':
    case 'sticky':
    case 'image':
    default: {
      const r = normRect(el.x || 0, el.y || 0, el.w || 0, el.h || 0);
      if (el.type === 'line' || el.type === 'arrow') {
        return { x: r.x - sw, y: r.y - sw, w: r.w + sw * 2, h: r.h + sw * 2 };
      }
      return r;
    }
  }
}

export function unionBounds(els) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of els) {
    const b = boundsOf(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  if (minX === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function translateElement(el, dx, dy) {
  const o = { ...el };
  o.x = (el.x || 0) + dx;
  o.y = (el.y || 0) + dy;
  if (el.type === 'pen') o.points = (el.points || []).map(([x, y]) => [x + dx, y + dy]);
  return o;
}

export function mapRectElement(el, from, to) {
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  const mx = (x) => to.x + (x - from.x) * sx;
  const my = (y) => to.y + (y - from.y) * sy;
  const o = { ...el };
  o.x = mx(el.x || 0);
  o.y = my(el.y || 0);
  if (el.type === 'pen') {
    o.points = (el.points || []).map(([x, y]) => [mx(x), my(y)]);
  } else {
    o.w = (el.w || 0) * sx;
    o.h = (el.h || 0) * sy;
  }
  return o;
}

export const store = {
  elements: new Map(),
  order: [],
  selection: new Set(),
  camera: { x: 0, y: 0, scale: 1 },
  tool: 'select',
  style: loadStyle(),
  grid: loadGrid(),
  rotate3dMode: false,
  me: { id: null, name: storedName(), color: '#3b82f6' },
  users: new Map(),
  laser: new Map(),
  marquee: null,
  guides: [],
  pick3d: null,
  search: { query: '', matches: [], index: -1 },
  editingId: null,
  roomName: 'Новая доска',
  savedAt: 0,
  undoStack: [],
  redoStack: [],
  listeners: {},

  on(evt, fn) {
    (this.listeners[evt] ||= []).push(fn);
  },

  emit(evt, data) {
    const list = this.listeners[evt];
    if (!list) return;
    for (const fn of [...list]) {
      try {
        fn(data);
      } catch (err) {
        console.error(evt, err);
      }
    }
  },

  saveStyle() {
    try {
      localStorage.setItem(STYLE_KEY, JSON.stringify(this.style));
    } catch {}
  },

  setGrid(patch) {
    Object.assign(this.grid, patch);
    try {
      localStorage.setItem(GRID_KEY, JSON.stringify(this.grid));
    } catch {}
    this.emit('grid');
  },

  setTool(tool) {
    if (this.tool === tool) return;
    this.tool = tool;
    this.emit('tool', tool);
  },

  setCamera(patch = {}) {
    Object.assign(this.camera, patch);
    this.emit('camera');
  },

  selectedElements() {
    return this.order.filter((id) => this.selection.has(id)).map((id) => this.elements.get(id)).filter(Boolean);
  },

  setSelection(ids, { local = true } = {}) {
    const next = new Set(ids);
    let same = next.size === this.selection.size;
    if (same) {
      for (const id of next) {
        if (!this.selection.has(id)) {
          same = false;
          break;
        }
      }
    }
    if (!same) {
      this.selection = next;
      this.emit('selection');
    }
    if (local) this.emit('local-selection', [...this.selection]);
  },

  applyOps(ops, { remote = false } = {}) {
    if (!Array.isArray(ops) || !ops.length) return;
    for (const op of ops) this.applyOp(op);
    this.emit('change');
    if (!remote) this.emit('local-ops', ops);
  },

  applyOp(op) {
    if (!op || typeof op !== 'object') return;
    if (op.op === 'add' || op.op === 'update') {
      if (!op.el || typeof op.el.id !== 'string') return;
      this.elements.set(op.el.id, op.el);
      if (!this.order.includes(op.el.id)) this.order.push(op.el.id);
    } else if (op.op === 'delete') {
      if (typeof op.id !== 'string') return;
      this.elements.delete(op.id);
      this.selection.delete(op.id);
      this.order = this.order.filter((i) => i !== op.id);
    } else if (op.op === 'order' && Array.isArray(op.ids)) {
      const seen = new Set();
      const next = [];
      for (const id of op.ids) {
        if (this.elements.has(id) && !seen.has(id)) {
          seen.add(id);
          next.push(id);
        }
      }
      for (const id of this.order) {
        if (!seen.has(id) && this.elements.has(id)) next.push(id);
      }
      this.order = next;
    }
  },

  loadState(state) {
    this.elements.clear();
    for (const el of state?.elements || []) {
      if (el && typeof el.id === 'string') this.elements.set(el.id, el);
    }
    const seen = new Set();
    this.order = [];
    for (const id of state?.order || []) {
      if (this.elements.has(id) && !seen.has(id)) {
        seen.add(id);
        this.order.push(id);
      }
    }
    for (const id of this.elements.keys()) {
      if (!seen.has(id)) this.order.push(id);
    }
    if (state?.meta && typeof state.meta.name === 'string') this.roomName = state.meta.name;
    this.selection = new Set([...this.selection].filter((id) => this.elements.has(id)));
    this.undoStack = [];
    this.redoStack = [];
    this.emit('history');
    this.emit('users');
    this.emit('change');
  },

  pushHistory(entry) {
    if (!entry || !entry.forward) return;
    this.undoStack.push(entry);
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack.length = 0;
    this.emit('history');
  },

  commit(forward, inverse) {
    this.applyOps(forward);
    this.pushHistory({ forward, inverse });
  },

  undo() {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.applyOps(entry.inverse);
    this.redoStack.push(entry);
    this.emit('history');
    return true;
  },

  redo() {
    const entry = this.redoStack.pop();
    if (!entry) return false;
    this.applyOps(entry.forward);
    this.undoStack.push(entry);
    this.emit('history');
    return true;
  },

  newId() {
    return uid(10);
  }
};
