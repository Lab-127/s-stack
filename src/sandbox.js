import { appendFileSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { freePorts, openDoor } from './door.js';
import { addresses } from './models.js';
import { run } from './shell.js';

const quote = (path) => JSON.stringify(path);

let door;

export function profile({ home, tools, dir, scratch, open, reading }) {
  return [
    '(version 1)',
    '(allow default)',
    `(deny file-read-data (subpath ${quote(home)}))`,
    '(deny file-read-data (subpath "/private/tmp"))',
    '(deny file-write*)',
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper"))',
    ...[...tools, dir, scratch].map((path) => `(allow file-read-data (subpath ${quote(path)}))`),
    ...(reading ? [scratch] : [dir, scratch]).map((path) => `(allow file-write* (subpath ${quote(path)}))`),
    '(deny network-outbound)',
    ...open.map((port) => `(allow network-outbound (remote ip "localhost:${port}"))`),
    ...[dir, scratch, '/private/var/run/mDNSResponder'].map((path) => `(allow network-outbound (remote unix-socket (subpath ${quote(path)})))`),
    '(deny lsopen)',
    '(deny appleevent-send)',
    '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.pasteboard.1"))',
  ].join('\n');
}

async function clearAway(scratch) {
  const { out } = await run('/bin/ps', ['-Eaxww', '-o', 'pid=,command=']);
  for (const row of out.split('\n').filter((line) => line.includes(` TMPDIR=${scratch} `))) {
    await run('/bin/kill', ['-9', row.trim().split(' ')[0]]);
  }
}

export async function confined(dir, scratch, command, args, { reading, ...options } = {}) {
  mkdirSync(scratch, { recursive: true });
  const home = realpathSync(homedir());
  const node = dirname(dirname(realpathSync(process.execPath)));
  const nested = Boolean(process.env.S_CONFINED);
  if (!nested) door ??= openDoor({ friends: addresses(), note: (visit) => appendFileSync(join(home, '.s-stack', 'visits.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...visit }) + '\n') });
  const exit = nested ? undefined : await door;
  const proxy = nested ? process.env.HTTPS_PROXY : `http://127.0.0.1:${exit}`;
  const env = {
    PATH: `${join(node, 'bin')}:${join(home, '.local/bin')}:/opt/homebrew/bin:/usr/bin:/bin`,
    HOME: realpathSync(scratch),
    TMPDIR: realpathSync(scratch),
    LANG: 'en_US.UTF-8',
    GIT_AUTHOR_NAME: 's-stack', GIT_AUTHOR_EMAIL: 's-stack@localhost',
    GIT_COMMITTER_NAME: 's-stack', GIT_COMMITTER_EMAIL: 's-stack@localhost',
    HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy,
    NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1', NODE_USE_ENV_PROXY: '1',
    S_CONFINED: '1',
    ...options.env,
  };
  if (nested) return run(command, args, { ...options, cwd: dir, env });
  const rules = profile({
    home, reading,
    open: [exit, ...await freePorts(reading)],
    tools: [node, join(home, '.local')],
    dir: realpathSync(dir),
    scratch: realpathSync(scratch),
  });
  const file = `${realpathSync(scratch)}.sb`;
  writeFileSync(file, rules);
  const result = await run('/usr/bin/sandbox-exec', ['-f', file, command, ...args], { ...options, cwd: dir, env });
  await clearAway(env.TMPDIR);
  return result;
}
