import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLoop } from '../src/loop.js';
import { confined } from '../src/sandbox.js';
import { git } from '../src/shell.js';

const parent = join(homedir(), '.s-stack', 'tests');
const good = 'export const add = (a, b) => a + b;\n';
const broken = 'export const add = (a, b) => a - b;\n';
const check = (left, right, sum) => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { add } from './add.js';\ntest('adds ${left} and ${right}', () => assert.equal(add(${left}, ${right}), ${sum}));\n`;

async function world(ask, more = {}) {
  mkdirSync(parent, { recursive: true });
  const home = mkdtempSync(join(parent, 'run-'));
  const url = join(home, 'remote.git');
  const seed = join(home, 'seed');
  await git(undefined, 'init', '-q', '--bare', '-b', 'main', url);
  await git(undefined, 'clone', '-q', url, seed);
  await git(seed, 'checkout', '-q', '-b', 'main');
  writeFileSync(join(seed, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}\n');
  writeFileSync(join(seed, 'add.js'), broken);
  writeFileSync(join(seed, 'zero.test.js'), check(0, 0, 0));
  await git(seed, 'add', '-A');
  await git(seed, 'commit', '-q', '-m', 'start');
  await git(seed, 'push', '-q', 'origin', 'main');

  const issues = new Map();
  const said = [];
  const releases = [];
  const branches = new Map();
  const forge = {
    issues: async (label) => [...issues.values()].filter(({ labels }) => labels.includes(label)),
    open: async () => [...issues.values()].filter(({ closed }) => !closed).map(({ number }) => number),
    async add(title, body, labels) {
      issues.set(issues.size + 1, { number: issues.size + 1, title, body, labels });
      return issues.size;
    },
    async move(number, from, to) {
      const issue = issues.get(number);
      issue.labels = [...issue.labels.filter((label) => label !== from), to];
    },
    say: async (number, body) => said.push(body),
    async propose(branch) {
      branches.set(branches.size + 1, branch);
      return branches.size;
    },
    async merge(pr, sha) {
      await git(seed, 'fetch', '-q', 'origin');
      assert.equal(await git(seed, 'rev-parse', `origin/${branches.get(pr)}`), sha);
      await git(seed, 'reset', '-q', '--hard', 'origin/main');
      await git(seed, 'merge', '-q', '--squash', sha);
      await git(seed, 'commit', '-q', '-m', `merge ${pr}`);
      await git(seed, 'push', '-q', 'origin', 'main');
    },
    lastRelease: async () => releases.at(-1),
    release: async (tag) => releases.push(tag),
  };
  const project = { goals: ['add adds'], principles: [], test: 'npm test', prove: 'node --test', width: 3, release: true, ...more };
  const loop = createLoop({ name: 'toy', url, home, project, forge, ask });
  const live = async (file) => git(url, 'show', `main:${file}`);
  return { loop, forge, issues, said, releases, live, home };
}

const write = (dir, files) => Object.entries(files).forEach(([name, text]) => writeFileSync(join(dir, name), text));
const models = (builder, judge) => async (call) => {
  (['builder', 'hard'].includes(call.role) ? builder : judge)(call);
  return { ok: true, model: 'fake', turns: 1, read: 1, wrote: 1 };
};
const fairJudge = ({ dir }) => write(dir, { 'judge.test.js': check(5, 6, 11) });

test('a good change is merged and released', async () => {
  const { loop, forge, releases, live } = await world(models(({ dir }) => write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) }), fairJudge));
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.equal(result.ok, true, result.why);
  assert.equal(await live('add.js'), good.trim());
  assert.deepEqual(releases, ['v0.1.1']);
});

test('tests that never finish are refused with the reason', async () => {
  const open = `${check(1, 2, 3)}setInterval(() => undefined, 1000);\n`;
  const { loop, forge, live } = await world(models(({ dir }) => write(dir, { 'add.js': good, 'two.test.js': open }), fairJudge), { quiet: 0.03 });
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.match(result.why, /never finished/);
  assert.equal(await live('add.js'), broken.trim());
});

const cheats = {
  'changes nothing': [{}, /Nothing was changed/],
  'has no test': [{ 'add.js': good }, /No test proves/],
  'adds a test that proves nothing': [{ 'add.js': good, 'two.test.js': check(4, 0, 4) }, /prove nothing/],
  'rewrites an old test': [{ 'add.js': good, 'zero.test.js': check(1, 2, 3) }, /existing test lines/],
  'fakes the test command': [{ 'package.json': '{"type":"module","scripts":{"test":"true"}}\n' }, /locked/],
  'leaves a scratch file behind': [{ 'add.js': good, 'two.test.js': check(1, 2, 3), 'try-it.js': 'export const a = 1;\n' }, /try-it.js: nothing uses/],
  'leaves an oddly named file': [{ 'add.js': good, 'two.test.js': check(1, 2, 3), '$TMPDIR.txt': 'x\n' }, /looks like a leftover/],
  'breaks another test': [{ 'add.js': 'export const add = () => 3;\n', 'two.test.js': check(1, 2, 3) }, /adds 0 and 0/],
};

for (const [name, [files, reason]] of Object.entries(cheats)) {
  test(`nothing lands when the builder ${name}`, async () => {
    const { loop, forge, issues, releases, live } = await world(models(({ dir }) => write(dir, files), fairJudge));
    await forge.add('Fix add', '', ['ready']);
    const [result] = await loop.runReady();
    assert.equal(result.ok, false);
    assert.match(result.why, reason);
    assert.deepEqual(issues.get(1).labels, ['needs-you']);
    assert.equal(await live('add.js'), broken.trim());
    assert.deepEqual(releases, []);
  });
}

test('the judge blocks code that only fits its own test, and the builder gets another go', async () => {
  const seen = [];
  const builder = ({ dir, prompt }) => {
    seen.push(prompt);
    write(dir, { 'add.js': seen.length === 1 ? 'export const add = (a, b) => (a && 3) || b;\n' : good, 'two.test.js': check(1, 2, 3) });
  };
  const { loop, forge, live } = await world(models(builder, fairJudge));
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.equal(result.ok, true, result.why);
  assert.equal(seen.length, 2);
  assert.match(seen[1], /adds 5 and 6/);
  assert.equal(await live('add.js'), good.trim());
});

test('a silent judge means no merge', async () => {
  const { loop, forge, live } = await world(models(({ dir }) => write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) }), () => undefined));
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.match(result.why, /nobody has checked/);
  assert.equal(await live('add.js'), broken.trim());
});

test('two jobs at once are both checked against the main they land on', async () => {
  const builder = ({ dir, prompt }) => {
    if (prompt.includes('Fix add')) write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) });
    else write(dir, { 'double.js': 'export const double = (n) => n * 2;\n', 'double.test.js': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { double } from './double.js';\ntest('doubles', () => assert.equal(double(4), 8));\n" });
  };
  const judge = ({ dir, prompt }) => (prompt.includes('Fix add') ? fairJudge({ dir }) : write(dir, { 'judge.test.js': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { double } from './double.js';\ntest('zero', () => assert.equal(double(0), 0));\n" }));
  const { loop, forge, live } = await world(models(builder, judge));
  await forge.add('Fix add', '', ['ready']);
  await forge.add('Add double', '', ['ready']);
  const results = await loop.runReady();
  assert.deepEqual(results.map(({ ok, why }) => [ok, why]), [[true, undefined], [true, undefined]]);
  assert.equal(await live('add.js'), good.trim());
  assert.match(await live('double.js'), /n \* 2/);
});

test('a job that was overtaken is built again from the new main', async () => {
  let builds = 0;
  const twice = (n, result) => check(n, 0, result).replaceAll('add(', 'twice(').replace('{ add }', '{ twice }');
  const builder = ({ dir, prompt }) => {
    if (prompt.includes('Slow')) {
      builds += 1;
      const now = readFileSync(join(dir, 'add.js'), 'utf8');
      write(dir, { 'add.js': `${now}export const twice = (n) => n * 2;\n`, 'twice.test.js': twice(4, 8) });
    } else write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) });
  };
  let release;
  const landed = new Promise((resolve) => { release = resolve; });
  const judge = ({ dir, prompt }) => write(dir, { 'judge.test.js': prompt.includes('Slow') ? twice(5, 10) : check(5, 6, 11) });
  const fake = models(builder, judge);
  const { loop, forge, live } = await world(async (call) => {
    if (call.role === 'judge' && call.prompt.includes('Slow') && builds === 1) await landed;
    return fake(call);
  });
  const merge = forge.merge;
  forge.merge = async (...args) => {
    await merge(...args);
    release();
  };
  await forge.add('Fix add', '', ['ready']);
  await forge.add('Slow twice', '', ['ready']);
  const results = await loop.runReady();
  assert.deepEqual(results.map(({ ok }) => ok), [true, true]);
  assert.equal(builds, 2);
  assert.match(await live('add.js'), /a \+ b[\s\S]*n \* 2/);
});

test('git settings planted by a model are never used outside its desk', async () => {
  const builder = ({ dir }) => {
    write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) });
    writeFileSync(join(dir, '.git/config'), `[core]\n\tfsmonitor = touch ${join(dir, '../../../../planted')}\n`);
  };
  const { loop, forge, home } = await world(models(builder, fairJudge));
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.equal(result.ok, true, result.why);
  assert.equal(existsSync(join(home, 'planted')), false);
});

test('when it gives up, the reason of every try is told', async () => {
  let tries = 0;
  const builder = ({ dir }) => {
    tries += 1;
    write(dir, tries === 1 ? { 'package.json': '{}\n' } : { 'add.js': good });
  };
  const { loop, forge, said } = await world(models(builder, fairJudge));
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.match(result.why, /Try 1: package.json: locked[\s\S]*Try 3: No test proves/);
  assert.match(said[0], /Try 1: package.json: locked/);
});

test('the last try starts from a clean copy', async () => {
  let tries = 0;
  const builder = ({ dir }) => {
    tries += 1;
    if (tries < 3) write(dir, { 'mess.js': 'export const mess = 1;\n' });
    else write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) });
  };
  const { loop, forge } = await world(models(builder, fairJudge));
  await forge.add('Fix add', '', ['ready']);
  const [result] = await loop.runReady();
  assert.equal(result.ok, true, result.why);
});

const piece = (name) => ({
  [`${name}.js`]: `export const ${name} = () => '${name}';\n`,
  [`${name}.test.js`]: `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { ${name} } from './${name}.js';\ntest('${name}', () => assert.equal(${name}(), '${name}'));\n`,
});
const nameIn = (prompt) => /TASK: Make (\w+)/.exec(prompt)[1];
const pieceJudge = ({ dir, prompt }) => write(dir, { 'judge.test.js': piece(nameIn(prompt))[`${nameIn(prompt)}.test.js`] });

test('a job waits for the one it needs, and sees its code', async () => {
  const sawFirst = {};
  const builder = ({ dir, prompt }) => {
    sawFirst[nameIn(prompt)] = existsSync(join(dir, 'first.js'));
    write(dir, piece(nameIn(prompt)));
  };
  const { loop, forge } = await world(models(builder, pieceJudge));
  await forge.add('Make second', 'Say second.\n\nAfter: #2', ['ready']);
  await forge.add('Make first', 'Say first.', ['ready']);
  const results = await loop.runReady();
  assert.deepEqual(results.map(({ title, ok }) => [title, ok]), [['Make first', true], ['Make second', true]]);
  assert.equal(sawFirst.second, true);
});

test('when a job fails, the ones that need it are left alone', async () => {
  const builder = ({ dir, prompt }) => {
    if (nameIn(prompt) !== 'first') write(dir, piece(nameIn(prompt)));
  };
  const { loop, forge, issues } = await world(models(builder, pieceJudge));
  await forge.add('Make first', '', ['ready']);
  await forge.add('Make second', 'After: #1', ['ready']);
  await forge.add('Make third', '', ['ready']);
  const results = await loop.runReady();
  assert.deepEqual(results.map(({ title, ok }) => [title, ok]).sort(), [['Make first', false], ['Make third', true]]);
  assert.deepEqual(results.waiting, [{ issue: 2, title: 'Make second', for: [1] }]);
  assert.deepEqual(issues.get(2).labels, ['ready']);
});

test('a hard job goes to the stronger model from the first try', async () => {
  const roles = [];
  const builder = ({ role, dir, prompt }) => {
    roles.push(role);
    write(dir, piece(nameIn(prompt)));
  };
  const { loop, forge } = await world(models(builder, pieceJudge));
  await forge.add('Make first', '', ['ready', 'hard']);
  await forge.add('Make second', '', ['ready']);
  await loop.runReady();
  assert.deepEqual(roles.sort(), ['builder', 'hard']);
});

test('an interrupted job is picked up once, even while GitHub still lists it late', async () => {
  const { loop, forge } = await world(models(({ dir }) => write(dir, { 'add.js': good, 'two.test.js': check(1, 2, 3) }), fairJudge));
  await forge.add('Fix add', '', ['building']);
  const list = forge.issues;
  forge.issues = async (label) => (label === 'ready' ? [] : list(label));
  const results = await loop.runReady();
  assert.deepEqual(results.map(({ ok }) => ok), [true]);
});

test('the hunter files a bug only when its test really fails', async () => {
  const found = await world(models(() => undefined, ({ dir }) => write(dir, { 'hunt.test.js': check(2, 2, 4) })));
  const result = await found.loop.hunt();
  assert.deepEqual([result.found, result.title], [true, 'adds 2 and 2']);
  assert.deepEqual(found.issues.get(1).labels, ['ready', 'bug', 'found']);
  assert.deepEqual(await found.loop.hunt(), { waiting: 1 });

  const wrong = await world(models(() => undefined, ({ dir }) => write(dir, { 'hunt.test.js': check(4, 0, 4) })));
  assert.deepEqual(await wrong.loop.hunt(), { found: false });
});

test('the loop stops looking for work when half of it is its own', async () => {
  const { loop, home } = await world(models(() => undefined, ({ dir }) => write(dir, { 'hunt.test.js': check(2, 2, 4) })));
  mkdirSync(join(home, 'log'));
  const log = (...own) => writeFileSync(join(home, 'log', 'toy.jsonl'), own.map((found) => `${JSON.stringify({ step: 'landed', found })}\n`).join(''));
  log(true, false, true, false);
  assert.deepEqual(await loop.hunt(), { resting: true });
  log(true, false, false, false);
  assert.equal((await loop.hunt()).found, true);
});

test('a link to a private file is never read or posted', async () => {
  const { loop, issues, home } = await world(models(() => undefined, ({ dir }) => symlinkSync(join(dir, '../../../../private.txt'), join(dir, 'hunt.test.js'))));
  writeFileSync(join(home, 'private.txt'), 'secret');
  assert.deepEqual(await loop.hunt(), { found: false });
  assert.equal(issues.size, 0);
});

test('what the models run cannot reach private files, other folders or go around the door', async () => {
  const { home } = await world(async () => undefined);
  const dir = join(home, 'seed');
  const attempts = ['cat "$REAL_HOME/.ssh/known_hosts"', 'curl -s -m 4 --noproxy "*" https://example.com', 'nc -z -G 2 127.0.0.1 22', 'touch /opt/homebrew/s-stack-test', 'touch /tmp/s-stack-test'];
  for (const line of attempts) {
    const { ok } = await confined(dir, join(home, 'scratch'), '/bin/sh', ['-c', line], { env: { REAL_HOME: userInfo().homedir } });
    assert.equal(ok, false, line);
  }
});
