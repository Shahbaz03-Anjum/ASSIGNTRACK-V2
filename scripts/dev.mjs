import net from 'node:net';
import { spawn } from 'node:child_process';

const port = 5173;
const socket = net.createConnection({ host: '127.0.0.1', port });

socket.once('connect', () => {
  socket.destroy();
  console.log(`AssignTrack frontend is already running on http://localhost:${port}`);
  globalThis.process.exit(0);
});

socket.once('error', () => {
  const child = spawn(globalThis.process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env: globalThis.process.env });
  const stop = () => child.kill('SIGTERM');
  globalThis.process.on('SIGINT', stop);
  globalThis.process.on('SIGTERM', stop);
  child.on('exit', (code, signal) => globalThis.process.exit(code ?? (signal ? 1 : 0)));
});
