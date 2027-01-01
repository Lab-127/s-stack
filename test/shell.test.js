import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { confined } from '../src/sandbox.js';
import { run } from '../src/shell.js';

test('a command that goes silent is stopped, one that keeps talking is not', async () => {
  const silent = await run('/bin/sh', ['-c', 'echo hi; sleep 30'], { quiet: 0.01 });
  assert.deepEqual([silent.ok, silent.timedOut, silent.out.trim()], [false, true, 'hi']);
  const talking = await run('/bin/sh', ['-c', 'for i in 1 2 3 4 5 6; do echo $i; sleep 0.2; done'], { quiet: 0.01 });
  assert.deepEqual([talking.ok, talking.timedOut], [true, false]);
});

test('nothing a job started is still running after it', async () => {
  if (process.env.S_CONFINED) return;
  mkdirSync(join(homedir(), '.s-stack', 'tests'), { recursive: true });
  const dir = mkdtempSync(join(homedir(), '.s-stack', 'tests', 'shell-'));
  const started = await confined(dir, join(dir, 'scratch'), process.execPath, ['-e', "require('node:child_process').spawn('/bin/sleep', ['47'], { detached: true, stdio: 'ignore' }).unref(); console.log('started')"]);
  assert.match(started.out, /started/);
  const { out } = await run('/bin/ps', ['-Eaxww', '-o', 'command=']);
  assert.equal(out.split('\n').some((row) => row.startsWith('/bin/sleep 47') && row.includes(dir)), false);
});
