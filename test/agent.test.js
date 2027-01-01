import assert from 'node:assert/strict';
import { test } from 'node:test';
import { counter, usage } from '../src/agent.js';

const after = (...steps) => {
  const total = counter();
  steps.forEach(([name, path], index) => {
    const input = name === 'bash' ? { command: path ?? `step ${index}` } : { path };
    usage(JSON.stringify({ message: { role: 'assistant', content: [{ type: 'toolCall', name, arguments: input }], usage: { input: 10, cacheRead: 5, output: 2 } } }), total);
  });
  return total;
};
const look = (count) => Array.from({ length: count }, () => ['bash']);

test('a model that keeps checking finished work is stopped', () => {
  assert.match(after(['edit', 'a.js'], ['write', 'a.test.js'], ...look(12)).stop, /still checking/);
  assert.equal(after(['edit', 'a.js'], ['write', 'a.test.js'], ...look(11)).stop, undefined);
});

test('a model that has not written its test yet may go on', () => {
  assert.equal(after(['edit', 'a.js'], ...look(20)).stop, undefined);
});

test('a model that repeats one command is stopped, unless it edits in between', () => {
  const same = ['bash', 'npm test'];
  assert.match(after(same, same, same, same).stop, /circles/);
  assert.equal(after(same, same, ['edit', 'a.js'], same, same).stop, undefined);
});

test('no attempt goes on for ever', () => {
  const total = after(...look(60));
  assert.match(total.stop, /too many/);
  assert.deepEqual([total.turns, total.read, total.wrote], [60, 900, 120]);
});
