import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { git } from '../src/shell.js';

const cli = join(import.meta.dirname, '..', 'src', 'cli.js');

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 's-check-'));
  const url = join(dir, 'remote.git');
  await git(undefined, 'init', '-q', '--bare', '-b', 'main', url);
  const seed = join(dir, 'seed');
  await git(undefined, 'clone', '-q', url, seed);
  await git(seed, 'checkout', '-q', '-b', 'main');
  writeFileSync(join(seed, 'keep.js'), 'export const x = 1;\n');
  await git(seed, 'add', '-A');
  await git(seed, 'commit', '-q', '-m', 'init');
  await git(seed, 'push', '-q', 'origin', 'main');
  return { dir, seed };
}

test('s check exits 0 and prints Clean. when there are no faults', async () => {
  const { seed } = await setup();
  writeFileSync(join(seed, 'src.js'), 'export const y = 2;\n');
  await git(seed, 'add', '-A');
  await git(seed, 'commit', '-q', '-m', 'work');
  const result = execFileSync(process.execPath, [cli, 'check'], { cwd: seed, encoding: 'utf8' });
  assert.equal(result.trim(), 'Clean.');
});

test('s check exits 1 and prints faults when bans fire on unstaged work', async () => {
  const { seed } = await setup();
  writeFileSync(join(seed, 'src.ts'), 'const x: any = 1;\n');
  const { status, stdout } = (() => {
    try {
      const out = execFileSync(process.execPath, [cli, 'check'], { cwd: seed, encoding: 'utf8' });
      return { status: 0, stdout: out };
    } catch (error) {
      return { status: error.status, stdout: error.stdout ?? '' };
    }
  })();
  assert.equal(status, 1);
  assert.match(stdout, /any/);
});

test('s check includes untracked files', async () => {
  const { seed } = await setup();
  writeFileSync(join(seed, 'scratch.ts'), 'const x: any = 1;\n');
  const { status, stdout } = (() => {
    try {
      const out = execFileSync(process.execPath, [cli, 'check'], { cwd: seed, encoding: 'utf8' });
      return { status: 0, stdout: out };
    } catch (error) {
      return { status: error.status, stdout: error.stdout ?? '' };
    }
  })();
  assert.equal(status, 1);
  assert.match(stdout, /scratch\.ts/);
});

test('s check finds untracked files when run from a subfolder', async () => {
  const { seed } = await setup();
  const sub = join(seed, 'src');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(sub);
  writeFileSync(join(seed, 'probe.ts'), 'const x: any = 1;\n');
  const { status, stdout } = (() => {
    try {
      const out = execFileSync(process.execPath, [cli, 'check'], { cwd: sub, encoding: 'utf8' });
      return { status: 0, stdout: out };
    } catch (error) {
      return { status: error.status, stdout: error.stdout ?? '' };
    }
  })();
  assert.equal(status, 1);
  assert.match(stdout, /probe\.ts/);
});

test('s check does not modify the index or files', async () => {
  const { seed } = await setup();
  writeFileSync(join(seed, 'src.js'), 'export const y = 2;\n');
  const before = await git(seed, 'status', '--porcelain');
  execFileSync(process.execPath, [cli, 'check'], { cwd: seed, encoding: 'utf8' });
  const after = await git(seed, 'status', '--porcelain');
  assert.equal(before, after);
});