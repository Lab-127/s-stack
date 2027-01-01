import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test } from 'node:test';
import { numberIn, tidy } from '../src/forge.js';

test('finds the number when GitHub adds other text around the link', () => {
  const link = 'https://github.com/o/r/pull/12';
  assert.equal(numberIn(`Warning: 1 uncommitted change\n${link}\n\nCreating pull request for s/1 into main in o/r`), 12);
  assert.equal(numberIn('https://github.com/o/r/issues/7'), 7);
  assert.throws(() => numberIn('something went wrong'), /gave no number/);
});

test('nothing posted shows the home folder or the model servers', () => {
  assert.equal(tidy('no answer from https://big-mac.private.net:8443/v1', ['big-mac.private.net:8443']), 'no answer from https://model-server:8443/v1');
  assert.equal(tidy(`at ${homedir()}/Work/a.js and ${homedir()}/b`), 'at ~/Work/a.js and ~/b');
});
