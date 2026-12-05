import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export async function startServer() {
  const dir = await mkdtemp(path.join(tmpdir(), 'online-board-test-'));
  const server = spawn(process.execPath, ['server.js'], {
    cwd: root, env: { ...process.env, PORT: '0', BOARD_DATA_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe']
  });
  let errors = '';
  server.stderr.on('data', chunk => { errors += chunk; });
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout: ' + errors)), 10000);
    server.once('error', reject);
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server stopped: ' + code + errors)); });
    server.stdout.on('data', chunk => {
      const port = String(chunk).match(/localhost:(\d+)/)?.[1];
      if (port) { clearTimeout(timer); resolve('http://127.0.0.1:' + port); }
    });
  });
  return {
    base, dir,
    async stop() {
      await new Promise(resolve => { server.once('exit', resolve); server.kill(); });
      // Only the unique temporary directory created above is removed.
      await rm(dir, { recursive: true, force: true });
    }
  };
}
