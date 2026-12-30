import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './localD1.js';
import { loadAuthoritativeFactoryState } from '../worker/factoryStateCache.js';
import { applyDelta } from '../src/utils/stateDelta.js';
import { searchFactoryRecords, recordFilters } from '../worker/factoryRecordSearch.js';

const init = async (env) => {
  const api = client(env);
  const r = await api('auth/setup', {name:'Fixture Owner',phone:'9000000001',password:crypto.randomUUID(), setupKey:env.SETUP_TOKEN});
  assert.equal(r.status,201);
  return api;
};
const query = base => 'factory/state?knownVersion='+base.version+'&knownInquiryRevision='+base.inquiryRevision+'&knownProjection='+base.stateProjection+'&deltaFormat=2';

test('authoritative conditional reads and incremental public/business sync avoid repeated full row reads', async () => {
  const env = makeEnv(); const api=await init(env);
  const p=env.DB.prepare;let scans=0;
  env.DB.prepare=function(sql){if(sql.includes('FROM factory_records ORDER BY'))scans++;return p(sql)};
  const initial = await api('factory/state'); const n=scans;
  const unchanged=await api(query(initial));assert.equal(unchanged.unchanged,true);assert.equal(unchanged.state,undefined);
  assert.equal(scans,n);
  const again = await api('factory/state');assert.deepEqual(again.state,initial.state); assert.equal(scans,n);
  assert.equal((await api('public/inquiries',{name:'Fixture buyer',phone:'9000000008',qty:4})).status,201);
  const leads=await api(query(initial)); assert.equal(leads.baseVersion,initial.version);assert.equal(leads.baseInquiryRevision,initial.inquiryRevision);
  assert.equal(leads.inquiryRevision,initial.inquiryRevision+1);assert.ok(leads.delta);
  const stateWithLead=applyDelta(initial.state,leads.delta);assert.equal(stateWithLead.inquiries.length,1);
  const saved = await api('factory/state',{expectedVersion:leads.version,inquiryRevision:leads.inquiryRevision,command:{name:'addExpense',args:[{title:'Fixture',amount:50}],id:crypto.randomUUID()},compact:true,deltaFormat:2},'PUT');
  assert.equal(saved.status,200,JSON.stringify(saved));
  const next=await api(query(leads));assert.equal(next.baseVersion,leads.version);assert.ok(next.delta);
  const patched=applyDelta(stateWithLead,next.delta);
  assert.deepEqual(patched,(await api('factory/state')).state);
  const mismatched=await api(query({...next,stateProjection:'operator-v1'}));assert.ok(mismatched.state);assert.equal(mismatched.unchanged,undefined);
  const missing=await api(query({...next,version:999}));assert.ok(missing.state);assert.equal(missing.delta,undefined);
  env.sql.close();
});

test('cached state cannot cross database identity or be mutated by consumers', async () => {
  const a=makeEnv();const b=makeEnv();const aa=await init(a),bb=await init(b);
  await aa('public/inquiries',{name:'Only in A',phone:'9000000071',qty:1});
  await bb('public/inquiries',{name:'Only in B',phone:'9000000072',qty:2});
  const sa=await loadAuthoritativeFactoryState(a.DB),sb=await loadAuthoritativeFactoryState(b.DB);
  assert.equal(sa.data.inquiries[0].name,'Only in A'); assert.equal(sb.data.inquiries[0].name,'Only in B');
  sa.data.inquiries[0].name='tampered'; sa.recordMap.clear();
  const newA=await loadAuthoritativeFactoryState(a.DB);
  assert.equal(newA.data.inquiries[0].name,'Only in A');assert.ok(newA.recordMap.size);
  a.sql.close();b.sql.close();
});

test('indexed register date queries preserve ordering, filters, page size and missing dates', async () => {
  const env=makeEnv(); const api=await init(env);
  const stmt=env.sql.prepare("INSERT INTO factory_records(collection,record_id,sort_index,data_json,updated_at) VALUES('bills',?,?,?,?)");
  env.sql.exec('BEGIN');
  const rows=[];
  for(let i=0;i<3500;i++){
    const record={id:'B'+i,billNumber:'REF-'+i,partyName:i%2?'Alpha':'Beta',status:i%2?'PAID':'DUE',billType:'GST',...(i%100===0?{}:{date:'2026-12-'+String(i%28+1).padStart(2,'0')})};
    rows.push(record);stmt.run(record.id,i,JSON.stringify(record),'');
  }
  env.sql.exec('COMMIT');
  // Capture the actual generated SQL and assert the query uses the partial index.
  const plans=[];const p=env.DB.prepare;env.DB.prepare=function(sql){
    const st=p(sql);
    if(!sql.includes('FROM factory_records WHERE'))return st;
    return {...st,bind(...args){plans.push(env.sql.prepare('EXPLAIN QUERY PLAN '+sql).all(...args));return st.bind(...args);}};
  };
  const filter=recordFilters(new URLSearchParams('kind=sales&from=2026-12-02&to=2026-12-23&status=PAID&party=alpha&page=2'));
  const result=await searchFactoryRecords(env.DB,filter);
  const expected=rows.filter(r=>r.date>='2026-12-02'&&r.date<='2026-12-23'&&r.status==='PAID').sort((a,b)=>b.date.localeCompare(a.date)||Number(a.id.slice(1))-Number(b.id.slice(1))).slice(50,101);
  assert.deepEqual(result.records.map(r=>r.reference),expected.slice(0,50).map(r=>r.billNumber));
  assert.equal(result.hasMore,expected.length>50);assert.equal(result.records.length,50);
  assert.ok(plans[0].some(r=>r.detail.includes('idx_factory_records_register_date')),JSON.stringify(plans));
  assert.ok(!plans[0].some(r=>r.detail.includes('TEMP B-TREE')),JSON.stringify(plans));
  assert.equal((await api('factory/records?kind=sales&page=1')).records.length,50);
  env.sql.close();
});

test('incremental GET honors operator projection even with an owner snapshot cached', async () => {
  const env=makeEnv(),owner=await init(env),operator=client(env);
  assert.equal((await owner('users',{name:'Operator',phone:'9000000002',password:'Temporary#987',role:'OPERATOR'})).status,201);
  await operator('auth/login',{identifier:'9000000002',password:'Temporary#987'});
  assert.equal((await operator('auth/change-password',{newPassword:'Operator#987'})).status,200);
  const ownerBase=await owner('factory/state');
  const operatorBase=await operator('factory/state');
  const changed=await owner('factory/state',{expectedVersion:ownerBase.version,command:{name:'saveCEOAction',args:[{title:'Private Fixture Strategy',owner:'Synthetic manager',dueDate:'2026-12-30',status:'OPEN'}],id:crypto.randomUUID()}},'PUT');
  assert.equal(changed.status,200,JSON.stringify(changed));
  const incremental=await operator(query(operatorBase));assert.equal(incremental.stateProjection,'operator-v1');
  assert.ok(incremental.delta);assert.ok(!JSON.stringify(incremental).includes('Private Fixture Strategy'));
  assert.deepEqual(applyDelta(operatorBase.state,incremental.delta),(await operator('factory/state')).state);
  const maliciousBase=await operator(query(ownerBase));assert.ok(maliciousBase.state);assert.ok(!JSON.stringify(maliciousBase).includes('Private Fixture Strategy'));
  env.sql.close();
});

test('cold row reconstruction retries if another business commit changes the authoritative head mid-read', async () => {
  const env=makeEnv(); const api=await init(env);const starting=await api('factory/state');
  let interleaved=false;
  const adapter={...env.DB,prepare(sql){
    const st=env.DB.prepare(sql);
    if(!sql.includes('FROM factory_records ORDER BY'))return st;
    return {...st,async all(){
      if(!interleaved){interleaved=true;const result=await api('factory/state',{expectedVersion:starting.version,
        command:{name:'addExpense',args:[{title:'Interleaved fixture',amount:30}],id:crypto.randomUUID()}},'PUT');
        assert.equal(result.status,200);}
      return st.all();
    }};
  }};
  const loaded=await loadAuthoritativeFactoryState(adapter);
  assert.equal(loaded.version,starting.version+1);assert.equal(loaded.data.expenses[0].title,'Interleaved fixture');
  env.sql.close();
});

test('health reports migration 0005 and detects absent register index', async () => {
 const env=makeEnv(),api=client(env);
 const ready=await api('health');assert.equal(ready.performanceSchema,5);assert.equal(ready.securitySchema,4);
 env.sql.exec('DROP INDEX idx_factory_records_register_date');
 assert.equal((await api('health')).status,503);
 env.sql.close();
});
