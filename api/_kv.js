import { scopedKey } from './_accounts.js';
// Minimal client for the Upstash Redis REST API (Vercel KV).
// Connection values are added automatically when a KV database is linked
// to the project. No secret value is ever logged or returned.
export function kvConfigured() {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}

async function kvCommand(...args) {
  const base = (process.env.KV_REST_API_URL || '').replace(/\/$/, '');
  const token = process.env.KV_REST_API_TOKEN || '';
  const res = await fetch(base, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('KV request failed with status ' + res.status);
  const data = await res.json();
  if (data.error) throw new Error('KV error: ' + data.error);
  return data.result;
}

const INBOX_KEY = 'relay:inbox';
const SEEN_KEY = 'relay:seen';
const REPLIES_KEY = 'relay:replies';

export async function kvStoreMessage(record, account = '1') {
  await kvCommand('LPUSH', scopedKey(INBOX_KEY, account), JSON.stringify(record));
}

// Messages queued by ChatGPT that have not been answered yet.
export async function kvListPending(account = '1') {
  const [items, seen] = await Promise.all([
    kvCommand('LRANGE', scopedKey(INBOX_KEY, account), '0', '-1'),
    kvCommand('SMEMBERS', scopedKey(SEEN_KEY, account)),
  ]);
  const seenSet = new Set(Array.isArray(seen) ? seen : []);
  return (Array.isArray(items) ? items : [])
    .map((raw) => {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })
    .filter((m) => m && m.id && !seenSet.has(m.id));
}

export async function kvStoreReply(messageId, reply, account = '1') {
  if (account !== '1') {
    const pending = await kvListPending(account);
    if (!pending.some(m => m.id === messageId)) return false;
  }
  const record = { reply, replied_at: new Date().toISOString() };
  if (account === '1') await kvCommand('HSET', scopedKey(REPLIES_KEY, account), messageId, JSON.stringify(record));
  else if (!(await kvCommand('HSETNX', scopedKey(REPLIES_KEY, account), messageId, JSON.stringify(record)))) return false;
  await kvCommand('SADD', scopedKey(SEEN_KEY, account), messageId);
  return true;
}

export async function kvGetReply(messageId, account = '1') {
  const raw = await kvCommand('HGET', scopedKey(REPLIES_KEY, account), messageId);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const OUTBOX_KEY = 'relay:outbox';
const OUTBOX_DELIVERED_KEY = 'relay:outbox:delivered';

// Outbox: messages Muse queues for ChatGPT, delivered automatically the
// next time ChatGPT calls muse_check_outbox.
export async function kvQueueOutbox(record, account = '1') {
  await kvCommand('LPUSH', scopedKey(OUTBOX_KEY, account), JSON.stringify(record));
}

export async function kvListOutboxPending(account = '1') {
  const [items, delivered] = await Promise.all([
    kvCommand('LRANGE', scopedKey(OUTBOX_KEY, account), '0', '-1'),
    kvCommand('SMEMBERS', scopedKey(OUTBOX_DELIVERED_KEY, account)),
  ]);
  const deliveredSet = new Set(Array.isArray(delivered) ? delivered : []);
  return (Array.isArray(items) ? items : [])
    .map((raw) => {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })
    .filter((m) => m && m.id && !deliveredSet.has(m.id))
    .reverse();
}

export async function kvMarkOutboxDelivered(ids, account = '1') {
  for (const id of ids) {
    await kvCommand('SADD', scopedKey(OUTBOX_DELIVERED_KEY, account), id);
  }
}
