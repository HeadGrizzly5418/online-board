import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { WebSocket } from 'ws';
import http from 'node:http';
import { startServer } from './helpers.mjs';

let server;
const clients = new Set();
before(async () => { server = await startServer(); });
after(async () => {
  for (const client of clients) client.close();
  await server.stop();
});

async function connect(room) {
  const ws = new WebSocket(server.base.replace('http:', 'ws:') + '/ws?room=' + room);
  clients.add(ws);
  const messages = [];
  ws.on('message', data => messages.push(JSON.parse(data)));
  const wait = async predicate => {
    const deadline = Date.now() + 7000;
    while (Date.now() < deadline) {
      const index = messages.findIndex(predicate);
      if (index !== -1) return messages.splice(index, 1)[0];
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    throw new Error('WebSocket message timeout');
  };
  const init = await wait(message => message.t === 'init');
  return { ws, init, wait, send: message => ws.send(JSON.stringify(message)) };
}

const element = id => ({ id, type: 'rect', x: 0, y: 0, w: 120, h: 80, style: { stroke: '#2563eb', width: 2 } });

test('UTF-8 request bodies remain intact across chunks', async () => {
  const { id } = await new Promise((resolve, reject) => {
    const req = http.request(server.base + '/api/boards', { method: 'POST' }, res => {
      assert.equal(res.statusCode, 200);
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve(JSON.parse(text)));
    });
    req.on('error', reject);
    (async () => {
      for (const byte of Buffer.from(JSON.stringify({ name: 'Геометрия — сечения ∠' }))) {
        req.write(Buffer.from([byte]));
        await new Promise(resolve => setTimeout(resolve, 1));
      }
      req.end();
    })().catch(reject);
  });
  const { boards } = await (await fetch(server.base + '/api/boards?ids=' + id)).json();
  assert.equal(boards[0].name, 'Геометрия — сечения ∠');
});

test('simultaneous first connections share one room and durable acknowledgements', async () => {
  const [a, b] = await Promise.all([connect('concurrent-room'), connect('concurrent-room')]);
  a.send({ t: 'ops', id: 'batch-one', ops: [{ op: 'add', el: element('first') }] });
  const received = await b.wait(message => message.t === 'ops');
  assert.equal(received.ops[0].el.id, 'first');
  await a.wait(message => message.t === 'ack' && message.id === 'batch-one');
  const saved = JSON.parse(await readFile(path.join(server.dir, 'concurrent-room.json'), 'utf8'));
  assert.equal(saved.elements[0].id, 'first');
  assert.equal((await connect('concurrent-room')).init.state.elements[0].id, 'first');
});

test('replayed acknowledged batch cannot resurrect an element deleted by a peer', async () => {
  const a = await connect('dedup-room');
  const batch = { t: 'ops', id: 'original-batch', ops: [{ op: 'add', el: element('gone') }] };
  a.send(batch);
  await a.wait(message => message.t === 'ack');
  a.send({ t: 'ops', id: 'delete-batch', ops: [{ op: 'delete', id: 'gone' }] });
  await a.wait(message => message.t === 'ack' && message.id === 'delete-batch');
  a.send(batch);
  await a.wait(message => message.t === 'ack' && message.id === 'original-batch');
  assert.equal((await connect('dedup-room')).init.state.elements.length, 0);
  const saved = JSON.parse(await readFile(path.join(server.dir, 'dedup-room.json'), 'utf8'));
  assert.ok(saved.batches.includes('original-batch'));
});

test('failed disk write is retried; changes are acknowledged only after persistence', async () => {
  const client = await connect('retry-room');
  const blocker = path.join(server.dir, 'retry-room.json.tmp');
  await mkdir(blocker);
  client.send({ t: 'ops', id: 'retry-batch', ops: [{ op: 'add', el: element('recover') }] });
  await client.wait(message => message.t === 'save-error');
  await rm(blocker, { recursive: true });
  await client.wait(message => message.t === 'ack' && message.id === 'retry-batch');
  const saved = JSON.parse(await readFile(path.join(server.dir, 'retry-room.json'), 'utf8'));
  assert.equal(saved.elements[0].id, 'recover');
});

test('edits arriving during saves survive close and immediate re-entry', async () => {
  const client = await connect('reenter-room');
  for (let i = 0; i < 40; i++) client.send({ t: 'ops', id: 'save-' + i, ops: [{ op: 'add', el: element('item-' + i) }] });
  client.ws.close();
  const next = await connect('reenter-room');
  assert.equal(next.init.state.elements.length, 40);
  const { boards } = await (await fetch(server.base + '/api/boards?ids=reenter-room')).json();
  assert.equal(boards[0].elements, 40);
});

test('requested recent boards remain available beyond the global 30-board limit', async () => {
  for (let i = 0; i < 35; i++) {
    await writeFile(path.join(server.dir, `history-${i}.json`), JSON.stringify({ meta: { name: 'Доска ' + i }, updatedAt: i, elements: [] }));
  }
  const { boards } = await (await fetch(server.base + '/api/boards?ids=history-0,history-34')).json();
  assert.deepEqual(boards.map(board => board.id).sort(), ['history-0', 'history-34']);
});

test('malformed messages cannot corrupt or crash the shared board', async () => {
  const a = await connect('validation-room');
  a.send(null);
  a.send({ t: 'ops', ops: [null, { op: 'add', el: { id: 'bad', type: 'pen', x: 0, y: 0, points: ['broken'] } }, { op: 'add', el: { ...element('bad-coordinates'), x: 'wrong' } }] });
  a.send({ t: 'ops', id: 'valid-batch', ops: [{ op: 'add', el: element('valid') }] });
  await a.wait(message => message.t === 'ack');
  assert.deepEqual((await connect('validation-room')).init.state.elements.map(el => el.id), ['valid']);
  const response = await fetch(server.base + '/api/boards', { method: 'POST', body: 'null' });
  assert.equal(response.status, 400);
});

test('corrupt saved room is reported instead of being overwritten with an empty board', async () => {
  const file = path.join(server.dir, 'corrupt-room.json');
  await writeFile(file, '{damaged json');
  const ws = new WebSocket(server.base.replace('http:', 'ws:') + '/ws?room=corrupt-room');
  const code = await new Promise((resolve, reject) => {
    ws.on('close', resolve);
    ws.on('error', reject);
  });
  assert.equal(code, 1011);
  assert.equal(await readFile(file, 'utf8'), '{damaged json');
  assert.equal((await fetch(server.base + '/')).status, 200);
});
