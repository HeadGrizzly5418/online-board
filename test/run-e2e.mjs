import { spawn } from 'node:child_process';
import { startServer, root } from './helpers.mjs';

const server = await startServer();
try {
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['e2e.mjs'], {
      cwd: root, env: { ...process.env, BOARD_TEST_URL: server.base }, stdio: 'inherit'
    });
    child.once('error', reject);
    child.once('exit', resolve);
  });
  process.exitCode = code ?? 1;
} finally { await server.stop(); }
