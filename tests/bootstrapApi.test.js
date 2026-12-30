import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEnv,client} from './localD1.js';
import {SEED_FACTORY_DATA} from '../src/data/seedFactoryData.js';
import {buildDashboardBootstrap} from '../worker/dashboardBootstrap.js';
test('authenticated dashboard bootstrap equals business summary and exposes no owner records to operator',async()=>{
  const env=makeEnv(),owner=client(env),operator=client(env),guest=client(env);
  try {
    assert.equal((await guest('factory/bootstrap')).status,401);
    assert.equal((await owner('auth/setup',{name:'Fixture Owner',phone:'9000000001',password:'OwnerGood#1',setupKey:env.SETUP_TOKEN})).status,201);
    assert.equal((await owner('users',{name:'Fixture Operator',phone:'9000000002',password:'TempGood#1',role:'OPERATOR'})).status,201);
    assert.equal((await operator('auth/login',{identifier:'9000000002',password:'TempGood#1'})).status,200);
    assert.equal((await operator('auth/change-password',{newPassword:'OperatorGood#1'})).status,200);
    const data=structuredClone(SEED_FACTORY_DATA);
    data.settings.accountNo='PRIVATE_BANK_ACCOUNT';
    data.finishedProducts[0].prodCostPerSqFt=1234567;
    data.ceoActions=[{id:'s',title:'PRIVATE_FIXTURE_ACTION',owner:'Manager',dueDate:'2026-12-30',status:'OPEN'}];
    env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(JSON.stringify(data));
    const ob=await owner('factory/bootstrap'),pb=await operator('factory/bootstrap');
    const of=await owner('factory/state'),pf=await operator('factory/state');
    assert.equal(ob.status,200);assert.equal(pb.status,200);
    assert.equal(ob.version,of.version);assert.equal(pb.version,pf.version);
    assert.equal(ob.stateProjection,'owner-v1');assert.equal(pb.stateProjection,'operator-v1');
    assert.deepEqual(ob.dashboard,buildDashboardBootstrap(of.state,{role:'OWNER'},ob.dashboard.today).dashboard);
    assert.deepEqual(pb.dashboard,buildDashboardBootstrap(pf.state,{role:'OPERATOR'},pb.dashboard.today).dashboard);
    assert.equal(pb.briefing,null);assert.ok(ob.briefing);
    assert.equal(pb.state,undefined);assert.equal(ob.state,undefined);
    assert.doesNotMatch(JSON.stringify(pb),/PRIVATE_BANK_ACCOUNT|PRIVATE_FIXTURE_ACTION|1234567|prodCostPerSqFt|grandTotal|accountNo/);
    assert.ok(Buffer.byteLength(JSON.stringify(pb))<Buffer.byteLength(JSON.stringify(pf))/3);
    const saved=await owner('factory/state',{expectedVersion:of.version,command:{name:'addExpense',args:[{title:'Fixture expense',amount:10}],id:crypto.randomUUID()}},'PUT');
    assert.equal(saved.status,200,saved.error);
    const latest=await owner('factory/bootstrap');assert.equal(latest.version,ob.version+1);
    assert.equal(latest.dashboard.stats.totalExpenses,ob.dashboard.stats.totalExpenses+10);
  } finally {env.sql.close();}
});
