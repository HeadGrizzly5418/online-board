export const FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
export const MIN_SCALE = 0.05;
export const MAX_SCALE = 8;

export const STROKE_COLORS = ['#0f172a', '#64748b', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];
export const FILL_COLORS = ['transparent', '#ffffff', '#f1f5f9', '#fee2e2', '#ffedd5', '#fef9c3', '#dcfce7', '#ccfbf1', '#dbeafe', '#ede9fe'];
export const STICKY_COLORS = ['#fef08a', '#fdba74', '#fca5a5', '#bef264', '#a5f3fc', '#bfdbfe', '#ddd6fe', '#fbcfe8', '#e2e8f0', '#fde68a'];
export const PALETTE = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#14b8a6'];

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function uid(n = 10) {
  const buf = crypto.getRandomValues(new Uint8Array(n));
  let out = '';
  for (let i = 0; i < n; i++) out += ID_CHARS[buf[i] % ID_CHARS.length];
  return out;
}

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function isEditableTarget(el) {
  return !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable);
}

export function screenToWorld(sx, sy, cam) {
  return { x: (sx - cam.x) / cam.scale, y: (sy - cam.y) / cam.scale };
}

export function worldToScreen(wx, wy, cam) {
  return { x: wx * cam.scale + cam.x, y: wy * cam.scale + cam.y };
}

export function zoomAt(cam, sx, sy, factor) {
  const next = clamp(cam.scale * factor, MIN_SCALE, MAX_SCALE);
  const k = next / cam.scale;
  cam.x = sx - (sx - cam.x) * k;
  cam.y = sy - (sy - cam.y) * k;
  cam.scale = next;
}

export function normRect(x, y, w, h) {
  return { x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) };
}

export function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

let measCtx = null;

function measureCtx() {
  if (!measCtx) measCtx = document.createElement('canvas').getContext('2d');
  return measCtx;
}

export function measureText(text, fontSize) {
  const ctx = measureCtx();
  ctx.font = `${fontSize}px ${FONT_STACK}`;
  const lines = String(text ?? '').split('\n');
  let w = 0;
  for (const line of lines) w = Math.max(w, ctx.measureText(line).width);
  return { w, h: Math.max(lines.length, 1) * fontSize * 1.3, lines };
}

export function wrapText(text, fontSize, maxWidth) {
  const ctx = measureCtx();
  ctx.font = `${fontSize}px ${FONT_STACK}`;
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    if (!raw) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of raw.split(' ')) {
      const test = line ? line + ' ' + word : word;
      if (!line || ctx.measureText(test).width <= maxWidth) {
        line = test;
      } else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export function throttle(fn, ms) {
  let last = 0;
  let timer = null;
  let lastArgs = null;
  return function (...args) {
    lastArgs = args;
    const now = Date.now();
    if (now - last >= ms) {
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        fn(...lastArgs);
      }, ms - (now - last));
    }
  };
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function plural(n, one, few, many) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}
