import { spawn } from 'node:child_process';

export function run(command, args, { cwd, env, minutes = 5, quiet = minutes, input, onLine } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: env ?? process.env, detached: true });
    let out = '';
    let pending = '';
    let timedOut = false;
    let silence;
    const stop = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    };
    const giveUp = () => {
      timedOut = true;
      stop();
    };
    const listen = () => {
      clearTimeout(silence);
      silence = setTimeout(giveUp, quiet * 60_000);
    };
    const timer = setTimeout(giveUp, minutes * 60_000);
    listen();
    const collect = (chunk) => {
      listen();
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
      clearTimeout(silence);
      resolve({ ok: false, code: -1, out: error.message, timedOut });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      clearTimeout(silence);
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
