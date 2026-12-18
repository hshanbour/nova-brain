import test from 'node:test';import assert from 'node:assert/strict';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createScheduledReminders} from '../src/booking/scheduled-reminders.js';
async function fixture(){let now=Date.parse('2026-12-05T10:00Z'),r={state:'booking_verified',appointmentId:'123456',customerRef:'654321',customer:{id:'654321',email:'hamodehshanbour@yahoo.com'},date:'2026-12-07',time:'12:00 pm',start:'2026-12-07T12:00:00Z',end:'2026-12-07T12:25:00Z',barber:'Hamood',service:'Haircut',durationMinutes:25,cancelled:false},job=null,failSend=false,bindingError=null,rejectSend=false;const storage=createInMemoryStorage({clock:()=>new Date(now)});await storage.initialize({owner:{id:'owner'},projects:[{id:'sharp-cuts-web'}]});const sends=[],reads=[];
 const workflow={async review(){return{id:'proposal',state:'verified',receipt:r,job};},async reconcile(){reads.push(1);job={id:'job'+reads.length,status:'queued'};return{jobId:job.id};}};
 const service=createScheduledReminders({storage,ownerId:'owner',clock:()=>now,binding:{async review(){if(bindingError)throw Object.assign(Error(bindingError),{code:bindingError});return{configured:true,appointmentId:r.appointmentId,currentProposalId:'proposal',notificationsApproved:true,customer:r.customer};}},workflow,reminders:{async issue(){return{link:'https://scnovawa.vercel.app/customer-reminder.html#token=synthetic'};}},sender:{async sendAppointmentReminder(input){for(const label of [">Confirm attendance<",">Reschedule<",">Cancel<"])assert.ok(input.html.includes(label));sends.push(input);if(failSend)throw Error('timeout');if(rejectSend)return{accepted:false,status:'rejected'};return{accepted:true,messageId:'synthetic-message'};}}});
 return{service,storage,sends,reads,breakBinding(){bindingError='owner_customer_test_not_configured';},restoreBinding(){bindingError=null;},rejectSend(){rejectSend=true;},setTime:s=>now=Date.parse(s),change:patch=>r={...r,...patch},finish(){job={...job,status:'completed',result:r};},failSend(){failSend=true;}};
}
test('24h and 3h schedules are held until exact owner activation; no late catch-up send',async()=>{const f=await fixture();let s=await f.service.prepare();assert.deepEqual(s.records.map(r=>r.hours),[24,3]);assert.ok(s.records.every(r=>r.state==='held'));f.setTime('2026-12-06T12:00Z');await f.service.tick();assert.equal(f.sends.length,0);await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});await f.service.tick();assert.equal(f.reads.length,1);assert.equal(f.sends.length,0);f.finish();await f.service.tick();assert.equal(f.sends.length,1);await f.service.tick();assert.equal(f.sends.length,1);f.setTime('2026-12-07T11:00Z');await f.service.tick();assert.equal(f.sends.length,1);assert.ok((await f.service.status()).records.some(r=>r.state==='missed'));});
test('reschedule stops old reminders and activates replacement times for the same approved appointment; cancellation stops both',async()=>{const f=await fixture();await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});f.change({start:'2026-12-08T12:00:00Z',end:'2026-12-08T12:25:00Z'});await f.service.tick();let s=await f.service.status();assert.equal(s.records.filter(r=>r.state==='stopped').length,2);assert.equal(s.records.filter(r=>r.state==='scheduled').length,2);f.change({cancelled:true});await f.service.tick();s=await f.service.status();assert.ok(s.records.every(r=>r.state==='stopped'));assert.equal(f.sends.length,0);});
test('uncertain Sender result is reported and never retried',async()=>{const f=await fixture();await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});f.setTime('2026-12-06T12:00Z');await f.service.tick();f.finish();f.failSend();await f.service.tick();await f.service.tick();assert.equal(f.sends.length,1);assert.ok((await f.service.status()).records.some(r=>r.state==='outcome_unconfirmed'));});
test('booking changing during read-back cannot produce stale reminder',async()=>{const f=await fixture();await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});f.setTime('2026-12-06T12:00Z');await f.service.tick();f.change({cancelled:true});f.finish();await f.service.tick();assert.equal(f.sends.length,0);});

test('lost test authority creates visible deduplicated alerts; recovery does not send early',async()=>{
 const f=await fixture();await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});f.breakBinding();
 assert.equal((await f.service.tick()).blocked,true);await f.service.tick();
 assert.ok((await f.service.status()).records.every(r=>r.reason==='owner_customer_test_not_configured'));
 assert.equal((await f.storage.listActivity('owner')).filter(r=>r.action==='scheduled_email_attention').length,2);
 assert.equal(f.sends.length,0);f.restoreBinding();await f.service.tick();assert.equal(f.sends.length,0);
 assert.ok((await f.service.status()).records.every(r=>r.reason===null));
});
test('approval is not inherited by another appointment and ambiguous send fences replacement schedules',async()=>{
 const f=await fixture();await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});
 f.change({appointmentId:'999999'});await f.service.tick();assert.equal((await f.service.status()).records.filter(r=>r.state==='held').length,2);
 const g=await fixture();await g.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});g.setTime('2026-12-06T12:00Z');await g.service.tick();g.finish();g.failSend();await g.service.tick();
 g.change({start:'2026-12-08T12:00:00Z',end:'2026-12-08T12:25:00Z'});await g.service.tick();
 const state=await g.service.status();assert.equal(state.records.filter(r=>r.state==='held').length,2);assert.ok(state.records.filter(r=>r.state==='held').every(r=>r.reason==='prior_send_requires_reconciliation'));assert.equal(g.sends.length,1);
});
test('provider rejection is returned as rejected, not submitted, and is not retried',async()=>{
 const f=await fixture();await f.service.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});f.setTime('2026-12-06T12:00Z');await f.service.tick();f.finish();f.rejectSend();
 assert.equal((await f.service.tick()).state,'rejected');await f.service.tick();assert.equal(f.sends.length,1);
 assert.ok((await f.service.status()).records.some(r=>r.state==='rejected'&&r.reason==='provider_submission_rejected'));
});
