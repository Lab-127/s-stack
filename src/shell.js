import { spawn } from 'node:child_process';

export function run(command, args, { cwd, env, minutes = 5, input, onLine } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: env ?? process.env, detached: true });
    let out = '';
    let pending = '';
    let timedOut = false;
    const stop = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, minutes * 60_000);
    const collect = (chunk) => {
      out = (out + chunk).slice(-4_000_000);
      if (!onLine) return;
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      lines.forEach((line) => onLine(line, stop));
    };
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, out: error.message, timedOut });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      stop();
      setImmediate(() => resolve({ ok: code === 0 && !timedOut, code, out, timedOut }));
    });
    child.stdin.end(input ?? '');
  });
}

export async function must(command, args, options) {
  const result = await run(command, args, options);
  if (!result.ok) throw new Error(`${command} ${args.join(' ')} failed (${result.code}): ${result.out.trim().slice(-1500)}`);
  return result.out.trim();
}

export const git = (cwd, ...args) => must('git', args, { cwd });
