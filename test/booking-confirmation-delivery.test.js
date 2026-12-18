import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createBookingConfirmationDelivery,bookingConfirmationText,confirmationDeliveryId} from '../src/whatsapp/booking-confirmation-delivery.js';

async function fixture(){
 const ownerId='owner-test',now=Date.parse('2026-12-18T20:31:00Z'),storage={...createInMemoryStorage()};
 await storage.initialize({owner:{id:ownerId},projects:[{id:'sharp-cuts-web',name:'Synthetic'}]});
 const g={configured:true,testRunId:'test-run',customer:{id:'12345'},whatsapp:'+447700900001',appointmentId:'67890',currentProposalId:'operation-cancel',whatsappExpiresAt:new Date(now+60000).toISOString()};
 const p={id:g.currentProposalId,state:'verified',action:'cancel',receipt:{proposalId:g.currentProposalId,action:'cancel',appointmentId:g.appointmentId,customerRef:g.customer.id,customer:{testRunId:g.testRunId},cancelled:true,service:'Haircut',barber:'Test barber',date:'2026-12-19',time:'11:00 am',bookingReference:'TESTONLY'}};
 const deps={storage,ownerId,binding:{review:async()=>({...g})},workflow:{review:async()=>p},clock:()=>now};
 const request={proposalId:p.id,body:bookingConfirmationText(p.receipt),to:g.whatsapp};
 return{...deps,g,p,request,make:()=>createBookingConfirmationDelivery(deps)};
}
test('concurrent live and follow-up processes share one durable provider submission; restart reuses receipt',async()=>{
 const f=await fixture();let calls=0,release;const wait=new Promise(r=>release=r);
 const send=async()=>{calls++;await wait;return{status:'submitted',providerMessageSid:'real-fixture-receipt'};};
 const first=f.make().deliver({...f.request,send});
 while(!calls)await new Promise(r=>setImmediate(r));
 await assert.rejects(f.make().deliver({...f.request,send}),{code:'booking_confirmation_reconciliation_required'});
 release();await first;
 const reused=await f.make().deliver({...f.request,send});assert.equal(reused.duplicate,true);assert.equal(calls,1);
});
test('simultaneous first claims cannot both win the database key',async()=>{
 const f=await fixture();let calls=0;const send=async()=>{calls++;return{status:'submitted',providerMessageSid:'accepted'};};
 await Promise.allSettled(Array.from({length:12},()=>f.make().deliver({...f.request,send})));
 assert.equal(calls,1);
});
for(const failure of ['network','receipt-write'])test('ambiguous '+failure+' survives restart without another provider request',async()=>{
 const f=await fixture();let calls=0;const update=f.storage.updateAutonomyTask;
 if(failure==='receipt-write')f.storage.updateAutonomyTask=async(id,...args)=>{if(id.startsWith('booking_confirmation_'))throw Error('database unavailable');return update.call(f.storage,id,...args);};
 const send=async()=>{calls++;if(failure==='network')throw Error('accepted but connection lost');return{status:'submitted',providerMessageSid:'accepted-before-crash'};};
 await assert.rejects(f.make().deliver({...f.request,send}));f.storage.updateAutonomyTask=update;
 await assert.rejects(f.make().deliver({...f.request,send}),{code:'booking_confirmation_reconciliation_required'});assert.equal(calls,1);
});
for(const change of ['operation','customer','recipient','body','test','action'])test('receipt binding rejects changed '+change,async()=>{
 const f=await fixture();let calls=0;
 if(change==='operation')f.g.currentProposalId='new-operation';
 if(change==='customer')f.g.customer.id='other';
 if(change==='recipient')f.request.to='+447700900002';
 if(change==='body')f.request.body='Your appointment was booked';
 if(change==='test')f.g.testRunId='new-run';
 if(change==='action')f.p.receipt.action='create';
 await assert.rejects(f.make().deliver({...f.request,send:async()=>calls++}),{code:'booking_confirmation_binding_invalid'});assert.equal(calls,0);
});
test('claim without completion cannot be reclaimed by another worker after restart',async()=>{
 const f=await fixture();await f.storage.createAutonomyTask({id:confirmationDeliveryId(f.ownerId,f.g,f.p),ownerId:f.ownerId,projectId:'sharp-cuts-web',metadata:{state:'sending',body:f.request.body}});
 await assert.rejects(f.make().deliver({...f.request,send:async()=>{throw Error('must not send');}}),{code:'booking_confirmation_reconciliation_required'});
});
