import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brief, wanted } from '../chat/brief.js';

for (const call of ['/s-stack', 's-stack', 's stack', 'S stack', 'S-Stack', 's.stack', 'sstack', 'stk', '/stk', 'STK', 's stack,', 's-stack:']) {
  test(`"${call}" is the normal way`, () => assert.deepEqual(wanted(`${call} a shop page`), { hard: false, idea: 'a shop page' }));
}

for (const call of ['/s-stack-hard', 's-stack-hard', 's stack hard', 'S Stack Hard', 's-stack hard', 'stkh', '/stkh', 'stk hard', 's stack hard:']) {
  test(`"${call}" is the hard way`, () => assert.deepEqual(wanted(`${call} a shop page`), { hard: true, idea: 'a shop page' }));
}

for (const text of ['fix the shop page', 'explain this stack', 'we use s stack for that', 'stkx a', 'stacks of paper', 'css stack order', 's stacking']) {
  test(`"${text}" is an ordinary message`, () => assert.equal(wanted(text), undefined));
}

test('the idea keeps its own lines, and no idea is asked for', () => {
  assert.equal(wanted('stk a page\nwith a list').idea, 'a page\nwith a list');
  assert.match(brief(wanted('/s-stack')), /ask what it should be/);
  assert.match(brief(wanted('stkh a page')), /every piece as a hard one: a page/);
});

test('a message that another chat passes on in T3 Code works the same', () => {
  const note = '[T3 Code: the agent in T3 thread "a" sent this message, not the user.]\n\n';
  assert.deepEqual(wanted(`${note}stk a shop page`), { hard: false, idea: 'a shop page' });
  assert.equal(wanted(`${note}fix the shop page`), undefined);
});
