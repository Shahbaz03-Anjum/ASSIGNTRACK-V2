
import net from 'node:net';
import { spawn } from 'node:child_process';

const ports = {
  api: 5000,
  frontend: 5173,
};

const isWindows = process.platform === 'win32';
const npmCommand = isWindows ? 'npm.cmd' : 'npm';

const running = (port) =>
  new Promise((resolve) => {
    const socket = net.createConnection({
      host: '127.0.0.1',
      port,
    });

    socket.setTimeout(1000);

    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });

    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });

const children = [];

const start = (label, args) => {
  console.log(`${label} is not running; starting it.`);

  const child = spawn(npmCommand, args, {
    stdio: 'inherit',
    shell: isWindows,
    env: process.env,
  });

  children.push(child);

  child.on('error', (error) => {
    console.error(`Failed to start ${label}:`, error.message);
  });

  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`${label} exited with code ${code}`);
    }
  });

  return child;
};

const apiRunning = await running(ports.api);
const frontendRunning = await running(ports.frontend);

if (apiRunning) {
  console.log(
    `AssignTrack API already running on http://localhost:${ports.api}`
  );
} else {
  start('API', ['run', 'server']);
}

if (frontendRunning) {
  console.log(
    `AssignTrack frontend already running on http://localhost:${ports.frontend}`
  );
} else {
  start('Frontend', ['run', 'dev']);
}

if (children.length === 0) {
  console.log(
    'AssignTrack is already running. No duplicate servers were started.'
  );
  process.exit(0);
}

const stop = () => {
  console.log('\nStopping AssignTrack servers...');

  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

await Promise.all(
  children.map(
    (child) =>
      new Promise((resolve) => {
        child.once('exit', resolve);
      })
  )
);