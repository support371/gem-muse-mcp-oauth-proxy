import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { workerAccount } from '../api/_accounts.js';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
const env = { RELAY_PUBLIC_KEY_2: spki, RELAY_SECRET: 'legacy-secret-value' };
function signed(id, method, path, ts = String(Math.floor(Date.now() / 1000))) {
  const message = Buffer.from(['gem-muse-relay/worker-sign/v1', id, method, path, ts].join('\n'));
  const signature = crypto.sign(null, message, privateKey).toString('base64url');
  return { 'x-muse-account': id, 'x-relay-timestamp': ts, 'x-relay-signature': signature };
}
test('signed Account 2 request authenticates only for its account, method and path', () => {
  const h = signed('2', 'GET', '/relay/inbox');
  assert.equal(workerAccount(h, env, { method: 'GET', path: '/relay/inbox' }), '2');
  assert.equal(workerAccount(h, env, { method: 'POST', path: '/relay/outbox' }), null);
  assert.equal(workerAccount({ ...h, 'x-muse-account': '1' }, env, { method: 'GET', path: '/relay/inbox' }), null);
  assert.equal(workerAccount({ ...h, 'x-muse-account': '3' }, env, { method: 'GET', path: '/relay/inbox' }), null);
});
test('stale timestamp and missing public key fail closed; legacy secret unchanged', () => {
  const stale = signed('2', 'GET', '/relay/inbox', String(Math.floor(Date.now() / 1000) - 3600));
  assert.equal(workerAccount(stale, env, { method: 'GET', path: '/relay/inbox' }), null);
  const h = signed('2', 'GET', '/relay/inbox');
  assert.equal(workerAccount(h, {}, { method: 'GET', path: '/relay/inbox' }), null);
  assert.equal(workerAccount({ 'x-relay-secret': 'legacy-secret-value' }, env), '1');
});
