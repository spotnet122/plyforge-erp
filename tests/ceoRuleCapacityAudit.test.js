import test from 'node:test';
import assert from 'node:assert/strict';
import { capacityPlan } from '../src/utils/factoryCEO.js';
import { ceoRulesPatch, getCEORules, DECISION_RULE_KEYS } from '../src/utils/ceoRules.js';
import { makeEnv, client } from './localD1.js';

const scenario = {material:[{available:100,perUnit:2}],workers:2,hours:5,unitsPerWorkerHour:3,presses:1,pressHours:1,cycleMinutes:15,unitsPerCycle:10,plannedLossPct:10};

test('valid capacity preserves formulas; explicit zero is not missing, and invalid inputs cannot produce targets',()=>{
  assert.deepEqual(capacityPlan(scenario),{limits:{Material:50,Workforce:30,Press:40},missing:[],invalid:[],gross:30,bottlenecks:['Workforce'],accepted:27});
  for (const fields of [{workers:0},{hours:0},{presses:0},{pressHours:0}]) assert.equal(capacityPlan({...scenario,...fields}).gross,0);
  for (const fields of [
    {workers:2.5},{presses:1.5},{hours:25},{pressHours:24.01},{workers:-1},{hours:'Infinity'},
    {workers:true},{unitsPerCycle:2.5},{cycleMinutes:0},{plannedLossPct:101},{unitsPerWorkerHour:-1},
    {material:[{available:-1,perUnit:2}]},{material:[{available:1,perUnit:0}]},
  ]) {
    const plan=capacityPlan({...scenario,...fields});
    assert.equal(plan.gross,null, JSON.stringify(fields));
    assert.equal(plan.accepted,null);
    assert.ok(plan.invalid.length);
  }
  assert.equal(capacityPlan({...scenario,hours:''}).gross,null);
  assert.equal(capacityPlan({...scenario,plannedLossPct:''}).gross,30);
  assert.equal(capacityPlan({...scenario,plannedLossPct:''}).accepted,null);
  assert.equal(capacityPlan({...scenario,hours:'4.5',pressHours:'1.5'}).gross,27);
});
test('Decision rules securely persist across fresh owner login; invalid settings and operator writes change no state',async()=>{
  const env=makeEnv(), owner=client(env), operator=client(env);
  try {
    const password='GoodPassword#1';
    assert.equal((await owner('auth/setup',{name:'Test owner',phone:'9876543201',password,setupKey:env.SETUP_TOKEN})).status,201);
    assert.equal((await owner('users',{name:'Test operator',phone:'9876543202',password,role:'OPERATOR'})).status,201);
    assert.equal((await operator('auth/login',{identifier:'9876543202',password})).status,200);
    assert.equal((await operator('auth/change-password',{newPassword:password+'x'})).status,200);
    const initial=await owner('factory/state');
    const rules={leadDays:'7',bufferDays:'4',quoteDays:'12',creditDays:'45'};
    const patch=ceoRulesPatch(rules,DECISION_RULE_KEYS);
    assert.deepEqual(patch,{ceoLeadDays:7,ceoBufferDays:4,ceoQuoteDays:12,ceoCreditDays:45});
    const update=(api,expectedVersion,setting)=>api('factory/state',{expectedVersion,command:{name:'updateSettings',args:[setting],id:crypto.randomUUID()}},'PUT');
    const save=await update(owner,initial.version,patch);
    assert.equal(save.status,200,save.error);
    const fresh=client(env);
    assert.equal((await fresh('auth/login',{identifier:'9876543201',password})).status,200);
    const loaded=await fresh('factory/state');
    assert.deepEqual(getCEORules(loaded.state.settings),{targetMarginPct:12,leadDays:7,bufferDays:4,quoteDays:12,creditDays:45,deadStockDays:60,dieselSpikePct:10});
    for(const invalid of [{ceoLeadDays:-1},{ceoBufferDays:1.5},{ceoCreditDays:999999},{ceoQuoteDays:''},{ceoLeadDays:null},{ceoCreditDays:{}},{ceoTargetMarginPct:101}]) {
      const result=await update(fresh,loaded.version,invalid);
      assert.equal(result.status,400,JSON.stringify(invalid));
      assert.equal((await fresh('factory/state')).version,loaded.version);
    }
    assert.equal((await update(operator,loaded.version,{ceoLeadDays:1})).status,403);
    assert.doesNotMatch(JSON.stringify((await operator('factory/state')).state.settings),/ceoLeadDays|ceoCreditDays/);
    assert.equal((await fresh('factory/state')).state.settings.ceoLeadDays,7);
  } finally {env.sql.close();}
});
