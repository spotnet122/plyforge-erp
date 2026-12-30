import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEnv,client } from './localD1.js';
import { FactoryStore } from '../src/services/factoryStore.js';
import { applyDelta } from '../src/utils/stateDelta.js';
import { filterFactoryStateForUser } from '../worker/rbac.js';
import { executeCommand,saveCommand } from '../worker/transactions.js';
import { getFactoryHead,loadAuthoritativeFactoryState } from '../worker/factoryStateCache.js';
import { tryTargetedCommand,hasCanonicalTargetedState } from '../worker/targetedCommands.js';

const command=(name,...args)=>({name,args,id:crypto.randomUUID()});
const makeBody=(head,cmd,user,overrides={})=>({command:cmd,expectedVersion:head.version,inquiryRevision:head.inquiryRevision,
  compact:true,deltaFormat:2,stateProjection:user.role==='OWNER'?'owner-v1':'operator-v1',...overrides});

function fixture(){
 const s=new FactoryStore(null,{emptyOnInit:true});
 s.addFinishedProduct({name:'Fixture door',grade:'DOOR',doorType:'Flush',sheetStock:20,sqftPerSheet:21,sizeId:'7x3',prodCostPerSqFt:51,ratePerSqFt:90});
 const p=s.addParty({name:'Fixture buyer',phone:'9876543210'});
 const item={productId:s.data.finishedProducts[0].id,qty:1,ratePerSqFt:100};
 const q=s.createQuotation({partyId:p.id,items:[item]});
 const b=s.createBill({partyId:p.id,billType:'GST',items:[item]});
 s.createBill({partyId:p.id,billType:'NON_GST',items:[item]});
 s.createCreditNoteReturn({origBillId:b.id,returnQtyByProduct:{[item.productId]:1}});
 s.addExpense({title:'Existing expense',amount:20});
 assert.equal(q.billNumber,'QT-1');
 return s.getState();
}
async function initial(data,verified=true){
 const env=makeEnv(),api=client(env);
 assert.equal((await api('auth/setup',{name:'Fixture Owner',phone:'9000000001',password:crypto.randomUUID(),setupKey:env.SETUP_TOKEN})).status,201);
 const user=env.sql.prepare('SELECT id,name,role FROM users').get();
 const current=await loadAuthoritativeFactoryState(env.DB);
 const cmd=command('importBackupJSON',JSON.stringify(data));
 const next=executeCommand(current.data,cmd,user);
 assert.ok(hasCanonicalTargetedState(next));
 assert.equal(await saveCommand(env.DB,current,next,user,cmd,{validated:verified}),true);
 return {env,api,user};
}
async function full(f,cmd,user=f.user){
 const current=await loadAuthoritativeFactoryState(f.env.DB);
 const state=executeCommand(current.data,cmd,user);
 assert.equal(await saveCommand(f.env.DB,current,state,user,cmd,{validated:hasCanonicalTargetedState(state)}),true);
 return state;
}
async function targeted(f,cmd,user=f.user,overrides={}){
 const head=await getFactoryHead(f.env.DB);
 return tryTargetedCommand(f.env.DB,{head,user,body:makeBody(head,cmd,user,overrides)});
}
const rowSnapshot=env=>env.sql.prepare('SELECT collection,record_id,sort_index,data_json FROM factory_records ORDER BY collection,sort_index,record_id').all();

test('targeted expense, customer and rate writes match full validated state and indexed row order exactly',async()=>{
 const data=JSON.parse(JSON.stringify(fixture())),a=await initial(data),b=await initial(data);
 const preserved=Object.fromEntries(['bills','quotations','creditNotes','invoiceNumberHistory','quoteNumberHistory','creditNoteNumberHistory','settings'].map(k=>[k,data[k]]));
 for(const cmd of [command('addExpense',{title:'Sample power',amount:150.25}),command('addParty',{name:'New buyer',phone:'+91 98765 43211'}),command('updateFinishedRate',data.finishedProducts[0].id,135.25),command('updateFinishedRate',data.finishedProducts[0].id,155.5)]){
   const before=await loadAuthoritativeFactoryState(a.env.DB);
   const result=await targeted(a,cmd);
   if((before.version+1)%5===0){assert.equal(result,null);await full(a,cmd);}
   else {
     assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.body.writeMode,'targeted-rows');
     const final=await loadAuthoritativeFactoryState(a.env.DB);
     assert.deepEqual(applyDelta(before.data,result.body.delta),final.data);
     assert.equal(JSON.parse(final.raw).targetedV,1);
   }
   await full(b,cmd);
   const aa=await loadAuthoritativeFactoryState(a.env.DB),bb=await loadAuthoritativeFactoryState(b.env.DB);
   assert.deepEqual(aa.data,bb.data);
   assert.deepEqual(rowSnapshot(a.env),rowSnapshot(b.env));
   for(const [k,v] of Object.entries(preserved))assert.deepEqual(aa.data[k],v);
 }
 a.env.sql.close();b.env.sql.close();
});

test('proof, exact revision/projection, allowed command and checkpoint are mandatory; canonical invoice history checked',async()=>{
 const data=fixture(),f=await initial(data,false);
 assert.equal(await targeted(f,command('addExpense',{title:'No proof',amount:1})),null);
 const invalid=structuredClone(data);invalid.invoiceNumberHistory=[];invalid.settings.nextGstNum=1;
 assert.equal(hasCanonicalTargetedState(invalid),false);
 await full(f,command('addExpense',{title:'Canonical full',amount:2}));
 const expense=command('addExpense',{title:'New expense',amount:3});
 assert.equal(await targeted(f,expense,f.user,{stateProjection:'operator-v1'}),null);
 assert.equal(await targeted(f,expense,f.user,{inquiryRevision:999}),null);
 assert.equal(await targeted(f,expense,f.user,{deltaFormat:1}),null);
 assert.equal(await targeted(f,expense,f.user,{expectedVersion:1}),null);
 assert.equal(await targeted(f,command('createBill',{})),null);
 assert.equal((await targeted(f,expense)).status,200);
 assert.equal(await targeted(f,command('addExpense',{title:'Checkpoint',amount:4})),null);
 f.env.sql.close();
});

test('duplicate and invalid records retain existing business validations and receipt semantics',async()=>{
 const f=await initial(fixture()),head=await getFactoryHead(f.env.DB);
 for(const cmd of [command('addParty',{name:'Duplicate',phone:'+91 98765 43210'}),command('addExpense',{title:'Invalid',amount:-1}),command('updateFinishedRate','missing-id',5)]){
  const result=await targeted(f,cmd);
  assert.equal(result.status,400,JSON.stringify(result));assert.equal((await getFactoryHead(f.env.DB)).version,head.version);
 }
 const cmd=command('addExpense',{title:'Only once',amount:55}),body=makeBody(head,cmd,f.user);
 const first=await tryTargetedCommand(f.env.DB,{head,user:f.user,body});assert.equal(first.status,200);
 const latest=await getFactoryHead(f.env.DB);
 const replay=await tryTargetedCommand(f.env.DB,{head:latest,user:f.user,body});
 assert.equal(replay.status,200);assert.equal(replay.body.reload,true);assert.equal(replay.body.version,latest.version);
 assert.equal(f.env.sql.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE id=?").get('op:'+cmd.id).n,1);
 const other=await tryTargetedCommand(f.env.DB,{head:latest,user:{...f.user,id:'different-user'},body});
 assert.equal(other.status,409);
 f.env.sql.close();
});

test('targeted CAS has one winner and row-write error rolls back root, receipt and rows',async()=>{
 const f=await initial(fixture()),head=await getFactoryHead(f.env.DB);
 const cmds=[command('addExpense',{title:'Concurrent A',amount:1}),command('addExpense',{title:'Concurrent B',amount:2})];
 const results=await Promise.all(cmds.map(cmd=>tryTargetedCommand(f.env.DB,{head,user:f.user,body:makeBody(head,cmd,f.user)})));
 assert.equal(results.filter(x=>x?.status===200).length,1);
 assert.equal(results.filter(x=>x?.status===409).length,1);
 const before=await getFactoryHead(f.env.DB),rows=rowSnapshot(f.env);
 const cmd=command('addExpense',{title:'Rollback fixture',amount:3});
 f.env.sql.exec("CREATE TRIGGER fail_targeted BEFORE INSERT ON factory_records WHEN NEW.collection='expenses' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
 await assert.rejects(()=>tryTargetedCommand(f.env.DB,{head:before,user:f.user,body:makeBody(before,cmd,f.user)}),/synthetic failure/);
 assert.deepEqual(await getFactoryHead(f.env.DB),before);
 assert.deepEqual(rowSnapshot(f.env),rows);
 assert.equal(f.env.sql.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE id=?").get('op:'+cmd.id).n,0);
 f.env.sql.close();
});

test('operator receives projected rate only; targeted save never mutates invoice histories or public intake',async()=>{
 const data=fixture(),f=await initial(data),owner=f.user;
 const operator={id:'synthetic-operator',name:'Operator',role:'OPERATOR'};
 const start=await loadAuthoritativeFactoryState(f.env.DB);
 const cmd=command('updateFinishedRate',data.finishedProducts[0].id,500);
 const head=await getFactoryHead(f.env.DB);
 let injected=false;
 const originalBatch=f.env.DB.batch;
 f.env.DB.batch=async statements=>{
   f.env.DB.batch=originalBatch;
   const post=await f.api('public/inquiries',{name:'Concurrent lead',phone:'9000000123',qty:2});
   assert.equal(post.status,201);injected=true;
   return originalBatch(statements);
 };
 const response=await tryTargetedCommand(f.env.DB,{head,user:operator,body:makeBody(head,cmd,operator)});
 assert.equal(response.status,200,JSON.stringify(response));assert.equal(injected,true);
 assert.ok(!JSON.stringify(response.body.delta).includes('prodCostPerSqFt'));
 assert.equal(response.body.inquiryRevision,head.inquiryRevision);
 const final=await loadAuthoritativeFactoryState(f.env.DB);
 assert.equal(final.inquiryRevision,head.inquiryRevision+1);assert.equal(final.data.inquiries[0].name,'Concurrent lead');
 assert.equal(final.data.finishedProducts[0].prodCostPerSqFt,data.finishedProducts[0].prodCostPerSqFt);
 assert.deepEqual(final.data.invoiceNumberHistory,start.data.invoiceNumberHistory);
 const patched=applyDelta(filterFactoryStateForUser(start.data,operator),response.body.delta);
 assert.equal(patched.finishedProducts[0].ratePerSqFt,500);
 assert.deepEqual(patched.finishedProducts,filterFactoryStateForUser(final.data,operator).finishedProducts);
 assert.ok(owner.id);
 f.env.sql.close();
});

test('large expense register targeted append reads only index edge and writes exactly one new record',async()=>{
 const data=fixture();
 data.expenses=Array.from({length:5000},(_,i)=>({id:'expense-'+i,date:'2026-12-01',title:'Sample expense '+i,amount:i+1,category:'Factory Expense',mode:'Cash'}));
 const f=await initial(data);
 const head=await getFactoryHead(f.env.DB);
 const prepare=f.env.DB.prepare;let scans=0,edgeLookups=0;
 f.env.DB.prepare=sql=>{
  if(sql.includes('FROM factory_records ORDER BY'))scans++;
  if(sql.includes('AS first_sort'))edgeLookups++;
  return prepare(sql);
 };
 const cmd=command('addExpense',{title:'Indexed append',amount:40});
 const result=await tryTargetedCommand(f.env.DB,{head,user:f.user,body:makeBody(head,cmd,f.user)});
 assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.body.writeMode,'targeted-rows');
 assert.equal(scans,0);assert.equal(edgeLookups,1);
 assert.equal(f.env.sql.prepare("SELECT COUNT(*) AS n FROM factory_records WHERE collection='expenses'").get().n,5001);
 assert.equal(f.env.sql.prepare("SELECT record_id FROM factory_records WHERE collection='expenses' ORDER BY sort_index,record_id LIMIT 1").get().record_id,cmd.id+'-1');
 f.env.sql.close();
});
