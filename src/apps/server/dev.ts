import { spawn, type ChildProcess } from 'node:child_process';

const children: ChildProcess[] = [];

function start(command: string, args: string[]): ChildProcess {
  const child = spawn(command, args, { stdio: 'inherit' });
  children.push(child);
  child.on('exit', (code) => {
    if (code && code !== 0) shutdown(code);
  });
  return child;
}

function shutdown(code = 0): void {
  for (const child of children) child.kill('SIGTERM');
  process.exit(code);
}

start(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/apps/server/main.ts']);
start(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'web/vite.config.ts']);

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
