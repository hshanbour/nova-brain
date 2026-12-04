import test from 'node:test';
import assert from 'node:assert/strict';
import {readFreshaSelector,createFreshaBrowserOperations} from '../src/booking/fresha-browser-operations.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
test('actual selector shape uses accessible button names and sibling price text',()=>{
const snapshot=`- dialog:
  - button "Close Drawer"
  - button "Haircut (no beard trim )"
  - paragraph: Haircut (no beard trim )
  - paragraph: 25m
  - text: £20
  - button "Waxing"
  - paragraph: Waxing
  - paragraph: 5m
  - text: from £3`;
assert.deepEqual(readFreshaSelector(snapshot),[{name:'Haircut (no beard trim )',durationMinutes:25,priceGbp:20,priceFrom:false},{name:'Waxing',durationMinutes:5,priceGbp:3,priceFrom:true}]);
assert.deepEqual(readFreshaSelector('- list:\n  - listitem:\n    - button "Any team member"\n  - listitem:\n    - button "Hamood"\n    - text: Hamood',{team:true}),['Hamood']);
});

test('failed diagnostic snapshot cannot discard the original provider failure receipt',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-fresha-diagnostic-'));let closed=false;
 const locator={async click(){throw Error('original_read_failure');},last(){return this;},async ariaSnapshot(){throw Error('snapshot_failed');}};
 const page={setDefaultTimeout(){},setDefaultNavigationTimeout(){},async goto(){},url(){return'https://partners.fresha.com/calendar/new-appointment?location_id=139805';},getByRole(){return locator;},async close(){closed=true;}};
 try{
  const browser=createFreshaBrowserOperations({context:{async newPage(){return page;}},root,verifyBusiness:async()=>true});
  const result=await browser.run('availability',{date:'2026-12-04',service:'Haircut',barber:'Hamood'});
  assert.equal(result.state,'blocked');assert.equal(result.reason,'original_read_failure');assert.equal(closed,true);
 }finally{if(resolve(root).startsWith(resolve(tmpdir())+'\\nova-fresha-diagnostic-')||resolve(root).startsWith(resolve(tmpdir())+'/nova-fresha-diagnostic-'))await rm(root,{recursive:true,force:true});}
});
