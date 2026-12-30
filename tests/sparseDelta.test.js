import test from 'node:test';
import assert from 'node:assert/strict';
import {applyDelta,stateDelta} from '../src/utils/stateDelta.js';
const size=x=>Buffer.byteLength(JSON.stringify(x));
const makeRows=n=>Array.from({length:n},(_,i)=>({id:'row-'+i,amount:i+1,note:'Historical factory invoice '.repeat(5)}));
test('large distant record changes and a new bill transmit only changed rows',()=>{
  const before={bills:makeRows(10000),other:[]};
  const bills=before.bills.slice();
  bills[18]={...bills[18],paidAmount:5};
  bills[9980]={...bills[9980],paidAmount:23};
  bills.unshift({id:'new',amount:1});
  const after={...before,bills};
  const legacy=stateDelta(before,after), modern=stateDelta(before,after,{sparse:true});
  assert.deepEqual(applyDelta(before,legacy),after);
  assert.deepEqual(applyDelta(before,modern),after);
  assert.ok(size(modern)<size(legacy)/100);
  assert.equal(before.bills[18].paidAmount,undefined);
  console.log('Synthetic 10,000-record delta: legacy '+size(legacy)+' bytes, format 2 '+size(modern)+' bytes');
});
test('sparse attendance map avoids resending the entire history',()=>{
  const before={attendance:Object.fromEntries(makeRows(10000).map(r=>[r.id,r]))};
  const attendance={...before.attendance,'row-3':{id:'row-3',status:'P'},extra:{id:'extra',status:'A'}};
  delete attendance['row-9999'];
  const after={attendance}, modern=stateDelta(before,after,{sparse:true});
  assert.ok(size(modern)<size(stateDelta(before,after))/100);
  assert.deepEqual(applyDelta(before,modern),after);
});
test('inserts, deletes, replacements, reordering, non-ID arrays and old clients remain exact',()=>{
  const before={x:makeRows(100),y:[1,2,3,4,5,6],z:{a:1}};
  for(const x of [
    [...before.x.slice(0,4),{id:'new1'},...before.x.slice(5,40),{id:'new2'},...before.x.slice(41)],
    [...before.x].reverse(),[],[...before.x,{id:'extra'}],
    before.x.map((r,i)=>i%7===0?{...r,value:'changed'}:r)
  ]){
    const after={x,y:[0,2,3,4,5,7]};
    for (const sparse of [true,false]) assert.deepEqual(applyDelta(before,stateDelta(before,after,{sparse})),after);
  }
  assert.throws(()=>applyDelta(before,{set:[],splice:[],remove:[],multiSplice:[['x',[[2,4,[]],[3,1,[]]]]]}),/Reopen/);
});
