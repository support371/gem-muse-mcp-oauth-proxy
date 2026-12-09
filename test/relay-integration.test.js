import test from 'node:test';
import assert from 'node:assert/strict';
import inbox from '../api/relay-inbox.js';
import reply from '../api/relay-reply.js';
import outbox from '../api/relay-outbox.js';
import mcp from '../api/mcp.js';
import {signJwt} from '../api/_lib.js';

test('isolated relay end to end with fake Redis; no network', async () => {
  const env={RELAY_SECRET:'legacy',RELAY_SECRET_2:'a'.repeat(40),RELAY_SECRET_3:'b'.repeat(40),RELAY_SECRET_4:'',RELAY_SECRET_5:'',KV_REST_API_URL:'https://fake.invalid',KV_REST_API_TOKEN:'dummy',BRIDGE_BEARER_TOKEN:'dummy-test-token'};
  const oldEnv=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  const previous=globalThis.fetch;
  const lists=new Map(),sets=new Map(),hashes=new Map();
  globalThis.fetch=async (url,options)=>{
    assert.equal(url,'https://fake.invalid');
    const [cmd,key,...args]=JSON.parse(options.body);
    let result;
    if(cmd==='LPUSH'){const a=lists.get(key)||[];a.unshift(args[0]);lists.set(key,a);result=a.length}
    else if(cmd==='LRANGE')result=lists.get(key)||[];
    else if(cmd==='SMEMBERS')result=[...(sets.get(key)||[])];
    else if(cmd==='SADD'){const a=sets.get(key)||new Set();a.add(args[0]);sets.set(key,a);result=1}
    else if(cmd==='HGET')result=hashes.get(key)?.get(args[0])||null;
    else if(cmd==='HSET'||cmd==='HSETNX'){const h=hashes.get(key)||new Map();if(cmd==='HSETNX'&&h.has(args[0]))result=0;else{h.set(args[0],args[1]);hashes.set(key,h);result=1}}
    else throw Error('Unexpected fake KV command '+cmd);
    return new Response(JSON.stringify({result}),{status:200});
  };
  async function invoke(handler,method,headers,body){
    let status,data;
    await handler({method,headers,body},{writeHead(s){status=s},end(s){data=s?JSON.parse(s):null}});
    return {status,data};
  }
  const worker=(id,key)=>({'x-muse-account':id,'x-relay-secret':key});
  const rpc=async(name,args={})=>{
    const r=await invoke(mcp,'POST',{authorization:'Bearer '+signJwt({type:'access_token',client_id:'test'},60)}, {jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
    assert.equal(r.status,200);return JSON.parse(r.data.result.content[0].text);
  };
  try {
    const legacy=await rpc('muse_send_chat',{message:'legacy'});
    const two=await rpc('muse_send_account_chat',{account_id:'2',message:'two'});
    const three=await rpc('muse_send_account_chat',{account_id:'3',message:'three'});
    assert.equal(legacy.account_id,'1');assert.equal(two.account_id,'2');assert.equal(three.account_id,'3');
    assert.equal((await rpc('muse_send_account_chat',{account_id:'4',message:'blocked'})).status,'error');
    assert.equal((await rpc('muse_send_account_chat',{message:'missing target'})).status,'error');
    assert.equal((await rpc('muse_send_chat',{account_id:'2',message:'ambiguous'})).status,'error');
    const h2=worker('2',env.RELAY_SECRET_2),h3=worker('3',env.RELAY_SECRET_3);
    assert.deepEqual((await invoke(inbox,'GET',{'x-relay-secret':'legacy'})).data.messages.map(m=>m.id),[legacy.message_id]);
    assert.deepEqual((await invoke(inbox,'GET',h2)).data.messages.map(m=>m.id),[two.message_id]);
    assert.deepEqual((await invoke(inbox,'GET',h3)).data.messages.map(m=>m.id),[three.message_id]);
    assert.equal((await invoke(inbox,'GET',worker('3',env.RELAY_SECRET_2))).status,401);
    assert.equal((await invoke(reply,'POST',h2,{message_id:three.message_id,reply:'wrong'})).status,404);
    assert.equal((await invoke(reply,'POST',h2,{message_id:two.message_id,reply:'correct'})).status,200);
    assert.equal((await rpc('muse_check_account_reply',{account_id:'3',message_id:two.message_id})).status,'waiting');
    assert.equal((await rpc('muse_check_account_reply',{account_id:'2',message_id:two.message_id})).reply,'correct');
    assert.equal((await invoke(reply,'POST',h2,{message_id:two.message_id,reply:'overwrite'})).status,404);
    assert.equal((await invoke(inbox,'GET',h2)).data.messages.length,0);
    assert.equal((await invoke(outbox,'POST',h2,{message:'from two'})).status,200);
    assert.equal((await rpc('muse_check_account_outbox',{account_id:'3'})).status,'empty');
    assert.equal((await rpc('muse_check_account_outbox',{account_id:'2'})).messages[0].message,'from two');
    assert.equal((await rpc('muse_check_account_outbox',{account_id:'2'})).status,'empty');
  } finally {
    globalThis.fetch=previous;
    for(const [k,v] of Object.entries(oldEnv))if(v===undefined)delete process.env[k];else process.env[k]=v;
  }
});
