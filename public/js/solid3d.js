import { store } from './store.js';
import { clamp, roundRect, FONT_STACK } from './util.js';

const PHI = (1 + Math.sqrt(5)) / 2;
const SUB1 = '₁';

export const SOLID_DEFS = {
  cube: { name: 'Куб', labels: true, view: { yaw: 0.62, pitch: 0.42 } },
  box: { name: 'Параллелепипед', labels: true, view: { yaw: 0.62, pitch: 0.42 } },
  prism: { name: 'Призма', labels: true, view: { yaw: 0.62, pitch: 0.4 }, sides: true },
  pyramid: { name: 'Пирамида', labels: true, view: { yaw: 0.5, pitch: 0.38 }, sides: true },
  frustum: { name: 'Усечённая пирамида', labels: true, view: { yaw: 0.5, pitch: 0.38 }, sides: true },
  tetra: { name: 'Тетраэдр', labels: true, view: { yaw: -0.62, pitch: 0.5 } },
  octa: { name: 'Октаэдр', labels: false, view: { yaw: 0.5, pitch: 0.35 } },
  dodeca: { name: 'Додекаэдр', labels: false, view: { yaw: 0.45, pitch: 0.3 } },
  icosa: { name: 'Икосаэдр', labels: false, view: { yaw: 0.45, pitch: 0.3 } }
};

export const SOLID_ORDER = ['cube', 'box', 'prism', 'pyramid', 'frustum', 'tetra', 'octa', 'dodeca', 'icosa'];

function defaultView(shape) {
  return { ...(SOLID_DEFS[shape] || SOLID_DEFS.cube).view };
}

export function solidDefaultView(shape) {
  return defaultView(shape);
}

function normVerts(verts) {
  let r = 0;
  for (const v of verts) r = Math.max(r, Math.hypot(v[0], v[1], v[2]));
  if (!r) return verts;
  return verts.map((v) => [v[0] / r, v[1] / r, v[2] / r]);
}

function ringVerts(n, radius, y, startAngle) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = startAngle + (i * Math.PI * 2) / n;
    out.push([radius * Math.cos(a), y, radius * Math.sin(a)]);
  }
  return out;
}

function letters(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(String.fromCharCode(65 + (i % 26)));
  return out;
}

function buildShapeVerts(shape, sides) {
  const n = clamp(Math.round(sides || 5), 3, 8);
  if (shape === 'box') {
    const a = 1;
    const b = 0.62;
    const c = 0.82;
    return {
      verts: [
        [-a, -b, -c], [a, -b, -c], [a, -b, c], [-a, -b, c],
        [-a, b, -c], [a, b, -c], [a, b, c], [-a, b, c]
      ],
      labels: ['A', 'B', 'C', 'D', 'A' + SUB1, 'B' + SUB1, 'C' + SUB1, 'D' + SUB1]
    };
  }
  if (shape === 'prism') {
    const h = 1.6;
    const bottom = ringVerts(n, 1, -h / 2, -Math.PI / 2);
    const top = ringVerts(n, 1, h / 2, -Math.PI / 2);
    return {
      verts: [...bottom, ...top],
      labels: [...letters(n), ...letters(n).map((l) => l + SUB1)]
    };
  }
  if (shape === 'pyramid') {
    const verts = [...ringVerts(n, 1.05, -0.75, -Math.PI / 2), [0, 1.05, 0]];
    return { verts, labels: [...letters(n), 'S'] };
  }
  if (shape === 'frustum') {
    const bottom = ringVerts(n, 1.05, -0.75, -Math.PI / 2);
    const top = ringVerts(n, 0.5, 0.75, -Math.PI / 2);
    return {
      verts: [...bottom, ...top],
      labels: [...letters(n), ...letters(n).map((l) => l + SUB1)]
    };
  }
  if (shape === 'tetra') {
    return {
      verts: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]],
      labels: ['A', 'B', 'C', 'D']
    };
  }
  if (shape === 'octa') {
    return {
      verts: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
      labels: null
    };
  }
  if (shape === 'dodeca') {
    const i = 1 / PHI;
    const verts = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) verts.push([sx, sy, sz]);
    for (const sy of [-1, 1]) for (const sz of [-1, 1]) verts.push([0, sy * i, sz * PHI]);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) verts.push([sx * i, sy * PHI, 0]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) verts.push([sx * PHI, 0, sz * i]);
    return { verts, labels: null };
  }
  if (shape === 'icosa') {
    const verts = [];
    for (const sy of [-1, 1]) for (const sz of [-1, 1]) verts.push([0, sy, sz * PHI]);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) verts.push([sx, sy * PHI, 0]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) verts.push([sx * PHI, 0, sz]);
    return { verts, labels: null };
  }
  return {
    verts: [
      [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1],
      [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]
    ],
    labels: ['A', 'B', 'C', 'D', 'A' + SUB1, 'B' + SUB1, 'C' + SUB1, 'D' + SUB1]
  };
}

const EPS = 1e-4;

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function deriveFaces(verts) {
  const planes = new Map();
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        let nv = cross(sub(verts[j], verts[i]), sub(verts[k], verts[i]));
        const len = Math.hypot(nv[0], nv[1], nv[2]);
        if (len < 1e-9) continue;
        nv = [nv[0] / len, nv[1] / len, nv[2] / len];
        let d = dot(nv, verts[i]);
        if (d < 0) {
          nv = [-nv[0], -nv[1], -nv[2]];
          d = -d;
        }
        let ok = true;
        for (const v of verts) {
          if (dot(nv, v) - d > EPS) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const key = [nv[0], nv[1], nv[2], d].map((x) => Math.round(x * 1e4)).join(',');
        if (!planes.has(key)) planes.set(key, { n: nv, d });
      }
    }
  }
  const faces = [];
  for (const plane of planes.values()) {
    const onPlane = [];
    for (let idx = 0; idx < verts.length; idx++) {
      if (Math.abs(dot(plane.n, verts[idx]) - plane.d) < EPS) onPlane.push(idx);
    }
    if (onPlane.length < 3) continue;
    const c = [0, 0, 0];
    for (const idx of onPlane) {
      c[0] += verts[idx][0];
      c[1] += verts[idx][1];
      c[2] += verts[idx][2];
    }
    c[0] /= onPlane.length;
    c[1] /= onPlane.length;
    c[2] /= onPlane.length;
    const u = norm(sub(verts[onPlane[0]], c));
    const w = cross(plane.n, u);
    const ang = (idx) => {
      const r = sub(verts[idx], c);
      return Math.atan2(dot(r, w), dot(r, u));
    };
    onPlane.sort((a, b) => ang(a) - ang(b));
    faces.push({ verts: onPlane, normal: plane.n });
  }
  return faces;
}

function deriveEdges(faces) {
  const map = new Map();
  faces.forEach((face, fi) => {
    const n = face.verts.length;
    for (let i = 0; i < n; i++) {
      const a = face.verts[i];
      const b = face.verts[(i + 1) % n];
      const key = a < b ? a + ':' + b : b + ':' + a;
      let edge = map.get(key);
      if (!edge) {
        edge = { a: Math.min(a, b), b: Math.max(a, b), faces: [] };
        map.set(key, edge);
      }
      edge.faces.push(fi);
    }
  });
  return [...map.values()];
}

const geoCache = new Map();

export function buildGeometry(shape, sides) {
  const { verts, labels } = buildShapeVerts(shape, sides);
  const vertices = normVerts(verts);
  const faces = deriveFaces(vertices);
  const edges = deriveEdges(faces);
  return {
    shape,
    vertices,
    faces,
    edges,
    labels: (SOLID_DEFS[shape] || {}).labels ? labels : null
  };
}

export function getGeometry(shape, sides) {
  const key =
    shape + ':' + (shape === 'prism' || shape === 'pyramid' || shape === 'frustum' ? clamp(Math.round(sides || 5), 3, 8) : 0);
  let g = geoCache.get(key);
  if (!g) {
    g = buildGeometry(shape, sides);
    geoCache.set(key, g);
  }
  return g;
}

function rotPoint(p, yaw, pitch) {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x1 = p[0];
  const y1 = p[1] * cp - p[2] * sp;
  const z1 = p[1] * sp + p[2] * cp;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  return [x1 * cy + z1 * sy, y1, -x1 * sy + z1 * cy];
}

export function makeProjector(el) {
  const view = el.view || defaultView(el.shape);
  const cx = el.x + el.w / 2;
  const cy = el.y + el.h / 2;
  const S = Math.min(el.w, el.h) * 0.36;
  const D = 4.2;
  const project = (p) => {
    const r = rotPoint(p, view.yaw, view.pitch);
    const depth = Math.max(0.2, D - r[2]);
    const f = D / depth;
    return [cx + r[0] * S * f, cy - r[1] * S * f, depth];
  };
  return { project, rotate: (p) => rotPoint(p, view.yaw, view.pitch), view };
}

export function snapPointsOf(geo) {
  const out = [];
  geo.vertices.forEach((v, i) => {
    out.push({ ref: { kind: 'v', i }, p: v });
  });
  for (const ed of geo.edges) {
    const a = geo.vertices[ed.a];
    const b = geo.vertices[ed.b];
    out.push({
      ref: { kind: 'm', a: ed.a, b: ed.b },
      p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
    });
  }
  return out;
}

function resolveRef(geo, ref) {
  if (!ref) return null;
  if (ref.kind === 'v' && geo.vertices[ref.i]) return geo.vertices[ref.i];
  if (ref.kind === 'm' && geo.vertices[ref.a] && geo.vertices[ref.b]) {
    const a = geo.vertices[ref.a];
    const b = geo.vertices[ref.b];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  }
  if (ref.kind === 'p' && geo.vertices[ref.a] && geo.vertices[ref.b] && typeof ref.t === 'number') {
    const a = geo.vertices[ref.a];
    const b = geo.vertices[ref.b];
    const t = clamp(ref.t, 0, 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  return null;
}

export function resolveRefPoint(geo, ref) {
  return resolveRef(geo, ref);
}

export function measureUnitOf(geo) {
  if (geo._unit) return geo._unit;
  let unit = 0;
  const adj = geo.edges.find((ed) => (ed.a === 0 && ed.b === 1) || (ed.a === 1 && ed.b === 0));
  if (adj) {
    const a = geo.vertices[adj.a];
    const b = geo.vertices[adj.b];
    unit = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  if (!(unit > 1e-9)) {
    let min = Infinity;
    for (const ed of geo.edges) {
      const a = geo.vertices[ed.a];
      const b = geo.vertices[ed.b];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (d > 1e-9) min = Math.min(min, d);
    }
    unit = isFinite(min) && min > 0 ? min : 1;
  }
  geo._unit = unit;
  return geo._unit;
}

export function refDistance(geo, refA, refB) {
  const a = resolveRef(geo, refA);
  const b = resolveRef(geo, refB);
  if (!a || !b) return null;
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

export function refAngle(geo, refA, refV, refC) {
  const a = resolveRef(geo, refA);
  const v = resolveRef(geo, refV);
  const c = resolveRef(geo, refC);
  if (!a || !v || !c) return null;
  const u1 = sub(a, v);
  const u2 = sub(c, v);
  const l1 = Math.hypot(u1[0], u1[1], u1[2]);
  const l2 = Math.hypot(u2[0], u2[1], u2[2]);
  if (l1 < 1e-9 || l2 < 1e-9) return null;
  const cos = clamp(dot(u1, u2) / (l1 * l2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

export function sectionStats(geo, section) {
  const poly = computeSection(geo, section);
  if (!poly || poly.length < 3) return null;
  const unit = measureUnitOf(geo);
  const areaVec = [0, 0, 0];
  let per = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    areaVec[0] += a[1] * b[2] - a[2] * b[1];
    areaVec[1] += a[2] * b[0] - a[0] * b[2];
    areaVec[2] += a[0] * b[1] - a[1] * b[0];
    per += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const area = 0.5 * Math.hypot(areaVec[0], areaVec[1], areaVec[2]) / (unit * unit);
  return { area, perimeter: per / unit, points: poly.length, poly };
}

export function sameSection(geo, sectionA, sectionB, tolerance = 1e-4) {
  const a = computeSection(geo, sectionA);
  const b = computeSection(geo, sectionB);
  if (!a || !b || a.length !== b.length) return false;
  const used = new Set();
  for (const p of a) {
    let match = -1;
    for (let i = 0; i < b.length; i++) {
      if (used.has(i)) continue;
      const q = b[i];
      if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= tolerance) {
        match = i;
        break;
      }
    }
    if (match < 0) return false;
    used.add(match);
  }
  return true;
}

const SNAP_FRACTIONS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];

function snapT(t) {
  for (const f of SNAP_FRACTIONS) {
    if (Math.abs(t - f) < 0.055) return f;
  }
  return t;
}

function segmentParam(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return { t, dist: Math.hypot(px - qx, py - qy) };
}

export function findPickPoint(el, sx, sy) {
  const geo = getGeometry(el.shape, el.sides);
  const pr = makeProjector(el);
  const cam = store.camera;
  const toScr = (p) => {
    const w = pr.project(p);
    return [w[0] * cam.scale + cam.x, w[1] * cam.scale + cam.y];
  };
  let best = null;
  let bestD = 19;
  geo.vertices.forEach((v, i) => {
    const s = toScr(v);
    const d = Math.hypot(s[0] - sx, s[1] - sy);
    if (d < bestD) {
      bestD = d;
      best = { ref: { kind: 'v', i }, p: v };
    }
  });
  if (best) return best;
  bestD = 16;
  for (const ed of geo.edges) {
    const a = geo.vertices[ed.a];
    const b = geo.vertices[ed.b];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const s = toScr(mid);
    const d = Math.hypot(s[0] - sx, s[1] - sy);
    if (d < bestD) {
      bestD = d;
      best = { ref: { kind: 'm', a: ed.a, b: ed.b }, p: mid };
    }
  }
  if (best) return best;
  bestD = 12;
  let bestT = 0;
  for (const ed of geo.edges) {
    const a = geo.vertices[ed.a];
    const b = geo.vertices[ed.b];
    const sa = toScr(a);
    const sb = toScr(b);
    const r = segmentParam(sx, sy, sa[0], sa[1], sb[0], sb[1]);
    if (r.dist < bestD) {
      bestD = r.dist;
      best = { ref: { kind: 'p', a: ed.a, b: ed.b, t: 0 }, p: null };
      bestT = r.t;
    }
  }
  if (best) {
    let t = clamp(snapT(bestT), 0.03, 0.97);
    const isFraction = SNAP_FRACTIONS.some((f) => Math.abs(t - f) < 1e-9);
    if (!isFraction) t = Math.round(t * 500) / 500;
    best.ref.t = t;
    best.p = resolveRef(geo, best.ref);
  }
  return best;
}

export function computeSection(geo, section) {
  if (!section || !Array.isArray(section.points) || section.points.length !== 3) return null;
  const pts = section.points.map((r) => resolveRef(geo, r));
  if (pts.some((p) => !p)) return null;
  const nv = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
  const len = Math.hypot(nv[0], nv[1], nv[2]);
  if (len < 1e-6) return null;
  const n = [nv[0] / len, nv[1] / len, nv[2] / len];
  const d = dot(n, pts[0]);
  const found = [];
  const push = (p) => found.push(p);
  for (const ed of geo.edges) {
    const a = geo.vertices[ed.a];
    const b = geo.vertices[ed.b];
    const da = dot(n, a) - d;
    const db = dot(n, b) - d;
    if (Math.abs(da) < EPS && Math.abs(db) < EPS) {
      push(a);
      push(b);
    } else if (Math.abs(da) < EPS) {
      push(a);
    } else if (Math.abs(db) < EPS) {
      push(b);
    } else if (da * db < 0) {
      const t = da / (da - db);
      push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  const uniq = [];
  for (const p of found) {
    if (!uniq.some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < 1e-8)) uniq.push(p);
  }
  if (uniq.length < 3) return null;
  const c = [0, 0, 0];
  for (const p of uniq) {
    c[0] += p[0];
    c[1] += p[1];
    c[2] += p[2];
  }
  c[0] /= uniq.length;
  c[1] /= uniq.length;
  c[2] /= uniq.length;
  const u = norm(sub(uniq[0], c));
  const w = cross(n, u);
  const ang = (p) => {
    const r = sub(p, c);
    return Math.atan2(dot(r, w), dot(r, u));
  };
  uniq.sort((a, b) => ang(a) - ang(b));
  return uniq;
}

let hatchCanvas = null;

function getHatch() {
  if (!hatchCanvas) {
    hatchCanvas = document.createElement('canvas');
    hatchCanvas.width = 8;
    hatchCanvas.height = 8;
    const g = hatchCanvas.getContext('2d');
    g.strokeStyle = 'rgba(37, 99, 235, 0.55)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-2, 10);
    g.lineTo(10, -2);
    g.moveTo(-2, 2);
    g.lineTo(2, -2);
    g.moveTo(6, 10);
    g.lineTo(10, 6);
    g.stroke();
  }
  return hatchCanvas;
}

function avgDepth(geo, project, face) {
  let sum = 0;
  for (const idx of face) sum += project(geo.vertices[idx])[2];
  return sum / face.length;
}

function polyCentroid(poly) {
  const c = [0, 0, 0];
  for (const p of poly) {
    c[0] += p[0];
    c[1] += p[1];
    c[2] += p[2];
  }
  c[0] /= poly.length;
  c[1] /= poly.length;
  c[2] /= poly.length;
  return c;
}

function polyNormal(poly) {
  const nv = [0, 0, 0];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    nv[0] += (a[1] - b[1]) * (a[2] + b[2]);
    nv[1] += (a[2] - b[2]) * (a[0] + b[0]);
    nv[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nv[0], nv[1], nv[2]);
  if (l < 1e-9) return null;
  return [nv[0] / l, nv[1] / l, nv[2] / l];
}

function drawAngle3d(g, el, geo, pr, pixel, alpha) {
  const refs = el.angle?.points;
  if (!refs || refs.length !== 3) return;
  const a = resolveRef(geo, refs[0]);
  const v = resolveRef(geo, refs[1]);
  const c = resolveRef(geo, refs[2]);
  if (!a || !v || !c) return;
  const deg = refAngle(geo, refs[0], refs[1], refs[2]);
  if (deg == null) return;
  const u1 = sub(a, v);
  const u2 = sub(c, v);
  const l1 = Math.hypot(u1[0], u1[1], u1[2]);
  const l2 = Math.hypot(u2[0], u2[1], u2[2]);
  const pv = pr.project(v);
  const pa = pr.project(a);
  const pc = pr.project(c);
  g.save();
  g.globalAlpha = alpha;
  g.strokeStyle = '#ea580c';
  g.lineWidth = 1.7 * pixel;
  g.setLineDash([6 * pixel, 4 * pixel]);
  g.beginPath();
  g.moveTo(pv[0], pv[1]);
  g.lineTo(pa[0], pa[1]);
  g.moveTo(pv[0], pv[1]);
  g.lineTo(pc[0], pc[1]);
  g.stroke();
  g.setLineDash([]);
  const n1 = [u1[0] / l1, u1[1] / l1, u1[2] / l1];
  const n2 = [u2[0] / l2, u2[1] / l2, u2[2] / l2];
  const theta = (deg * Math.PI) / 180;
  const unit = measureUnitOf(geo);
  const r = clamp(0.3 * Math.min(l1, l2), 0.35 * unit, 0.75 * unit);
  const N = 24;
  g.strokeStyle = '#ea580c';
  g.lineWidth = 2 * pixel;
  g.beginPath();
  let midDir = n1;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let dir;
    if (theta < 1e-4 || Math.abs(Math.sin(theta)) < 1e-6) {
      dir = n1;
    } else {
      const s1 = Math.sin((1 - t) * theta) / Math.sin(theta);
      const s2 = Math.sin(t * theta) / Math.sin(theta);
      dir = [n1[0] * s1 + n2[0] * s2, n1[1] * s1 + n2[1] * s2, n1[2] * s1 + n2[2] * s2];
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      dir = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
    }
    if (i === Math.floor(N / 2)) midDir = dir;
    const p = pr.project([v[0] + dir[0] * r, v[1] + dir[1] * r, v[2] + dir[2] * r]);
    if (i) g.lineTo(p[0], p[1]);
    else g.moveTo(p[0], p[1]);
  }
  g.stroke();
  const lp = pr.project([v[0] + midDir[0] * r * 1.55, v[1] + midDir[1] * r * 1.55, v[2] + midDir[2] * r * 1.55]);
  labelBadge(g, lp[0], lp[1], deg.toFixed(1) + '°', '#ea580c', pixel);
  g.restore();
}

function drawSection2d(g, el, geo, stats, pixel, alpha) {
  const poly = stats.poly;
  if (!poly || poly.length < 3) return;
  const unit = measureUnitOf(geo);
  const c0 = polyCentroid(poly);
  const nv = polyNormal(poly);
  if (!nv) return;
  const u = norm(sub(poly[0], c0));
  const v = cross(nv, u);
  const pts2 = poly.map((p) => {
    const d = sub(p, c0);
    return [dot(d, u), dot(d, v)];
  });
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts2) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const w2 = Math.max(maxX - minX, 1e-6);
  const h2 = Math.max(maxY - minY, 1e-6);
  const box = Math.min(el.w, el.h) * 0.44;
  const margin = Math.min(el.w, el.h) * 0.045;
  const bx = el.x + el.w - box - margin;
  const by = el.y + el.h - box - margin;
  const padTop = 20 * pixel;
  const pad = box * 0.12;
  const scale = Math.min((box - pad * 2) / w2, (box - pad * 2 - padTop) / h2);
  const ccx = bx + box / 2;
  const ccy = by + box / 2 + padTop / 2;
  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = 'rgba(15, 23, 42, 0.12)';
  g.shadowBlur = 10 * pixel;
  roundRect(g, bx, by, box, box, 10 * pixel);
  g.fillStyle = 'rgba(255, 255, 255, 0.94)';
  g.fill();
  g.shadowColor = 'transparent';
  g.strokeStyle = '#dbe4ee';
  g.lineWidth = 1 * pixel;
  g.stroke();
  g.font = `600 ${9.5 * pixel}px ${FONT_STACK}`;
  g.fillStyle = '#94a3b8';
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.fillText('Сечение, натур. величина', bx + 8 * pixel, by + 6 * pixel);
  const map = (p) => [ccx + (p[0] - (minX + maxX) / 2) * scale, ccy + (p[1] - (minY + maxY) / 2) * scale];
  const scr = pts2.map(map);
  g.beginPath();
  scr.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
  g.fillStyle = 'rgba(59, 130, 246, 0.16)';
  g.fill();
  const pattern = g.createPattern(getHatch(), 'repeat');
  if (pattern) {
    g.save();
    g.clip();
    g.fillStyle = pattern;
    g.fillRect(bx, by, box, box);
    g.restore();
  }
  g.strokeStyle = '#2563eb';
  g.lineWidth = 1.6 * pixel;
  g.lineJoin = 'round';
  g.stroke();
  g.font = `600 ${9 * pixel}px ${FONT_STACK}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < scr.length; i++) {
    const a = scr[i];
    const b = scr[(i + 1) % scr.length];
    const pa = poly[i];
    const pb = poly[(i + 1) % poly.length];
    const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]) / unit;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const dx = mx - ccx;
    const dy = my - ccy;
    const dl = Math.hypot(dx, dy) || 1;
    const tx = mx + (dx / dl) * 10 * pixel;
    const ty = my + (dy / dl) * 10 * pixel;
    const txt = len.toFixed(2);
    g.lineWidth = 3 * pixel;
    g.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    g.strokeText(txt, tx, ty);
    g.fillStyle = '#1d4ed8';
    g.fillText(txt, tx, ty);
  }
  g.font = `700 ${10.5 * pixel}px ${FONT_STACK}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const atxt = 'S ≈ ' + stats.area.toFixed(2) + ' ед²';
  const ay = by + box - 9 * pixel;
  g.lineWidth = 3 * pixel;
  g.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  g.strokeText(atxt, ccx, ay);
  g.fillStyle = '#1d4ed8';
  g.fillText(atxt, ccx, ay);
  g.restore();
}

function labelBadge(g, x, y, text, color, pixel) {
  g.save();
  g.font = `700 ${11 * pixel}px ${FONT_STACK}`;
  const w = g.measureText(text).width + 12 * pixel;
  const h = 17 * pixel;
  roundRect(g, x - w / 2, y - h / 2, w, h, 6 * pixel);
  g.fillStyle = 'rgba(255, 255, 255, 0.95)';
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1 * pixel;
  g.stroke();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y + 0.5 * pixel);
  g.restore();
}

export function drawSolid3d(g, el, alphaMul = 1, opts = {}) {
  const pixel = opts.pixel || 1;
  const ui = !!opts.ui;
  const geo = getGeometry(el.shape, el.sides);
  const pr = makeProjector(el);
  const view = pr.view;
  const alpha = (el.style?.opacity ?? 1) * alphaMul;

  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = 'rgba(15, 23, 42, 0.14)';
  g.shadowBlur = 14 * pixel;
  g.shadowOffsetY = 3 * pixel;
  roundRect(g, el.x, el.y, el.w, el.h, 12 * pixel);
  g.fillStyle = '#ffffff';
  g.fill();
  g.shadowColor = 'transparent';
  g.shadowOffsetY = 0;
  g.strokeStyle = '#e6ecf3';
  g.lineWidth = 1 * pixel;
  g.stroke();

  const front = geo.faces.map((face) => rotNormal(face.normal, view)[2] > 0.0001);

  const order = geo.faces
    .map((f, fi) => ({ fi, d: avgDepth(geo, pr.project, f.verts) }))
    .sort((a, b) => b.d - a.d);

  for (const { fi } of order) {
    const face = geo.faces[fi];
    const pts = face.verts.map((i) => pr.project(geo.vertices[i]));
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
    g.fillStyle = front[fi] ? 'rgba(148, 163, 184, 0.16)' : 'rgba(148, 163, 184, 0.06)';
    g.fill();
  }

  for (const ed of geo.edges) {
    const hidden = ed.faces.every((fi) => !front[fi]);
    if (!hidden) continue;
    const a = pr.project(geo.vertices[ed.a]);
    const b = pr.project(geo.vertices[ed.b]);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.setLineDash([5 * pixel, 5 * pixel]);
    g.strokeStyle = 'rgba(100, 116, 139, 0.75)';
    g.lineWidth = 1.2 * pixel;
    g.stroke();
    g.setLineDash([]);
  }

  if (el.section) {
    const poly = computeSection(geo, el.section);
    if (poly && poly.length >= 3) {
      const pts = poly.map((p) => pr.project(p));
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
      g.fillStyle = 'rgba(59, 130, 246, 0.22)';
      g.fill();
      const pattern = g.createPattern(getHatch(), 'repeat');
      if (pattern) {
        g.save();
        g.clip();
        g.fillStyle = pattern;
        g.fillRect(el.x, el.y, el.w, el.h);
        g.restore();
      }
      g.strokeStyle = '#2563eb';
      g.lineWidth = 2.2 * pixel;
      g.lineJoin = 'round';
      g.stroke();
      for (const p of pts) {
        g.beginPath();
        g.arc(p[0], p[1], 2.6 * pixel, 0, Math.PI * 2);
        g.fillStyle = '#2563eb';
        g.fill();
      }
      const stats = sectionStats(geo, el.section);
      if (stats) {
        const c = [0, 0, 0];
        for (const p of poly) {
          c[0] += p[0];
          c[1] += p[1];
          c[2] += p[2];
        }
        c[0] /= poly.length;
        c[1] /= poly.length;
        c[2] /= poly.length;
        const pc = pr.project(c);
        labelBadge(g, pc[0], pc[1] - 15 * pixel, 'S ≈ ' + stats.area.toFixed(2), '#2563eb', pixel);
      }
    }
  }

  for (const ed of geo.edges) {
    const hidden = ed.faces.every((fi) => !front[fi]);
    if (hidden) continue;
    const a = pr.project(geo.vertices[ed.a]);
    const b = pr.project(geo.vertices[ed.b]);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.strokeStyle = '#1e293b';
    g.lineWidth = 1.9 * pixel;
    g.lineCap = 'round';
    g.stroke();
  }

  if (el.axes) {
    const o = pr.project([0, 0, 0]);
    const axes = [
      [[1.18, 0, 0], '#ef4444', 'x'],
      [[0, 1.18, 0], '#16a34a', 'y'],
      [[0, 0, 1.18], '#2563eb', 'z']
    ];
    g.save();
    g.globalAlpha = alpha * 0.9;
    g.font = `700 ${11 * pixel}px ${FONT_STACK}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [v, color, name] of axes) {
      const p = pr.project(v);
      g.strokeStyle = color;
      g.lineWidth = 1.6 * pixel;
      g.beginPath();
      g.moveTo(o[0], o[1]);
      g.lineTo(p[0], p[1]);
      g.stroke();
      g.beginPath();
      g.arc(p[0], p[1], 2.2 * pixel, 0, Math.PI * 2);
      g.fillStyle = color;
      g.fill();
      const lx = p[0] + (p[0] - o[0]) * 0.07 + 7 * pixel;
      const ly = p[1] + (p[1] - o[1]) * 0.07 - 7 * pixel;
      g.lineWidth = 3 * pixel;
      g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      g.strokeText(name, lx, ly);
      g.fillStyle = color;
      g.fillText(name, lx, ly);
    }
    g.restore();
  }

  if (el.measure && Array.isArray(el.measure.points) && el.measure.points.length === 2) {
    const a = resolveRef(geo, el.measure.points[0]);
    const b = resolveRef(geo, el.measure.points[1]);
    if (a && b) {
      const pa = pr.project(a);
      const pb = pr.project(b);
      g.save();
      g.globalAlpha = alpha;
      g.strokeStyle = '#dc2626';
      g.lineWidth = 2 * pixel;
      g.setLineDash([6 * pixel, 4 * pixel]);
      g.beginPath();
      g.moveTo(pa[0], pa[1]);
      g.lineTo(pb[0], pb[1]);
      g.stroke();
      g.setLineDash([]);
      for (const p of [pa, pb]) {
        g.beginPath();
        g.arc(p[0], p[1], 3 * pixel, 0, Math.PI * 2);
        g.fillStyle = '#dc2626';
        g.fill();
      }
      const unit = measureUnitOf(geo);
      const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / unit;
      labelBadge(g, (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 - 13 * pixel, d.toFixed(2), '#dc2626', pixel);
      g.restore();
    }
  }

  if (el.section2d && el.section) {
    const stats = sectionStats(geo, el.section);
    if (stats) drawSection2d(g, el, geo, stats, pixel, alpha);
  }

  drawAngle3d(g, el, geo, pr, pixel, alpha);

  if (el.labels !== false && geo.labels) {
    const center = pr.project([0, 0, 0]);
    g.font = `600 ${12 * pixel}px ${FONT_STACK}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    geo.vertices.forEach((v, i) => {
      if (!geo.labels[i]) return;
      const p = pr.project(v);
      const dx = p[0] - center[0];
      const dy = p[1] - center[1];
      const len = Math.hypot(dx, dy) || 1;
      const lx = p[0] + (dx / len) * 14 * pixel;
      const ly = p[1] + (dy / len) * 14 * pixel;
      g.lineWidth = 3 * pixel;
      g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      g.strokeText(geo.labels[i], lx, ly);
      g.fillStyle = '#334155';
      g.fillText(geo.labels[i], lx, ly);
      g.beginPath();
      g.arc(p[0], p[1], 2 * pixel, 0, Math.PI * 2);
      g.fillStyle = '#475569';
      g.fill();
    });
  }

  if (el.task) {
    const status = el.task.solved ? 'Верно' : 'Задача';
    labelBadge(g, el.x + el.w - 35 * pixel, el.y + 14 * pixel, status, el.task.solved ? '#16a34a' : '#475569', pixel);
  }

  const pick = store.pick3d;
  if (ui && pick && pick.elId === el.id) {
    const snaps = snapPointsOf(geo);
    for (const sp of snaps) {
      const p = pr.project(sp.p);
      const vert = sp.ref.kind === 'v';
      const hovered =
        pick.hover && pick.hover.ref.kind === sp.ref.kind && matchRef(pick.hover.ref, sp.ref);
      g.beginPath();
      g.arc(p[0], p[1], (hovered ? 6 : vert ? 4 : 3) * pixel, 0, Math.PI * 2);
      g.fillStyle = hovered ? '#f59e0b' : vert ? '#2563eb' : 'rgba(96, 165, 250, 0.85)';
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      g.lineWidth = 1.4 * pixel;
      g.stroke();
    }
    if (pick.hover && pick.hover.ref.kind === 'p' && pick.hover.p) {
      const a = geo.vertices[pick.hover.ref.a];
      const b = geo.vertices[pick.hover.ref.b];
      if (a && b) {
        const pa = pr.project(a);
        const pb = pr.project(b);
        g.save();
        g.strokeStyle = 'rgba(245, 158, 11, 0.6)';
        g.lineWidth = 5 * pixel;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(pa[0], pa[1]);
        g.lineTo(pb[0], pb[1]);
        g.stroke();
        g.restore();
      }
      const hp = pr.project(pick.hover.p);
      g.beginPath();
      g.arc(hp[0], hp[1], 6 * pixel, 0, Math.PI * 2);
      g.fillStyle = '#f59e0b';
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      g.lineWidth = 1.4 * pixel;
      g.stroke();
    }
    if (pick.mode === 'measure' && pick.points.length >= 1 && pick.hover) {
      const a = resolveRef(geo, pick.points[0]);
      const b = pick.hover.p;
      if (a && b) {
        const pa = pr.project(a);
        const pb = pr.project(b);
        g.save();
        g.strokeStyle = '#dc2626';
        g.lineWidth = 2 * pixel;
        g.setLineDash([6 * pixel, 4 * pixel]);
        g.beginPath();
        g.moveTo(pa[0], pa[1]);
        g.lineTo(pb[0], pb[1]);
        g.stroke();
        g.setLineDash([]);
        g.beginPath();
        g.arc(pa[0], pa[1], 4 * pixel, 0, Math.PI * 2);
        g.fillStyle = '#dc2626';
        g.fill();
        const unit = measureUnitOf(geo);
        const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / unit;
        labelBadge(g, (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 - 14 * pixel, d.toFixed(2), '#dc2626', pixel);
        g.restore();
      }
    }
  }

  if (ui && store.selection.has(el.id) && !store.pick3d) {
    const h = getMoveHandleWorldRect(el);
    g.save();
    g.globalAlpha = alpha * 0.95;
    g.shadowColor = 'rgba(15, 23, 42, 0.2)';
    g.shadowBlur = 6 * pixel;
    roundRect(g, h.x, h.y, h.w, h.h, 6 * pixel);
    g.fillStyle = '#ffffff';
    g.fill();
    g.shadowColor = 'transparent';
    g.strokeStyle = '#cbd5e1';
    g.lineWidth = 1 * pixel;
    g.stroke();
    const cx = h.x + h.w / 2;
    const cyy = h.y + h.h / 2;
    const r = h.w * 0.24;
    g.strokeStyle = '#475569';
    g.lineWidth = 1.7 * pixel;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx, cyy - r);
    g.lineTo(cx, cyy + r);
    g.moveTo(cx - r, cyy);
    g.lineTo(cx + r, cyy);
    g.stroke();
    const a = r * 0.55;
    g.beginPath();
    g.moveTo(cx - a, cyy - r + a);
    g.lineTo(cx, cyy - r);
    g.lineTo(cx + a, cyy - r + a);
    g.moveTo(cx - a, cyy + r - a);
    g.lineTo(cx, cyy + r);
    g.lineTo(cx + a, cyy + r - a);
    g.moveTo(cx - r + a, cyy - a);
    g.lineTo(cx - r, cyy);
    g.lineTo(cx - r + a, cyy + a);
    g.moveTo(cx + r - a, cyy - a);
    g.lineTo(cx + r, cyy);
    g.lineTo(cx + r - a, cyy + a);
    g.stroke();
    g.restore();
  }

  g.restore();
}

function matchRef(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'v') return a.i === b.i;
  return a.a === b.a && a.b === b.b;
}

function rotNormal(n, view) {
  const p = rotPoint(n, view.yaw, view.pitch);
  return p;
}

export function getMoveHandleWorldRect(el) {
  const s = 30 / store.camera.scale;
  const m = 10 / store.camera.scale;
  return { x: el.x + m, y: el.y + m, w: s, h: s };
}
