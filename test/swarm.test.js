import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { confined } from '../src/sandbox.js';
import { git } from '../src/shell.js';
import { report, spread, swarm } from '../src/swarm.js';

const seats = [...Array(4).fill('one/qwen'), ...Array(3).fill('two/qwen')];

const fresh = () => {
  mkdirSync(join(homedir(), '.s-stack', 'tests'), { recursive: true });
  return mkdtempSync(join(homedir(), '.s-stack', 'tests', 'swarm-'));
};

test('every thing is asked once, seven at a time, on both models', async () => {
  const home = fresh();
  const items = Array.from({ length: 30 }, (_, index) => `thing ${index}`);
  let now = 0;
  let most = 0;
  const used = new Set();
  const ask = async ({ prompt, model }) => {
    now += 1;
    most = Math.max(most, now);
    used.add(model);
    await new Promise((resolve) => setImmediate(resolve));
    now -= 1;
    return { text: `about ${/THING: (.+)/.exec(prompt)[1]}` };
  };
  const { answers, file } = await swarm({ question: 'why', items, seats, from: home, home, ask });
  assert.deepEqual(answers.map(({ text }) => text), items.map((item) => `about ${item}`));
  assert.equal(most, seats.length);
  assert.deepEqual([...used].sort(), ['one/qwen', 'two/qwen']);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).answers.length, 30);
});

test('a helper that gives no answer is tried on the other model, then named as failed', async () => {
  const home = fresh();
  const tried = [];
  const ask = async ({ prompt, model }) => {
    tried.push(model);
    return { text: prompt.includes('silent') || tried.length === 1 ? undefined : 'NOTHING' };
  };
  const result = await swarm({ question: 'why', items: ['first'], seats, from: home, home, ask });
  assert.deepEqual(tried, ['one/qwen', 'two/qwen']);
  assert.match(report(result), /1 asked, 0 with an answer, 1 with nothing to report, 0 failed/);
  const silent = await swarm({ question: 'why', items: ['silent'], seats, from: home, home, ask });
  assert.match(report(silent), /1 failed\.\nfailed: silent/);
});

test('helpers see unfinished work but not ignored files such as secrets', async () => {
  const home = fresh();
  const project = join(home, 'project');
  await git(undefined, 'init', '-q', project);
  writeFileSync(join(project, '.gitignore'), '.env\n');
  writeFileSync(join(project, '.env'), 'KEY=1');
  writeFileSync(join(project, 'new.js'), 'new');
  const seen = [];
  const ask = async ({ dir }) => {
    seen.push(existsSync(join(dir, 'new.js')), existsSync(join(dir, '.env')));
    return { text: 'ok' };
  };
  await swarm({ question: 'why', items: ['a'], seats, from: project, home, ask });
  assert.deepEqual(seen, [true, false]);
});

test('a folder or pattern becomes its files, anything else stays one thing', async () => {
  const project = join(fresh(), 'project');
  await git(undefined, 'init', '-q', project);
  mkdirSync(join(project, 'src'));
  for (const file of ['a.js', 'b.js', 'c.txt']) writeFileSync(join(project, 'src', file), file);
  assert.deepEqual(await spread(['src/'], project), ['src/a.js', 'src/b.js', 'src/c.txt']);
  assert.deepEqual(await spread(['src/*.js', 'src/a.js'], project), ['src/a.js', 'src/b.js']);
  assert.deepEqual(await spread(['price of tea', 'https://example.com'], project), ['price of tea', 'https://example.com']);
  assert.deepEqual(await spread(['x'], homedir()), ['x']);
});

test('a helper gets a command line only when there is a web link to read', async () => {
  const home = fresh();
  const given = [];
  const ask = async ({ web }) => {
    given.push(web);
    return { text: 'ok' };
  };
  await swarm({ question: 'why', items: ['a.js'], seats, from: home, home, ask });
  await swarm({ question: 'why', items: ['https://example.com/a'], seats, from: home, home, ask });
  assert.deepEqual(given, [false, true]);
});

test('a helper that only reads cannot change the project copy', async () => {
  if (process.env.S_CONFINED) return;
  const home = fresh();
  const dir = join(home, 'project');
  mkdirSync(dir);
  const touch = (path) => confined(dir, join(home, 'scratch'), '/usr/bin/touch', [path], { reading: true });
  assert.equal((await touch(join(dir, 'a'))).ok, false);
  assert.equal((await touch(join(home, 'scratch', 'a'))).ok, true);
});
