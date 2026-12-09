// POST /relay/reply — store Muse's reply to a queued chat message.
// Body: { message_id, reply }. Protected by RELAY_SECRET
// (header x-relay-secret). Used by the polling job after it answers.
import { kvConfigured, kvStoreReply } from './_kv.js';
import { authenticateRelayAccount, readJsonBody, sendJson } from './_lib.js';

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST' });
    res.end();
    return;
  }
  const account = authenticateRelayAccount(req, res);
  if (!account) return;
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }
  if (
    !body ||
    typeof body.message_id !== 'string' ||
    typeof body.reply !== 'string' ||
    !body.reply.trim()
  ) {
    sendJson(res, 400, {
      error: 'invalid_request',
      error_description: 'message_id and reply are required.',
    });
    return;
  }
  if (!kvConfigured()) {
    sendJson(res, 503, {
      error: 'not_configured',
      error_description: 'Message store is not configured on this deployment.',
    });
    return;
  }
  try {
    const stored = await kvStoreReply(body.message_id, body.reply.trim(), account);
    if (!stored) {
      sendJson(res, 404, { error: 'message_not_found' });
      return;
    }
    sendJson(res, 200, { ok: true });
  } catch {
    sendJson(res, 502, { error: 'store_unavailable' });
  }
}
