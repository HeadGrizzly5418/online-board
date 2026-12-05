import { store, boundsOf, translateElement, mapRectElement } from './store.js';
import { renderer } from './render.js';
import {
  getGeometry,
  computeSection,
  findPickPoint,
  getMoveHandleWorldRect,
  solidDefaultView,
  measureUnitOf,
  refDistance,
  refAngle
} from './solid3d.js';
import {
  screenToWorld,
  normRect,
  distToSegment,
  zoomAt,
  clamp,
  isEditableTarget,
  measureText
} from './util.js';

let canvas = null;
let gesture = null;
let spaceDown = false;
const pointers = new Map();
let pinch = null;
let pendingLine = null;
let suppressContextUntil = 0;
let wheelRotate = null;
let wheelRotateTimer = 0;

function styleSnap() {
  const s = store.style;
  return { stroke: s.stroke, fill: s.fill, width: s.width, opacity: s.opacity };
}

function gridSizeFor(e) {
  if (!store.grid || !store.grid.snap) return 0;
  if (e && e.altKey) return 0;
  return store.grid.size || 40;
}

function snapVal(v, size) {
  return Math.round(v / size) * size;
}

function snapPointGrid(p) {
  const size = store.grid && store.grid.snap ? store.grid.size || 40 : 0;
  if (!size) return { x: p.x, y: p.y };
  return { x: snapVal(p.x, size), y: snapVal(p.y, size) };
}

function cancelPendingLine() {
  if (!pendingLine) return;
  if (store.elements.has(pendingLine.id)) {
    store.applyOps([{ op: 'delete', id: pendingLine.id }], { remote: true });
  }
  pendingLine = null;
  store.emit('line-pending');
}

function finishWheelRotate() {
  if (!wheelRotate) return;
  const state = wheelRotate;
  wheelRotate = null;
  const el = store.elements.get(state.id);
  if (el) {
    store.pushHistory({
      forward: [{ op: 'update', el: structuredClone(el) }],
      inverse: [{ op: 'update', el: state.original }]
    });
  }
}

function hitElement(el, x, y, tol) {
  const t = tol ?? 6 / store.camera.scale;
  const width = (el.style?.width || 2) / 2;
  switch (el.type) {
    case 'pen': {
      const pts = el.points || [];
      if (!pts.length) return false;
      if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= width + t;
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= width + t) return true;
      }
      return false;
    }
    case 'line':
    case 'arrow':
      return distToSegment(x, y, el.x, el.y, el.x + el.w, el.y + el.h) <= width + t;
    case 'text': {
      const m = measureText(el.text, el.fontSize || 20);
      const padX = 4;
      return x >= el.x - padX && x <= el.x + Math.max(m.w, 8) + padX && y >= el.y - padX && y <= el.y + m.h + padX;
    }
    default: {
      const r = normRect(el.x, el.y, el.w, el.h);
      return x >= r.x - t && x <= r.x + r.w + t && y >= r.y - t && y <= r.y + r.h + t;
    }
  }
}

function hitTest(wx, wy, tol) {
  for (let i = store.order.length - 1; i >= 0; i--) {
    const el = store.elements.get(store.order[i]);
    if (!el || el.id === store.editingId) continue;
    if (hitElement(el, wx, wy, tol)) return el;
  }
  return null;
}

function updateCursorClass() {
  if (!canvas) return;
  if (spaceDown || store.tool === 'hand') {
    canvas.style.cursor = gesture?.type === 'pan' ? 'grabbing' : 'grab';
  } else if (store.tool === 'select') {
    canvas.style.cursor = 'default';
  } else if (store.tool === 'text') {
    canvas.style.cursor = 'text';
  } else if (store.tool === 'laser') {
    canvas.style.cursor = 'crosshair';
  } else if (store.tool === 'eraser') {
    canvas.style.cursor = 'cell';
  } else {
    canvas.style.cursor = 'crosshair';
  }
}

function pushLaser(world) {
  let arr = store.laser.get('local');
  if (!arr) {
    arr = [];
    store.laser.set('local', arr);
  }
  arr.push({ x: world.x, y: world.y, t: Date.now() });
  if (arr.length > 120) arr.splice(0, arr.length - 120);
  store.emit('laser', world);
}

function createTextAt(world) {
  const p = snapPointGrid(world);
  const el = {
    id: store.newId(),
    type: 'text',
    x: p.x,
    y: store.grid && store.grid.snap ? p.y : world.y - 12,
    text: '',
    fontSize: store.style.fontSize || 20,
    style: { stroke: store.style.stroke, opacity: store.style.opacity }
  };
  store.applyOps([{ op: 'add', el }]);
  store.setSelection([el.id]);
  store.emit('edit-start', { el, isNew: true });
}

function createStickyAt(world) {
  const size = 180;
  let x = world.x - size / 2;
  let y = world.y - size / 2;
  if (store.grid && store.grid.snap) {
    const gs = store.grid.size || 40;
    x = snapVal(x, gs);
    y = snapVal(y, gs);
  }
  const el = {
    id: store.newId(),
    type: 'sticky',
    x,
    y,
    w: size,
    h: size,
    text: '',
    fontSize: 18,
    fill: store.style.sticky,
    stroke: '#334155',
    style: { opacity: store.style.opacity }
  };
  store.commit([{ op: 'add', el }], [{ op: 'delete', id: el.id }]);
  store.setSelection([el.id]);
  store.emit('edit-start', { el, isNew: false });
}

function eraseAt(world) {
  const el = hitTest(world.x, world.y);
  if (!el || gesture?.type !== 'erase' || gesture.ids.has(el.id)) return;
  gesture.ids.set(el.id, structuredClone(el));
  el._eraseMark = true;
  renderer.request();
}

function collectSnapTargets(excludeIds) {
  const v = [];
  const h = [];
  for (const id of store.order) {
    if (excludeIds.has(id)) continue;
    const el = store.elements.get(id);
    if (!el) continue;
    const b = boundsOf(el);
    v.push(b.x, b.x + b.w / 2, b.x + b.w);
    h.push(b.y, b.y + b.h / 2, b.y + b.h);
  }
  return { v, h };
}

function computeSnap(targets, rect, scale) {
  const thr = 7 / scale;
  const candX = [rect.x, rect.x + rect.w / 2, rect.x + rect.w];
  const candY = [rect.y, rect.y + rect.h / 2, rect.y + rect.h];
  let bestX = null;
  for (const t of targets.v) {
    for (const c of candX) {
      const d = t - c;
      if (Math.abs(d) <= thr && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, guide: t };
    }
  }
  let bestY = null;
  for (const t of targets.h) {
    for (const c of candY) {
      const d = t - c;
      if (Math.abs(d) <= thr && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, guide: t };
    }
  }
  const guides = [];
  if (bestX) guides.push({ type: 'v', x: bestX.guide });
  if (bestY) guides.push({ type: 'h', y: bestY.guide });
  return { dx: bestX ? bestX.d : 0, dy: bestY ? bestY.d : 0, guides };
}

function sameRef(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'v') return a.i === b.i;
  if (a.kind === 'm') return a.a === b.a && a.b === b.b;
  return a.a === b.a && a.b === b.b && Math.abs((a.t || 0) - (b.t || 0)) < 1e-9;
}

export function startSectionPick(elId) {
  store.pick3d = { elId, mode: 'section', points: [], hover: null };
  store.emit('pick3d');
}

export function startMeasurePick(elId) {
  store.pick3d = { elId, mode: 'measure', points: [], hover: null };
  store.emit('pick3d');
}

export function startAnglePick(elId) {
  store.pick3d = { elId, mode: 'angle', points: [], hover: null };
  store.emit('pick3d');
}

export function cancelSectionPick() {
  if (!store.pick3d) return;
  store.pick3d = null;
  store.emit('pick3d');
}

function pickPoint3d(sx, sy) {
  const pick = store.pick3d;
  if (!pick) return;
  const el = store.elements.get(pick.elId);
  if (!el) {
    store.pick3d = null;
    store.emit('pick3d');
    return;
  }
  const snap = findPickPoint(el, sx, sy);
  if (!snap) return;
  if (pick.points.some((r) => sameRef(r, snap.ref))) return;
  pick.points.push(structuredClone(snap.ref));
  const geo = getGeometry(el.shape, el.sides);

  if (pick.mode === 'measure') {
    if (pick.points.length < 2) {
      store.emit('pick3d');
      return;
    }
    const dist = refDistance(geo, pick.points[0], pick.points[1]);
    if (!dist || dist < 1e-6) {
      pick.points = [];
      store.emit('pick3d');
      store.emit('toast', 'Выберите две разные точки');
      return;
    }
    const unit = measureUnitOf(geo);
    const before = structuredClone(el);
    const next = { ...el, measure: { points: pick.points.map((r) => structuredClone(r)) } };
    store.pick3d = null;
    store.applyOps([{ op: 'update', el: next }]);
    store.pushHistory({
      forward: [{ op: 'update', el: structuredClone(next) }],
      inverse: [{ op: 'update', el: before }]
    });
    store.emit('pick3d');
    store.emit('toast', `Расстояние: ${(dist / unit).toFixed(2)} ед.`);
    return;
  }

  if (pick.mode === 'angle') {
    if (pick.points.length < 3) {
      store.emit('pick3d');
      return;
    }
    const deg = refAngle(geo, pick.points[0], pick.points[1], pick.points[2]);
    if (deg == null) {
      pick.points = [];
      store.emit('pick3d');
      store.emit('toast', 'Точки должны быть разными');
      return;
    }
    const before = structuredClone(el);
    const next = { ...el, angle: { points: pick.points.map((r) => structuredClone(r)) } };
    store.pick3d = null;
    store.applyOps([{ op: 'update', el: next }]);
    store.pushHistory({
      forward: [{ op: 'update', el: structuredClone(next) }],
      inverse: [{ op: 'update', el: before }]
    });
    store.emit('pick3d');
    store.emit('toast', `Угол: ${deg.toFixed(1)}°`);
    return;
  }

  if (pick.points.length < 3) {
    store.emit('pick3d');
    return;
  }
  const poly = computeSection(geo, { points: pick.points });
  if (!poly) {
    pick.points = [];
    store.emit('pick3d');
    store.emit('toast', 'Эти точки не задают сечение — выберите другие');
    return;
  }
  const before = structuredClone(el);
  const next = { ...el, section: { points: pick.points.map((r) => structuredClone(r)) } };
  store.pick3d = null;
  store.applyOps([{ op: 'update', el: next }]);
  store.pushHistory({
    forward: [{ op: 'update', el: structuredClone(next) }],
    inverse: [{ op: 'update', el: before }]
  });
  store.emit('pick3d');
  store.emit('toast', 'Сечение построено');
}

function startPinch() {
  const pts = [...pointers.values()];
  if (pts.length < 2) return;
  pinch = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 };
  updateCursorClass();
}

function updatePinch() {
  const pts = [...pointers.values()];
  if (pts.length < 2 || !pinch) return;
  const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  const cx = (pts[0].x + pts[1].x) / 2;
  const cy = (pts[0].y + pts[1].y) / 2;
  if (pinch.d > 0) {
    const cam = store.camera;
    zoomAt(cam, cx, cy, d / pinch.d);
    cam.x += cx - pinch.cx;
    cam.y += cy - pinch.cy;
    store.setCamera({});
  }
  pinch = { d, cx, cy };
}

function hitHandle(sx, sy) {
  for (const h of renderer.handles) {
    if (sx >= h.x - 2 && sx <= h.x + h.w + 2 && sy >= h.y - 2 && sy <= h.y + h.h + 2) return h;
  }
  return null;
}

function onDown(e) {
  if (!canvas) return;
  canvas.focus({ preventScroll: true });
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}
  pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pointers.size === 2) {
    cancelGesture();
    startPinch();
    return;
  }
  if (pointers.size > 2) return;

  const sx = e.offsetX;
  const sy = e.offsetY;
  const world = screenToWorld(sx, sy, store.camera);

  if (e.button === 1 || e.button === 2 || spaceDown || store.tool === 'hand') {
    e.preventDefault();
    gesture = { type: 'pan', start: { sx, sy }, cam: { ...store.camera }, right: e.button === 2, moved: false };
    updateCursorClass();
    return;
  }
  if (e.button !== 0) return;

  if (store.pick3d) {
    pickPoint3d(sx, sy);
    return;
  }

  const tool = store.tool;

  if (tool === 'select') {
    const handle = hitHandle(sx, sy);
    if (handle) {
      const originals = store.selectedElements().map((el) => structuredClone(el));
      if (originals.length) {
        gesture = {
          type: 'resize',
          handle: handle.name,
          start: world,
          originals,
          bounds: unionOf(originals)
        };
        return;
      }
    }
    const hit = hitTest(world.x, world.y);
    if (hit) {
      if ((e.shiftKey || e.ctrlKey) && store.selection.has(hit.id)) {
        store.setSelection([...store.selection].filter((id) => id !== hit.id));
        return;
      }
      if (!store.selection.has(hit.id)) {
        store.setSelection(e.shiftKey || e.ctrlKey ? [...store.selection, hit.id] : [hit.id]);
      }
      if (hit.type === 'solid3d') {
        if (e.shiftKey) return;
        const hr = getMoveHandleWorldRect(hit);
        const inHandle =
          world.x >= hr.x && world.x <= hr.x + hr.w && world.y >= hr.y && world.y <= hr.y + hr.h;
        if (inHandle || !store.rotate3dMode) {
          const originals = inHandle
            ? [structuredClone(hit)]
            : store.selectedElements().map((el) => structuredClone(el));
          const selectedIds = new Set(originals.map((el) => el.id));
          gesture = {
            type: 'move',
            start: world,
            originals,
            moved: false,
            bounds: unionOf(originals),
            snap: collectSnapTargets(selectedIds)
          };
          return;
        }
        gesture = {
          type: 'rotate3d',
          id: hit.id,
          start: { x: sx, y: sy },
          view0: { ...(hit.view || solidDefaultView(hit.shape)) },
          original: structuredClone(hit),
          moved: false
        };
        store.emit('spin-cancel');
        return;
      }
      gesture = {
        type: 'move',
        start: world,
        originals: store.selectedElements().map((el) => structuredClone(el)),
        moved: false,
        bounds: unionOf(store.selectedElements()),
        snap: collectSnapTargets(new Set(store.selection))
      };
      return;
    }
    if (!e.shiftKey && !e.ctrlKey && store.selection.size) store.setSelection([]);
    gesture = { type: 'marquee', start: world, add: e.shiftKey || e.ctrlKey, base: [...store.selection] };
    store.marquee = { x: world.x, y: world.y, w: 0, h: 0 };
    renderer.request();
    return;
  }

  if (tool === 'pen') {
    const start = snapPointGrid(world);
    const el = {
      id: store.newId(),
      type: 'pen',
      x: start.x,
      y: start.y,
      points: [[start.x, start.y]],
      snapGrid: !!gridSizeFor(e) || undefined,
      style: styleSnap()
    };
    store.applyOps([{ op: 'add', el }]);
    store.setSelection([]);
    gesture = { type: 'draw-pen', id: el.id };
    return;
  }

  if (tool === 'line' || tool === 'arrow' || tool === 'rect' || tool === 'ellipse' || tool === 'diamond') {
    if ((tool === 'line' || tool === 'arrow') && pendingLine) {
      const draft = store.elements.get(pendingLine.id);
      if (draft) {
        const end = snapPointGrid(world);
        const finalEl = { ...draft, w: end.x - pendingLine.start.x, h: end.y - pendingLine.start.y };
        store.applyOps([{ op: 'update', el: finalEl }], { remote: true });
        if (Math.hypot(finalEl.w, finalEl.h) > 2) {
          store.commit([{ op: 'add', el: structuredClone(finalEl) }], [{ op: 'delete', id: finalEl.id }]);
          store.setSelection([finalEl.id]);
        } else {
          store.applyOps([{ op: 'delete', id: finalEl.id }], { remote: true });
        }
      }
      pendingLine = null;
      store.emit('line-pending');
      return;
    }
    const start = snapPointGrid(world);
    const el = {
      id: store.newId(),
      type: tool,
      x: start.x,
      y: start.y,
      w: 0,
      h: 0,
      style: styleSnap()
    };
    const clickToFinish = tool === 'line' || tool === 'arrow';
    store.applyOps([{ op: 'add', el }], clickToFinish ? { remote: true } : {});
    store.setSelection([]);
    gesture = { type: 'draw-shape', id: el.id, start, clickLine: clickToFinish, moved: false };
    return;
  }

  if (tool === 'text') {
    createTextAt(world);
    return;
  }

  if (tool === 'sticky') {
    createStickyAt(world);
    return;
  }

  if (tool === 'solid') {
    const def = store.style.solid3d || { type: 'cube', sides: 5 };
    const w = 320;
    const h = 280;
    let x = world.x - w / 2;
    let y = world.y - h / 2;
    if (store.grid && store.grid.snap) {
      const gs = store.grid.size || 40;
      x = snapVal(x, gs);
      y = snapVal(y, gs);
    }
    const el = {
      id: store.newId(),
      type: 'solid3d',
      shape: def.type,
      sides: def.sides || 5,
      x,
      y,
      w,
      h,
      view: solidDefaultView(def.type),
      labels: true,
      section: null,
      style: { opacity: 1 }
    };
    store.commit([{ op: 'add', el }], [{ op: 'delete', id: el.id }]);
    store.setSelection([el.id]);
    return;
  }

  if (tool === 'eraser') {
    store.setSelection([]);
    gesture = { type: 'erase', ids: new Map() };
    eraseAt(world);
    return;
  }

  if (tool === 'laser') {
    gesture = { type: 'laser' };
    pushLaser(world);
    return;
  }
}

function unionOf(els) {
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
  return { x: minX, y: minY, w: Math.max(maxX - minX, 1), h: Math.max(maxY - minY, 1) };
}

function onMove(e) {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pinch && pointers.size >= 2) {
    updatePinch();
    return;
  }
  const world = screenToWorld(e.offsetX, e.offsetY, store.camera);
  store.emit('cursor', world);
  if (store.pick3d && !gesture) {
    const el = store.elements.get(store.pick3d.elId);
    if (!el) {
      store.pick3d = null;
      store.emit('pick3d');
      return;
    }
    const snap = findPickPoint(el, e.offsetX, e.offsetY);
    const cur = store.pick3d.hover;
    if ((snap && (!cur || !sameRef(cur.ref, snap.ref))) || (!snap && cur)) {
      store.pick3d.hover = snap ? { ref: structuredClone(snap.ref), p: snap.p } : null;
      store.emit('pick3d');
    }
    return;
  }
  if (!gesture && pendingLine && store.tool === pendingLine.type) {
    const el = store.elements.get(pendingLine.id);
    if (el) {
      const end = snapPointGrid(world);
      store.applyOps(
        [{ op: 'update', el: { ...el, w: end.x - pendingLine.start.x, h: end.y - pendingLine.start.y } }],
        { remote: true }
      );
    }
    return;
  }
  if (!gesture) return;
  const g = gesture;

  if (g.type === 'pan') {
    const dx = e.offsetX - g.start.sx;
    const dy = e.offsetY - g.start.sy;
    if (!g.moved && Math.hypot(dx, dy) > 3) g.moved = true;
    store.setCamera({
      x: g.cam.x + dx,
      y: g.cam.y + dy
    });
    return;
  }

  if (g.type === 'marquee') {
    store.marquee = normRect(g.start.x, g.start.y, world.x - g.start.x, world.y - g.start.y);
    renderer.request();
    return;
  }

  if (g.type === 'move') {
    let dx = world.x - g.start.x;
    let dy = world.y - g.start.y;
    const gs = gridSizeFor(e);
    if (gs) {
      const b0 = g.bounds;
      dx += snapVal(b0.x + dx, gs) - (b0.x + dx);
      dy += snapVal(b0.y + dy, gs) - (b0.y + dy);
      if (store.guides.length) store.guides = [];
    } else if (!e.altKey && g.snap) {
      const b0 = g.bounds;
      const snap = computeSnap(g.snap, { x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h }, store.camera.scale);
      dx += snap.dx;
      dy += snap.dy;
      store.guides = snap.guides;
    } else if (store.guides.length) {
      store.guides = [];
    }
    if (!g.moved && Math.hypot(dx * store.camera.scale, dy * store.camera.scale) > 3) g.moved = true;
    const ops = g.originals
      .filter((el) => store.elements.has(el.id))
      .map((el) => ({ op: 'update', el: translateElement(el, dx, dy) }));
    store.applyOps(ops);
    return;
  }

  if (g.type === 'resize') {
    const B = g.bounds;
    const dx = world.x - g.start.x;
    const dy = world.y - g.start.y;
    let nx = B.x;
    let ny = B.y;
    let nw = B.w;
    let nh = B.h;
    const name = g.handle;
    if (name.includes('w')) {
      nx = B.x + dx;
      nw = B.w - dx;
    }
    if (name.includes('e')) {
      nw = B.w + dx;
    }
    if (name.includes('n')) {
      ny = B.y + dy;
      nh = B.h - dy;
    }
    if (name.includes('s')) {
      nh = B.h + dy;
    }
    const gs = gridSizeFor(e);
    if (gs) {
      let right = B.x + B.w;
      let bottom = B.y + B.h;
      if (name.includes('w')) nx = snapVal(nx, gs);
      if (name.includes('e')) right = snapVal(B.x + nw, gs);
      if (name.includes('n')) ny = snapVal(ny, gs);
      if (name.includes('s')) bottom = snapVal(B.y + nh, gs);
      nw = right - nx;
      nh = bottom - ny;
    }
    nw = Math.max(4, nw);
    nh = Math.max(4, nh);
    if (name.includes('w')) nx = B.x + B.w - nw;
    if (name.includes('n')) ny = B.y + B.h - nh;
    const to = { x: nx, y: ny, w: nw, h: nh };
    const ops = g.originals
      .filter((el) => store.elements.has(el.id))
      .map((el) => ({ op: 'update', el: mapRectElement(el, B, to) }));
    store.applyOps(ops);
    return;
  }

  if (g.type === 'rotate3d') {
    const el = store.elements.get(g.id);
    if (!el) {
      gesture = null;
      return;
    }
    const dx = e.offsetX - g.start.x;
    const dy = e.offsetY - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) > 3) g.moved = true;
    const yaw = g.view0.yaw + dx * 0.011;
    const pitch = clamp(g.view0.pitch + dy * 0.011, -1.5, 1.5);
    store.applyOps([{ op: 'update', el: { ...el, view: { yaw, pitch } } }]);
    return;
  }

  if (g.type === 'draw-pen') {
    const el = store.elements.get(g.id);
    if (!el) {
      gesture = null;
      return;
    }
    const pts = el.points || [];
    const last = pts[pts.length - 1];
    const gs = gridSizeFor(e);
    let px = world.x;
    let py = world.y;
    if (gs) {
      px = snapVal(px, gs);
      py = snapVal(py, gs);
    }
    const dist = Math.hypot(px - last[0], py - last[1]);
    const threshold = gs ? 1e-6 : 1.6 / store.camera.scale;
    if (dist > threshold && pts.length < 4000) {
      store.applyOps([{ op: 'update', el: { ...el, points: [...pts, [px, py]] } }]);
    }
    return;
  }

  if (g.type === 'draw-shape') {
    const el = store.elements.get(g.id);
    if (!el) {
      gesture = null;
      return;
    }
    const gs = gridSizeFor(e);
    const end = gs ? { x: snapVal(world.x, gs), y: snapVal(world.y, gs) } : world;
    let dx = end.x - g.start.x;
    let dy = end.y - g.start.y;
    const isLine = el.type === 'line' || el.type === 'arrow';
    if (isLine && e.shiftKey) {
      const len = Math.hypot(dx, dy);
      const step = Math.PI / 12;
      const ang = Math.round(Math.atan2(dy, dx) / step) * step;
      dx = len * Math.cos(ang);
      dy = len * Math.sin(ang);
    }
    if (!isLine && e.shiftKey) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * m;
      dy = (dy < 0 ? -1 : 1) * m;
    }
    let x = g.start.x;
    let y = g.start.y;
    let w = dx;
    let h = dy;
    if (!isLine && e.altKey) {
      x = g.start.x - dx;
      y = g.start.y - dy;
      w = dx * 2;
      h = dy * 2;
    }
    if (!g.moved && Math.hypot(dx * store.camera.scale, dy * store.camera.scale) > 3) g.moved = true;
    store.applyOps([{ op: 'update', el: { ...el, x, y, w, h } }], g.clickLine ? { remote: true } : {});
    return;
  }

  if (g.type === 'erase') {
    eraseAt(world);
    return;
  }

  if (g.type === 'laser') {
    pushLaser(world);
  }
}

function onUp(e) {
  pointers.delete(e.pointerId);
  if (pinch && pointers.size < 2) pinch = null;
  const g = gesture;
  if (!g) {
    updateCursorClass();
    return;
  }
  gesture = null;

  if (g.type === 'pan') {
    if (g.right && g.moved) suppressContextUntil = Date.now() + 400;
    updateCursorClass();
    return;
  }

  if (g.type === 'marquee') {
    const m = store.marquee;
    store.marquee = null;
    if (m && (m.w > 3 || m.h > 3)) {
      const ids = [];
      for (const id of store.order) {
        const el = store.elements.get(id);
        if (!el) continue;
        const b = boundsOf(el);
        if (b.x < m.x + m.w && b.x + b.w > m.x && b.y < m.y + m.h && b.y + b.h > m.y) ids.push(id);
      }
      store.setSelection(g.add ? [...new Set([...g.base, ...ids])] : ids);
    }
    renderer.request();
    updateCursorClass();
    return;
  }

  if (g.type === 'move' || g.type === 'resize') {
    if (store.guides.length) {
      store.guides = [];
      renderer.request();
    }
    if (g.type === 'move' && !g.moved) {
      updateCursorClass();
      return;
    }
    const forward = g.originals
      .filter((el) => store.elements.has(el.id))
      .map((el) => ({ op: 'update', el: structuredClone(store.elements.get(el.id)) }));
    const inverse = g.originals
      .filter((el) => store.elements.has(el.id))
      .map((el) => ({ op: 'update', el: structuredClone(el) }));
    if (forward.length) store.pushHistory({ forward, inverse });
    updateCursorClass();
    return;
  }

  if (g.type === 'rotate3d') {
    if (g.moved) {
      const cur = store.elements.get(g.id);
      if (cur) {
        store.pushHistory({
          forward: [{ op: 'update', el: structuredClone(cur) }],
          inverse: [{ op: 'update', el: structuredClone(g.original) }]
        });
      }
    }
    updateCursorClass();
    return;
  }

  if (g.type === 'draw-pen') {
    const el = store.elements.get(g.id);
    if (!el || !el.points || el.points.length < 2) {
      if (el) store.applyOps([{ op: 'delete', id: g.id }]);
      updateCursorClass();
      return;
    }
    const finalEl = structuredClone(el);
    store.pushHistory({ forward: [{ op: 'add', el: finalEl }], inverse: [{ op: 'delete', id: g.id }] });
    store.setSelection([]);
    updateCursorClass();
    return;
  }

  if (g.type === 'draw-shape') {
    const el = store.elements.get(g.id);
    if (!el) {
      updateCursorClass();
      return;
    }
    if (g.clickLine && !g.moved) {
      pendingLine = { id: g.id, start: { ...g.start }, type: el.type };
      store.emit('line-pending');
      store.emit('toast', 'Щёлкните в точке окончания линии');
      updateCursorClass();
      return;
    }
    const r = normRect(el.x, el.y, el.w, el.h);
    if (r.w < 3 && r.h < 3) {
      store.applyOps([{ op: 'delete', id: g.id }]);
      updateCursorClass();
      return;
    }
    let finalEl = el;
    if (el.type !== 'line' && el.type !== 'arrow') {
      finalEl = { ...el, x: r.x, y: r.y, w: r.w, h: r.h };
      store.applyOps([{ op: 'update', el: finalEl }]);
    } else if (g.clickLine) {
      store.applyOps([{ op: 'add', el: structuredClone(finalEl) }]);
    }
    store.pushHistory({
      forward: [{ op: 'add', el: structuredClone(finalEl) }],
      inverse: [{ op: 'delete', id: g.id }]
    });
    store.setSelection([g.id]);
    updateCursorClass();
    return;
  }

  if (g.type === 'erase') {
    const items = [...g.ids.values()].filter((el) => store.elements.has(el.id));
    for (const el of items) {
      const cur = store.elements.get(el.id);
      if (cur) delete cur._eraseMark;
    }
    if (items.length) {
      store.commit(
        items.map((el) => ({ op: 'delete', id: el.id })),
        items.map((el) => ({ op: 'add', el: structuredClone(el) }))
      );
    }
    renderer.request();
    updateCursorClass();
    return;
  }

  updateCursorClass();
}

export function cancelGesture() {
  const g = gesture;
  if (!g) {
    cancelPendingLine();
    finishWheelRotate();
    return;
  }
  gesture = null;
  store.guides = [];
  if (g.type === 'draw-pen' || g.type === 'draw-shape') {
    store.applyOps([{ op: 'delete', id: g.id }], g.clickLine ? { remote: true } : {});
  } else if (g.type === 'move' || g.type === 'resize') {
    const ops = g.originals
      .filter((el) => store.elements.has(el.id))
      .map((el) => ({ op: 'update', el: structuredClone(el) }));
    if (ops.length) store.applyOps(ops);
  } else if (g.type === 'rotate3d') {
    if (store.elements.has(g.id)) store.applyOps([{ op: 'update', el: structuredClone(g.original) }]);
  } else if (g.type === 'erase') {
    for (const id of g.ids.keys()) {
      const el = store.elements.get(id);
      if (el) delete el._eraseMark;
    }
    renderer.request();
  } else if (g.type === 'marquee') {
    store.marquee = null;
    renderer.request();
  }
  updateCursorClass();
}

export function initTools(cv) {
  canvas = cv;
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (Date.now() < suppressContextUntil) return;
    if (store.pick3d) {
      cancelSectionPick();
      return;
    }
    if (pendingLine) {
      cancelPendingLine();
      return;
    }
    const world = screenToWorld(e.offsetX, e.offsetY, store.camera);
    const hit = hitTest(world.x, world.y);
    store.emit('context-menu', { x: e.clientX, y: e.clientY, el: hit });
  });
  canvas.addEventListener('dblclick', (e) => {
    if (store.pick3d) return;
    if (spaceDown) return;
    const world = screenToWorld(e.offsetX, e.offsetY, store.camera);
    const hit = hitTest(world.x, world.y);
    if (hit && (hit.type === 'text' || hit.type === 'sticky')) {
      store.setSelection([hit.id]);
      store.emit('edit-start', { el: hit, isNew: false });
      return;
    }
    if (!hit && store.tool === 'select') createTextAt(world);
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const cam = store.camera;
      const mul = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        zoomAt(cam, e.offsetX, e.offsetY, Math.exp(-e.deltaY * mul * 0.0018));
      } else if (e.altKey) {
        const world = screenToWorld(e.offsetX, e.offsetY, cam);
        const hit = hitTest(world.x, world.y);
        if (hit?.type === 'solid3d') {
          if (wheelRotate && wheelRotate.id !== hit.id) finishWheelRotate();
          if (!wheelRotate) wheelRotate = { id: hit.id, original: structuredClone(hit) };
          store.emit('spin-cancel');
          const el = store.elements.get(hit.id);
          const yawDelta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * mul * 0.003;
          const pitchDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaY * mul * 0.002 : 0;
          store.applyOps([{
            op: 'update',
            el: { ...el, view: { yaw: el.view.yaw + yawDelta, pitch: clamp(el.view.pitch + pitchDelta, -1.5, 1.5) } }
          }]);
          clearTimeout(wheelRotateTimer);
          wheelRotateTimer = setTimeout(finishWheelRotate, 450);
          return;
        }
        cam.x -= e.deltaY * mul;
      } else {
        cam.y -= e.deltaY * mul;
        if (e.deltaX) cam.x -= e.deltaX * mul;
      }
      store.setCamera({});
    },
    { passive: false }
  );
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !isEditableTarget(e.target)) {
      if (!spaceDown) {
        spaceDown = true;
        updateCursorClass();
      }
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceDown = false;
      updateCursorClass();
    }
  });
  window.addEventListener('blur', () => {
    spaceDown = false;
    updateCursorClass();
  });
  store.on('tool', (tool) => {
    updateCursorClass();
    if (pendingLine && tool !== pendingLine.type) cancelPendingLine();
  });
  updateCursorClass();
}
