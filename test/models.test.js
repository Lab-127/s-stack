import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { width } from '../src/models.js';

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
