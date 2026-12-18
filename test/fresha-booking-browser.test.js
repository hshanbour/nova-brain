import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createFreshaBookingBrowser,appointmentSummaryPattern,hasAppointmentSummary,waitForCustomerCalendar,verifyCancellationControls,openCustomerServicePicker,readCreationCandidate} from '../src/booking/fresha-booking-browser.js';
import {bookingHash} from '../src/booking/fresha-booking-policy.js';
const proposalId='fresha_proposal_'+'a'.repeat(40);
for(const ambiguous of [false,true])test('post-save reference lookup refreshes the exact day and waits for new calendar evidence: '+ambiguous,async()=>{
 let url='https://partners.fresha.com/calendar?date=2026-12-07&location_id=139805',reads=0,pauses=0;
 const old=['calendar-event-booking-12345'],loc={first(){return this;},async waitFor(){},async evaluateAll(){reads++;return reads===1?old:[...old,'calendar-event-booking-67890',...(ambiguous?['calendar-event-booking-67891']:[])];}};
 const page={async goto(value){url=value;},url:()=>url,getByRole(role,{name}){assert.equal(name,'Add');return loc;},locator:()=>loc};
 const action=readCreationCandidate(page,{details:{date:'2026-12-19'},beforeIds:old},{pause:async()=>pauses++,attempts:3});
 if(ambiguous)await assert.rejects(action,/creation_reference_requires_reconciliation/);else assert.equal(await action,'67890');
 assert.equal(new URL(url).searchParams.get('date'),'2026-12-19');assert.equal(pauses,1);assert.equal(reads,2);
});
for(const restored of [false,true])test('availability transition timeout requires observed destination and reopens restored service selection: '+restored,async()=>{
 const clicks=[];let ready=false;const service={or(){return this;},first(){return this;},async waitFor(){if(!ready)throw Error('missing destination');}};
 const completed={async isVisible(){return restored;},async click(){clicks.push('services');}};
 const page={url:()=> 'https://partners.fresha.com/calendar/drawer/new-appointment/?location_id=139805',getByRole(role,{name}){if(role==='group')return {or(){return this;},first(){return this;},async waitFor(){},async isVisible(){return false;}};if(name==='Haircut and beard trim')return service;if(name==='Services , Completed')return completed;assert.equal(name,'View available times');return{async click(){clicks.push('view');ready=true;throw Object.assign(Error('click acknowledgement timeout'),{name:'TimeoutError'});}};}};
 await openCustomerServicePicker(page,'Haircut and beard trim');assert.deepEqual(clicks,restored?['view','services']:['view']);
});
test('a timeout without the service destination cannot advance or repeat the click',async()=>{
 let clicks=0;const loc={or(){return this;},first(){return this;},async waitFor(){throw Error('no destination');},async click(){clicks++;throw Object.assign(Error('timeout'),{name:'TimeoutError'});}};
 await assert.rejects(openCustomerServicePicker({getByRole:()=>loc},'Haircut'),/no destination/);assert.equal(clicks,1);
});
for(const count of [1,2])test('restored service is cleared only in the single-service unsaved picker: '+count,async()=>{
 const clicks=[];const loc={or(){return this;},first(){return this;},async waitFor(){},async isVisible(){return true;}};
 const page={url:()=> 'https://partners.fresha.com/calendar/drawer/new-appointment/?location_id=139805',getByRole(role,{name}){
  if(name==='View available times'||name==='Services , Completed')return {...loc,async click(){clicks.push(name);}};
  if(name==='Add more services')return {...loc,getByRole(r,{name:n}){return {async count(){return count;},async isVisible(){return true;},async click(){clicks.push(n);}};}};
  return loc;
 }};
 if(count===1){await openCustomerServicePicker(page,'Haircut and beard trim');assert.deepEqual(clicks,['View available times','Services , Completed','Remove','Add service']);}
 else{await assert.rejects(openCustomerServicePicker(page,'Haircut and beard trim'),/ambiguous/);assert.deepEqual(clicks,['View available times','Services , Completed']);}
});
test('customer cancellation disables only the observed notification control and rejects unknown controls or charges',async()=>{
 const fixture=({count=1,matching=1,stuck=false,extra=''}={})=>{let checked=true;const notice={async count(){return matching;},async uncheck(){if(!stuck)checked=false;},async isChecked(){return checked;}};return{getByText(){return{async waitFor(){}};},getByRole(role,{name}={}){return name?notice:{async count(){return count;}};},async innerText(){return 'No fee will be charged\nSend a cancellation notification\nSend a message informing the client their appointment has been updated\n'+extra;},checked:()=>checked};};
 const d=fixture();assert.deepEqual(await verifyCancellationControls(d,{customer:true}),{notificationDisabled:true,noFee:true});assert.equal(d.checked(),false);
 for(const setup of [{count:2},{matching:0},{stuck:true},{extra:'Send SMS notification'},{extra:'charge fee £5'}])await assert.rejects(verifyCancellationControls(fixture(setup),{customer:true}));
 await assert.rejects(verifyCancellationControls(fixture(),{customer:false}));
});
test('customer Book now waits for navigation while preserving exact origin, shop and customer checks',async()=>{
 let current='https://partners.fresha.com/clients/list/drawer/clients/99001122';
 const destination='https://partners.fresha.com/calendar/pick-from-calendar?location_id=139805&appt_customerId=99001122';
 await waitForCustomerCalendar({url:()=>current,async waitForURL(predicate){assert.equal(predicate(new URL(current)),false);for(const bad of [destination.replace('partners.fresha.com','example.test'),destination.replace('139805','999999'),destination.replace('99001122','99001123')])assert.equal(predicate(new URL(bad)),false);current=destination;assert.equal(predicate(new URL(current)),true);}},'99001122');
});
const q={proposalId,testOnly:true,action:'create',details:{date:'2026-12-04',time:'4:00 pm',start:'2026-12-04T16:00:00Z',service:'Haircut',barber:'Hamood'},authority:{kind:'isolated_owner_test',expiresAt:'2026-12-04T15:00:00Z'}};
test('provider preferred-staff label is allowed but wrong time, duration or staff is not',()=>{const re=appointmentSummaryPattern({time:'4:00 pm',durationMinutes:25,barber:'Hamood'});for(const s of ['4:00 pm • 25m • Hamood','4:00 pm • 25m • HamoodPreferred team member'])assert.match(s,re);for(const s of ['4:30 pm • 25m • Hamood','4:00 pm • 20m • Hamood','4:00 pm • 25m • Hamood other','14:00 pm • 25m • Hamood'])assert.doesNotMatch(s,re);});
test('rendered panel row may contain nested preferred-team text without weakening exact time checks',()=>{const d={time:'4:00 pm',durationMinutes:25,barber:'Hamood'},text='Services\n25m total\nHaircut\n4:00 pm • 25m • Hamood\nPreferred team member\nEdit\nRemove';assert.equal(hasAppointmentSummary(text,d),true);assert.equal(hasAppointmentSummary(text,{...d,time:'4:30 pm'}),false);assert.equal(hasAppointmentSummary(text,{...d,barber:'Ham'}),false);assert.equal(hasAppointmentSummary(text.replace('4:00 pm','14:00 pm'),d),false);});
async function cleanup(root){if(!resolve(root).startsWith(resolve(tmpdir()))||!root.includes('nova-booking-browser-'))throw Error('unsafe_test_cleanup');await rm(root,{recursive:true,force:true});}
for(const known of [false,true])test('creation read-back uses one application page and still checks the exact card and creation audit: '+known,async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let pages=0,navigations=0,url='',writes=0;
 const request={...q,details:{...q.details,durationMinutes:25}},detail='https://partners.fresha.com/calendar/drawer/view-appointment/87654?location_id=139805&focusedBookingId=67890';
 const text={async waitFor(){},async isVisible(){return false;},async click(){}};
 const dialog={filter(){return this;},async waitFor(){},getByText:()=>text,async innerText(){return 'Haircut\n4:00 pm • 25m • Hamood\nor leave empty for walk-ins';},getByRole(role){return role==='checkbox'?{async count(){return 0;}}:text;}};
 const activity={getByText:()=>text,async innerText(){return 'Appointment created\n4 Dec 2026, 2:00 pm\nBooked by Hamood, reference ABCDEF12';}};
 const cards={first(){return this;},async waitFor(){},async evaluateAll(){return ['calendar-event-booking-12345','calendar-event-booking-67890'];},async innerText(){return 'Walk-in Haircut';},async click(){url=detail;}};
 const page={async bringToFront(){},setDefaultTimeout(){},async goto(value){navigations++;url=value;},url:()=>url,async close(){},locator:()=>cards,getByRole(role,{name}={}){if(name==='Save'){writes++;throw Error('must not save');}return role==='dialog'?dialog:role==='group'?activity:text;}};
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',proposalId+'.json'),JSON.stringify({proposalId,attempted:true,details:request.details,submittedAt:'2026-12-04T14:00:00Z',beforeIds:['calendar-event-booking-12345'],...(known?{appointmentId:'67890',detailUrl:detail,reconciliation:{reference:'ABCDEF12'}}:{}),fingerprint:bookingHash({action:request.action,details:request.details})}));
  const b=createFreshaBookingBrowser({root,context:{async newPage(){pages++;return page;}},verifyBusiness:async()=>true});const r=await b.run('booking_reconcile',request);
  assert.equal(r.state,'booking_verified');assert.equal(r.appointmentId,'67890');assert.equal(r.bookingReference,'ABCDEF12');assert.equal(pages,1);assert.equal(navigations,1);assert.equal(writes,0);
 }finally{await cleanup(root);}
});
test('pre-submit failure is blocked with stage evidence even if its snapshot also fails',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let saves=0,closed=false;
 const locator={first(){return this;},last(){return this;},async waitFor(){},async evaluateAll(){return ['calendar-event-booking-12345'];},async click(){const e=Error('locator.click timeout');e.name='TimeoutError';throw e;},async ariaSnapshot(){throw Error('snapshot timeout');}};
 const page={async bringToFront(){},setDefaultTimeout(){},async goto(){},url(){return 'https://partners.fresha.com/calendar/drawer/new-appointment/?location_id=139805';},locator(){return locator;},getByRole(role,{name}={}){if(name==='Save')saves++;return locator;},async close(){closed=true;}};
 try{const browser=createFreshaBookingBrowser({root,context:{async newPage(){return page;}},verifyBusiness:async()=>true,clock:()=>Date.parse('2026-12-04T14:00:00Z')});const r=await browser.run('booking_commit',q);assert.equal(r.state,'blocked');assert.equal(r.reason,'provider_service_selection_needs_inspection');assert.equal(saves,0);assert.equal(closed,true);assert.equal(JSON.parse(await readFile(join(root,'booking-failure.json'),'utf8')).submissionRecorded,false);await assert.rejects(readFile(join(root,'booking-journal',proposalId+'.json')),{code:'ENOENT'});}finally{await cleanup(root);}
});
test('an uncertain journalled creation cannot submit again without an exact reference',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let pages=0;
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',proposalId+'.json'),JSON.stringify({proposalId,attempted:true,fingerprint:bookingHash({action:q.action,details:q.details,original:q.original})}));const browser=createFreshaBookingBrowser({root,context:{async newPage(){pages++;throw Error('must not open a new form');}},verifyBusiness:async()=>true});const r=await browser.run('booking_commit',q);assert.equal(r.state,'uncertain');assert.equal(r.reason,'creation_reference_requires_reconciliation');assert.equal(pages,0);}finally{await cleanup(root);}
});

test('cancelled journal-bound detail readback does not depend on the calendar Add control',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));const request={...q,action:'cancel',details:{...q.details,durationMinutes:25}};let current='',closed=false;
 const url='https://partners.fresha.com/calendar/drawer/view-appointment/98765?location_id=139805&focusedBookingId=12345';
 const text={first(){return this;},async waitFor(){},async isVisible(){return false;}};
 const dialog={last(){return this;},filter(){return this;},async waitFor(){},getByText(){return text;},async innerText(){return 'Haircut\n4:00 pm • 25m • Hamood\nor leave empty for walk-ins';},getByRole(role){return role==='checkbox'?{async count(){return 0;}}:text;}};
 const page={async bringToFront(){},setDefaultTimeout(){},async goto(u){current=u;},url(){return current;},getByRole(role,{name}={}){assert.notEqual(name,'Add');assert.notEqual(name,'Save');return role==='dialog'?dialog:text;},async close(){closed=true;}};
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',proposalId+'.json'),JSON.stringify({proposalId,attempted:true,appointmentId:'12345',detailUrl:url,fingerprint:bookingHash({action:request.action,details:request.details,original:request.original})}));const browser=createFreshaBookingBrowser({root,context:{async newPage(){return page;}},verifyBusiness:async()=>true});const r=await browser.run('booking_reconcile',request);assert.equal(r.state,'booking_verified');assert.equal(r.appointmentId,'12345');assert.equal(current,url);assert.equal(closed,true);}finally{await cleanup(root);}
});

test('retained prepared page cannot authorize changed details and is closed on mismatch',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-')),priorId='fresha_proposal_'+'b'.repeat(40);let current='',closed=false;
 const original={...q.details,durationMinutes:25,appointmentId:'12345',proposalId:priorId,cancelled:false};
 const request={...q,action:'cancel',details:{...q.details,durationMinutes:25},original};
 const url='https://partners.fresha.com/calendar/drawer/view-appointment/98765?location_id=139805&focusedBookingId=12345';
 const text={async waitFor(){},async isVisible(){return false;}},dialog={filter(){return this;},async waitFor(){},getByText(){return text;},async innerText(){return 'Haircut\n4:00 pm • 25m • Hamood\nor leave empty for walk-ins';},getByRole(role){return role==='checkbox'?{async count(){return 0;}}:text;}};
 const page={async bringToFront(){},setDefaultTimeout(){},async goto(u){current=u;},url(){return current;},getByRole(role){return role==='dialog'?dialog:text;},async close(){closed=true;}};
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',priorId+'.json'),JSON.stringify({receipt:original,detailUrl:url}));const browser=createFreshaBookingBrowser({root,context:{async newPage(){return page;}},verifyBusiness:async()=>true,clock:()=>Date.parse('2026-12-04T14:00:00Z')});assert.equal((await browser.run('booking_prepare',request)).state,'booking_prepared');assert.equal(closed,false);const result=await browser.run('booking_commit',{...request,details:{...request.details,time:'4:30 pm'}});assert.equal(result.state,'blocked');assert.equal(result.reason,'prepared_page_binding_expired');assert.equal(closed,true);await assert.rejects(readFile(join(root,'booking-journal',proposalId+'.json')),{code:'ENOENT'});}finally{await cleanup(root);}
});

test('empty deep-link recovery reads only the journalled calendar card and cannot accept another customer',async()=>{
 for(const wrongCustomer of [false,true]){
  const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let pages=0,cardClicks=0,writes=0;
  const request={...q,action:'reschedule',details:{...q.details,durationMinutes:25}},url='https://partners.fresha.com/calendar/drawer/view-appointment/98765?location_id=139805&focusedBookingId=12345';
  const context={async newPage(){const number=++pages;let current='';const text={async waitFor(){if(number===1)throw Object.assign(Error('empty drawer'),{name:'TimeoutError'});},async isVisible(){return false;}};
   const dialog={filter(){return this;},first(){return this;},async count(){return 0;},async waitFor(){},getByText(){return text;},async innerText(){return 'Haircut\n4:00 pm • 25m • Hamood\nor leave empty for walk-ins';},getByRole(role){return role==='checkbox'?{async count(){return 0;}}:text;},async ariaSnapshot(){return 'Close Drawer';}};
   return{async bringToFront(){},setDefaultTimeout(){},async goto(u){current=u;},url(){return current;},async close(){},getByRole(role,{name}={}){if(['Save','Apply','Cancel appointment'].includes(name))writes++;return role==='dialog'?dialog:text;},locator(selector){assert.equal(selector,'[id="calendar-event-booking-12345"]');return{async waitFor(){},async innerText(){return (wrongCustomer?'Another customer':'Walk-in')+' Haircut';},async click(){cardClicks++;current=url;}};}};
  }};
  try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',proposalId+'.json'),JSON.stringify({proposalId,attempted:true,appointmentId:'12345',detailUrl:url,fingerprint:bookingHash({action:request.action,details:request.details,original:request.original})}));const b=createFreshaBookingBrowser({root,context,verifyBusiness:async()=>true});const result=await b.run('booking_reconcile',request);assert.equal(result.state,wrongCustomer?'uncertain':'booking_verified');assert.equal(pages,2);assert.equal(cardClicks,wrongCustomer?0:1);assert.equal(writes,0);if(wrongCustomer)assert.equal(result.reason,'appointment_customer_or_service_mismatch');}finally{await cleanup(root);}
 }
});

test('customer cancellation preparation inspects the final dialog without submitting or retaining it',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-')),priorId='fresha_proposal_'+'b'.repeat(40),clicks=[];let current='',closed=false;
 const customer={id:'99001122',name:'Owner Test',email:'owner@example.invalid'};
 const original={...q.details,durationMinutes:25,customer,appointmentId:'12345',proposalId:priorId,cancelled:false};
 const request={...q,action:'cancel',details:{...q.details,durationMinutes:25,customer},original};
 const url='https://partners.fresha.com/calendar/drawer/view-appointment/98765?location_id=139805&focusedBookingId=12345';
 const control=name=>({async waitFor(){},async isVisible(){return false;},async click(){clicks.push(name);if(name==='Cancel appointment')throw Error('preparation_must_not_submit');}});
 const dialog={filter(){return this;},async waitFor(){},getByText(){return control('text');},async innerText(){return 'Owner Test\nowner@example.invalid\nHaircut\n4:00 pm • 25m • Hamood';},getByRole(role,{name}={}){return role==='checkbox'?{async count(){return 0;}}:control(name);},async ariaSnapshot(){return 'No fee will be charged\nNotify client';}};
 const page={async bringToFront(){},setDefaultTimeout(){},async goto(u){current=u;},url(){return current;},getByRole(role,{name}={}){return role==='dialog'?dialog:control(name);},async close(){closed=true;}};
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',priorId+'.json'),JSON.stringify({receipt:original,detailUrl:url}));const browser=createFreshaBookingBrowser({root,context:{async newPage(){return page;}},verifyBusiness:async()=>true});assert.equal((await browser.run('booking_prepare',request)).state,'booking_prepared');assert.deepEqual(clicks,['Options','Cancel']);assert.equal(closed,true);assert.match(await readFile(join(root,'booking-cancel-review-controls.txt'),'utf8'),/No fee/);await assert.rejects(readFile(join(root,'booking-journal',proposalId+'.json')),{code:'ENOENT'});}finally{await cleanup(root);}
});


test('customer Book now timeout records the actual step even outside the calendar and if DOM capture fails',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let url='';const loc={first(){return this;},last(){return this;},async waitFor(){},async evaluateAll(){return ['calendar-event-booking-12345'];},async count(){return 0;},async ariaSnapshot(){throw Error('snapshot unavailable');},async click(){throw Object.assign(Error('locator.click timeout on Book now'),{name:'TimeoutError'});}};const p={async bringToFront(){},setDefaultTimeout(){},async goto(u){url=u;},url:()=>url,getByRole(){return loc;},locator(){return loc;},async close(){}};
 try{const b=createFreshaBookingBrowser({root,context:{async newPage(){return p;}},verifyBusiness:async()=>true,clock:()=>Date.parse('2026-12-04T14:00:00Z')});const r=await b.run('booking_prepare',{...q,details:{...q.details,customer:{id:'99001122',email:'owner@example.test',name:'Owner Test'}}});assert.equal(r.reason,'provider_customer_book_now_needs_inspection');const d=JSON.parse(await readFile(join(root,'booking-availability-failure.json'),'utf8'));assert.equal(d.stage,'customer_book_now');assert.match(d.path,/clients/);assert.equal(d.at,'2026-12-04T14:00:00.000Z');assert.equal(r.submissionRecorded,false);}finally{await cleanup(root);}
});

test('Continue does not wait for unrelated navigation but still requires a Save control',async()=>{const {continueToBookingSummary}=await import('../src/booking/fresha-booking-browser.js');let clicks=0,waits=0;const dialog={getByRole(role,{name}){assert.equal(name,'Continue');return{async click(options){assert.equal(options.noWaitAfter,true);clicks++;}};}};const page={getByRole(role,{name}){assert.equal(name,'Save');return{async waitFor(){waits++;throw Error('summary missing');}};}};await assert.rejects(()=>continueToBookingSummary(page,dialog),/summary missing/);assert.equal(clicks,1);assert.equal(waits,1);});

for(const changed of ['none','details','conflict','unavailable'])test('prepared create resumes only the same conflict-free form: '+changed,async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let pages=0,saves=0,closed=0,url='',phase='preparing';
 const request={...q,details:{...q.details,date:'2026-12-05',time:'4:00 pm',start:'2026-12-05T16:00:00Z',durationMinutes:25}};
 const loc=(role='',name='')=>({first(){return this;},last(){return this;},filter(){return this;},or(){return this;},locator(){return this;},getByRole(r,o={}){return loc(r,o.name);},getByText(n){return loc('text',n);},async waitFor(){},async count(){return role==='checkbox'?0:1;},async isVisible(){return false;},async getAttribute(){return 'true';},async allTextContents(){return phase==='commit'&&changed==='unavailable'?['5:00 pm']:['4:00 pm'];},async evaluateAll(){return ['calendar-event-booking-12345'];},async ariaSnapshot(){return 'prepared';},async innerText(){return 'Haircut\n4:00 pm • 25m • Hamood\nor leave empty for walk-ins'+(phase==='commit'&&changed==='conflict'?'\nSlot conflict':'');},async click(){if(name==='Save'){saves++;throw Error('test_stop_after_journal');}}});
 const context={async newPage(){pages++;return{async bringToFront(){},setDefaultTimeout(){},async goto(u){url=u;},url:()=>url,getByRole:(r,o={})=>loc(r,o.name),getByText:n=>loc('text',n),locator:()=>loc(),async close(){closed++;}};}};
 try{const b=createFreshaBookingBrowser({root,context,verifyBusiness:async()=>true,clock:()=>Date.parse('2026-12-04T14:00:00Z')});assert.equal((await b.run('booking_prepare',request)).state,'booking_prepared');assert.equal(saves,0);assert.equal(closed,0);phase='commit';const result=await b.run('booking_commit',{...request,details:changed==='details'?{...request.details,time:'4:30 pm'}:request.details,authority:{kind:'isolated_owner_test',expiresAt:'2026-12-04T14:10:00Z'}});assert.equal(pages,changed==='details'?1:2);assert.equal(closed,changed==='details'?1:2);assert.equal(saves,changed==='none'?1:0);if(changed==='none'){assert.equal(result.state,'uncertain');assert.equal(JSON.parse(await readFile(join(root,'booking-journal',proposalId+'.json'))).attempted,true);}else{assert.equal(result.state,'blocked');await assert.rejects(readFile(join(root,'booking-journal',proposalId+'.json')),{code:'ENOENT'});}}finally{await cleanup(root);}
});




for(const cancelled of [false,true])test('post-Apply reconciliation never writes and verifies original state: cancelled='+cancelled,async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-booking-browser-'));let pages=0,writes=0;
 const original={...q.details,durationMinutes:25,appointmentId:'12345',proposalId:'fresha_proposal_'+'b'.repeat(40),cancelled:false};
 const request={...q,action:'reschedule',details:{...q.details,durationMinutes:25,...(!cancelled?{time:'5:00 pm',start:'2026-12-04T17:00:00Z'}:{})},...(!cancelled?{original}:{})};
 const url='https://partners.fresha.com/calendar/drawer/view-appointment/98765?location_id=139805&focusedBookingId=12345';
 const control=name=>({first(){return this;},async waitFor(){},async isVisible(){return cancelled&&name==='Cancelled';},async click(){writes++;throw Error('no writes permitted');}});
 const dialog={filter(){return this;},first(){return this;},async count(){return 1;},async waitFor(){},getByText:n=>control(n),async innerText(){return 'Haircut\n4:00 pm • 25m • Hamood\nor leave empty for walk-ins';},getByRole(role,{name}={}){return role==='checkbox'?{async count(){return 0;}}:control(name);},async ariaSnapshot(){return '';}};
 const context={async newPage(){pages++;let current='';return{async bringToFront(){},setDefaultTimeout(){},async goto(u){current=u;},url:()=>current,getByText:n=>control(n),getByRole:(role,{name}={})=>role==='dialog'?dialog:control(name),async close(){}};}};
 try{await mkdir(join(root,'booking-journal'));await writeFile(join(root,'booking-journal',proposalId+'.json'),JSON.stringify({proposalId,attempted:true,appointmentId:'12345',detailUrl:url,fingerprint:bookingHash({action:request.action,details:request.details,original:request.original})}));const browser=createFreshaBookingBrowser({root,context,verifyBusiness:async()=>true});const result=await browser.run('booking_reconcile',request);
 assert.equal(writes,0);assert.equal(result.state,cancelled?'uncertain':'booking_unchanged',JSON.stringify(result));if(cancelled)assert.equal(result.reason,'original_booking_cancelled');else{assert.equal(result.originalReceipt.time,original.time);assert.equal(result.appointmentId,original.appointmentId);assert.equal(pages,2);}
 }finally{await cleanup(root);}
});
