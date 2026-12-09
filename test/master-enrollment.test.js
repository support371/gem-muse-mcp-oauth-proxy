import test from 'node:test';
import assert from 'node:assert/strict';
import {accounts,masterSecret,masterAccounts,derivedSecret,accountSecret,workerAccount} from '../api/_accounts.js';
import enroll from '../api/relay-enroll.js';
const root='dummy-owner-master-for-tests-not-a-real-credential-1234';
const env={RELAY_MASTER_SECRET:root,RELAY_MASTER_ACCOUNTS:'1,2,3,4,5',RELAY_SECRET:'legacy',RELAY_SECRET_2:'x'.repeat(40)};
test('one root derives five distinct account-only credentials; root denied on worker routes',()=>{
 const keys=accounts.map(a=>derivedSecret(a,env));assert.equal(new Set(keys).size,5);
 for(const a of accounts){
  assert.equal(workerAccount({'x-muse-account':a,'x-relay-secret':root},env),null);
  for(const b of accounts)assert.equal(workerAccount({'x-muse-account':a,'x-relay-secret':derivedSecret(b,env)},env),a===b?a:null);
 }
 assert.equal(workerAccount({'x-relay-secret':'legacy'},env),'1');
 assert.equal(workerAccount({'x-muse-account':'2','x-relay-secret':env.RELAY_SECRET_2},env),'2');
 assert.equal(workerAccount({'x-muse-account':'3','x-relay-secret':env.RELAY_SECRET_2},env),null);
});
test('master mode fails closed without explicit valid opt-in and independent master',()=>{
 assert.deepEqual(masterAccounts({...env,RELAY_MASTER_ACCOUNTS:'2,6'}),[]);
 assert.equal(derivedSecret('3',{...env,RELAY_MASTER_ACCOUNTS:'2'}),'');
 assert.equal(accountSecret('3',{...env,RELAY_MASTER_ACCOUNTS:'2'}),'');
 assert.equal(masterSecret({...env,RELAY_SECRET_2:root}),'');
 assert.equal(masterSecret({...env,OAUTH_ADMIN_PASSWORD:root}),'');
 assert.equal(masterSecret({...env,RELAY_MASTER_SECRET:'short'}),'');
 assert.notEqual(derivedSecret('2',env),derivedSecret('2',{...env,RELAY_MASTER_SECRET:root+'rotated'}));
});
test('enrollment page denies invalid requests and reveals only selected scoped credential to owner',async()=>{
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
 Object.assign(process.env,env);
 async function call(method,body,origin='https://gem-muse-mcp-oauth-proxy.vercel.app'){
  let status,headers,html;
  await enroll({method,body,headers:{origin,'content-type':'application/x-www-form-urlencoded'}},{writeHead(s,h){status=s;headers=h},end(v){html=v}});
  return {status,headers,html};
 }
 try{
  const get=await call('GET');assert.equal(get.status,200);assert.ok(!get.html.includes(root));assert.ok(!get.html.includes(derivedSecret('2',env)));
  assert.equal((await call('POST',{account:'2',master:'wrong'})).status,401);
  assert.equal((await call('POST',{account:'2',master:root},'https://untrusted.invalid')).status,403);
  const good=await call('POST',{account:'2',master:root});assert.equal(good.status,200);
  assert.ok(good.html.includes(derivedSecret('2',env)));assert.ok(!good.html.includes(root));assert.ok(!good.html.includes(derivedSecret('1',env)));assert.ok(!good.html.includes(derivedSecret('3',env)));
  assert.match(good.headers['cache-control'],/no-store/);assert.equal(good.headers['referrer-policy'],'no-referrer');
  process.env.RELAY_MASTER_ACCOUNTS='2';
  assert.equal((await call('POST',{account:'3',master:root})).status,401);
  delete process.env.RELAY_MASTER_SECRET;
  assert.equal((await call('GET')).status,503);
 }finally{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v}
});
