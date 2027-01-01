import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide } from '../src/door.js';

const friends = ['model.example:8443'];
const at = (...list) => async () => list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

test('public sites are open', async () => {
  assert.equal(await decide('site.example', 443, friends, at('93.184.216.34')), '93.184.216.34');
  assert.equal(await decide('site.example', 80, friends, at('2606:4700::1111')), '2606:4700::1111');
});

for (const address of ['127.0.0.1', '10.0.0.5', '100.100.1.2', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', 'fd7a:115c:a1e0::1', 'fe80::1', '::ffff:192.168.1.1']) {
  test(`${address} is refused, whatever name leads to it`, async () => {
    await assert.rejects(decide('innocent.example', 443, friends, at(address)), /private network/);
    await assert.rejects(decide('innocent.example', 443, friends, at('93.184.216.34', address)), /private network/);
  });
}

test('only the web ports are open, except on the model servers', async () => {
  await assert.rejects(decide('site.example', 22, friends, at('93.184.216.34')), /port 22 is closed/);
  assert.equal(await decide('model.example', 8443, friends, at('100.100.0.1')), '100.100.0.1');
  await assert.rejects(decide('model.example', 443, friends, at('100.100.0.1')), /private network/);
});
