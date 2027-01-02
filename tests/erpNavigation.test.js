import test from 'node:test';
import assert from 'node:assert/strict';
import {ERP_PATH,isERPPath,readERPRoute,routeSearch,nextERPRoute} from '../src/utils/erpNavigation.js';
test('ERP location defaults to dashboard and never enters the landing page during navigation',()=>{
 assert.deepEqual(readERPRoute('?app=1','OWNER'),{page:'dashboard',view:''});
 assert.equal(routeSearch('?app=1',{page:'production',view:'raw'},'OWNER'),'?app=1&page=production&view=raw');
 assert.equal(routeSearch('',{page:'stock',view:'history'},'OPERATOR'),'?app=1&page=stock&view=history');
 assert.equal(ERP_PATH,'/ssmerp');
 assert.equal(isERPPath('/ssmerp',''),true);
 assert.equal(isERPPath('/ssmerp/',''),true);
 assert.equal(isERPPath('/','?app=1'),true);
 assert.equal(isERPPath('/',''),false);
 assert.equal(routeSearch('?app=1',{page:'billing',view:'new'},'OWNER','/ssmerp'),'?page=billing&view=new&mode=GST');
});
test('tab, document mode, staff detail, analytics period round-trip through URL',()=>{
 const cases=[
 [{page:'billing',view:'new',mode:'NON_GST'},'OWNER'],
 [{page:'billing',view:'inquiries',mode:'QUOTE'},'OPERATOR'],
 [{page:'accounts',view:'staff',detail:'payroll'},'OWNER'],
 [{page:'settings',view:'backups'},'OWNER'],
 [{page:'insights',view:'analytics',period:'WEEKLY'},'OWNER'],
 [{page:'ops',view:'',period:'WEEKLY'},'OPERATOR']
 ];
 for(const [r,role] of cases)assert.deepEqual(readERPRoute(routeSearch('?app=1',r,role),role),r);
});
test('role and invalid query values are normalized without exposing owner pages',()=>{
 for (const page of ['settings','insights','__proto__','constructor','unknown']) assert.deepEqual(readERPRoute('?app=1&page='+page+'&view=backups','OPERATOR'),{page:'dashboard',view:''});
 assert.deepEqual(readERPRoute('?app=1&page=ops','OWNER'),{page:'dashboard',view:''});
 assert.deepEqual(readERPRoute('?app=1&page=billing&view=bogus&mode=bogus','OPERATOR'),{page:'billing',view:'new',mode:'GST'});
});
test('moving between sections uses correct defaults; changing a subtab preserves relevant route only',()=>{
 const src='?app=1&page=billing&view=quotes&mode=QUOTE';
 assert.deepEqual(nextERPRoute(src,{page:'accounts',view:'staff'},'OWNER'),{page:'accounts',view:'staff',detail:'haziri'});
 assert.deepEqual(nextERPRoute(src,{view:'new'},'OWNER'),{page:'billing',view:'new',mode:'QUOTE'});
 assert.deepEqual(nextERPRoute('?app=1&page=accounts&view=staff&detail=payroll',{view:'ca'},'OWNER'),{page:'accounts',view:'ca'});
 assert.equal(routeSearch(src,{page:'production',view:'suppliers'},'OWNER'),'?app=1&page=production&view=suppliers');
});
