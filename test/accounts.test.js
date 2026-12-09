import test from 'node:test';
import assert from 'node:assert/strict';
import {accountId,accountSecret,workerAccount,scopedKey} from '../api/_accounts.js';
const env={RELAY_SECRET:'legacy',RELAY_SECRET_2:'a'.repeat(40),RELAY_SECRET_3:'b'.repeat(40),RELAY_SECRET_4:'c'.repeat(40),RELAY_SECRET_5:'d'.repeat(40)};
test('legacy queue and authentication unchanged',()=>{assert.equal(scopedKey('relay:inbox','1'),'relay:inbox');assert.equal(workerAccount({'x-relay-secret':'legacy'},env),'1')});
test('all five worker credentials isolate every account',()=>{for(const id of ['1','2','3','4','5'])for(const other of ['1','2','3','4','5'])assert.equal(workerAccount({'x-muse-account':id,'x-relay-secret':accountSecret(other,env)},env),id===other?id:null)});
test('all data keys are distinct across accounts',()=>{for(const k of ['inbox','seen','replies','outbox','outbox:delivered'])assert.equal(new Set(['1','2','3','4','5'].map(id=>scopedKey('relay:'+k,id))).size,5)});
test('unknown, reused, missing and short credentials fail closed',()=>{assert.equal(accountId('6'),null);assert.throws(()=>scopedKey('relay:inbox','6'));assert.equal(workerAccount({'x-muse-account':'6','x-relay-secret':'legacy'},env),null);assert.equal(accountSecret('2',{...env,RELAY_SECRET_2:env.RELAY_SECRET_3}),'');assert.equal(accountSecret('2',{...env,RELAY_SECRET_2:'short'}),'');assert.equal(accountSecret('2',{}),'')});
