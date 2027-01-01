import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeDiff } from '../src/bans.js';

const faults = (name, text, more = {}) => judgeDiff([{ name, status: 'changed', removed: 0, added: [{ line: 1, text }], ...more }]);

const refused = [
  ['app.jsx', `use${'Effect'}(() => load(), [])`],
  ['app.js', `/${'/'} adds two numbers`],
  ['app.js', `const x = 1; /${'/'} eslint-disable-line`],
  ['app.ts', `const x: ${'any'} = load()`],
  ['app.js', `try { go() } catch {${' '}}`],
  ['app.js', `go().catch(() => ${'null'})`],
  ['app.test.js', `test.${'skip'}('later', () => {})`],
  ['app.test.js', `assert.ok(${'true'})`],
  ['app.test.js', 'setTimeout(resolve, 500)'],
  ['app.test.js', 'await sleep(200)'],
  ['app.test.js', 'await delay(200)'],
  ['app.test.js', 'await wait(1000)'],
  ['app.test.js', 'page.waitForTimeout(300)'],
  ['tests/fixture.js', 'setTimeout(resolve, 500)'],
  ['package.json', '"test": "true"'],
  ['s.json', '"width": 99'],
  ['.github/workflows/x.yml', 'on: push'],
];

for (const [name, text] of refused) {
  test(`refuses ${text.trim()} in ${name}`, () => assert.equal(faults(name, text).length, 1));
}

const allowed = [
  ['app.js', "const home = 'https://example.com'"],
  ['app.js', `/${'/'} quirk: Safari fires resize twice`],
  ['app.js', 'catch (error) { report(error); throw error; }'],
  ['app.ts', 'const company: Company = load()'],
  ['app.js', "const effect = useEffects['rain']"],
  ['app.js', 'setTimeout(resolve, 500)'],
  ['app.js', 'await sleep(200)'],
  ['app.js', 'page.waitForTimeout(300)'],
  ['app.test.js', 'resetTimeout(300)'],
  ['app.test.js', 'await sleep(delay)'],
];

for (const [name, text] of allowed) {
  test(`allows ${text}`, () => assert.deepEqual(faults(name, text), []));
}

test('refuses new markdown and edits to old tests', () => {
  assert.equal(faults('NOTES.md', 'hello', { status: 'new' }).length, 1);
  assert.equal(faults('a.test.js', 'x()', { removed: 1 }).length, 1);
  const file = { name: 'a.test.js', status: 'changed', removed: 1, added: [] };
  assert.deepEqual(judgeDiff([file], { behaviourChange: true }), []);
});
