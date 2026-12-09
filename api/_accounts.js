// Per-account relay credentials. Account 1 retains the legacy key.
import { safeEqual } from './_lib.js';
export const accounts = ['1','2','3','4','5'];
export function accountId(value) {
  return typeof value === 'string' && accounts.includes(value) ? value : null;
}
export function accountSecret(account, env = process.env) {
  if (!accountId(account)) return '';
  const values = accounts.map(id => env[id === '1' ? 'RELAY_SECRET' : 'RELAY_SECRET_' + id] || '');
  const secret = values[Number(account) - 1];
  if (!secret) return '';
  // Keep the existing account working; deny new accounts with reused keys.
  if (account !== '1' && (secret.length < 32 || values.some((v,i) => i !== Number(account)-1 && v === secret))) return '';
  return secret;
}
export function workerAccount(headers, env = process.env) {
  const id = accountId(headers['x-muse-account'] === undefined ? '1' : headers['x-muse-account']);
  const secret = accountSecret(id, env);
  return secret && typeof headers['x-relay-secret'] === 'string' && safeEqual(headers['x-relay-secret'],secret) ? id : null;
}
export function scopedKey(key, account = '1') {
  if (!accountId(account)) throw new Error('Invalid account');
  return account === '1' ? key : 'relay:account:' + account + ':' + key.slice('relay:'.length);
}
