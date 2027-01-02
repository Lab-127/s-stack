import { createInterface } from 'node:readline';
import { confined } from './sandbox.js';

const { S_HANDS_DIR: dir, S_HANDS_SCRATCH: scratch, S_HANDS_READING: reading } = process.env;
const LIMIT = 30_000;
const tool = {
  name: 'bash',
  description: 'Run a bash command in the project folder and read what it prints. It can use the public web, but only the files of this project. Each command starts fresh and has 5 minutes.',
  inputSchema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
};

async function answer(method, params) {
  if (method === 'initialize') return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'hands', version: '1' } };
  if (method === 'tools/list') return { tools: [tool] };
  if (method !== 'tools/call' || params.name !== tool.name) return undefined;
  const { ok, code, out, timedOut } = await confined(dir, scratch, '/bin/bash', ['-c', String(params.arguments?.command ?? '')], { reading: Boolean(reading), minutes: 5 });
  const text = out.length > LIMIT ? `${out.slice(0, LIMIT / 2)}\n[...]\n${out.slice(-LIMIT / 2)}` : out;
  return { content: [{ type: 'text', text: timedOut ? `${text}\nStopped after 5 minutes.` : ok ? text || '(no output)' : `${text}\nExit code ${code}` }], isError: !ok };
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params = {} } = JSON.parse(line);
  if (id === undefined) return;
  const result = await answer(method, params);
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Not here' } }) })}\n`);
}).on('close', () => process.exit(0));
