import { store, boundsOf, unionBounds } from './store.js';
import { drawSolid3d } from './solid3d.js';
import {
  worldToScreen,
  normRect,
  roundRect,
  wrapText,
  clamp,
  FONT_STACK,
  MIN_SCALE,
  MAX_SCALE
} from './util.js';

let canvas = null;
let ctx = null;
let dpr = 1;
let W = 0;
let H = 0;
let dirty = false;
let initialized = false;

const LASER_TTL = 1100;
const imgCache = new Map();

export function getImg(src) {
  if (!src) return null;
  let rec = imgCache.get(src);
  if (!rec) {
    const img = new Image();
    rec = { img, ok: false };
    img.onload = () => {
      rec.ok = true;
      renderer.request();
    };
    img.onerror = () => {
      rec.ok = false;
    };
    img.src = src;
    imgCache.set(src, rec);
  }
  return rec.ok ? rec.img : null;
}

function drawPen(g, el, alpha) {
  const pts = el.points || [];
  if (!pts.length) return;
  const style = el.style || {};
  g.save();
  g.globalAlpha = (style.opacity ?? 1) * alpha;
  g.strokeStyle = style.stroke || '#0f172a';
  g.lineWidth = style.width || 2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (pts.length === 1) {
    g.fillStyle = g.strokeStyle;
    g.beginPath();
    g.arc(pts[0][0], pts[0][1], g.lineWidth / 2, 0, Math.PI * 2);
    g.fill();
    g.restore();
    return;
  }
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2 || el.snapGrid) {
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    g.lineTo(last[0], last[1]);
  }
  g.stroke();
  g.restore();
}

function drawLineArrow(g, el, alpha) {
  const style = el.style || {};
  const x1 = el.x;
  const y1 = el.y;
  const x2 = el.x + el.w;
  const y2 = el.y + el.h;
  const width = style.width || 2;
  g.save();
  g.globalAlpha = (style.opacity ?? 1) * alpha;
  g.strokeStyle = style.stroke || '#0f172a';
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  if (el.type === 'arrow') {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = clamp(10 + width * 2.5, 14, 34);
    g.beginPath();
    g.moveTo(x2, y2);
    g.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
    g.moveTo(x2, y2);
    g.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
    g.stroke();
  }
  g.restore();
}

function pathShape(g, el) {
  const r = normRect(el.x, el.y, el.w, el.h);
  if (el.type === 'rect') {
    roundRect(g, r.x, r.y, r.w, r.h, Math.min(6, r.w / 6, r.h / 6));
  } else if (el.type === 'ellipse') {
    g.beginPath();
    g.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
  } else {
    g.beginPath();
    g.moveTo(r.x + r.w / 2, r.y);
    g.lineTo(r.x + r.w, r.y + r.h / 2);
    g.lineTo(r.x + r.w / 2, r.y + r.h);
    g.lineTo(r.x, r.y + r.h / 2);
    g.closePath();
  }
}

function drawShape(g, el, alpha) {
  const style = el.style || {};
  const hasFill = style.fill && style.fill !== 'transparent';
  const hasStroke = (style.width || 0) > 0 && style.stroke;
  if (!hasFill && !hasStroke) return;
  g.save();
  g.globalAlpha = (style.opacity ?? 1) * alpha;
  pathShape(g, el);
  if (hasFill) {
    g.fillStyle = style.fill;
    g.fill();
  }
  if (hasStroke) {
    g.strokeStyle = style.stroke;
    g.lineWidth = style.width;
    g.lineJoin = 'round';
    g.stroke();
  }
  g.restore();
}

function drawText(g, el, alpha) {
  const style = el.style || {};
  const size = el.fontSize || 20;
  const lines = String(el.text ?? '').split('\n');
  g.save();
  g.globalAlpha = (style.opacity ?? 1) * alpha;
  g.font = `${size}px ${FONT_STACK}`;
  g.fillStyle = style.stroke || '#0f172a';
  g.textBaseline = 'top';
  g.textAlign = 'left';
  const lh = size * 1.3;
  lines.forEach((line, i) => g.fillText(line, el.x, el.y + i * lh));
  g.restore();
}

function drawSticky(g, el, alpha) {
  const r = normRect(el.x, el.y, el.w, el.h);
  const fill = el.fill || '#fef08a';
  g.save();
  g.globalAlpha = (el.style?.opacity ?? 1) * alpha;
  g.shadowColor = 'rgba(15, 23, 42, 0.18)';
  g.shadowBlur = Math.min(14, Math.min(r.w, r.h) / 10);
  g.shadowOffsetY = 3;
  roundRect(g, r.x, r.y, r.w, r.h, Math.min(8, r.w / 6, r.h / 6));
  g.fillStyle = fill;
  g.fill();
  g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(15, 23, 42, 0.08)';
  g.lineWidth = 1;
  g.stroke();
  const size = el.fontSize || 18;
  const pad = 10;
  const lh = size * 1.3;
  const lines = wrapText(el.text, size, Math.max(20, r.w - pad * 2));
  const total = lines.length * lh;
  const startY = r.y + Math.max(pad, (r.h - total) / 2);
  g.font = `${size}px ${FONT_STACK}`;
  g.fillStyle = el.stroke || '#334155';
  g.textBaseline = 'top';
  g.textAlign = 'center';
  lines.forEach((line, i) => g.fillText(line, r.x + r.w / 2, startY + i * lh));
  g.restore();
}

function drawImageEl(g, el, alpha) {
  const r = normRect(el.x, el.y, el.w, el.h);
  const img = getImg(el.src);
  g.save();
  g.globalAlpha = (el.style?.opacity ?? 1) * alpha;
  if (img) {
    g.drawImage(img, r.x, r.y, r.w, r.h);
  } else {
    roundRect(g, r.x, r.y, r.w, r.h, 8);
    g.fillStyle = '#f1f5f9';
    g.fill();
    g.strokeStyle = '#cbd5e1';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = '#94a3b8';
    g.font = `14px ${FONT_STACK}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('изображение…', r.x + r.w / 2, r.y + r.h / 2);
  }
  g.restore();
}

export function drawElement(g, el, alpha = 1, opts = {}) {
  if (!el || !el.type) return;
  switch (el.type) {
    case 'pen':
      drawPen(g, el, alpha);
      break;
    case 'line':
    case 'arrow':
      drawLineArrow(g, el, alpha);
      break;
    case 'rect':
    case 'ellipse':
    case 'diamond':
      drawShape(g, el, alpha);
      break;
    case 'text':
      drawText(g, el, alpha);
      break;
    case 'sticky':
      drawSticky(g, el, alpha);
      break;
    case 'image':
      drawImageEl(g, el, alpha);
      break;
    case 'solid3d':
      drawSolid3d(g, el, alpha, opts);
      break;
  }
}

function drawGrid(cam) {
  const grid = store.grid || { mode: 'dots', size: 40 };
  if (grid.mode === 'off') return;
  const base = grid.size || 40;
  const tlw = { x: -cam.x / cam.scale, y: -cam.y / cam.scale };
  const brw = { x: (W - cam.x) / cam.scale, y: (H - cam.y) / cam.scale };
  if (grid.mode === 'cells') {
    let step = base;
    while (step * cam.scale < 10) step *= 2;
    const lw = 1 / cam.scale;
    const minor = [];
    const major = [];
    const i0 = Math.floor(tlw.x / step);
    for (let i = i0; i * step <= brw.x + step; i++) {
      (i % 5 === 0 ? major : minor).push(i * step);
    }
    const j0 = Math.floor(tlw.y / step);
    const minorY = [];
    const majorY = [];
    for (let j = j0; j * step <= brw.y + step; j++) {
      (j % 5 === 0 ? majorY : minorY).push(j * step);
    }
    ctx.save();
    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
    ctx.beginPath();
    for (const x of minor) {
      ctx.moveTo(x, tlw.y - step);
      ctx.lineTo(x, brw.y + step);
    }
    for (const y of minorY) {
      ctx.moveTo(tlw.x - step, y);
      ctx.lineTo(brw.x + step, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
    ctx.beginPath();
    for (const x of major) {
      ctx.moveTo(x, tlw.y - step);
      ctx.lineTo(x, brw.y + step);
    }
    for (const y of majorY) {
      ctx.moveTo(tlw.x - step, y);
      ctx.lineTo(brw.x + step, y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  let step = base;
  while (step * cam.scale < 26) step *= 4;
  const size = 2 / cam.scale;
  const x0 = Math.floor(tlw.x / step) * step;
  const y0 = Math.floor(tlw.y / step) * step;
  ctx.fillStyle = '#d7dee7';
  for (let x = x0; x <= brw.x + step; x += step) {
    for (let y = y0; y <= brw.y + step; y += step) {
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    }
  }
}

function drawSelectionOverlay(cam) {
  renderer.handles = [];
  renderer.selScreen = null;
  if (store.editingId) return;
  const els = store.selectedElements();
  if (!els.length) return;
  const b = unionBounds(els);
  const p1 = worldToScreen(b.x, b.y, cam);
  const p2 = worldToScreen(b.x + b.w, b.y + b.h, cam);
  const r = { x: p1.x, y: p1.y, w: Math.max(p2.x - p1.x, 0), h: Math.max(p2.y - p1.y, 0) };
  renderer.selScreen = r;
  ctx.save();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  const canResize = els.some((e) => e.type !== 'text');
  if (canResize && r.w >= 1 && r.h >= 1) {
    const hs = 9;
    const positions = [
      ['nw', r.x, r.y],
      ['n', r.x + r.w / 2, r.y],
      ['ne', r.x + r.w, r.y],
      ['e', r.x + r.w, r.y + r.h / 2],
      ['se', r.x + r.w, r.y + r.h],
      ['s', r.x + r.w / 2, r.y + r.h],
      ['sw', r.x, r.y + r.h],
      ['w', r.x, r.y + r.h / 2]
    ];
    for (const [name, x, y] of positions) {
      const hx = x - hs / 2;
      const hy = y - hs / 2;
      renderer.handles.push({ name, x: hx, y: hy, w: hs, h: hs });
      roundRect(ctx, hx, hy, hs, hs, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawRemoteSelections(cam) {
  for (const user of store.users.values()) {
    if (user.id === store.me.id) continue;
    const ids = user.selection;
    if (!ids || !ids.length) continue;
    const els = ids.map((id) => store.elements.get(id)).filter(Boolean);
    if (!els.length) continue;
    const b = unionBounds(els);
    const p1 = worldToScreen(b.x, b.y, cam);
    const p2 = worldToScreen(b.x + b.w, b.y + b.h, cam);
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = user.color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(p1.x - 2, p1.y - 2, p2.x - p1.x + 4, p2.y - p1.y + 4);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.font = `600 11px ${FONT_STACK}`;
    const tw = ctx.measureText(user.name).width;
    roundRect(ctx, p1.x - 2, p1.y - 22, tw + 12, 18, 6);
    ctx.fillStyle = user.color;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(user.name, p1.x + 4, p1.y - 13);
    ctx.restore();
  }
}

function drawMarquee(cam) {
  if (!store.marquee) return;
  const m = store.marquee;
  const p1 = worldToScreen(m.x, m.y, cam);
  const p2 = worldToScreen(m.x + m.w, m.y + m.h, cam);
  ctx.save();
  ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
  ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1;
  ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
  ctx.restore();
}

function drawCursors(cam) {
  let count = 0;
  for (const user of store.users.values()) {
    if (user.id === store.me.id || !user.cursor) continue;
    if (++count > 12) break;
    const p = worldToScreen(user.cursor.x, user.cursor.y, cam);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 16);
    ctx.lineTo(4.4, 12.6);
    ctx.lineTo(7.5, 19);
    ctx.lineTo(10.2, 17.8);
    ctx.lineTo(7.1, 11.4);
    ctx.lineTo(12.6, 11.4);
    ctx.closePath();
    ctx.fillStyle = user.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.fill();
    ctx.stroke();
    ctx.translate(13, 15);
    ctx.font = `600 12px ${FONT_STACK}`;
    const tw = ctx.measureText(user.name).width;
    roundRect(ctx, 0, 0, tw + 14, 20, 10);
    ctx.fillStyle = user.color;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(user.name, 7, 10.5);
    ctx.restore();
  }
}

function drawLasers(cam) {
  const now = Date.now();
  let active = false;
  for (const [id, pts] of store.laser) {
    while (pts.length && now - pts[0].t > LASER_TTL) pts.shift();
    if (!pts.length) {
      store.laser.delete(id);
      continue;
    }
    active = true;
    const color = id === 'local'
      ? store.me.color
      : store.users.get(id)?.color || '#ef4444';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    if (pts.length === 1) {
      const p = worldToScreen(pts[0].x, pts[0].y, cam);
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 1; i < pts.length; i++) {
        const a = worldToScreen(pts[i - 1].x, pts[i - 1].y, cam);
        const b = worldToScreen(pts[i].x, pts[i].y, cam);
        const alpha = clamp(1 - (now - pts[i].t) / LASER_TTL, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  return active;
}

function drawGuides(cam) {
  if (!store.guides.length) return;
  ctx.save();
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1;
  for (const g of store.guides) {
    ctx.beginPath();
    if (g.type === 'v') {
      const x = Math.round(worldToScreen(g.x, 0, cam).x) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    } else {
      const y = Math.round(worldToScreen(0, g.y, cam).y) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawSearchHighlights(cam) {
  const s = store.search;
  if (!s.query || !s.matches.length) return;
  s.matches.forEach((id, i) => {
    const el = store.elements.get(id);
    if (!el) return;
    const b = boundsOf(el);
    const p1 = worldToScreen(b.x, b.y, cam);
    const p2 = worldToScreen(b.x + b.w, b.y + b.h, cam);
    ctx.save();
    const current = i === s.index;
    ctx.strokeStyle = current ? '#f59e0b' : '#fbbf24';
    ctx.lineWidth = current ? 3 : 1.6;
    ctx.setLineDash(current ? [] : [6, 4]);
    ctx.strokeRect(p1.x - 3, p1.y - 3, p2.x - p1.x + 6, p2.y - p1.y + 6);
    ctx.restore();
  });
}

function drawEverything() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const cam = store.camera;
  ctx.save();
  ctx.translate(cam.x, cam.y);
  ctx.scale(cam.scale, cam.scale);
  drawGrid(cam);
  const pad = 60 / cam.scale;
  const vl = { x: (0 - cam.x) / cam.scale - pad, y: (0 - cam.y) / cam.scale - pad };
  const vr = { x: (W - cam.x) / cam.scale + pad, y: (H - cam.y) / cam.scale + pad };
  for (const id of store.order) {
    const el = store.elements.get(id);
    if (!el || el.id === store.editingId || el._hidden) continue;
    const b = boundsOf(el);
    if (b.x > vr.x || b.y > vr.y || b.x + b.w < vl.x || b.y + b.h < vl.y) continue;
    drawElement(ctx, el, el._eraseMark ? 0.3 : 1, { pixel: 1 / cam.scale, ui: true });
  }
  ctx.restore();
  drawGuides(cam);
  drawRemoteSelections(cam);
  drawSelectionOverlay(cam);
  drawSearchHighlights(cam);
  drawMarquee(cam);
  drawCursors(cam);
  return drawLasers(cam);
}

function frame() {
  dirty = false;
  const laserActive = drawEverything();
  if (laserActive) renderer.request();
}

export const renderer = {
  handles: [],
  selScreen: null,

  attach(cv) {
    canvas = cv;
    ctx = cv.getContext('2d');
    const resize = () => {
      const previousW = W;
      const previousH = H;
      dpr = window.devicePixelRatio || 1;
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px';
      cv.style.height = H + 'px';
      if (!initialized) {
        initialized = true;
        store.camera.x = W / 2;
        store.camera.y = H / 2;
      } else {
        store.setCamera({ x: store.camera.x + (W - previousW) / 2, y: store.camera.y + (H - previousH) / 2 });
      }
      renderer.request();
    };
    resize();
    window.addEventListener('resize', resize);
    for (const ev of ['change', 'camera', 'selection', 'users', 'remote-cursor', 'laser', 'meta', 'pick3d', 'grid']) {
      store.on(ev, () => renderer.request());
    }
  },

  get canvas() {
    return canvas;
  },

  request() {
    if (dirty) return;
    dirty = true;
    requestAnimationFrame(frame);
  },

  fit() {
    const els = [...store.elements.values()];
    if (!els.length) {
      store.setCamera({ x: W / 2, y: H / 2, scale: 1 });
      return;
    }
    this.fitBounds(unionBounds(els), { maxScale: 2 });
  },

  fitBounds(b, { padding = 90, maxScale = 2 } = {}) {
    if (!b || (b.w <= 0 && b.h <= 0)) return;
    const sc = clamp(
      Math.min((W - padding * 2) / Math.max(b.w, 1), (H - padding * 2) / Math.max(b.h, 1)),
      MIN_SCALE,
      maxScale
    );
    store.setCamera({
      scale: sc,
      x: W / 2 - (b.x + b.w / 2) * sc,
      y: H / 2 - (b.y + b.h / 2) * sc
    });
  },

  centerOnPoint(x, y, scale) {
    const s = clamp(scale ?? store.camera.scale, MIN_SCALE, MAX_SCALE);
    store.setCamera({ scale: s, x: W / 2 - x * s, y: H / 2 - y * s });
  },

  zoomToSelection() {
    const els = store.selectedElements();
    if (!els.length) return this.fit();
    this.fitBounds(unionBounds(els), { padding: 120, maxScale: 1.6 });
  },

  zoom(factor) {
    const cam = store.camera;
    zoomAtWorld(cam, W / 2, H / 2, factor);
    store.setCamera({});
  },

  zoomTo(scale) {
    const cam = store.camera;
    zoomAtWorld(cam, W / 2, H / 2, scale / cam.scale);
    store.setCamera({});
  },

  async exportPNG(name, els) {
    const list = (els && els.length ? els : store.order.map((id) => store.elements.get(id))).filter(Boolean);
    if (!list.length) return false;
    await preloadImages(list);
    const b = unionBounds(list);
    const pad = 32;
    b.x -= pad;
    b.y -= pad;
    b.w += pad * 2;
    b.h += pad * 2;
    const maxSide = 6000;
    const sc = Math.min(2, maxSide / Math.max(b.w, b.h, 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(b.w * sc));
    c.height = Math.max(1, Math.ceil(b.h * sc));
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.scale(sc, sc);
    g.translate(-b.x, -b.y);
    for (const el of list) drawElement(g, el, 1, { pixel: 1, ui: false });
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (name || 'board') + '.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  }
};

function zoomAtWorld(cam, sx, sy, factor) {
  const next = clamp(cam.scale * factor, MIN_SCALE, MAX_SCALE);
  const k = next / cam.scale;
  cam.x = sx - (sx - cam.x) * k;
  cam.y = sy - (sy - cam.y) * k;
  cam.scale = next;
}

function preloadImages(els) {
  const images = els.filter((e) => e.type === 'image' && e.src);
  return Promise.all(
    images.map(
      (el) =>
        new Promise((res) => {
          const img = new Image();
          img.onload = () => res();
          img.onerror = () => res();
          img.src = el.src;
        })
    )
  );
}
