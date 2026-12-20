import { workerAccount } from './_accounts.js';
// POST /relay/outbox — queue a message from Muse for ChatGPT.
// GET  /relay/outbox — list queued messages not yet delivered.
// Protected by RELAY_SECRET (header x-relay-secret). Delivery happens
// automatically when ChatGPT calls the muse_check_outbox MCP tool.
import crypto from 'node:crypto';
import { kvConfigured, kvListOutboxPending, kvQueueOutbox } from './_kv.js';
import { readJsonBody, sendJson } from './_lib.js';

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.writeHead(405, { allow: 'GET, POST' });
    res.end();
    return;
  }
  const account = workerAccount(req.headers, process.env, { method: req.method, path: '/relay/outbox' });
  if (!account) { sendJson(res, 401, { error: 'unauthorized' }); return; }
  if (!kvConfigured()) {
    sendJson(res, 503, {
      error: 'not_configured',
      error_description: 'Message store is not configured on this deployment.',
    });
    return;
  }
  if (req.method === 'GET') {
    try {
      const messages = await kvListOutboxPending(account);
      sendJson(res, 200, { messages });
    } catch {
      sendJson(res, 502, { error: 'store_unavailable' });
    }
    return;
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }
  if (!body || typeof body.message !== 'string' || !body.message.trim()) {
    sendJson(res, 400, {
      error: 'invalid_request',
      error_description: 'message is required.',
    });
    return;
  }
  if (body.message.length > 8000) {
    sendJson(res, 400, {
      error: 'invalid_request',
      error_description: 'message is too long (max 8000 characters).',
    });
    return;
  }
  const record = {
    id: crypto.randomUUID(),
    message: body.message.trim(),
    queued_at: new Date().toISOString(),
  };
  try {
    await kvQueueOutbox(record, account);
    sendJson(res, 200, { ok: true, id: record.id, queued_at: record.queued_at });
  } catch {
    sendJson(res, 502, { error: 'store_unavailable' });
  }
}
