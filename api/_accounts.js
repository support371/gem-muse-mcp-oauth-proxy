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
export function workerAccount(headers, env = process.env) {
  const id = accountId(headers['x-muse-account'] === undefined ? '1' : headers['x-muse-account']);
  const supplied = headers['x-relay-secret'];
  if (!id || typeof supplied !== 'string') return null;
  // Never accept the master credential itself on the worker endpoints.
  const root = masterSecret(env);
  if (root && safeEqual(root,supplied)) return null;
  const candidates = [legacySecret(id,env),derivedSecret(id,env)].filter(Boolean);
  return candidates.some(secret => safeEqual(secret,supplied)) ? id : null;
}
export function scopedKey(key, account = '1') {
  if (!accountId(account)) throw new Error('Invalid account');
  return account === '1' ? key : 'relay:account:' + account + ':' + key.slice('relay:'.length);
}
