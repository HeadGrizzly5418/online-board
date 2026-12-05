import { WebSocket } from 'ws';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BOARD_TEST_URL || 'http://127.0.0.1:3000';

const BROWSER = process.env.BOARD_TEST_BROWSER || (fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');

const USER_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'online-board-browser-'));

function fail(msg) {
  throw new Error(msg);
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } else {
        this.events.push(msg);
        for (const w of [...this.waiters]) {
          if (w.pred(msg)) {
            this.waiters.splice(this.waiters.indexOf(w), 1);
            w.resolve(msg);
          }
        }
      }
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.on('open', () => resolve(new CDP(ws)));
      ws.on('error', reject);
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitEvent(pred, timeout = 15000) {
    const found = this.events.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('event timeout')), timeout);
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(t);
          resolve(m);
        }
      });
    });
  }
}

const jsErrors = [];
const browser = spawn(
  BROWSER,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--remote-debugging-port=0',
    `--user-data-dir=${USER_DIR}`,
    '--window-size=1400,900',
    'about:blank'
  ],
  { stdio: 'ignore' }
);

let cdp = null;
let browserError = null;
browser.on('error', error => { browserError = error; });
try {
  let version = null;
  let debugOrigin;
  for (let i = 0; i < 40 && !version; i++) {
    if (browserError) throw browserError;
    try {
      const debugPort = fs.readFileSync(path.join(USER_DIR, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim();
      debugOrigin = 'http://127.0.0.1:' + debugPort;
      version = await (await fetch(debugOrigin + '/json/version')).json();
    } catch {
      await sleep(250);
    }
  }
  if (!version) fail('browser did not start');
  if (!fs.existsSync('start.bat')) fail('start.bat missing');

  const room = 'e2e' + Date.now().toString(36);
  const target = await (
    await fetch(`${debugOrigin}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })
  ).json();
  cdp = await CDP.connect(target.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try {
      if (!localStorage.getItem('board:name')) localStorage.setItem('board:name','Тестер');
      localStorage.setItem('board:lastRoom','${room}');
      localStorage.setItem('board:grid', JSON.stringify({ mode: 'cells', snap: false, size: 40 }));
      const OriginalWebSocket = window.WebSocket;
      window.WebSocket = class extends OriginalWebSocket {
        constructor(...args) {
          if (localStorage.getItem('board:e2eOffline') === 'yes') throw new Error('Test offline');
          super(...args);
          window.__boardTestSocket = this;
        }
      };
    } catch(e) {}`
  });
  cdp.ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.method === 'Page.javascriptDialogOpening') cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    if (msg.method === 'Runtime.exceptionThrown') {
      jsErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'unknown');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const parts = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (!parts.includes('favicon')) jsErrors.push('console.error: ' + parts);
    }
  });

  const evalJs = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  };

  const toScreen = async (wx, wy) => {
    const r = await evalJs(
      `import('/js/store.js').then(m => ({ x: ${wx} * m.store.camera.scale + m.store.camera.x, y: ${wy} * m.store.camera.scale + m.store.camera.y }))`
    );
    return { x: Math.round(r.x), y: Math.round(r.y) };
  };

  const mouse = (type, x, y, extra = {}) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });

  const drag = async (x1, y1, x2, y2) => {
    await mouse('mousePressed', x1, y1);
    await sleep(30);
    await mouse('mouseMoved', x2, y2);
    await sleep(30);
    await mouse('mouseReleased', x2, y2);
    await sleep(140);
  };

  const click = async (x, y) => {
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
    await sleep(120);
  };

  const key = (type, k, code, keyCode, modifiers = 0) =>
    cdp.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: keyCode, modifiers });
  const pressEsc = async () => {
    await key('keyDown', 'Escape', 'Escape', 27);
    await key('keyUp', 'Escape', 'Escape', 27);
  };
  const ctrlKey = async (k, code, keyCode) => {
    await key('keyDown', k, code, keyCode, 2);
    await key('keyUp', k, code, keyCode, 2);
  };

  const tplRes = await fetch(BASE + '/api/boards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'E2E шаблон',
      elements: [
        { id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, text: 'из шаблона', fontSize: 18, fill: '#fef08a', stroke: '#334155', style: { opacity: 1 } }
      ]
    })
  });
  if (tplRes.status !== 200) fail('POST /api/boards status ' + tplRes.status);
  const tpl = await tplRes.json();
  if (!tpl.id || tpl.id.length < 4) fail('no room id from api');
  const { boards } = await (await fetch(BASE + '/api/boards')).json();
  const found = boards.find((b) => b.id === tpl.id);
  if (!found) fail('created board not in list');

  await cdp.send('Page.navigate', { url: `${BASE}/b/${room}` });
  await cdp.waitEvent((m) => m.method === 'Page.loadEventFired');
  await sleep(1300);

  if ((await evalJs("document.querySelectorAll('.tool-btn').length")) !== 14) fail('toolbar count');
  if (!(await evalJs("import('/js/sync.js').then(m => m.sync.isOnline())"))) fail('ws offline');

  const camera0 = await evalJs("import('/js/store.js').then(m => ({ ...m.store.camera }))");
  await mouse('mousePressed', 1100, 180, { button: 'right' });
  await mouse('mouseMoved', 1132, 202, { button: 'right' });
  await mouse('mouseReleased', 1132, 202, { button: 'right' });
  await sleep(150);
  const cameraPan = await evalJs("import('/js/store.js').then(m => ({ ...m.store.camera }))");
  if (Math.abs(cameraPan.x - camera0.x) < 20 || Math.abs(cameraPan.y - camera0.y) < 10) fail('right-drag pan failed');
  if (!(await evalJs("document.getElementById('ctxmenu').hidden"))) fail('right-drag opened context menu');

  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 1100, y: 180, deltaY: 80, deltaX: 0 });
  await sleep(80);
  const wheelY = await evalJs("import('/js/store.js').then(m => m.store.camera.y)");
  if (Math.abs(wheelY - (cameraPan.y - 80)) > 2) fail('wheel vertical navigation failed');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 1100, y: 180, deltaY: 50, deltaX: 0, modifiers: 1 });
  await sleep(80);
  const wheelX = await evalJs("import('/js/store.js').then(m => m.store.camera.x)");
  if (Math.abs(wheelX - (cameraPan.x - 50)) > 2) fail('Alt+wheel horizontal navigation failed');
  await evalJs("import('/js/render.js').then(m => m.renderer.centerOnPoint(0, 0, 1))");

  // ---- basic shapes, snap guides, context menu, align ----
  await evalJs("import('/js/store.js').then(m => m.store.setTool('rect'))");
  await drag(400, 200, 550, 300);
  await drag(700, 400, 850, 500);
  const rects = await evalJs(
    "import('/js/store.js').then(m => [...m.store.elements.values()].filter(e=>e.type==='rect').map(e=>({id:e.id,x:e.x,y:e.y,w:e.w,h:e.h})))"
  );
  if (rects.length !== 2) fail('2 rects expected');
  const [A, B] = rects;

  await evalJs("import('/js/store.js').then(m => m.store.setTool('select'))");
  const bCenter = await toScreen(B.x + B.w / 2, B.y + B.h / 2);
  const targetCenter = await toScreen(A.x + A.w + 6 + B.w / 2, B.y + B.h / 2);
  await drag(bCenter.x, bCenter.y, targetCenter.x, targetCenter.y);
  const snapped = await evalJs(
    `import('/js/store.js').then(m => ({ x: m.store.elements.get(${JSON.stringify(B.id)}).x }))`
  );
  if (Math.abs(snapped.x - (A.x + A.w)) > 0.6) fail('guide snap failed');

  const bNowCenter = await toScreen(snapped.x + B.w / 2, B.y + B.h / 2);
  await mouse('mousePressed', bNowCenter.x, bNowCenter.y, { button: 'right' });
  await mouse('mouseReleased', bNowCenter.x, bNowCenter.y, { button: 'right' });
  await sleep(300);
  if (await evalJs("document.getElementById('ctxmenu').hidden")) fail('context menu did not open');
  await evalJs(
    "(() => { const b = [...document.querySelectorAll('.ctx-item')].find(x => x.textContent.includes('Дублировать')); if (b) b.click(); })()"
  );
  await sleep(220);
  if ((await evalJs("import('/js/store.js').then(m => m.store.elements.size)")) !== 3) fail('duplicate failed');
  await pressEsc();

  await evalJs(
    `import('/js/store.js').then(m => m.store.setSelection([${JSON.stringify(A.id)}, ${JSON.stringify(B.id)}]))`
  );
  await sleep(80);
  await evalJs('document.querySelector(\'[data-align="top"]\').click()');
  await sleep(150);
  const aligned = await evalJs(
    `import('/js/store.js').then(m => { const a = m.store.elements.get(${JSON.stringify(A.id)}); const b = m.store.elements.get(${JSON.stringify(B.id)}); return { ay: a.y, by: b.y }; })`
  );
  if (Math.abs(aligned.ay - aligned.by) > 0.6) fail('align failed');

  // ---- sticky, search, theme ----
  await evalJs("import('/js/store.js').then(m => m.store.setTool('sticky'))");
  await click(900, 620);
  await sleep(200);
  if (!(await evalJs("!document.getElementById('editor').hidden"))) fail('sticky editor not open');
  await cdp.send('Input.insertText', { text: 'Привет ' });
  await sleep(80);
  let editorState = await evalJs(
    "import('/js/render.js').then(m => { const e = document.getElementById('editor'); return { start: e.selectionStart, end: e.selectionEnd, len: e.value.length, handles: m.renderer.handles.length }; })"
  );
  if (editorState.start !== editorState.end || editorState.start !== editorState.len || editorState.handles !== 0) {
    fail('text caret/selection state: ' + JSON.stringify(editorState));
  }
  await cdp.send('Input.insertText', { text: 'доска' });
  await sleep(100);
  editorState = await evalJs(
    "(() => { const e = document.getElementById('editor'); return { value: e.value, start: e.selectionStart, end: e.selectionEnd }; })()"
  );
  if (editorState.value !== 'Привет доска' || editorState.start !== editorState.end) fail('typing selection reset: ' + JSON.stringify(editorState));
  await pressEsc();
  await sleep(280);

  await ctrlKey('f', 'KeyF', 70);
  await sleep(300);
  if (await evalJs("document.getElementById('searchbar').hidden")) fail('searchbar did not open');
  await cdp.send('Input.insertText', { text: 'прив' });
  await sleep(350);
  if ((await evalJs("import('/js/store.js').then(m => m.store.search.matches.length)")) < 1) fail('search no matches');
  await pressEsc();
  await sleep(220);

  await evalJs("document.getElementById('themeBtn').click()");
  if (!(await evalJs("document.body.classList.contains('dark')"))) fail('dark theme failed');
  await evalJs("document.getElementById('themeBtn').click()");

  // ---- undo / redo ----
  const before = await evalJs("import('/js/store.js').then(m => m.store.elements.size)");
  await evalJs("import('/js/store.js').then(m => { m.store.undo(); m.store.undo(); })");
  if ((await evalJs("import('/js/store.js').then(m => m.store.elements.size)")) >= before) fail('undo failed');
  await evalJs("import('/js/store.js').then(m => { m.store.redo(); m.store.redo(); })");
  if ((await evalJs("import('/js/store.js').then(m => m.store.elements.size)")) !== before) fail('redo failed');

  // ---- grid & snap ----
  const gridInit = await evalJs("import('/js/store.js').then(m => ({ mode: m.store.grid.mode, snap: m.store.grid.snap }))");
  if (gridInit.mode !== 'cells' || gridInit.snap !== false) fail('grid preset: ' + JSON.stringify(gridInit));
  if (!(await evalJs("document.getElementById('gridBtn').classList.contains('active')"))) fail('gridBtn not active');
  await evalJs("document.getElementById('snapBtn').click()");
  await sleep(120);
  if (!(await evalJs("import('/js/store.js').then(m => m.store.grid.snap)"))) fail('snap not enabled');
  if (!(await evalJs("document.getElementById('snapBtn').classList.contains('active')"))) fail('snapBtn not active');

  const preCount = await evalJs("import('/js/store.js').then(m => m.store.order.length)");
  await evalJs("import('/js/store.js').then(m => m.store.setTool('rect'))");
  await drag(350, 650, 500, 750);
  await evalJs("import('/js/store.js').then(m => m.store.setTool('line'))");
  await click(600, 650);
  await click(720, 690);
  await sleep(150);
  const gridShapes = await evalJs(
    `import('/js/store.js').then(m => m.store.order.slice(${preCount}).map(id => { const e = m.store.elements.get(id); return e ? { type: e.type, x: e.x, y: e.y, w: e.w, h: e.h } : null; }).filter(Boolean))`
  );
  if (gridShapes.length !== 2) fail('grid shapes count: ' + JSON.stringify(gridShapes));
  for (const el of gridShapes) {
    const vals = el.type === 'line' ? [el.x, el.y, el.x + el.w, el.y + el.h] : [el.x, el.y, el.w, el.h];
    for (const v of vals) {
      if (Math.abs(v / 40 - Math.round(v / 40)) > 1e-6) {
        fail('shape not on grid: ' + JSON.stringify(gridShapes));
      }
    }
  }
  await evalJs("document.getElementById('snapBtn').click()");
  await sleep(100);
  if (await evalJs("import('/js/store.js').then(m => m.store.grid.snap)")) fail('snap not disabled');
  await evalJs("document.getElementById('gridBtn').click()");
  if ((await evalJs("import('/js/store.js').then(m => m.store.grid.mode)")) !== 'dots') fail('grid mode dots failed');
  await evalJs("document.getElementById('gridBtn').click()");
  if ((await evalJs("import('/js/store.js').then(m => m.store.grid.mode)")) !== 'off') fail('grid mode off failed');
  await evalJs("document.getElementById('gridBtn').click()");
  if ((await evalJs("import('/js/store.js').then(m => m.store.grid.mode)")) !== 'cells') fail('grid mode cells failed');

  await evalJs("import('/js/store.js').then(m => m.store.setTool('pen'))");
  await drag(1000, 460, 1070, 500);
  await sleep(150);
  const penAfterWrite = await evalJs(
    "Promise.all([import('/js/store.js'), import('/js/render.js')]).then(([s, r]) => ({ selected: s.store.selection.size, selbar: document.getElementById('selbar').hidden, handles: r.renderer.handles.length }))"
  );
  if (penAfterWrite.selected || !penAfterWrite.selbar || penAfterWrite.handles) fail('pen stroke got selected: ' + JSON.stringify(penAfterWrite));

  // ---- 3D ----
  await evalJs("import('/js/store.js').then(m => m.store.setTool('solid'))");
  await sleep(150);
  if (await evalJs("document.getElementById('panel3d').hidden")) fail('3d panel not visible');
  await click(500, 200);
  await sleep(250);
  const solidInfo = await evalJs(
    "import('/js/store.js').then(m => { const el = [...m.store.elements.values()].find(e => e.type === 'solid3d'); return el ? { id: el.id, shape: el.shape, x: el.x, y: el.y, yaw: el.view.yaw } : null; })"
  );
  if (!solidInfo || solidInfo.shape !== 'cube') fail('cube not created: ' + JSON.stringify(solidInfo));

  const taskOptions = await evalJs(
    "({ count: document.getElementById('taskSelect').options.length, disabled: document.getElementById('taskStartBtn').disabled })"
  );
  if (!taskOptions.count || taskOptions.disabled) fail('lesson task selector unavailable: ' + JSON.stringify(taskOptions));
  await evalJs("document.getElementById('taskSelect').value = 'space-diagonal'; document.getElementById('taskStartBtn').click()");
  await sleep(150);
  const startedTask = await evalJs(
    `import('/js/store.js').then(m => { const e = m.store.elements.get(${JSON.stringify(solidInfo.id)}); return { id: e.task?.id, prompt: e.task?.prompt, section: e.section }; })`
  );
  if (startedTask.id !== 'space-diagonal' || !startedTask.prompt || startedTask.section) fail('task start: ' + JSON.stringify(startedTask));
  await evalJs(
    `import('/js/store.js').then(m => { const e = m.store.elements.get(${JSON.stringify(solidInfo.id)}); e.section = { points: [{kind:'v',i:0},{kind:'v',i:1},{kind:'v',i:2}] }; m.store.applyOps([{op:'update',el:e}]); })`
  );
  await evalJs("document.getElementById('taskCheckBtn').click()");
  await sleep(150);
  const wrongTask = await evalJs(
    `import('/js/store.js').then(m => ({ solved: m.store.elements.get(${JSON.stringify(solidInfo.id)}).task.solved, incorrect: document.getElementById('taskResult').classList.contains('incorrect') }))`
  );
  if (wrongTask.solved || !wrongTask.incorrect) fail('task checker accepted wrong section');
  await evalJs(
    `import('/js/store.js').then(m => { const e = m.store.elements.get(${JSON.stringify(solidInfo.id)}); e.section = { points: [{kind:'v',i:5},{kind:'v',i:2},{kind:'v',i:0}] }; m.store.applyOps([{op:'update',el:e}]); })`
  );
  await evalJs("document.getElementById('taskCheckBtn').click()");
  await sleep(150);
  if (!(await evalJs(`import('/js/store.js').then(m => m.store.elements.get(${JSON.stringify(solidInfo.id)}).task.solved)`))) {
    fail('task checker rejected equivalent correct section');
  }
  await evalJs("document.getElementById('taskResetBtn').click()");
  await sleep(120);

  const geoInfo = await evalJs(
    "import('/js/solid3d.js').then(m => { const g = m.getGeometry('cube', 5); const d = m.getGeometry('dodeca', 5); const i = m.getGeometry('icosa', 5); const f = m.getGeometry('frustum', 5); return { cv: g.vertices.length, cf: g.faces.length, dv: d.vertices.length, df: d.faces.length, iv: i.vertices.length, if: i.faces.length, fv: f.vertices.length, ff: f.faces.length }; })"
  );
  if (geoInfo.cv !== 8 || geoInfo.cf !== 6) fail('cube geometry');
  if (geoInfo.dv !== 20 || geoInfo.df !== 12 || geoInfo.iv !== 12 || geoInfo.if !== 20) fail('platonic');
  if (geoInfo.fv !== 10 || geoInfo.ff !== 7) fail('frustum');

  await evalJs("import('/js/store.js').then(m => m.store.setTool('select'))");
  const cubeCenter = await toScreen(solidInfo.x + 160, solidInfo.y + 140);
  await drag(cubeCenter.x, cubeCenter.y, cubeCenter.x + 60, cubeCenter.y + 20);
  const defaultMoved = await evalJs(
    `import('/js/store.js').then(m => { const el = m.store.elements.get(${JSON.stringify(solidInfo.id)}); return { x: el.x, y: el.y, yaw: el.view.yaw }; })`
  );
  if (defaultMoved.x - solidInfo.x < 25) fail('normal 3D drag should move the solid');
  const rotateCenter = await toScreen(defaultMoved.x + 160, defaultMoved.y + 140);
  await evalJs("document.getElementById('rotateModeBtn').click()");
  await drag(rotateCenter.x, rotateCenter.y, rotateCenter.x + 70, rotateCenter.y + 24);
  const rotated = await evalJs(
    `import('/js/store.js').then(m => { const el = m.store.elements.get(${JSON.stringify(solidInfo.id)}); return { yaw: el.view.yaw, x: el.x }; })`
  );
  if (Math.abs(rotated.yaw - defaultMoved.yaw) < 0.3) fail('rotation failed');
  if (Math.abs(rotated.x - defaultMoved.x) > 1) fail('rotation moved cube');
  await evalJs("document.getElementById('rotateModeBtn').click()");

  await evalJs(
    `Promise.all([import('/js/render.js'), import('/js/store.js')]).then(([r, s]) => { const el = s.store.elements.get(${JSON.stringify(solidInfo.id)}); r.renderer.centerOnPoint(el.x + el.w / 2, el.y + el.h / 2); })`
  );
  await sleep(250);

  const handle = await evalJs(
    `import('/js/solid3d.js').then(async (m) => { const st = await import('/js/store.js'); const el = st.store.elements.get(${JSON.stringify(solidInfo.id)}); const r = m.getMoveHandleWorldRect(el); const cam = st.store.camera; return { x: (r.x + r.w / 2) * cam.scale + cam.x, y: (r.y + r.h / 2) * cam.scale + cam.y }; })`
  );
  if (handle.x < 340) fail('handle under panel');
  await drag(Math.round(handle.x), Math.round(handle.y), Math.round(handle.x) + 110, Math.round(handle.y) + 70);
  const moved = await evalJs(
    `import('/js/store.js').then(m => ({ x: m.store.elements.get(${JSON.stringify(solidInfo.id)}).x }))`
  );
  if (moved.x - rotated.x < 50) fail('move handle failed');

  const ptsEval = (expr) =>
    evalJs(
      `import('/js/solid3d.js').then(async (m) => {
        const st = await import('/js/store.js');
        const el = st.store.elements.get(${JSON.stringify(solidInfo.id)});
        const geo = m.getGeometry(el.shape, el.sides);
        const pr = m.makeProjector(el);
        const cam = st.store.camera;
        const toScr = (p) => { const w = pr.project(p); return { x: Math.round(w[0] * cam.scale + cam.x), y: Math.round(w[1] * cam.scale + cam.y) }; };
        ${expr}
      })`
    );

  const snapScr = await ptsEval(
    `const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
     return { p0: toScr(geo.vertices[0]), p1: toScr(geo.vertices[1]), pm: toScr(mid(geo.vertices[6], geo.vertices[7])) };`
  );
  await evalJs("document.getElementById('sectionBtn').click()");
  await sleep(150);
  for (const p of [snapScr.p0, snapScr.p1, snapScr.pm]) await click(p.x, p.y);
  await sleep(250);
  const sectionInfo = await evalJs(
    `import('/js/solid3d.js').then(async (m) => {
      const st = await import('/js/store.js');
      const el = st.store.elements.get(${JSON.stringify(solidInfo.id)});
      const stats = el.section ? m.sectionStats(m.getGeometry(el.shape, el.sides), el.section) : null;
      return { has: !!el.section, area: stats ? stats.area : 0, picking: !!st.store.pick3d };
    })`
  );
  if (!sectionInfo.has || !(sectionInfo.area > 0) || sectionInfo.picking) fail('section: ' + JSON.stringify(sectionInfo));

  const mv = await ptsEval(`return { a: toScr(geo.vertices[0]), b: toScr(geo.vertices[6]) };`);
  await evalJs("document.getElementById('measureBtn').click()");
  await sleep(150);
  await click(mv.a.x, mv.a.y);
  await click(mv.b.x, mv.b.y);
  await sleep(250);
  const measureInfo = await evalJs(
    `import('/js/solid3d.js').then(async (m) => {
      const st = await import('/js/store.js');
      const el = st.store.elements.get(${JSON.stringify(solidInfo.id)});
      if (!el.measure) return { has: false };
      const geo = m.getGeometry(el.shape, el.sides);
      return { has: true, d: m.refDistance(geo, el.measure.points[0], el.measure.points[1]) / m.measureUnitOf(geo) };
    })`
  );
  if (!measureInfo.has || Math.abs(measureInfo.d - Math.sqrt(3)) > 0.02) fail('measure: ' + JSON.stringify(measureInfo));

  const av = await ptsEval(`return { a: toScr(geo.vertices[0]), v: toScr(geo.vertices[1]), c: toScr(geo.vertices[2]) };`);
  await evalJs("document.getElementById('angleBtn').click()");
  await sleep(150);
  await click(av.a.x, av.a.y);
  await click(av.v.x, av.v.y);
  await click(av.c.x, av.c.y);
  await sleep(250);
  const angleInfo = await evalJs(
    `import('/js/solid3d.js').then(async (m) => {
      const st = await import('/js/store.js');
      const el = st.store.elements.get(${JSON.stringify(solidInfo.id)});
      if (!el.angle) return { has: false };
      return { has: true, deg: m.refAngle(m.getGeometry(el.shape, el.sides), el.angle.points[0], el.angle.points[1], el.angle.points[2]) };
    })`
  );
  if (!angleInfo.has || Math.abs(angleInfo.deg - 90) > 0.5) fail('angle: ' + JSON.stringify(angleInfo));

  await evalJs("document.getElementById('section2dBtn').click()");
  await sleep(200);
  if (!(await evalJs(`import('/js/store.js').then(m => !!m.store.elements.get(${JSON.stringify(solidInfo.id)}).section2d)`))) {
    fail('section2d failed');
  }

  const spinBefore = await evalJs(
    `import('/js/store.js').then(m => m.store.elements.get(${JSON.stringify(solidInfo.id)}).view.yaw)`
  );
  await evalJs("document.getElementById('spinBtn').click()");
  await sleep(600);
  const spinYaw1 = await evalJs(
    `import('/js/store.js').then(m => m.store.elements.get(${JSON.stringify(solidInfo.id)}).view.yaw)`
  );
  if (spinYaw1 - spinBefore < 0.15) fail('spin failed');
  await evalJs("document.getElementById('spinBtn').click()");
  await sleep(250);
  const spinYaw2 = await evalJs(
    `import('/js/store.js').then(m => m.store.elements.get(${JSON.stringify(solidInfo.id)}).view.yaw)`
  );
  if (Math.abs(spinYaw2 - spinYaw1) > 0.05) fail('spin did not stop');

  // ---- clipboard: board copy and external image paste remain distinct ----
  await evalJs(`import('/js/store.js').then(m => m.store.setSelection([${JSON.stringify(A.id)}]))`);
  await ctrlKey('c', 'KeyC', 67);
  const internalPasteScreen = { x: 560, y: 480 };
  await mouse('mouseMoved', internalPasteScreen.x, internalPasteScreen.y);
  const internalPasteWorld = await evalJs(
    `import('/js/store.js').then(m => ({ x: (${internalPasteScreen.x} - m.store.camera.x) / m.store.camera.scale, y: (${internalPasteScreen.y} - m.store.camera.y) / m.store.camera.scale }))`
  );
  const clipboardBefore = await evalJs(
    "import('/js/store.js').then(m => ({ total: m.store.order.length, images: [...m.store.elements.values()].filter(e => e.type === 'image').length }))"
  );
  const internalPastePrevented = await evalJs(`(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '__board_elements_copy__');
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.querySelector('canvas').dispatchEvent(ev);
    return ev.defaultPrevented;
  })()`);
  await sleep(180);
  const afterInternalPaste = await evalJs(
    "import('/js/store.js').then(m => { const b = m.unionBounds(m.store.selectedElements()); return { total: m.store.order.length, images: [...m.store.elements.values()].filter(e => e.type === 'image').length, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 } }; })"
  );
  if (!internalPastePrevented || afterInternalPaste.total !== clipboardBefore.total + 1 || afterInternalPaste.images !== clipboardBefore.images || Math.abs(afterInternalPaste.center.x - internalPasteWorld.x) > 1 || Math.abs(afterInternalPaste.center.y - internalPasteWorld.y) > 1) {
    fail('board clipboard paste: ' + JSON.stringify({ clipboardBefore, afterInternalPaste, internalPastePrevented }));
  }
  const imagePasteScreen = { x: 680, y: 510 };
  await mouse('mouseMoved', imagePasteScreen.x, imagePasteScreen.y);
  const imagePasteWorld = await evalJs(
    `import('/js/store.js').then(m => ({ x: (${imagePasteScreen.x} - m.store.camera.x) / m.store.camera.scale, y: (${imagePasteScreen.y} - m.store.camera.y) / m.store.camera.scale }))`
  );
  await evalJs(`(() => {
    const dt = new DataTransfer();
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1kAAAAASUVORK5CYII='), c => c.charCodeAt(0));
    dt.items.add(new File([bytes], 'paste.png', { type: 'image/png' }));
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.querySelector('canvas').dispatchEvent(ev);
  })()`);
  await sleep(350);
  const afterImagePaste = await evalJs(
    "import('/js/store.js').then(m => { const e = [...m.store.elements.values()].filter(e => e.type === 'image').at(-1); return { total: m.store.order.length, images: [...m.store.elements.values()].filter(e => e.type === 'image').length, center: { x: e.x + e.w / 2, y: e.y + e.h / 2 } }; })"
  );
  if (afterImagePaste.total !== afterInternalPaste.total + 1 || afterImagePaste.images !== afterInternalPaste.images + 1 || Math.abs(afterImagePaste.center.x - imagePasteWorld.x) > 1 || Math.abs(afterImagePaste.center.y - imagePasteWorld.y) > 1) {
    fail('image clipboard paste with board copy buffer: ' + JSON.stringify({ afterInternalPaste, afterImagePaste }));
  }

  if (jsErrors.length) fail('JS errors:\n' + jsErrors.join('\n---\n'));

  await evalJs(`import('/js/sync.js').then(async ({sync}) => {
    const deadline = Date.now() + 7000;
    while (sync.hasPending() && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
    if (sync.hasPending()) throw new Error('Changes were not saved before navigation');
  })`);

  // Offline changes and metadata must survive a reload and become durable after reconnecting.
  await evalJs(`(async () => {
    localStorage.setItem('board:e2eOffline', 'yes');
    window.__boardTestSocket.close();
    const {store} = await import('/js/store.js');
    const {sync} = await import('/js/sync.js');
    store.commit([{op:'add',el:{id:'offline-recovery',type:'text',x:0,y:0,text:'Восстановлено',fontSize:20,style:{}}}], [{op:'delete',id:'offline-recovery'}]);
    store.roomName = 'Доска после переподключения';
    sync.setMeta(store.roomName);
    sync.rename('Имя после переподключения');
  })()`);
  await cdp.send('Page.reload');
  await sleep(700);
  await evalJs("localStorage.removeItem('board:e2eOffline')");
  await cdp.send('Page.reload');
  await sleep(900);
  const recovered = await evalJs(`(async () => {
    const {sync} = await import('/js/sync.js');
    const {store} = await import('/js/store.js');
    const deadline = Date.now() + 7000;
    while ((!sync.isOnline() || sync.hasPending()) && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
    return sync.isOnline() && !sync.hasPending() && store.elements.has('offline-recovery') && store.roomName === 'Доска после переподключения' && store.me.name === 'Имя после переподключения';
  })()`);
  if (!recovered) fail('offline changes or metadata did not recover');

  // Remote cursor movement and laser trails must repaint without local edits or exceptions.
  const peer = new WebSocket(BASE.replace('http:', 'ws:').replace('https:', 'wss:') + '/ws?room=' + room);
  const peerId = await new Promise((resolve, reject) => {
    peer.on('error', reject);
    peer.on('message', raw => { const msg = JSON.parse(raw); if (msg.t === 'init') resolve(msg.you.id); });
  });
  peer.send(JSON.stringify({t:'cursor',x:100,y:80}));
  peer.send(JSON.stringify({t:'laser',x:120,y:90}));
  await sleep(150);
  if (!(await evalJs(`import('/js/store.js').then(({store}) => store.users.get('${peerId}')?.cursor?.x === 100 && store.laser.has('${peerId}'))`))) fail('remote cursor or laser missing');
  peer.close();

  await evalJs("document.getElementById('shareBtn').focus(); document.getElementById('shareBtn').click()");
  if (!(await evalJs("document.activeElement.id === 'shareLink'"))) fail('share dialog did not receive focus');
  await key('keyDown', 'Tab', 'Tab', 9, 8);
  await key('keyUp', 'Tab', 'Tab', 9, 8);
  if (!(await evalJs("document.activeElement.classList.contains('modal-close')"))) fail('modal focus trap failed');
  await pressEsc();
  if (!(await evalJs("document.activeElement.id === 'shareBtn'"))) fail('modal did not restore focus');

  const centerBefore = await evalJs("import('/js/store.js').then(({store}) => ({x:(innerWidth/2-store.camera.x)/store.camera.scale,y:(innerHeight/2-store.camera.y)/store.camera.scale}))");
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(150);
  const mobile = await evalJs(`import('/js/store.js').then(({store}) => ({
    controls: [...document.querySelectorAll('.topbar,.toolbar,.zoombar')].every(el => {const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight;}),
    center: {x:(innerWidth/2-store.camera.x)/store.camera.scale,y:(innerHeight/2-store.camera.y)/store.camera.scale}
  }))`);
  if (!mobile.controls || Math.abs(mobile.center.x - centerBefore.x) > 1 || Math.abs(mobile.center.y - centerBefore.y) > 1) fail('mobile layout or camera preservation: ' + JSON.stringify(mobile));
  await cdp.send('Emulation.clearDeviceMetricsOverride');

  await cdp.send('Page.navigate', { url: BASE + '/' });
  await cdp.waitEvent((m) => m.method === 'Page.loadEventFired');
  await sleep(1000);
  const landing = await evalJs(
    "({ title: document.querySelector('h1')?.textContent, cards: document.querySelectorAll('.board-card').length, templates: document.querySelectorAll('.template-card').length, create: !!document.getElementById('createBtn'), join: !!document.getElementById('joinForm') })"
  );
  if (landing.title !== 'Мои доски' || landing.cards < 1 || landing.templates !== 0 || !landing.create || !landing.join) {
    fail('dashboard: ' + JSON.stringify(landing));
  }
  await evalJs("window.__originalFetch = window.fetch; window.fetch = () => Promise.reject(new Error('Test unavailable')); document.getElementById('retryBoards').click()");
  await sleep(150);
  if (!(await evalJs("!document.getElementById('boardsError').hidden && document.getElementById('emptyState').hidden"))) fail('dashboard network error hidden');
  await evalJs("window.fetch = window.__originalFetch; document.getElementById('retryBoards').click()");
  await sleep(250);
  if (!(await evalJs("document.getElementById('boardsError').hidden && document.querySelectorAll('.board-card').length > 0"))) fail('dashboard retry failed');
  await sleep(300);
  if (jsErrors.length) fail('JS errors on landing:\n' + jsErrors.join('\n---\n'));

  console.log('E2E OK');
  process.exitCode = 0;
} catch (err) {
  console.error('E2E FAIL:', err.message);
  process.exitCode = 1;
} finally {
  try {
    cdp?.ws.close();
  } catch {}
  browser.kill();
  await sleep(500);
  if (path.dirname(path.resolve(USER_DIR)) === path.resolve(os.tmpdir()) && path.basename(USER_DIR).startsWith('online-board-browser-')) {
    try { fs.rmSync(USER_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  }
}
