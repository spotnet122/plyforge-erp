import test from 'node:test';
import assert from 'node:assert/strict';
import {FactoryStore,factoryStore} from '../src/services/factoryStore.js';
import {connect} from '../src/services/connect.js';
import {apiClient} from '../src/services/apiClient.js';
import {stateDelta} from '../src/utils/stateDelta.js';

test('incremental refresh applies only exact role/revision delta and falls back safely without replaying writes',async t=>{
 const local=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>null,removeItem(){}},configurable:true});
 t.after(()=>{if(local)Object.defineProperty(globalThis,'localStorage',local);else delete globalThis.localStorage;});
 const old=factoryStore.getState(),oldVersion=factoryStore.remoteVersion,oldInquiry=factoryStore.remoteInquiryRevision,oldProjection=factoryStore.remoteStateProjection;
 t.after(()=>{factoryStore.remoteInquiryRevision=oldInquiry;factoryStore.remoteStateProjection=oldProjection;factoryStore.applyRemoteState(old,oldVersion);});
 const before=new FactoryStore(null,{emptyOnInit:true}).getState();
 const after={...before,expenses:[{id:'a',title:'fixture',amount:5}],inquiries:[{id:'b',number:'INQ-101'}]};
 const meta={version:10,inquiryRevision:1,stateProjection:'owner-v1'};
 factoryStore.remoteInquiryRevision=meta.inquiryRevision;factoryStore.remoteStateProjection=meta.stateProjection;factoryStore.applyRemoteState(before,meta.version);
 const updates=[],disconnect=connect({id:'refresh-fixture'},x=>updates.push(x),{state:before,...meta});
 t.after(disconnect);
 let asks=[];
 t.mock.method(apiClient,'getFactoryState',async known=>{
  asks.push(known);
  if(asks.length===1)return {unchanged:true,...meta};
  if(asks.length===2)return {delta:stateDelta(before,after,{sparse:true}),baseVersion:10,baseInquiryRevision:1,version:11,inquiryRevision:2,stateProjection:'owner-v1'};
  if(asks.length===3)return {delta:stateDelta(before,after),baseVersion:9,baseInquiryRevision:1,version:12,inquiryRevision:3,stateProjection:'owner-v1'};
  return {state:after,version:12,inquiryRevision:3,stateProjection:'owner-v1'};
 });
 assert.equal(await disconnect.refresh(),true);assert.deepEqual(asks[0],meta);
 assert.equal(await disconnect.refresh(),true);assert.deepEqual(factoryStore.getState().expenses,after.expenses);assert.equal(factoryStore.remoteVersion,11);assert.equal(factoryStore.remoteInquiryRevision,2);
 assert.equal(await disconnect.refresh(),true);assert.deepEqual(asks[2],{version:11,inquiryRevision:2,stateProjection:'owner-v1'});assert.equal(asks[3],undefined);assert.equal(factoryStore.remoteVersion,12);
 assert.equal(updates.at(-1),null);
});
