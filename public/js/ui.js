import { store, translateElement, boundsOf, unionBounds } from './store.js';
import { renderer } from './render.js';
import { cancelGesture, startSectionPick, startMeasurePick, startAnglePick, cancelSectionPick } from './tools.js';
import { sync } from './sync.js';
import {
  SOLID_DEFS,
  SOLID_ORDER,
  solidDefaultView,
  getGeometry,
  computeSection,
  sameSection,
  sectionStats,
  measureUnitOf,
  refDistance,
  refAngle,
  resolveRefPoint
} from './solid3d.js';
import {
  STROKE_COLORS,
  FILL_COLORS,
  STICKY_COLORS,
  FONT_STACK,
  isEditableTarget,
  wrapText,
  screenToWorld,
  worldToScreen,
  clamp
} from './util.js';

const ICONS = {
  select: '<svg viewBox="0 0 24 24"><path d="M5.5 3.2v15.6l4.1-4.1 2.6 6.3 2.6-1.1-2.6-6.2h5.9z" fill="currentColor"/></svg>',
  hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M3 12h18M12 3 9 6M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>',
  eraser: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 21 3 16.5a2.1 2.1 0 0 1 0-3L13.2 3.8a2.1 2.1 0 0 1 3 0L21 8.6a2.1 2.1 0 0 1 0 3L13.5 20.9z"/><path d="M7 21h14"/><path d="m9 9.5 5.5 5.5"/></svg>',
  line: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 20 20 4"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 20 4"/><path d="M11 4h9v9"/></svg>',
  rect: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"/></svg>',
  ellipse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="12" rx="8.5" ry="7.5"/></svg>',
  diamond: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l8.5 9-8.5 9-8.5-9z"/></svg>',
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 7V4h14v3"/><path d="M12 4v16"/><path d="M9 20h6"/></svg>',
  sticky: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 4h14v9l-6 7H5z"/><path d="M19 13h-6v7"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.4"/><path d="m21 16-5-5-9 8"/></svg>',
  laser: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/><path d="M12 3.5v3.5M12 17v3.5M3.5 12H7M17 12h3.5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v2"/></svg>',
  redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0-6 6v2"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.6a2.4 2.4 0 1 1 3.3 2.2c-.7.4-1 .9-1 1.7v.3"/><circle cx="12" cy="16.8" r="0.6" fill="currentColor" stroke="none"/></svg>',
  front: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V9"/><path d="m7 14 5-5 5 5"/><path d="M5 4h14"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>',
  dup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="m6.5 7 1 12.1a1 1 0 0 0 1 .9h7a1 1 0 0 0 1-.9l1-12.1"/><path d="M10 11v6M14 11v6"/></svg>',
  fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5a1 1 0 0 1 1-1h4"/><path d="M15 4h4a1 1 0 0 1 1 1v4"/><path d="M20 15v4a1 1 0 0 1-1 1h-4"/><path d="M9 20H5a1 1 0 0 1-1-1v-4"/></svg>',
  alignLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16"/><rect x="8" y="6" width="11" height="5" rx="1.2"/><rect x="8" y="13" width="7" height="5" rx="1.2"/></svg>',
  alignCenterH: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v16"/><rect x="6" y="6" width="12" height="5" rx="1.2"/><rect x="8.5" y="13" width="7" height="5" rx="1.2"/></svg>',
  alignRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4v16"/><rect x="5" y="6" width="11" height="5" rx="1.2"/><rect x="9" y="13" width="7" height="5" rx="1.2"/></svg>',
  alignTop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16"/><rect x="6" y="8" width="5" height="11" rx="1.2"/><rect x="13" y="8" width="5" height="7" rx="1.2"/></svg>',
  alignCenterV: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16"/><rect x="6" y="6" width="5" height="12" rx="1.2"/><rect x="13" y="8.5" width="5" height="7" rx="1.2"/></svg>',
  alignBottom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><rect x="6" y="5" width="5" height="11" rx="1.2"/><rect x="13" y="9" width="5" height="7" rx="1.2"/></svg>',
  distH: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16M20 4v16"/><rect x="9.5" y="7" width="5" height="10" rx="1.2"/></svg>',
  distV: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16M4 20h16"/><rect x="7" y="9.5" width="10" height="5" rx="1.2"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 1 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 1 0 6.4 6.4l1.2-1.2"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
  solid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9.33h16M4 14.67h16M9.33 4v16M14.67 4v16"/></svg>',
  magnet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M6 8h4M14 8h4"/></svg>'
};

const TOOL_ITEMS = [
  { id: 'select', title: 'Выделение (V)' },
  { id: 'hand', title: 'Перемещение холста (H) или пробел' },
  { sep: true },
  { id: 'pen', title: 'Карандаш (P)' },
  { id: 'eraser', title: 'Ластик (E)' },
  { sep: true },
  { id: 'line', title: 'Линия (L)' },
  { id: 'arrow', title: 'Стрелка (A)' },
  { id: 'rect', title: 'Прямоугольник (R)' },
  { id: 'ellipse', title: 'Эллипс (O)' },
  { id: 'diamond', title: 'Ромб (D)' },
  { sep: true },
  { id: 'text', title: 'Текст (T)' },
  { id: 'sticky', title: 'Стикер (S)' },
  { id: 'image', title: 'Изображение (I)', action: 'image' },
  { sep: true },
  { id: 'solid', title: '3D-многогранник (3)' },
  { sep: true },
  { id: 'laser', title: 'Лазерная указка (X)' }
];

const TOOL_KEYS = { v: 'select', h: 'hand', p: 'pen', e: 'eraser', l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', d: 'diamond', t: 'text', s: 'sticky', x: 'laser' };
const SHAPE_TYPES = new Set(['rect', 'ellipse', 'diamond']);

let canvasEl = null;
let panel = null;
let editorEl = null;
let editState = null;
let editClipboard = [];
let lastPointerScreen = null;
const BOARD_COPY_MARKER = '__board_elements_copy__';
let toastTimer = 0;
let toastHideTimer = 0;
let nudgeOriginals = null;
let nudgeTimer = 0;
let selbarScheduled = false;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  el.classList.add('show');
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    toastHideTimer = setTimeout(() => {
      el.hidden = true;
    }, 200);
  }, 1800);
}

function sameColor(a, b) {
  return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

function applyToSelection(mutator) {
  const els = store.selectedElements();
  const forward = [];
  const inverse = [];
  for (const el of els) {
    const next = structuredClone(el);
    if (mutator(next) === false) continue;
    forward.push({ op: 'update', el: next });
    inverse.push({ op: 'update', el: structuredClone(el) });
  }
  if (forward.length) store.commit(forward, inverse);
}

function deleteSelection() {
  const els = store.selectedElements();
  if (!els.length) return;
  store.commit(
    els.map((el) => ({ op: 'delete', id: el.id })),
    els.map((el) => ({ op: 'add', el: structuredClone(el) }))
  );
  store.setSelection([]);
}

function duplicateSelection() {
  const els = store.selectedElements();
  if (!els.length) return;
  const clones = els.map((el) => {
    const c = structuredClone(el);
    c.id = store.newId();
    return translateElement(c, 28, 28);
  });
  store.commit(
    clones.map((el) => ({ op: 'add', el })),
    clones.map((el) => ({ op: 'delete', id: el.id }))
  );
  store.setSelection(clones.map((el) => el.id));
}

function bringFront() {
  const sel = store.selectedElements();
  if (!sel.length) return;
  const ids = new Set(sel.map((el) => el.id));
  const before = [...store.order];
  const next = [...store.order.filter((i) => !ids.has(i)), ...store.order.filter((i) => ids.has(i))];
  store.commit([{ op: 'order', ids: next }], [{ op: 'order', ids: before }]);
}

function sendBack() {
  const sel = store.selectedElements();
  if (!sel.length) return;
  const ids = new Set(sel.map((el) => el.id));
  const before = [...store.order];
  const next = [...store.order.filter((i) => ids.has(i)), ...store.order.filter((i) => !ids.has(i))];
  store.commit([{ op: 'order', ids: next }], [{ op: 'order', ids: before }]);
}

function nudge(dx, dy) {
  const els = store.selectedElements();
  if (!els.length) return;
  if (!nudgeOriginals) {
    nudgeOriginals = new Map();
    for (const el of els) nudgeOriginals.set(el.id, structuredClone(el));
  }
  store.applyOps(els.map((el) => ({ op: 'update', el: translateElement(el, dx, dy) })));
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(flushNudge, 500);
}

function flushNudge() {
  if (!nudgeOriginals) return;
  const forward = [];
  const inverse = [];
  for (const [id, orig] of nudgeOriginals) {
    const cur = store.elements.get(id);
    if (cur) forward.push({ op: 'update', el: structuredClone(cur) });
    if (orig) inverse.push({ op: 'update', el: structuredClone(orig) });
  }
  nudgeOriginals = null;
  if (forward.length) store.pushHistory({ forward, inverse });
}

function updateGridButtons() {
  const gridBtn = document.getElementById('gridBtn');
  const snapBtn = document.getElementById('snapBtn');
  if (gridBtn) gridBtn.classList.toggle('active', store.grid.mode !== 'off');
  if (snapBtn) snapBtn.classList.toggle('active', !!store.grid.snap);
}

function cycleGridMode() {
  const order = ['cells', 'dots', 'off'];
  const next = order[(order.indexOf(store.grid.mode) + 1) % order.length];
  store.setGrid({ mode: next });
  updateGridButtons();
  toast(next === 'cells' ? 'Сетка: клетки' : next === 'dots' ? 'Сетка: точки' : 'Сетка скрыта');
}

function toggleGridSnap() {
  store.setGrid({ snap: !store.grid.snap });
  updateGridButtons();
  toast(store.grid.snap ? 'Привязка к клеткам включена' : 'Привязка выключена');
}

function buildToolbar() {
  const bar = document.getElementById('toolbar');
  for (const item of TOOL_ITEMS) {
    if (item.sep) {
      const sep = document.createElement('div');
      sep.className = 'tb-sep';
      bar.appendChild(sep);
      continue;
    }
    const btn = document.createElement('button');
    btn.className = 'tool-btn';
    btn.dataset.tool = item.id;
    btn.title = item.title;
    btn.setAttribute('aria-label', item.title);
    btn.innerHTML = ICONS[item.id] || '';
    btn.addEventListener('click', () => {
      if (item.action === 'image') document.getElementById('fileInput').click();
      else store.setTool(item.id);
    });
    bar.appendChild(btn);
  }
}

function updateToolbar() {
  document.querySelectorAll('.tool-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tool === store.tool);
    b.setAttribute('aria-pressed', String(b.dataset.tool === store.tool));
  });
}

function styleForSelection() {
  const els = store.selectedElements();
  if (els.length) {
    const el = els[0];
    return {
      stroke: el.type === 'sticky' ? el.stroke : el.style?.stroke ?? store.style.stroke,
      fill: el.style?.fill ?? store.style.fill,
      width: el.style?.width ?? store.style.width,
      opacity: el.style?.opacity ?? 1,
      sticky: el.type === 'sticky' ? el.fill : store.style.sticky,
      fontSize: el.fontSize ?? store.style.fontSize
    };
  }
  return { ...store.style };
}

function buildStylePanel() {
  panel = document.getElementById('stylePanel');
  panel.innerHTML = '';

  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = 'color-input';
  let customCb = null;
  colorInput.addEventListener('input', () => {
    if (customCb) customCb(colorInput.value);
  });
  const pickCustom = (current, apply) => {
    customCb = apply;
    colorInput.value = /^#[0-9a-f]{6}$/i.test(current || '') ? current : '#3b82f6';
    colorInput.click();
  };
  panel.appendChild(colorInput);

  const onStroke = (c) => {
    store.style.stroke = c;
    store.saveStyle();
    applyToSelection((el) => {
      if (el.type === 'image') return false;
      if (el.type === 'sticky') {
        el.stroke = c;
        return true;
      }
      el.style = { ...el.style, stroke: c };
      return true;
    });
    updateStylePanel();
  };

  const onFill = (c) => {
    store.style.fill = c;
    store.saveStyle();
    applyToSelection((el) => {
      if (!SHAPE_TYPES.has(el.type)) return false;
      el.style = { ...el.style, fill: c };
      return true;
    });
    updateStylePanel();
  };

  const onSticky = (c) => {
    store.style.sticky = c;
    store.saveStyle();
    applyToSelection((el) => {
      if (el.type !== 'sticky') return false;
      el.fill = c;
      return true;
    });
    updateStylePanel();
  };

  panel.appendChild(
    swatchRow('Цвет', 'sp-stroke', STROKE_COLORS, onStroke, () => pickCustom(styleForSelection().stroke, onStroke))
  );
  panel.appendChild(
    swatchRow('Заливка', 'sp-fill', FILL_COLORS, onFill, () => pickCustom(styleForSelection().fill, onFill))
  );
  panel.appendChild(
    swatchRow('Стикер', 'sp-sticky', STICKY_COLORS, onSticky, () => pickCustom(styleForSelection().sticky, onSticky))
  );

  const widthRow = document.createElement('div');
  widthRow.className = 'sp-row sp-width';
  widthRow.innerHTML = '<span class="sp-label">Толщина</span>';
  const widthWrap = document.createElement('div');
  widthWrap.className = 'sp-buttons';
  for (const w of [1, 3, 6]) {
    const b = document.createElement('button');
    b.className = 'sp-btn';
    b.dataset.width = String(w);
    b.innerHTML = `<span class="width-dot" style="width:${w * 2 + 2}px;height:${w * 2 + 2}px"></span>`;
    b.title = `Толщина ${w}`;
    b.addEventListener('click', () => {
      store.style.width = w;
      store.saveStyle();
      applyToSelection((el) => {
        if (el.type === 'image' || el.type === 'text' || el.type === 'sticky') return false;
        el.style = { ...el.style, width: w };
        return true;
      });
      updateStylePanel();
    });
    widthWrap.appendChild(b);
  }
  widthRow.appendChild(widthWrap);
  panel.appendChild(widthRow);

  const opacityRow = document.createElement('div');
  opacityRow.className = 'sp-row sp-opacity';
  opacityRow.innerHTML = '<span class="sp-label">Прозрачность</span>';
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '10';
  range.max = '100';
  range.step = '5';
  range.id = 'opacityRange';
  const val = document.createElement('span');
  val.className = 'sp-value';
  val.id = 'opacityValue';
  range.addEventListener('input', () => {
    val.textContent = range.value + '%';
  });
  range.addEventListener('change', () => {
    const v = Number(range.value) / 100;
    store.style.opacity = v;
    store.saveStyle();
    applyToSelection((el) => {
      if (!el.style) el.style = {};
      el.style = { ...el.style, opacity: v };
      return true;
    });
  });
  opacityRow.append(range, val);
  panel.appendChild(opacityRow);

  const fontRow = document.createElement('div');
  fontRow.className = 'sp-row sp-font';
  fontRow.innerHTML = '<span class="sp-label">Шрифт</span>';
  const fontWrap = document.createElement('div');
  fontWrap.className = 'sp-buttons';
  for (const f of [16, 22, 30]) {
    const b = document.createElement('button');
    b.className = 'sp-btn sp-font-btn';
    b.dataset.font = String(f);
    b.textContent = 'A';
    b.style.fontSize = f / 1.6 + 'px';
    b.title = `Размер ${f}`;
    b.addEventListener('click', () => {
      store.style.fontSize = f;
      store.saveStyle();
      applyToSelection((el) => {
        if (el.type !== 'text' && el.type !== 'sticky') return false;
        el.fontSize = f;
        return true;
      });
      updateStylePanel();
    });
    fontWrap.appendChild(b);
  }
  fontRow.appendChild(fontWrap);
  panel.appendChild(fontRow);
}

function swatchRow(label, cls, colors, onPick, onCustom) {
  const row = document.createElement('div');
  row.className = 'sp-row ' + cls;
  const lab = document.createElement('span');
  lab.className = 'sp-label';
  lab.textContent = label;
  const wrap = document.createElement('div');
  wrap.className = 'swatches';
  for (const c of colors) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.dataset.color = c;
    if (c === 'transparent') {
      b.classList.add('swatch-transparent');
      b.title = 'Без заливки';
    } else {
      b.style.background = c;
      b.title = c;
    }
    b.addEventListener('click', () => onPick(c));
    wrap.appendChild(b);
  }
  if (onCustom) {
    const b = document.createElement('button');
    b.className = 'swatch swatch-custom';
    b.title = 'Свой цвет…';
    b.addEventListener('click', onCustom);
    wrap.appendChild(b);
  }
  row.append(lab, wrap);
  return row;
}

let panel3d = null;
let spinState = null;

function startSpin(solid) {
  if (spinState) stopSpin();
  spinState = { elId: solid.id, original: structuredClone(solid), raf: 0 };
  const tick = () => {
    if (!spinState) return;
    const el = store.elements.get(spinState.elId);
    if (!el || !store.selection.has(el.id)) {
      stopSpin();
      return;
    }
    store.applyOps([{ op: 'update', el: { ...el, view: { yaw: el.view.yaw + 0.022, pitch: el.view.pitch } } }]);
    spinState.raf = requestAnimationFrame(tick);
  };
  spinState.raf = requestAnimationFrame(tick);
  update3dPanel();
}

function stopSpin() {
  if (!spinState) return;
  cancelAnimationFrame(spinState.raf);
  const st = spinState;
  spinState = null;
  const el = store.elements.get(st.elId);
  if (
    el &&
    el.view &&
    st.original.view &&
    (Math.abs(el.view.yaw - st.original.view.yaw) > 1e-3 || Math.abs(el.view.pitch - st.original.view.pitch) > 1e-3)
  ) {
    store.pushHistory({
      forward: [{ op: 'update', el: structuredClone(el) }],
      inverse: [{ op: 'update', el: structuredClone(st.original) }]
    });
  }
  update3dPanel();
}

function activeSolid() {
  const els = store.selectedElements();
  return els.find((e) => e.type === 'solid3d') || null;
}

let taskSelectKey = '';
const lessonTaskCache = new Map();

function lessonTasksFor(shape, sides) {
  const key = `${shape}:${sides || 0}`;
  if (lessonTaskCache.has(key)) return lessonTaskCache.get(key);
  const v = (i) => ({ kind: 'v', i });
  const m = (a, b) => ({ kind: 'm', a, b });
  let tasks = [];
  if (shape === 'cube' || shape === 'box') {
    tasks = [
      {
        id: 'space-diagonal',
        title: 'Сечение через A, C и B₁',
        prompt: 'Постройте сечение куба (параллелепипеда) плоскостью через вершины A, C и B₁.',
        points: [v(0), v(2), v(5)]
      },
      {
        id: 'edge-midpoint',
        title: 'Сечение через A, B и середину C₁D₁',
        prompt: 'Постройте сечение через A, B и середину ребра C₁D₁. Укажите форму сечения.',
        points: [v(0), v(1), m(6, 7)]
      }
    ];
  } else if (shape === 'prism') {
    const n = sides || 5;
    tasks = [{
      id: 'prism-diagonal',
      title: `Призма: через A, C и A₁`,
      prompt: 'Постройте сечение призмы плоскостью через вершины A, C и A₁.',
      points: [v(0), v(Math.min(2, n - 1)), v(n)]
    }];
  } else if (shape === 'pyramid') {
    const n = sides || 5;
    tasks = [{
      id: 'pyramid-diagonal',
      title: 'Пирамида: через A, C и S',
      prompt: 'Постройте сечение пирамиды плоскостью через вершины основания A, C и вершину S.',
      points: [v(0), v(Math.min(2, n - 1)), v(n)]
    }];
  } else if (shape === 'frustum') {
    const n = sides || 5;
    tasks = [{
      id: 'frustum-diagonal',
      title: 'Усечённая пирамида: через A, C и A₁',
      prompt: 'Постройте сечение усечённой пирамиды через A, C и соответствующую вершину верхнего основания A₁.',
      points: [v(0), v(Math.min(2, n - 1)), v(n)]
    }];
  }
  const geo = getGeometry(shape, sides);
  const valid = tasks.filter((task) => computeSection(geo, { points: task.points }));
  lessonTaskCache.set(key, valid);
  return valid;
}

function refreshTaskSelect(shape, sides) {
  const key = `${shape}:${sides || 0}`;
  if (taskSelectKey === key) return;
  taskSelectKey = key;
  const select = document.getElementById('taskSelect');
  const tasks = lessonTasksFor(shape, sides);
  select.innerHTML = '';
  if (!tasks.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Для этой фигуры заданий пока нет';
    select.appendChild(option);
    select.disabled = true;
    return;
  }
  select.disabled = false;
  for (const task of tasks) {
    const option = document.createElement('option');
    option.value = task.id;
    option.textContent = task.title;
    select.appendChild(option);
  }
}

function updateLessonUI(solid, shape, sides) {
  const select = document.getElementById('taskSelect');
  const start = document.getElementById('taskStartBtn');
  const prompt = document.getElementById('taskPrompt');
  const check = document.getElementById('taskCheckBtn');
  const result = document.getElementById('taskResult');
  const reset = document.getElementById('taskResetBtn');
  refreshTaskSelect(shape, sides);
  const tasks = lessonTasksFor(shape, sides);
  const task = solid?.task || null;
  const canStart = !!solid && tasks.length > 0;
  start.disabled = !canStart;
  check.hidden = !task;
  reset.hidden = !task;
  prompt.hidden = !task;
  result.hidden = !task || !task.feedback;
  if (task) {
    prompt.textContent = task.prompt;
    result.textContent = task.feedback || '';
    result.classList.toggle('correct', !!task.solved);
    result.classList.toggle('incorrect', !!task.feedback && !task.solved);
    check.textContent = task.solved ? 'Верно' : 'Проверить построение';
    check.disabled = !!task.solved;
    start.textContent = 'Выбрать другое задание';
    if (tasks.some((item) => item.id === task.id)) select.value = task.id;
  } else {
    start.textContent = 'Начать задачу';
    check.disabled = true;
    result.classList.remove('correct', 'incorrect');
  }
}

function update3dPanel() {
  if (!panel3d) return;
  const solid = activeSolid();
  const show = store.tool === 'solid' || !!solid;
  panel3d.hidden = !show;
  if (!show) return;
  const curShape = solid ? solid.shape : store.style.solid3d.type || 'cube';
  for (const b of panel3d.querySelectorAll('.shape-btn')) {
    b.classList.toggle('active', b.dataset.shape === curShape);
  }
  const needsSides = curShape === 'prism' || curShape === 'pyramid' || curShape === 'frustum';
  document.getElementById('sidesRow').hidden = !needsSides;
  document.getElementById('sidesValue').textContent = String(solid ? solid.sides || 5 : store.style.solid3d.sides || 5);
  const geo = solid ? getGeometry(solid.shape, solid.sides) : null;
  updateLessonUI(solid, curShape, solid ? solid.sides : store.style.solid3d.sides);
  const pick = store.pick3d;
  const picking = pick && solid && pick.elId === solid.id ? pick : null;
  const secBtn = document.getElementById('sectionBtn');
  const measureBtn = document.getElementById('measureBtn');
  const angleBtn = document.getElementById('angleBtn');
  const pickHint = document.getElementById('pickHint');
  const clearBtn = document.getElementById('sectionClearBtn');
  const measureClearBtn = document.getElementById('measureClearBtn');
  const secStats = document.getElementById('sectionStats');
  const measureStats = document.getElementById('measureStats');
  const angleStats = document.getElementById('angleStats');
  const section2dBtn = document.getElementById('section2dBtn');
  const spinBtn = document.getElementById('spinBtn');
  const rotateModeBtn = document.getElementById('rotateModeBtn');
  rotateModeBtn.textContent = store.rotate3dMode ? 'Перетаскивание: вращение' : 'Перетаскивание: перемещение';
  rotateModeBtn.classList.toggle('active', !!store.rotate3dMode);
  if (picking && picking.mode === 'section') {
    secBtn.textContent = 'Отменить выбор точек';
    secBtn.disabled = false;
    measureBtn.disabled = true;
    angleBtn.disabled = true;
    pickHint.hidden = false;
    pickHint.textContent = `Точка ${picking.points.length + 1} из 3 — вершина, ребро или середина`;
  } else if (picking && picking.mode === 'measure') {
    measureBtn.textContent = 'Отменить выбор точек';
    measureBtn.disabled = false;
    secBtn.disabled = true;
    angleBtn.disabled = true;
    pickHint.hidden = false;
    let live = '';
    if (picking.points.length === 1 && picking.hover && geo) {
      const a = resolveRefPoint(geo, picking.points[0]);
      const b = picking.hover.p;
      if (a && b) {
        const unit = measureUnitOf(geo);
        const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / unit;
        live = ` — длина ${d.toFixed(2)}`;
      }
    }
    pickHint.textContent = `Точка ${picking.points.length + 1} из 2${live}`;
  } else if (picking && picking.mode === 'angle') {
    angleBtn.textContent = 'Отменить выбор точек';
    angleBtn.disabled = false;
    secBtn.disabled = true;
    measureBtn.disabled = true;
    pickHint.hidden = false;
    let live = '';
    if (picking.points.length === 2 && picking.hover && geo) {
      const deg = refAngle(geo, picking.points[0], picking.points[1], picking.hover.ref);
      if (deg != null) live = ` — угол ${deg.toFixed(1)}°`;
    }
    const step = picking.points.length === 0 ? 'точка на луче' : picking.points.length === 1 ? 'вершина угла' : 'точка на втором луче';
    pickHint.textContent = `Точка ${picking.points.length + 1} из 3 — ${step}${live}`;
  } else {
    secBtn.textContent = 'Построить по 3 точкам';
    secBtn.disabled = !solid;
    measureBtn.textContent = 'Измерить расстояние';
    measureBtn.disabled = !solid;
    angleBtn.textContent = 'Измерить угол';
    angleBtn.disabled = !solid;
    pickHint.hidden = true;
  }
  clearBtn.hidden = !(solid && solid.section);
  measureClearBtn.hidden = !(solid && (solid.measure || solid.angle));
  section2dBtn.hidden = !(solid && solid.section);
  section2dBtn.classList.toggle('active', !!(solid && solid.section2d));
  spinBtn.classList.toggle('active', !!(spinState && solid && spinState.elId === solid.id));
  if (solid && solid.section && geo) {
    const st = sectionStats(geo, solid.section);
    if (st) {
      secStats.hidden = false;
      secStats.textContent = `Площадь: ${st.area.toFixed(2)} ед² · Периметр: ${st.perimeter.toFixed(2)}`;
    } else {
      secStats.hidden = true;
    }
  } else {
    secStats.hidden = true;
  }
  if (solid && solid.measure && geo) {
    const d = refDistance(geo, solid.measure.points[0], solid.measure.points[1]);
    if (d != null) {
      measureStats.hidden = false;
      measureStats.textContent = `Расстояние: ${(d / measureUnitOf(geo)).toFixed(2)} ед.`;
    } else {
      measureStats.hidden = true;
    }
  } else {
    measureStats.hidden = true;
  }
  if (solid && solid.angle && geo) {
    const deg = refAngle(geo, solid.angle.points[0], solid.angle.points[1], solid.angle.points[2]);
    if (deg != null) {
      angleStats.hidden = false;
      angleStats.textContent = `Угол: ${deg.toFixed(1)}°`;
    } else {
      angleStats.hidden = true;
    }
  } else {
    angleStats.hidden = true;
  }
  const labelsBtn = document.getElementById('labelsBtn');
  labelsBtn.classList.toggle('active', solid ? solid.labels !== false : true);
  const axesBtn = document.getElementById('axesBtn');
  axesBtn.classList.toggle('active', !!(solid && solid.axes));
}

function bumpSides(d) {
  const solid = activeSolid();
  if (solid) {
    const cur = clamp((solid.sides || 5) + d, 3, 8);
    if (cur === solid.sides) return;
    stopSpin();
    const before = structuredClone(solid);
    const next = { ...solid, sides: cur, section: null, measure: null, angle: null, section2d: false, task: null };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    if (store.pick3d && store.pick3d.elId === solid.id) cancelSectionPick();
  } else {
    store.style.solid3d.sides = clamp((store.style.solid3d.sides || 5) + d, 3, 8);
    store.saveStyle();
  }
  update3dPanel();
}

function build3dPanel() {
  panel3d = document.getElementById('panel3d');
  const grid = document.getElementById('shapeGrid');
  for (const id of SOLID_ORDER) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'shape-btn';
    b.dataset.shape = id;
    b.textContent = SOLID_DEFS[id].name;
    b.addEventListener('click', () => {
      const solid = activeSolid();
      if (solid) {
        if (solid.shape === id) return;
        stopSpin();
        const before = structuredClone(solid);
        const next = { ...solid, shape: id, section: null, measure: null, angle: null, section2d: false, task: null };
        store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
        if (store.pick3d && store.pick3d.elId === solid.id) cancelSectionPick();
      } else {
        store.style.solid3d.type = id;
        store.saveStyle();
      }
      update3dPanel();
    });
    grid.appendChild(b);
  }
  document.getElementById('sidesMinus').addEventListener('click', () => bumpSides(-1));
  document.getElementById('sidesPlus').addEventListener('click', () => bumpSides(1));
  document.getElementById('taskStartBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    const tasks = lessonTasksFor(solid.shape, solid.sides);
    const spec = tasks.find((item) => item.id === document.getElementById('taskSelect').value) || tasks[0];
    if (!spec) {
      toast('Для этой фигуры пока нет готового задания');
      return;
    }
    const targetSection = { points: spec.points.map((point) => structuredClone(point)) };
    if (!computeSection(getGeometry(solid.shape, solid.sides), targetSection)) {
      toast('Не удалось подготовить задание для этой фигуры');
      return;
    }
    stopSpin();
    const before = structuredClone(solid);
    const next = {
      ...solid,
      section: null,
      section2d: false,
      measure: null,
      angle: null,
      task: {
        id: spec.id,
        title: spec.title,
        prompt: spec.prompt,
        targetSection,
        attempts: 0,
        solved: false,
        feedback: ''
      }
    };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('taskCheckBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid?.task) return;
    let solved = false;
    let feedback;
    if (!solid.section) {
      feedback = 'Сначала постройте сечение по трём точкам.';
    } else {
      solved = sameSection(getGeometry(solid.shape, solid.sides), solid.section, solid.task.targetSection);
      feedback = solved
        ? 'Верно! Сечение совпадает с правильным построением.'
        : 'Пока не совпадает. Проверьте точки, через которые проходит плоскость.';
    }
    const next = {
      ...solid,
      task: {
        ...solid.task,
        attempts: (solid.task.attempts || 0) + (solid.section ? 1 : 0),
        solved,
        feedback
      }
    };
    store.applyOps([{ op: 'update', el: next }]);
    if (solved) toast('Верно! Построение проверено.');
    update3dPanel();
  });
  document.getElementById('taskResetBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid?.task) return;
    const before = structuredClone(solid);
    const next = { ...solid, task: null, section: null, section2d: false };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('sectionBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    if (store.pick3d) cancelSectionPick();
    else startSectionPick(solid.id);
    update3dPanel();
  });
  document.getElementById('sectionClearBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid || !solid.section) return;
    const before = structuredClone(solid);
    const next = { ...solid, section: null };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('measureBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    if (store.pick3d) cancelSectionPick();
    else startMeasurePick(solid.id);
    update3dPanel();
  });
  document.getElementById('measureClearBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid || (!solid.measure && !solid.angle)) return;
    const before = structuredClone(solid);
    const next = { ...solid, measure: null, angle: null };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('angleBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    if (store.pick3d) cancelSectionPick();
    else startAnglePick(solid.id);
    update3dPanel();
  });
  document.getElementById('section2dBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid || !solid.section) return;
    const before = structuredClone(solid);
    const next = { ...solid, section2d: !solid.section2d };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('spinBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    if (spinState && spinState.elId === solid.id) stopSpin();
    else startSpin(solid);
    update3dPanel();
  });
  document.getElementById('axesBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    const before = structuredClone(solid);
    const next = { ...solid, axes: !solid.axes };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('labelsBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    const before = structuredClone(solid);
    const next = { ...solid, labels: solid.labels === false };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('resetViewBtn').addEventListener('click', () => {
    const solid = activeSolid();
    if (!solid) return;
    const before = structuredClone(solid);
    const next = { ...solid, view: solidDefaultView(solid.shape) };
    store.commit([{ op: 'update', el: next }], [{ op: 'update', el: before }]);
    update3dPanel();
  });
  document.getElementById('rotateModeBtn').addEventListener('click', () => {
    store.rotate3dMode = !store.rotate3dMode;
    update3dPanel();
  });
}

function updateStylePanel() {
  if (!panel) return;
  const els = store.selectedElements();
  update3dPanel();
  const show3d = panel3d && !panel3d.hidden;
  const drawTools = new Set(['pen', 'line', 'arrow', 'rect', 'ellipse', 'diamond', 'text', 'sticky']);
  const show = !show3d && (els.length > 0 || drawTools.has(store.tool));
  panel.hidden = !show;
  if (!show) return;

  const st = styleForSelection();
  panel.querySelector('.sp-fill').hidden = !(
    SHAPE_TYPES.has(store.tool) || els.some((e) => SHAPE_TYPES.has(e.type))
  );
  panel.querySelector('.sp-sticky').hidden = !(
    store.tool === 'sticky' || els.some((e) => e.type === 'sticky')
  );
  panel.querySelector('.sp-font').hidden = !(
    store.tool === 'text' || store.tool === 'sticky' || els.some((e) => e.type === 'text' || e.type === 'sticky')
  );

  for (const b of panel.querySelectorAll('.swatch')) {
    const c = b.dataset.color;
    let active = false;
    if (b.closest('.sp-stroke')) active = sameColor(c, st.stroke);
    else if (b.closest('.sp-fill')) active = sameColor(c, st.fill);
    else if (b.closest('.sp-sticky')) active = sameColor(c, st.sticky);
    b.classList.toggle('active', active);
  }
  for (const b of panel.querySelectorAll('.sp-width .sp-btn')) {
    b.classList.toggle('active', Math.abs(Number(b.dataset.width) - st.width) < 0.01);
  }
  for (const b of panel.querySelectorAll('.sp-font .sp-btn')) {
    b.classList.toggle('active', Math.abs(Number(b.dataset.font) - st.fontSize) < 0.01);
  }
  const range = document.getElementById('opacityRange');
  const val = document.getElementById('opacityValue');
  if (range) {
    range.value = String(Math.round((st.opacity ?? 1) * 100));
    val.textContent = range.value + '%';
  }
}

function renderUsers() {
  const wrap = document.getElementById('users');
  const list = [...store.users.values()];
  wrap.innerHTML = '';
  for (const u of list.slice(0, 7)) {
    const a = document.createElement('div');
    a.className = 'avatar';
    a.style.background = u.color;
    a.textContent = initials(u.name);
    a.title = u.name + (u.id === store.me.id ? ' (вы)' : ' — показать курсор');
    if (u.id === store.me.id) a.classList.add('me');
    else {
      a.classList.add('clickable');
      a.addEventListener('click', () => {
        const user = store.users.get(u.id);
        if (user?.cursor) renderer.centerOnPoint(user.cursor.x, user.cursor.y);
      });
    }
    wrap.appendChild(a);
  }
  if (list.length > 7) {
    const more = document.createElement('div');
    more.className = 'avatar more';
    more.textContent = '+' + (list.length - 7);
    wrap.appendChild(more);
  }
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || '').join('') || '?';
}

function updateSelbarPosition() {
  const bar = document.getElementById('selbar');
  if (bar.hidden) return;
  const r = renderer.selScreen;
  if (!r) return;
  const bw = bar.offsetWidth;
  const bh = bar.offsetHeight;
  let x = r.x + r.w / 2 - bw / 2;
  let y = r.y - bh - 12;
  x = clamp(x, 12, window.innerWidth - bw - 12);
  const topLimit = document.querySelector('.topbar').getBoundingClientRect().bottom + 10;
  if (y < topLimit) y = r.y + r.h + 12;
  y = clamp(y, topLimit, window.innerHeight - bh - 90);
  bar.style.left = x + 'px';
  bar.style.top = y + 'px';
}

function scheduleSelbar() {
  if (selbarScheduled) return;
  selbarScheduled = true;
  requestAnimationFrame(() => {
    selbarScheduled = false;
    const bar = document.getElementById('selbar');
    const count = store.selectedElements().length;
    const show = count > 0 && !store.editingId && !store.pick3d;
    bar.hidden = !show;
    if (show) {
      const alignGroup = bar.querySelector('#alignGroup');
      const alignSep = bar.querySelector('#alignSep');
      const multi = count >= 2;
      if (alignGroup) alignGroup.hidden = !multi;
      if (alignSep) alignSep.hidden = !multi;
      for (const b of bar.querySelectorAll('[data-align="distH"], [data-align="distV"]')) {
        b.hidden = count < 3;
      }
      updateSelbarPosition();
    }
  });
}

function setSaveText(text, cls) {
  const el = document.getElementById('saveStatus');
  el.textContent = text;
  el.className = 'save-status' + (cls ? ' ' + cls : '');
}

function onEditorInput() {
  const el = currentEditEl();
  if (!el) return;
  const next = structuredClone(el);
  next.text = editorEl.value.replace(/\r/g, '');
  store.applyOps([{ op: 'update', el: next }]);
  if (el.type === 'sticky') layoutEditor();
  else autosizeEditor();
}

function currentEditEl() {
  return editState ? store.elements.get(editState.elId) : null;
}

function autosizeEditor() {
  const el = currentEditEl();
  if (!el || el.type === 'sticky') return;
  editorEl.style.height = '0px';
  editorEl.style.width = '0px';
  const h = editorEl.scrollHeight;
  const w = editorEl.scrollWidth;
  editorEl.style.height = Math.max(h + 4, 24) + 'px';
  editorEl.style.width = Math.max(w + 14, 60) + 'px';
}

function layoutEditor() {
  const el = currentEditEl();
  if (!el) return;
  const cam = store.camera;
  const s = cam.scale;
  const fs = el.fontSize || (el.type === 'sticky' ? 18 : 20);
  const st = editorEl.style;
  st.fontSize = fs * s + 'px';
  st.fontFamily = FONT_STACK;
  st.lineHeight = '1.3';
  st.color = el.type === 'sticky' ? el.stroke || '#334155' : el.style?.stroke || '#0f172a';
  if (el.type === 'sticky') {
    const r = { x: el.x, y: el.y, w: el.w, h: el.h };
    const p = worldToScreen(r.x, r.y, cam);
    st.left = p.x + 'px';
    st.top = p.y + 'px';
    st.width = r.w * s + 'px';
    st.height = r.h * s + 'px';
    st.padding = 10 * s + 'px';
    st.borderRadius = Math.min(8, (r.w * s) / 6) + 'px';
    st.background = el.fill || '#fef08a';
    st.boxShadow = '0 6px 18px rgba(15,23,42,.22)';
    st.textAlign = 'center';
    const lines = wrapText(editorEl.value, fs, Math.max(20, r.w - 20)).length;
    const total = lines * fs * 1.3 * s;
    st.paddingTop = Math.max(10 * s, (r.h * s - total) / 2) + 'px';
  } else {
    const p = worldToScreen(el.x, el.y, cam);
    st.left = p.x + 'px';
    st.top = p.y + 'px';
    st.padding = '2px 6px';
    st.borderRadius = '0px';
    st.background = 'transparent';
    st.boxShadow = 'none';
    st.textAlign = 'left';
    st.paddingTop = '2px';
    autosizeEditor();
  }
}

function openEditor(el, isNew) {
  if (editState) commitEditor();
  editState = { elId: el.id, isNew: !!isNew, original: el.text || '' };
  store.editingId = el.id;
  store.emit('change');
  editorEl.hidden = false;
  editorEl.value = el.text || '';
  editorEl.wrap = el.type === 'sticky' ? 'soft' : 'off';
  editorEl.classList.toggle('editor-sticky', el.type === 'sticky');
  layoutEditor();
  requestAnimationFrame(() => {
    editorEl.focus({ preventScroll: true });
    const n = editorEl.value.length;
    editorEl.setSelectionRange(n, n);
    scheduleSelbar();
  });
}

function commitEditor() {
  if (!editState) return;
  const { isNew, original, elId } = editState;
  editState = null;
  store.editingId = null;
  const el = store.elements.get(elId);
  const value = editorEl.value.replace(/\r/g, '');
  editorEl.hidden = true;
  editorEl.value = '';
  editorEl.classList.remove('editor-sticky');
  if (!el) {
    store.emit('change');
    return;
  }
  if (el.type === 'text' && !value.trim()) {
    store.applyOps([{ op: 'delete', id: elId }]);
    if (!isNew) {
      store.pushHistory({
        forward: [{ op: 'delete', id: elId }],
        inverse: [{ op: 'add', el: structuredClone(el) }]
      });
    }
    store.emit('change');
    return;
  }
  if (value === original) {
    if (isNew) {
      store.pushHistory({
        forward: [{ op: 'add', el: structuredClone(el) }],
        inverse: [{ op: 'delete', id: elId }]
      });
    }
    store.emit('change');
    return;
  }
  const base = structuredClone(el);
  base.text = original;
  const next = structuredClone(el);
  next.text = value;
  store.applyOps([{ op: 'update', el: next }]);
  if (isNew) {
    store.pushHistory({
      forward: [{ op: 'add', el: structuredClone(next) }],
      inverse: [{ op: 'delete', id: elId }]
    });
  } else {
    store.pushHistory({
      forward: [{ op: 'update', el: structuredClone(next) }],
      inverse: [{ op: 'update', el: base }]
    });
  }
  store.emit('change');
}

function editSelectedText() {
  const els = store.selectedElements();
  const el = els.find((e) => e.type === 'text' || e.type === 'sticky');
  if (el) openEditor(el, false);
}

function fileToDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function imageDims(src) {
  return new Promise((res, reject) => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    img.src = src;
  });
}

function viewportCenterWorld() {
  return screenToWorld(window.innerWidth / 2, window.innerHeight / 2, store.camera);
}

function pointerWorld() {
  const p = lastPointerScreen || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  return screenToWorld(p.x, p.y, store.camera);
}

async function addImages(files, at) {
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) return;
  let offset = 0;
  let added = 0;
  for (const f of imgs) {
    try {
      if (f.size > 8 * 1024 * 1024) {
        toast('Изображение слишком большое. Максимум — 8 МБ.');
        continue;
      }
      const dataUrl = await fileToDataURL(f);
      const dim = await imageDims(dataUrl);
      const maxSide = 420;
      const sc = Math.min(1, maxSide / Math.max(dim.w, dim.h, 1));
      const w = Math.max(40, dim.w * sc);
      const h = Math.max(40, dim.h * sc);
      const el = {
        id: store.newId(),
        type: 'image',
        x: at.x - w / 2 + offset,
        y: at.y - h / 2 + offset,
        w,
        h,
        src: dataUrl,
        style: { opacity: 1 }
      };
      store.commit([{ op: 'add', el }], [{ op: 'delete', id: el.id }]);
      offset += 24;
      added++;
    } catch { toast('Не удалось открыть изображение. Проверьте файл.'); }
  }
  if (added) toast(added === 1 ? 'Изображение добавлено' : `Добавлено изображений: ${added}`);
}

function execCopyMarker(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } catch {}
  ta.remove();
}

function writeClipboardMarker() {
  execCopyMarker(BOARD_COPY_MARKER);
  try {
    navigator.clipboard?.writeText?.(BOARD_COPY_MARKER).catch(() => {});
  } catch {}
}

function copySelection() {
  const els = store.selectedElements();
  if (!els.length) return;
  editClipboard = els.map((el) => structuredClone(el));
  writeClipboardMarker();
  toast('Скопировано');
}

function pasteClipboard(at = pointerWorld()) {
  if (!editClipboard.length) return;
  const bounds = unionBounds(editClipboard);
  const dx = at.x - (bounds.x + bounds.w / 2);
  const dy = at.y - (bounds.y + bounds.h / 2);
  const clones = editClipboard.map((el) => {
    const c = structuredClone(el);
    c.id = store.newId();
    return translateElement(c, dx, dy);
  });
  store.commit(
    clones.map((el) => ({ op: 'add', el })),
    clones.map((el) => ({ op: 'delete', id: el.id }))
  );
  store.setSelection(clones.map((el) => el.id));
}

let modalOpener = null;
function openModal(id) {
  const el = document.getElementById(id);
  modalOpener = document.activeElement;
  el.hidden = false;
  el.querySelector('input, button, select, [tabindex="0"]')?.focus({ preventScroll: true });
}

function closeModal(el) {
  el.hidden = true;
  if (modalOpener?.isConnected) modalOpener.focus({ preventScroll: true });
}

function anyModalOpen() {
  return [...document.querySelectorAll('.overlay')].some((ov) => !ov.hidden);
}

let styleClipboard = null;
let ctxmenuEl = null;
let searchbarEl = null;
let searchInputEl = null;
let searchCountEl = null;
let mm = null;
let mmTr = null;

function alignSelection(mode) {
  const els = store.selectedElements();
  if (els.length < 2) return;
  const b = unionBounds(els);
  const forward = [];
  const inverse = [];
  for (const el of els) {
    const eb = boundsOf(el);
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = b.x - eb.x;
    else if (mode === 'hcenter') dx = b.x + b.w / 2 - (eb.x + eb.w / 2);
    else if (mode === 'right') dx = b.x + b.w - (eb.x + eb.w);
    else if (mode === 'top') dy = b.y - eb.y;
    else if (mode === 'vcenter') dy = b.y + b.h / 2 - (eb.y + eb.h / 2);
    else if (mode === 'bottom') dy = b.y + b.h - (eb.y + eb.h);
    if (dx || dy) {
      forward.push({ op: 'update', el: translateElement(el, dx, dy) });
      inverse.push({ op: 'update', el: structuredClone(el) });
    }
  }
  if (forward.length) store.commit(forward, inverse);
}

function distributeSelection(axis) {
  const els = store.selectedElements();
  if (els.length < 3) return;
  const key = axis === 'x' ? 'x' : 'y';
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = [...els].sort((a, b) => boundsOf(a)[key] - boundsOf(b)[key]);
  const first = boundsOf(sorted[0]);
  const last = boundsOf(sorted[sorted.length - 1]);
  const span = last[key] + last[size] - first[key];
  const sum = sorted.reduce((acc, el) => acc + boundsOf(el)[size], 0);
  const gap = (span - sum) / (sorted.length - 1);
  const forward = [];
  const inverse = [];
  let cursor = first[key];
  for (const el of sorted) {
    const eb = boundsOf(el);
    const d = cursor - eb[key];
    if (d) {
      forward.push({ op: 'update', el: translateElement(el, axis === 'x' ? d : 0, axis === 'x' ? 0 : d) });
      inverse.push({ op: 'update', el: structuredClone(el) });
    }
    cursor += eb[size] + gap;
  }
  if (forward.length) store.commit(forward, inverse);
}

function copyStyle() {
  const el = store.selectedElements()[0];
  if (!el) return;
  styleClipboard = {
    type: el.type,
    style: el.style ? structuredClone(el.style) : {},
    fill: el.fill,
    stroke: el.stroke,
    fontSize: el.fontSize
  };
  toast('Стиль скопирован');
}

function pasteStyle() {
  if (!styleClipboard) return;
  applyToSelection((el) => {
    if (styleClipboard.style) el.style = structuredClone(styleClipboard.style);
    if (el.type === 'sticky' && styleClipboard.type === 'sticky') {
      el.fill = styleClipboard.fill;
      el.stroke = styleClipboard.stroke;
    }
    if ((el.type === 'text' || el.type === 'sticky') && styleClipboard.fontSize) {
      el.fontSize = styleClipboard.fontSize;
    }
    return true;
  });
  toast('Стиль применён');
}

function copySelectionLink() {
  const ids = [...store.selection];
  if (!ids.length) return;
  const url = location.origin + location.pathname + '#sel=' + ids.join(',');
  navigator.clipboard
    .writeText(url)
    .then(() => toast('Ссылка на выделение скопирована'))
    .catch(() => toast(url));
}

let hashApplied = false;

function applyHashSelection() {
  if (hashApplied) return;
  hashApplied = true;
  const m = location.hash.match(/sel=([^&]+)/);
  if (!m) return;
  const ids = decodeURIComponent(m[1]).split(',').filter((id) => store.elements.has(id));
  if (!ids.length) return;
  store.setSelection(ids);
  renderer.zoomToSelection();
}

async function exportSelectionPNG() {
  const els = store.selectedElements();
  try {
    const ok = await renderer.exportPNG(store.roomName || 'board', els);
    toast(ok ? 'PNG сохранён' : 'Нечего экспортировать');
  } catch { toast('Не удалось создать PNG. Попробуйте экспортировать меньше элементов.'); }
}

async function exportBoardPNG() {
  try {
    const ok = await renderer.exportPNG(store.roomName || 'board');
    toast(ok ? 'PNG сохранён' : 'Доска пуста');
  } catch { toast('Не удалось создать PNG. Попробуйте экспортировать выделение.'); }
}

function hideContextMenu() {
  if (ctxmenuEl && !ctxmenuEl.hidden) ctxmenuEl.hidden = true;
}

function showContextMenu({ x, y, el }) {
  if (!ctxmenuEl) return;
  if (el && !store.selection.has(el.id)) store.setSelection([el.id]);
  const hasSel = store.selection.size > 0;
  const items = [];
  if (hasSel) {
    items.push({ label: 'Дублировать', hint: 'Ctrl+D', action: duplicateSelection });
    items.push({ label: 'Копировать', hint: 'Ctrl+C', action: copySelection });
    if (editClipboard.length) items.push({ label: 'Вставить', hint: 'Ctrl+V', action: pasteClipboard });
    items.push({ sep: true });
    items.push({ label: 'На передний план', hint: 'Ctrl+]', action: bringFront });
    items.push({ label: 'На задний план', hint: 'Ctrl+[', action: sendBack });
    items.push({ sep: true });
    items.push({ label: 'Копировать стиль', action: copyStyle });
    if (styleClipboard) items.push({ label: 'Вставить стиль', action: pasteStyle });
    items.push({ sep: true });
    items.push({ label: 'Показать выделение', hint: 'Shift+2', action: () => renderer.zoomToSelection() });
    items.push({ label: 'Скачать PNG выделения', action: exportSelectionPNG });
    items.push({ label: 'Ссылка на выделение', action: copySelectionLink });
    items.push({ sep: true });
    items.push({ label: 'Удалить', hint: 'Del', danger: true, action: deleteSelection });
  } else {
    items.push({ label: 'Вставить', hint: 'Ctrl+V', disabled: !editClipboard.length, action: pasteClipboard });
    items.push({ label: 'Выделить всё', hint: 'Ctrl+A', action: () => store.setSelection([...store.order]) });
    items.push({ sep: true });
    items.push({ label: 'Сбросить масштаб', hint: 'Ctrl+0', action: () => renderer.zoomTo(1) });
    items.push({ label: 'Показать всё', action: () => renderer.fit() });
    items.push({ label: 'Скачать PNG', action: exportBoardPNG });
  }
  ctxmenuEl.innerHTML = '';
  for (const item of items) {
    if (item.sep) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      ctxmenuEl.appendChild(sep);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'ctx-item' + (item.danger ? ' danger' : '');
    b.disabled = !!item.disabled;
    const lab = document.createElement('span');
    lab.textContent = item.label;
    b.appendChild(lab);
    if (item.hint) {
      const hint = document.createElement('span');
      hint.className = 'ctx-hint';
      hint.textContent = item.hint;
      b.appendChild(hint);
    }
    b.addEventListener('click', () => {
      hideContextMenu();
      item.action();
    });
    ctxmenuEl.appendChild(b);
  }
  ctxmenuEl.hidden = false;
  const w = ctxmenuEl.offsetWidth;
  const h = ctxmenuEl.offsetHeight;
  ctxmenuEl.style.left = clamp(x, 8, window.innerWidth - w - 8) + 'px';
  ctxmenuEl.style.top = clamp(y, 8, window.innerHeight - h - 8) + 'px';
}

function openSearch() {
  if (!searchbarEl) return;
  searchbarEl.hidden = false;
  searchInputEl.focus();
  searchInputEl.select();
}

function closeSearch() {
  if (!searchbarEl) return;
  searchbarEl.hidden = true;
  store.search = { query: '', matches: [], index: -1 };
  store.emit('change');
}

function updateSearchUI() {
  if (!searchCountEl) return;
  const s = store.search;
  if (!s.query) searchCountEl.textContent = '';
  else if (!s.matches.length) searchCountEl.textContent = 'ничего не найдено';
  else searchCountEl.textContent = `${s.index + 1} из ${s.matches.length}`;
}

function jumpToCurrentMatch() {
  const s = store.search;
  if (s.index < 0 || !s.matches.length) return;
  const el = store.elements.get(s.matches[s.index]);
  if (!el) return;
  renderer.fitBounds(boundsOf(el), { padding: 220, maxScale: 1.4 });
  store.setSelection([el.id]);
}

function runSearch(value) {
  const query = value.trim().toLowerCase();
  const s = store.search;
  s.query = query;
  s.matches = [];
  if (query) {
    for (const id of store.order) {
      const el = store.elements.get(id);
      if (!el) continue;
      const text = String(el.text || '');
      if (text && text.toLowerCase().includes(query)) s.matches.push(id);
    }
  }
  s.index = s.matches.length ? 0 : -1;
  store.emit('change');
  updateSearchUI();
  jumpToCurrentMatch();
}

function searchStep(delta) {
  const s = store.search;
  if (!s.matches.length) return;
  s.index = (s.index + delta + s.matches.length) % s.matches.length;
  updateSearchUI();
  jumpToCurrentMatch();
}

function initMinimap() {
  const wrap = document.getElementById('minimap');
  const canvas = document.getElementById('minimapCanvas');
  const g = canvas.getContext('2d');
  mm = { wrap, canvas, g, w: 176, h: 120, scheduled: false, collapsed: false };
  const dpr = window.devicePixelRatio || 1;
  canvas.width = mm.w * dpr;
  canvas.height = mm.h * dpr;
  canvas.style.width = mm.w + 'px';
  canvas.style.height = mm.h + 'px';
  document.getElementById('minimapToggle').addEventListener('click', () => {
    mm.collapsed = !mm.collapsed;
    wrap.classList.toggle('collapsed', mm.collapsed);
    document.getElementById('minimapToggle').textContent = mm.collapsed ? '+' : '−';
    if (!mm.collapsed) scheduleMinimap();
  });
  let dragging = false;
  const navigate = (ev) => {
    if (!mmTr) return;
    const rect = canvas.getBoundingClientRect();
    const wx = mmTr.b.x + (ev.clientX - rect.left - mmTr.ox) / mmTr.sc;
    const wy = mmTr.b.y + (ev.clientY - rect.top - mmTr.oy) / mmTr.sc;
    renderer.centerOnPoint(wx, wy);
  };
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    navigate(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging) navigate(e);
  });
  canvas.addEventListener('pointerup', () => {
    dragging = false;
  });
  const dpr2 = () => window.devicePixelRatio || 1;
  window.addEventListener('resize', () => {
    canvas.width = mm.w * dpr2();
    canvas.height = mm.h * dpr2();
    scheduleMinimap();
  });
  for (const ev of ['change', 'camera']) store.on(ev, scheduleMinimap);
  scheduleMinimap();
}

function scheduleMinimap() {
  if (!mm || mm.scheduled || mm.collapsed) return;
  mm.scheduled = true;
  requestAnimationFrame(() => {
    mm.scheduled = false;
    drawMinimap();
  });
}

function elementMiniColor(el) {
  if (el.type === 'sticky') return el.fill || '#fef08a';
  if (el.type === 'image') return '#cbd5e1';
  if (el.type === 'text') return '#94a3b8';
  if (el.type === 'solid3d') return '#bfdbfe';
  const fill = el.style?.fill;
  if (fill && fill !== 'transparent') return fill;
  return el.style?.stroke || '#64748b';
}

function drawMinimap() {
  if (!mm) return;
  const { g, w, h } = mm;
  const dpr = window.devicePixelRatio || 1;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const dark = document.body.classList.contains('dark');
  g.fillStyle = dark ? '#151a23' : '#f8fafc';
  g.fillRect(0, 0, w, h);
  const cam = store.camera;
  const view = {
    x: -cam.x / cam.scale,
    y: -cam.y / cam.scale,
    w: window.innerWidth / cam.scale,
    h: window.innerHeight / cam.scale
  };
  const els = [...store.elements.values()];
  let b = els.length ? unionBounds(els) : { ...view };
  const minX = Math.min(b.x, view.x);
  const minY = Math.min(b.y, view.y);
  const maxX = Math.max(b.x + b.w, view.x + view.w);
  const maxY = Math.max(b.y + b.h, view.y + view.h);
  const pad = 80;
  b = { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  const sc = Math.min(w / b.w, h / b.h);
  const ox = (w - b.w * sc) / 2;
  const oy = (h - b.h * sc) / 2;
  mmTr = { b, ox, oy, sc };
  const mx = (x) => ox + (x - b.x) * sc;
  const my = (y) => oy + (y - b.y) * sc;
  for (const el of els) {
    const eb = boundsOf(el);
    g.fillStyle = elementMiniColor(el);
    g.globalAlpha = 0.9;
    g.fillRect(mx(eb.x), my(eb.y), Math.max(1.5, eb.w * sc), Math.max(1.5, eb.h * sc));
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#2563eb';
  g.lineWidth = 1.5;
  g.strokeRect(mx(view.x), my(view.y), view.w * sc, view.h * sc);
}

const THEME_KEY = 'board:theme';

function applyTheme(theme, btn) {
  document.body.classList.toggle('dark', theme === 'dark');
  if (btn) {
    btn.innerHTML = theme === 'dark' ? ICONS.sun : ICONS.moon;
    btn.title = theme === 'dark' ? 'Светлая тема' : 'Тёмная тема';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(theme === 'dark'));
  }
  renderer.request();
  scheduleMinimap();
}

export function initUI() {
  canvasEl = document.getElementById('canvas');
  editorEl = document.getElementById('editor');
  ctxmenuEl = document.getElementById('ctxmenu');
  searchbarEl = document.getElementById('searchbar');
  searchInputEl = document.getElementById('searchInput');
  searchCountEl = document.getElementById('searchCount');
  const rememberPointer = (e) => {
    lastPointerScreen = { x: e.clientX, y: e.clientY };
  };
  window.addEventListener('pointermove', rememberPointer, { passive: true });
  window.addEventListener('pointerdown', rememberPointer, { passive: true });
  const roomId = location.pathname.split('/').filter(Boolean).pop() || '';
  const shareLink = location.origin + '/b/' + roomId;

  buildToolbar();
  buildStylePanel();
  build3dPanel();

  document.getElementById('undoBtn').innerHTML = ICONS.undo;
  document.getElementById('redoBtn').innerHTML = ICONS.redo;
  document.getElementById('exportBtn').innerHTML = ICONS.download;
  document.getElementById('helpBtn').innerHTML = ICONS.help;
  document.getElementById('shareBtn').textContent = 'Поделиться';
  document.getElementById('zoomFit').innerHTML = ICONS.fit;
  document.getElementById('selbar').querySelector('[data-act="front"]').innerHTML = ICONS.front;
  document.getElementById('selbar').querySelector('[data-act="back"]').innerHTML = ICONS.back;
  document.getElementById('selbar').querySelector('[data-act="dup"]').innerHTML = ICONS.dup;
  document.getElementById('selbar').querySelector('[data-act="del"]').innerHTML = ICONS.trash;

  document.getElementById('shareLink').value = shareLink;

  document.getElementById('shareBtn').addEventListener('click', () => {
    hideContextMenu();
    openModal('shareModal');
  });
  document.getElementById('helpBtn').addEventListener('click', () => {
    hideContextMenu();
    openModal('helpModal');
  });
  document.getElementById('copyLink').addEventListener('click', async () => {
    const input = document.getElementById('shareLink');
    try {
      await navigator.clipboard.writeText(shareLink);
      toast('Ссылка скопирована');
    } catch {
      input.select();
      document.execCommand('copy');
      toast('Ссылка скопирована');
    }
  });

  document.querySelectorAll('.overlay').forEach((ov) => {
    const modal = ov.querySelector('.modal');
    const heading = modal.querySelector('h3');
    heading.id = ov.id + 'Title';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', heading.id);
    ov.addEventListener('click', (e) => {
      if (e.target === ov) closeModal(ov);
    });
    ov.querySelectorAll('.modal-close').forEach((b) => b.addEventListener('click', () => closeModal(ov)));
    ov.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const items = [...modal.querySelectorAll('button, input, select, a[href], [tabindex="0"]')].filter(item => !item.disabled && item.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    });
  });

  document.getElementById('undoBtn').addEventListener('click', () => {
    flushNudge();
    store.undo();
  });
  document.getElementById('redoBtn').addEventListener('click', () => {
    flushNudge();
    store.redo();
  });
  document.getElementById('exportBtn').addEventListener('click', () => {
    hideContextMenu();
    exportBoardPNG();
  });

  document.getElementById('zoomIn').addEventListener('click', () => renderer.zoom(1.25));
  document.getElementById('zoomOut').addEventListener('click', () => renderer.zoom(1 / 1.25));
  document.getElementById('zoomReset').addEventListener('click', () => renderer.zoomTo(1));
  document.getElementById('zoomFit').addEventListener('click', () => renderer.fit());

  const gridBtn = document.getElementById('gridBtn');
  const snapBtn = document.getElementById('snapBtn');
  gridBtn.innerHTML = ICONS.grid;
  snapBtn.innerHTML = ICONS.magnet;
  gridBtn.addEventListener('click', cycleGridMode);
  snapBtn.addEventListener('click', toggleGridSnap);
  updateGridButtons();

  const selbar = document.getElementById('selbar');
  selbar.querySelector('[data-act="front"]').addEventListener('click', bringFront);
  selbar.querySelector('[data-act="back"]').addEventListener('click', sendBack);
  selbar.querySelector('[data-act="dup"]').addEventListener('click', duplicateSelection);
  selbar.querySelector('[data-act="del"]').addEventListener('click', deleteSelection);

  const alignIcons = {
    left: 'alignLeft',
    hcenter: 'alignCenterH',
    right: 'alignRight',
    top: 'alignTop',
    vcenter: 'alignCenterV',
    bottom: 'alignBottom',
    distH: 'distH',
    distV: 'distV'
  };
  for (const b of selbar.querySelectorAll('[data-align]')) {
    b.innerHTML = ICONS[alignIcons[b.dataset.align]] || '';
    b.addEventListener('click', () => {
      const a = b.dataset.align;
      if (a === 'distH') distributeSelection('x');
      else if (a === 'distV') distributeSelection('y');
      else alignSelection(a);
    });
  }

  const roomNameInput = document.getElementById('roomName');
  roomNameInput.addEventListener('change', () => {
    const v = roomNameInput.value.trim() || 'Новая доска';
    roomNameInput.value = v;
    store.roomName = v;
    document.title = v + ' — Доска';
    sync.setMeta(v);
  });

  const fileInput = document.getElementById('fileInput');
  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    if (files.length) await addImages(files, viewportCenterWorld());
  });

  window.addEventListener('paste', async (e) => {
    if (isEditableTarget(e.target) || editState) return;
    const items = [...(e.clipboardData?.items || [])];
    const text = e.clipboardData?.getData('text/plain') || '';
    const files = items
      .filter((i) => i.type.startsWith('image/'))
      .map((i) => i.getAsFile())
      .filter(Boolean);
    if (text === BOARD_COPY_MARKER && editClipboard.length) {
      e.preventDefault();
      pasteClipboard(pointerWorld());
      return;
    }
    if (files.length) {
      e.preventDefault();
      await addImages(files, pointerWorld());
    }
  });

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const at = screenToWorld(e.clientX, e.clientY, store.camera);
    await addImages(files, at);
  });

  editorEl.addEventListener('input', onEditorInput);
  editorEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      commitEditor();
      canvasEl.focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  });
  editorEl.addEventListener('blur', () => commitEditor());

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && anyModalOpen()) {
      document.querySelectorAll('.overlay').forEach((ov) => { if (!ov.hidden) closeModal(ov); });
      return;
    }
    if (anyModalOpen()) return;
    if (isEditableTarget(e.target)) return;
    if (store.editingId) return;
    const mod = e.ctrlKey || e.metaKey;
    const code = e.code;
    if (mod && code === 'KeyZ') {
      e.preventDefault();
      flushNudge();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (mod && (code === 'KeyY' || code === 'KeyQ')) {
      e.preventDefault();
      flushNudge();
      store.redo();
      return;
    }
    if (mod && code === 'KeyA') {
      e.preventDefault();
      store.setSelection([...store.order]);
      return;
    }
    if (mod && code === 'KeyC') {
      e.preventDefault();
      copySelection();
      return;
    }
    if (mod && code === 'KeyD') {
      e.preventDefault();
      duplicateSelection();
      return;
    }
    if (mod && code === 'BracketRight') {
      e.preventDefault();
      bringFront();
      return;
    }
    if (mod && code === 'BracketLeft') {
      e.preventDefault();
      sendBack();
      return;
    }
    if (mod && code === 'Digit0') {
      e.preventDefault();
      renderer.zoomTo(1);
      return;
    }
    if (mod && code === 'KeyF') {
      e.preventDefault();
      openSearch();
      return;
    }
    if (mod && (code === 'Equal' || code === 'NumpadAdd')) {
      e.preventDefault();
      renderer.zoom(1.25);
      return;
    }
    if (mod && (code === 'Minus' || code === 'NumpadSubtract')) {
      e.preventDefault();
      renderer.zoom(1 / 1.25);
      return;
    }
    if (mod) return;
    if (e.shiftKey && code === 'Digit2') {
      e.preventDefault();
      renderer.zoomToSelection();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (e.key === 'Escape') {
      hideContextMenu();
      if (store.pick3d) {
        cancelSectionPick();
        return;
      }
      if (searchbarEl && !searchbarEl.hidden) {
        closeSearch();
        return;
      }
      cancelGesture();
      if (store.selection.size) store.setSelection([]);
      return;
    }
    if (e.key === 'Enter') {
      editSelectedText();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = store.grid.snap ? store.grid.size : e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      nudge(dx, dy);
      return;
    }
    if (e.key === '+' || e.key === '=') {
      renderer.zoom(1.25);
      return;
    }
    if (e.key === '-' || e.key === '_') {
      renderer.zoom(1 / 1.25);
      return;
    }
    if (e.key === '?' || e.key === '/') {
      openModal('helpModal');
      return;
    }
    const keyMatch = code.match(/^Key([A-Z])$/);
    const letter = keyMatch ? keyMatch[1].toLowerCase() : '';
    const digitTools = {
      Digit1: 'hand',
      Digit2: 'select',
      Digit3: 'pen',
      Digit4: 'eraser',
      Digit5: 'line',
      Digit7: 'rect',
      Digit9: 'ellipse'
    };
    if (e.shiftKey && code === 'Digit3') {
      store.setTool('solid');
      return;
    }
    if (digitTools[code]) {
      store.setTool(digitTools[code]);
      return;
    }
    if (code === 'KeyG') {
      if (e.shiftKey) cycleGridMode();
      else toggleGridSnap();
      return;
    }
    if (letter === 'i') {
      fileInput.click();
      return;
    }
    if (e.shiftKey && code === 'KeyT') {
      store.setTool('text');
      return;
    }
    if (e.shiftKey && code === 'KeyI') {
      fileInput.click();
      return;
    }
    if (TOOL_KEYS[letter]) store.setTool(TOOL_KEYS[letter]);
  });

  const zoomLabel = document.getElementById('zoomReset');
  store.on('camera', () => {
    zoomLabel.textContent = Math.round(store.camera.scale * 100) + '%';
  });

  store.on('tool', () => {
    updateToolbar();
    updateStylePanel();
  });
  store.on('selection', () => {
    updateStylePanel();
    scheduleSelbar();
  });
  store.on('change', () => {
    updateStylePanel();
    scheduleSelbar();
    const hint = document.getElementById('hint');
    hint.hidden = store.order.length > 0 || !!store.editingId;
  });
  store.on('history', () => {
    document.getElementById('undoBtn').disabled = store.undoStack.length === 0;
    document.getElementById('redoBtn').disabled = store.redoStack.length === 0;
  });
  store.on('users', renderUsers);
  store.on('meta', () => {
    roomNameInput.value = store.roomName;
    document.title = store.roomName + ' — Доска';
  });
  store.on('saved', () => {
    if (sync.isOnline() && !sync.hasPending()) setSaveText('Сохранено', 'ok');
  });
  store.on('sync-pending', pending => {
    if (sync.isOnline()) setSaveText(pending ? 'Сохранение…' : 'Сохранено', pending ? 'pending' : 'ok');
    else setSaveText('Правки на устройстве', 'error');
  });
  store.on('local-ops', () => {
    if (sync.isOnline()) setSaveText('Сохранение…', 'pending');
  });
  store.on('status', ({ state }) => {
    if (state === 'connecting') setSaveText('Подключение…', 'pending');
    else if (state === 'reconnecting') setSaveText('Переподключение…', 'pending');
    else if (state === 'offline') setSaveText('Нет соединения', 'error');
    else if (state === 'save-error') setSaveText('Ошибка сохранения', 'error');
    else if (state === 'online') setSaveText(sync.hasPending() ? 'Сохранение…' : 'Сохранено', sync.hasPending() ? 'pending' : 'ok');
  });
  store.on('edit-start', ({ el, isNew }) => openEditor(el, isNew));
  window.addEventListener('resize', () => {
    if (editState) layoutEditor();
  });

  const nameModal = document.getElementById('nameModal');
  const nameInput = document.getElementById('nameInput');
  document.getElementById('saveName').addEventListener('click', () => {
    const v = nameInput.value.trim();
    if (v) {
      store.me.name = v;
      sync.rename(v);
    }
    closeModal(nameModal);
  });
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('saveName').click();
  });
  let savedName = '';
  try {
    savedName = localStorage.getItem('board:name') || '';
  } catch {}
  if (!savedName) {
    nameInput.value = store.me.name === 'Гость' ? '' : store.me.name;
    setTimeout(() => {
      openModal('nameModal');
      nameInput.focus();
    }, 400);
  }

  const themeBtn = document.getElementById('themeBtn');
  let theme = 'light';
  try {
    theme = localStorage.getItem(THEME_KEY) || 'light';
  } catch {}
  applyTheme(theme, themeBtn);
  themeBtn.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
    applyTheme(theme, themeBtn);
  });

  initMinimap();

  searchInputEl.addEventListener('input', () => runSearch(searchInputEl.value));
  searchInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      searchStep(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeSearch();
      canvasEl.focus({ preventScroll: true });
    }
  });
  document.getElementById('searchPrev').addEventListener('click', () => searchStep(-1));
  document.getElementById('searchNext').addEventListener('click', () => searchStep(1));
  document.getElementById('searchClose').addEventListener('click', closeSearch);

  store.on('context-menu', showContextMenu);
  store.on('pick3d', () => {
    update3dPanel();
    scheduleSelbar();
  });
  store.on('spin-cancel', () => stopSpin());
  store.on('toast', (msg) => toast(msg));
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (ctxmenuEl && !ctxmenuEl.hidden && !ctxmenuEl.contains(e.target)) hideContextMenu();
    },
    true
  );
  window.addEventListener('wheel', hideContextMenu, { passive: true });
  store.on('ready', applyHashSelection);

  updateToolbar();
  updateStylePanel();
  renderUsers();
  scheduleSelbar();
  roomNameInput.value = store.roomName;
  store.emit('history');
  document.querySelectorAll('button[title]').forEach(button => {
    if (!button.hasAttribute('aria-label')) button.setAttribute('aria-label', button.title);
  });
  document.getElementById('hint').hidden = store.order.length > 0;
}
