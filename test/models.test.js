import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pick, providers, tries, width } from '../src/models.js';

test('how many jobs at once: this Mac decides, then the project, then 3', () => {
  const home = mkdtempSync(join(tmpdir(), 's-models-'));
  const before = process.env.HOME;
  process.env.HOME = home;
  mkdirSync(join(home, '.s-stack'));
  const save = (more) => writeFileSync(join(home, '.s-stack/models.json'), JSON.stringify({ builder: ['a/b'], judge: ['a/b'], swarm: {}, ...more }));
  try {
    save({ width: 6 });
    assert.equal(width({ width: 2 }), 6);
    save({});
    assert.deepEqual([width({ width: 2 }), width({})], [2, 3]);
  } finally {
    process.env.HOME = before;
    rmSync(home, { recursive: true, force: true });
  }
});

test('each stage picks its model: its own list, else the checker, and turns when asked', () => {
  const home = mkdtempSync(join(tmpdir(), 's-models-'));
  const before = process.env.HOME;
  process.env.HOME = home;
  mkdirSync(join(home, '.s-stack'));
  mkdirSync(join(home, '.pi/agent'), { recursive: true });
  writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { a: { baseUrl: 'http://a' }, c: { baseUrl: 'http://c' } } }));
  const save = (chosen) => writeFileSync(join(home, '.s-stack/models.json'), JSON.stringify(chosen));
  try {
    save({ builder: ['a/1', 'claude-code/opus'], judge: ['c/1'], hardJudge: ['a/2'], tries: { builder: 2, hard: 9 } });
    assert.deepEqual([0, 1, 2].map((attempt) => pick('builder', { attempt, number: 1 })), ['a/1', 'claude-code/opus', 'a/1']);
    assert.deepEqual(['hard', 'judge', 'hardJudge', 'hunter'].map((stage) => pick(stage)), ['c/1', 'c/1', 'a/2', 'c/1']);
    assert.deepEqual(tries(), { builder: 2, hard: 3 });
    assert.deepEqual(Object.keys(providers()), ['a', 'c']);
    save({ builder: ['a/1', 'a/2'], judge: ['c/1'], turns: { builder: true } });
    assert.deepEqual([4, 5].map((number) => pick('builder', { number })), ['a/1', 'a/2']);
    save({ builder: ['a/1'], judge: [] });
    assert.throws(() => pick('builder'), /one that checks/);
  } finally {
    process.env.HOME = before;
    rmSync(home, { recursive: true, force: true });
  }
});
