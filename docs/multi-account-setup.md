# Five-account Muse relay

The current Muse account remains account 1. Existing clients and its existing relay secret continue to use the original Redis keys. Accounts 2–5 are optional and isolated. No new account is active merely because its slot exists.

## Owner setup for each additional account

1. Generate a unique high-entropy relay secret (at least 32 characters). Store it in the proxy's protected environment as RELAY_SECRET_2, RELAY_SECRET_3, RELAY_SECRET_4, or RELAY_SECRET_5, matching the slot. Never paste secrets into chat, source control, or logs. Do not rotate RELAY_SECRET for account 1 as part of this migration.
2. Sign in to the intended Muse account and authorize its own supported polling/relay workflow. Configure the same slot number and secret in its protected credential storage. This step is account-specific; the proxy cannot sign in to Muse on the owner's behalf.
3. Have that account's polling client call the existing relay inbox, reply, and outbox endpoints using both x-relay-account (2, 3, 4, or 5) and x-relay-secret. Preserve the returned message ID when replying. The account-1 client can continue using only its existing x-relay-secret.
4. Refresh the existing ChatGPT plugin tool schema after the approved proxy deployment. Use muse_list_accounts to inspect credential configuration, then muse_send_chat with account_id and message. Use muse_check_reply with the same account_id and returned message_id. For outgoing messages from a Muse account, use muse_check_outbox with its account_id.
5. Send a harmless unique challenge to that slot, confirm that only the selected Muse account receives it, and confirm the reply arrives under the matching account and message ID. Do not mark the account verified until this test succeeds.

An unconfigured or invalid slot must fail rather than silently route to another account. Omitting account_id retains legacy account-1 behavior only for backward compatibility; new multi-account usage should always specify the intended account.

## Release gate

Run node --test test/muse-accounts.test.js, review authentication and queue isolation, test the new account against an isolated preview store, verify the existing account's legacy flow, then approve production rollout. Do not share production credentials with preview deployments or expose them in user-visible output. A configured secret is not evidence of live Muse delivery. Revoke an additional slot by removing its secret and redeploying; do not change account 1.

