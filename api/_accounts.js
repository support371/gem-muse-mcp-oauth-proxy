// The owner manages one master secret; workers receive only account-scoped keys.
// Existing credentials remain valid for the same account during enrollment.
import crypto from 'node:crypto';
import { safeEqual } from './_lib.js';
export const accounts = ['1','2','3','4','5'];
export function accountId(value) {
  return typeof value === 'string' && accounts.includes(value) ? value : null;
}
function legacyValues(env) {
  return accounts.map(id => env[id === '1' ? 'RELAY_SECRET' : 'RELAY_SECRET_' + id] || '');
}
function legacySecret(account, env) {
  if (!accountId(account)) return '';
  const values = legacyValues(env);
  const secret = values[Number(account) - 1];
  if (!secret) return '';
  if (account !== '1' && (secret.length < 32 || values.some((v,i) => i !== Number(account)-1 && v === secret))) return '';
  return secret;
}
export function masterSecret(env = process.env) {
  const master = env.RELAY_MASTER_SECRET || '';
  if (master.length < 40 || master !== master.trim()) return '';
  // A worker or another service credential must never double as the master.
  if ([...legacyValues(env),env.BRIDGE_BEARER_TOKEN,env.OAUTH_ADMIN_PASSWORD,env.APPROVAL_ADMIN_TOKEN,env.KV_REST_API_TOKEN,env.KV_REST_API_READ_ONLY_TOKEN].some(v => v && safeEqual(v,master))) return '';
  return master;
}
export function masterAccounts(env = process.env) {
  if (!masterSecret(env)) return [];
  const ids = (env.RELAY_MASTER_ACCOUNTS || '').split(',').map(s => s.trim()).filter(Boolean);
  return ids.every(id => accountId(id)) ? [...new Set(ids)] : [];
}
export function derivedSecret(account, env = process.env) {
  if (!accountId(account) || !masterAccounts(env).includes(account)) return '';
  return crypto.createHmac('sha256',masterSecret(env)).update('gem-muse-relay/worker/v1/account/'+account).digest('base64url');
}
export function accountSecret(account, env = process.env) {
  return derivedSecret(account,env) || legacySecret(account,env);
}
export function workerAccount(headers, env = process.env, request = null) {
  const id = accountId(headers['x-muse-account'] === undefined ? '1' : headers['x-muse-account']);
  if (!id) return null;
  const supplied = headers['x-relay-secret'];
  if (typeof supplied === 'string' && supplied) {
    // Never accept the master credential itself on the worker endpoints.
    const root = masterSecret(env);
    if (root && safeEqual(root,supplied)) return null;
    const candidates = [legacySecret(id,env),derivedSecret(id,env)].filter(Boolean);
    return candidates.some(secret => safeEqual(secret,supplied)) ? id : null;
  }
  // Public-key worker authentication: the worker keeps its Ed25519 private
  // key; only its public key (RELAY_PUBLIC_KEY_<id>, base64url SPKI DER) is
  // configured here. Signature covers account, method, path and timestamp.
  const publicKey = env['RELAY_PUBLIC_KEY_' + id] || '';
  const timestamp = headers['x-relay-timestamp'];
  const signature = headers['x-relay-signature'];
  if (!publicKey || !request || typeof timestamp !== 'string' || typeof signature !== 'string') return null;
  if (!/^\d{10}$/.test(timestamp)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > 300) return null;
  const method = String(request.method || '').toUpperCase();
  const path = String(request.path || '').split('?')[0];
  if (!method || !path.startsWith('/relay/')) return null;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519') return null;
    const message = Buffer.from(['gem-muse-relay/worker-sign/v1', id, method, path, timestamp].join('\n'));
    return crypto.verify(null, message, key, Buffer.from(signature, 'base64url')) ? id : null;
  } catch {
    return null;
  }
}
export function scopedKey(key, account = '1') {
  if (!accountId(account)) throw new Error('Invalid account');
  return account === '1' ? key : 'relay:account:' + account + ':' + key.slice('relay:'.length);
}
