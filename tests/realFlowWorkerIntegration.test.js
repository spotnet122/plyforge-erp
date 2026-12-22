import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEnv,client} from './localD1.js';
import {SEED_FACTORY_DATA} from '../src/data/seedFactoryData.js';
import {todayISO} from '../src/utils/plywoodMath.js';
import {executeCommand} from '../worker/transactions.js';

test('public enquiry links only to a successful quotation; the public table and row store agree',async()=>{
 const env=makeEnv(),a=client(env),publicClient=client(env);
 const owner={name:'Test owner',phone:'9876543201',password:'GoodPassword#1',setupKey:env.SETUP_TOKEN};
 assert.equal((await a('auth/setup',owner)).status,201);
 const data=structuredClone(SEED_FACTORY_DATA);
 data.inquiries=[]; data.quotations=[];
 const party=data.parties[0]; party.phone='9876543202';
 env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(JSON.stringify(data));
 assert.equal((await publicClient('public/inquiries',{name:party.name,phone:party.phone,product:'Door',size:'8x4',qty:1})).status,201);
 const initial=await a('factory/state');
 const inq=initial.state.inquiries[0];
 const payload={sourceInquiryId:inq.id,partyId:party.id,date:todayISO(),items:[{productId:data.finishedProducts[0].id,qty:1,ratePerSqFt:100}],taxMode:'INTRA'};
 const send=(p,v)=>a('factory/state',{command:{name:'createQuotation',args:[p],id:crypto.randomUUID()},expectedVersion:v},'PUT');
 const bad=await send({...payload,items:[]},initial.version);
 assert.equal(bad.status,400);
 assert.equal((await a('factory/state')).state.inquiries[0].status,'NEW');
 assert.equal(env.sql.prepare('SELECT status FROM inquiries WHERE id=?').get(inq.id).status,'NEW');
 const success=await send(payload,initial.version);
 assert.equal(success.status,200,success.error);
 const after=await a('factory/state');
 const quote=after.state.quotations.find(q=>q.sourceInquiryId===inq.id);
 assert.ok(quote);
 assert.equal(after.state.inquiries.find(i=>i.id===inq.id).quotationId,quote.id);
 assert.equal(env.sql.prepare('SELECT status FROM inquiries WHERE id=?').get(inq.id).status,'QUOTED');
 assert.equal((await send(payload,after.version)).status,400);
 assert.equal((await a('factory/state')).version,after.version);
});

test('payroll correction settlement is restricted to owner',()=>{
 const cmd={id:crypto.randomUUID(),name:'settlePayrollCorrection',args:[{}]};
 assert.throws(()=>executeCommand(structuredClone(SEED_FACTORY_DATA),cmd,{id:'operator',role:'OPERATOR'}),/Only the owner/);
});
