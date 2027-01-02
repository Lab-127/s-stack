import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { counter, step } from '../src/agent.js';
import { flags, reader } from '../src/claude.js';

const base = { model: 'claude-code/opus', system: 'S', dir: '/d', scratch: '/s' };
const after = (list, name) => list[list.indexOf(name) + 1];

test('Claude gets no shell of its own, no settings, and only our hands', () => {
  const build = flags(base);
  for (const flag of ['--restricted', '--strict-mcp-config', '--no-session-persistence']) assert.ok(build.includes(flag), flag);
  assert.equal(after(build, '--model'), 'opus');
  assert.ok(!after(build, '--tools').includes('Bash'));
  assert.match(after(build, '--allowedTools'), /Edit.*mcp__hands__bash/);
  const look = flags({ ...base, reading: true });
  assert.equal(after(look, '--allowedTools'), 'Read,Glob,Grep');
  assert.equal(after(look, '--mcp-config'), '{"mcpServers":{}}');
  assert.match(after(flags({ ...base, reading: true, web: true }), '--mcp-config'), /S_HANDS_READING/);
});

test('one reply in several parts is one turn, and edits, loops and errors are seen', () => {
  const total = counter();
  const hear = reader((part) => step(total, part));
  const say = (id, content) => hear(JSON.stringify({ type: 'assistant', message: { id, content, usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } } }));
  hear('Warning: not JSON');
  say('a', [{ type: 'text', text: 'Hi' }]);
  say('a', [{ type: 'tool_use', name: 'Write', input: { file_path: '/d/x.test.js' } }]);
  assert.deepEqual([total.turns, total.read, total.tested], [1, 15, true]);
  for (const id of ['b', 'c', 'd', 'e']) say(id, [{ type: 'tool_use', name: 'mcp__hands__bash', input: { command: 'ls' } }]);
  assert.equal(total.stop, 'going in circles');
  hear(JSON.stringify({ type: 'result', is_error: false, usage: { output_tokens: 99 } }));
  assert.equal(total.wrote, 99);
  hear(JSON.stringify({ type: 'result', is_error: true, result: 'Limit reached' }));
  assert.equal(total.error, 'Limit reached');
});

test('the hands run a command inside the wall', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 's-hands-')));
  const dir = join(root, 'desk');
  mkdirSync(dir);
  writeFileSync(join(root, 'secret'), 'x');
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/hands.js', import.meta.url))], { env: { ...process.env, S_HANDS_DIR: dir, S_HANDS_SCRATCH: join(root, 'scratch') }, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const { id, result, error } = JSON.parse(line);
    waiting.get(id)(result ?? error);
  });
  let last = 0;
  const ask = (method, params) => new Promise((done) => {
    last += 1;
    waiting.set(last, done);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: last, method, params })}\n`);
  });
  const bash = (command) => ask('tools/call', { name: 'bash', arguments: { command } });
  try {
    assert.equal((await ask('initialize', { protocolVersion: '2025-06-18' })).protocolVersion, '2025-06-18');
    assert.deepEqual((await ask('tools/list', {})).tools.map(({ name }) => name), ['bash']);
    assert.equal((await bash('echo hi > made.txt && cat made.txt')).content[0].text, 'hi\n');
    assert.equal((await bash(`echo no > ${join(root, 'outside')}`)).isError, true);
    assert.equal((await bash('exit 3')).content[0].text, '\nExit code 3');
    assert.equal((await ask('nope', {})).message, 'Not here');
  } finally {
    child.kill();
    rmSync(root, { recursive: true, force: true });
  }
});
