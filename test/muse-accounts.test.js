import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMuseAccount, museAccountSecret, authenticateRelayAccount } from '../api/_lib.js';
import { kvStoreMessage, kvListPending, kvStoreReply, kvGetReply, kvQueueOutbox, kvListOutboxPending, kvMarkOutboxDelivered } from '../api/_kv.js';

test('Muse routing isolates account credentials, queues and replies', async () => {
  const keys = ['RELAY_SECRET','RELAY_SECRET_2','RELAY_SECRET_3','RELAY_SECRET_4','RELAY_SECRET_5','KV_REST_API_URL','KV_REST_API_TOKEN'];
  const previous = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const oldFetch = globalThis.fetch;
  const store = new Map();
  const commands = [];
  const list = key => { if (!store.has(key)) store.set(key, []); return store.get(key); };
  const set = key => { if (!store.has(key)) store.set(key, new Set()); return store.get(key); };
  const hash = key => { if (!store.has(key)) store.set(key, new Map()); return store.get(key); };
  try {
    for (const k of keys) delete process.env[k];
    process.env.RELAY_SECRET = 'legacy-test-only';
    process.env.RELAY_SECRET_2 = '2'.repeat(40);
    process.env.RELAY_SECRET_3 = '3'.repeat(40);
    process.env.RELAY_SECRET_4 = '4'.repeat(40);
    process.env.RELAY_SECRET_5 = '5'.repeat(40);
    process.env.KV_REST_API_URL = 'https://mock.invalid';
    process.env.KV_REST_API_TOKEN = 'test-only';
    globalThis.fetch = async (_url, options) => {
      const [cmd, key, ...args] = JSON.parse(options.body);
      commands.push([cmd,key]);
      let result;
      switch(cmd) {
        case 'LPUSH': result = list(key).unshift(args[0]); break;
        case 'LRANGE': result = [...list(key)]; break;
        case 'SMEMBERS': result = [...set(key)]; break;
        case 'SADD': set(key).add(args[0]); result = 1; break;
        case 'HSETNX': result = hash(key).has(args[0]) ? 0 : (hash(key).set(args[0],args[1]),1); break;
        case 'HGET': result = hash(key).get(args[0]) ?? null; break;
        default: throw new Error('Unexpected command: ' + cmd);
      }
      return { ok: true, json: async () => ({result}) };
    };
    function auth(headers) {
      const res = { status: 0, writeHead(status) { this.status = status; }, end() {} };
      return { account: authenticateRelayAccount({ headers },res), status: res.status };
    }
    assert.equal(normalizeMuseAccount(undefined),'1');
    for (const invalid of ['0','6','01',2,null,[]]) assert.equal(normalizeMuseAccount(invalid),null);
    assert.equal(auth({'x-relay-secret':process.env.RELAY_SECRET}).account,'1');
    for(const account of ['1','2','3','4','5']) {
      const secret = account === '1' ? process.env.RELAY_SECRET : process.env['RELAY_SECRET_'+account];
      assert.equal(auth({'x-relay-account':account,'x-relay-secret':secret}).account,account);
      for(const other of ['1','2','3','4','5'].filter(x=>x!==account)) {
        assert.equal(auth({'x-relay-account':other,'x-relay-secret':secret}).status,401);
      }
      await kvStoreMessage({id:'msg-'+account,message:'account '+account},account);
      await kvQueueOutbox({id:'out-'+account,message:'out '+account},account);
    }
    assert.equal(auth({'x-relay-account':'6','x-relay-secret':process.env.RELAY_SECRET}).status,401);
    delete process.env.RELAY_SECRET_5;
    assert.equal(museAccountSecret('5'),'');
    process.env.RELAY_SECRET_5=process.env.RELAY_SECRET_2;
    assert.equal(museAccountSecret('5'),'');
    assert.equal(museAccountSecret('2'),'');
    process.env.RELAY_SECRET_5='5'.repeat(40);
    for(const account of ['1','2','3','4','5']) {
      assert.deepEqual((await kvListPending(account)).map(x=>x.id),['msg-'+account]);
      assert.deepEqual((await kvListOutboxPending(account)).map(x=>x.id),['out-'+account]);
      const other=account==='1'?'2':'1';
      assert.equal(await kvStoreReply('msg-'+other,'wrong',account),false);
      assert.equal(await kvGetReply('msg-'+other,account),null);
      assert.equal(await kvStoreReply('msg-'+account,'reply '+account,account),true);
      await kvStoreReply('msg-'+account,'duplicate',account);
      assert.equal((await kvGetReply('msg-'+account,account)).reply,'reply '+account);
      assert.deepEqual(await kvListPending(account),[]);
      await kvMarkOutboxDelivered(['out-'+account],account);
      assert.deepEqual(await kvListOutboxPending(account),[]);
    }
    await kvStoreMessage({id:'legacy-default',message:'legacy'});
    assert.deepEqual((await kvListPending()).map(x=>x.id),['legacy-default']);
    assert.ok(commands.some(([cmd,key])=>cmd==='LPUSH'&&key==='relay:inbox'));
    assert.ok(commands.some(([cmd,key])=>cmd==='LPUSH'&&key==='relay:account:2:inbox'));
  } finally {
    globalThis.fetch=oldFetch;
    for (const k of keys) {
      if (previous[k]===undefined) delete process.env[k]; else process.env[k]=previous[k];
    }
  }
});
