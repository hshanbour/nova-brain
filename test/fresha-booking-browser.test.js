import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createFreshaBookingBrowser} from '../src/booking/fresha-booking-browser.js';
import {bookingHash} from '../src/booking/fresha-booking-policy.js';
const proposalId='fresha_proposal_'+'a'.repeat(40);
const q={proposalId,testOnly:true,action:'create',details:{date:'2026-12-04',time:'4:00 pm',start:'2026-12-04T16:00:00Z',service:'Haircut',barber:'Hamood'},authority:{kind:'isolated_owner_test',expiresAt:'2026-12-04T15:00:00Z'}};
async function cleanup(root){if(!resolve(root).startsWith(resolve(tmpdir()))||!root.includes('nova-booking-browser-'))throw Error('unsafe_test_cleanup');await rm(root,{recursive:true,force:true});}
test('pre-submit failure is blocked with stage evidence even if its snapshot also fails',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let saves=0,closed=false;
 const locator={first(){return this;},last(){return this;},async waitFor(){},async evaluateAll(){return ['calendar-event-booking-12345'];},async click(){const e=Error('locator.click timeout');e.name='TimeoutError';throw e;},async ariaSnapshot(){throw Error('snapshot timeout');}};
 const page={setDefaultTimeout(){},async goto(){},url(){return 'https://partners.fresha.com/calendar/drawer/new-appointment/?location_id=139805';},locator(){return locator;},getByRole(role,{name}={}){if(name==='Save')saves++;return locator;},async close(){closed=true;}};
 try{const browser=createFreshaBookingBrowser({root,context:{async newPage(){return page;}},verifyBusiness:async()=>true,clock:()=>Date.parse('2026-12-04T14:00:00Z')});const r=await browser.run('booking_commit',q);assert.equal(r.state,'blocked');assert.equal(r.reason,'provider_service_selection_needs_inspection');assert.equal(saves,0);assert.equal(closed,true);assert.equal(JSON.parse(await readFile(join(root,'booking-failure.json'),'utf8')).submissionRecorded,false);await assert.rejects(readFile(join(root,'booking-journal',proposalId+'.json')),{code:'ENOENT'});}finally{await cleanup(root);}
});
test('an uncertain journalled creation cannot submit again without an exact reference',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let pages=0;
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',proposalId+'.json'),JSON.stringify({proposalId,attempted:true,fingerprint:bookingHash({action:q.action,details:q.details,original:q.original})}));const browser=createFreshaBookingBrowser({root,context:{async newPage(){pages++;throw Error('must not open a new form');}},verifyBusiness:async()=>true});const r=await browser.run('booking_commit',q);assert.equal(r.state,'uncertain');assert.equal(r.reason,'creation_reference_requires_reconciliation');assert.equal(pages,0);}finally{await cleanup(root);}
});
