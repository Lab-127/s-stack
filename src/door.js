import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { BlockList, connect } from 'node:net';
import { run } from './shell.js';

const own = new BlockList();
for (const [range, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) own.addSubnet(range, bits, 'ipv4');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

export function isPublic({ address, family }) {
  return family === 4 ? !own.check(address, 'ipv4') : publicV6.check(address, 'ipv6') && !address.startsWith('2002:') && !address.startsWith('64:ff9b:');
}

export async function decide(host, port, friends, resolve = (name) => lookup(name, { all: true })) {
  const found = await resolve(host);
  if (friends.includes(`${host}:${port}`)) return found[0].address;
  if (![80, 443].includes(port)) throw new Error(`port ${port} is closed`);
  if (!found.length || !found.every(isPublic)) throw new Error(`${host} is on the private network`);
  return found[0].address;
}

export async function openDoor({ friends, note = () => undefined }) {
  const visit = async (host, port) => {
    try {
      const address = await decide(host, port, friends);
      note({ host, port, ok: true });
      return address;
    } catch (error) {
      note({ host, port, ok: false, why: error.message });
      throw error;
    }
  };
  const server = createServer((_, reply) => reply.writeHead(403).end('s-stack: use https\n'));
  server.on('connect', async (incoming, socket, first) => {
    socket.on('error', () => socket.destroy());
    try {
      const { hostname, port } = new URL(`http://${incoming.url}`);
      const to = Number(port || 80);
      const host = await visit(hostname, to);
      const onward = connect({ host, port: to }, () => {
        socket.write('HTTP/1.1 200 OK\r\n\r\n');
        onward.write(first);
        onward.pipe(socket).pipe(onward);
      });
      onward.on('error', () => socket.destroy());
      socket.on('close', () => onward.destroy());
    } catch (error) {
      socket.end(`HTTP/1.1 403 Forbidden\r\n\r\ns-stack: ${error.message}\n`);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  server.unref();
  return server.address().port;
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const usual = [[3000, 3099], [4000, 4099], [5100, 5199], [8000, 8099], [49152, 65535]];

export async function freePorts(few = Boolean(process.env.S_FEW_PORTS)) {
  const { out } = await run('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fn']);
  const busy = new Set([...out.matchAll(/:(\d+)$/gm)].map(([, port]) => Number(port)));
  return (few ? usual.slice(0, 1) : usual).flatMap(([from, to]) => range(from, to)).filter((port) => !busy.has(port));
}
