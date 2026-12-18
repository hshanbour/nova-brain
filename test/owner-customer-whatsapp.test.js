import {createOwnerBookingOutcomeNotifier} from '../src/whatsapp/owner-booking-outcome.js';
import {confirmationButtons,customerOffer,offerToken,bookingButton} from '../src/whatsapp/booking-interactive.js';
import test from 'node:test';import assert from 'node:assert/strict';import {randomBytes,createHash} from 'node:crypto';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createSharpCutsWhatsAppCoexistenceService} from '../src/whatsapp/sharp-cuts-coexistence.js';
import {createOwnerCustomerBookingTest} from '../src/whatsapp/owner-customer-booking-test.js';
import {createBookingConversation} from '../src/booking/customer-conversation.js';
import {createOwnerCustomerTest} from '../src/booking/owner-customer-test.js';
import {createFreshaOperations} from '../src/booking/fresha-operations.js';
import {createFreshaBookingWorkflow} from '../src/booking/fresha-booking-workflow.js';
const H=s=>createHash('sha256').update(s).digest('hex');
const owner='owner',number='447700900001',cloud={workerId:'fresha-cloud-fixture',connection:{state:'business_visible',localOnly:false}};
const reorder=x=>Array.isArray(x)?x.map(reorder):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,reorder(x[k])])):x;
async function setup(jsonb=false){
 let now=Date.parse('2026-12-04T20:00:00Z');const clock=()=>now,base=createInMemoryStorage({clock:()=>new Date(now)}),storage=jsonb?{...base,getAutonomyTask:async(...a)=>{const r=await base.getAutonomyTask(...a);return r?.metadata?.interactive?{...r,metadata:{...r.metadata,interactive:reorder(r.metadata.interactive)}}:r;}}:base;await storage.initialize({owner:{id:owner},projects:[{id:'sharp-cuts-web',name:'Synthetic'}]});
 const config={sharpCutsWhatsApp:{configured:true,receiveEnabled:true,executionEnabled:false,sendEnabled:false,provider:'gupshup_coexistence',mode:'draft_only',number:'+441582510565',appId:'test-app',appName:'Test',phoneNumberId:'test-phone',webhookToken:'test-token',identityKeyBytes:randomBytes(32),apiKey:'not-real',testRecipients:[]}};
 const incoming=createSharpCutsWhatsAppCoexistenceService({config,storage,ownerId:owner,novaTurn:async()=>{throw Error('ordinary queue must stay held');}});
 async function receive(id,body,{from=number,button=null,buttonType='interactive',replyTo=null,timestamp=String(Math.floor(now/1000))}={}){await incoming.receive({gs_app_id:'test-app',entry:[{changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'test-phone'},messages:[{id,from,timestamp,...(replyTo?{context:{id:replyTo}}:{}),...(button!==null?(buttonType==='button'?{type:'button',button:{payload:button,text:body}}:{type:'interactive',interactive:{button_reply:{id:button,title:body}}}):{type:'text',text:{body}})}]}}]}]},'Bearer test-token');}
 await receive('old-owner-message','Old historical message');now+=1000;
 const binding=createOwnerCustomerTest({storage,ownerId:owner,clock});await binding.configure({confirmation:'VERIFIED_EXISTING_OWNER_CUSTOMER_ONLY',customerId:'107005986',name:'Synthetic Owner',email:'hamodehshanbour@yahoo.com',mobile:'+447960672981',whatsapp:'+'+number,notificationsApproved:true});await binding.activateWhatsApp();now+=1000;await receive('other-customer-message','Other customer',{from:'447700900002'});
 const operations=createFreshaOperations({storage,ownerId:owner,clock}),workflow=createFreshaBookingWorkflow({storage,ownerId:owner,operations,ownerCustomerTest:binding,clock});
 // This fixture exercises booking turns; complete the separate notification
 // setup/restoration jobs explicitly before taking the next calendar operation.
 const rawNext=operations.next.bind(operations);
 operations.next=async(...args)=>{for(let n=0;n<6;n++){const job=await rawNext(...args);if(job.operation!=='owner_notifications')return job;
  const off=job.request.action==='suppress';await operations.complete({...job,workerId:cloud.workerId,result:{state:'notifications_verified',action:job.request.action,customerId:job.request.customer.id,emailEnabled:true,textEnabled:!off,whatsappEnabled:!off,restorePending:off}});await workflow.maintenance();
 }throw Error('notification fixture loop');};
 await operations.request({operation:'catalogue',requestId:'synthetic-catalogue'});const j=await operations.next(cloud);await operations.complete({...j,workerId:cloud.workerId,result:{state:'catalogue_read',services:[{name:'Haircut (no beard trim)',durationMinutes:25}],staff:['Hamood']}});
 const model={calls:0,async generate(){this.calls++;return{message:JSON.stringify({intent:'enquiry',reply:'How can I help?',service:'',barber:'',date:'',time:'',clearFields:[]})};}};
 const conversation=createBookingConversation({storage,ownerId:owner,modelProvider:model,operations,bookingWorkflow:workflow,clock});
 const sent=[];const service=createOwnerCustomerBookingTest({storage,ownerId:owner,config,binding,conversation,workflow,operations,clock,fetchImpl:async(url,opts)=>{assert.equal(url,'https://api.gupshup.io/wa/api/v1/msg');const body=new URLSearchParams(opts.body);assert.equal(body.get('destination'),number);sent.push(JSON.parse(body.get('message')));return{ok:true,json:async()=>({status:'submitted',messageId:'test-receipt-'+sent.length})};}});
 async function finish(){const job=await operations.next(cloud);assert.equal(job.worked,true);const q=job.request;await operations.complete({...job,workerId:cloud.workerId,result:{state:job.operation==='booking_prepare'?'booking_prepared':'booking_verified',proposalId:q.proposalId,action:q.action,...q.details,customerRef:q.details.customer.id,walkIn:false,notifications:'provider_settings',customerCreated:false,notificationSafety:{customerId:q.details.customer.id,emailEnabled:true,textEnabled:false,whatsappEnabled:false},appointmentId:'99112233',cancelled:q.action==='cancel'}});return job;}
 return{config,storage,receive,incoming,binding,operations,workflow,model,conversation,service,sent,finish,clock,advance:(ms=2100)=>now+=ms};
}
test('late delivery from an abandoned test cannot prefill a fresh booking conversation',async()=>{
 const f=await setup();const oldTime=String(Math.floor(f.clock()/1000));await f.binding.closeWhatsApp();f.advance();await f.binding.fresh({confirmation:'FRESH_OWNER_CUSTOMER_TEST',notificationsRestored:true});await f.binding.activateWhatsApp();f.advance();await f.receive('delayed-old-request','Haircut with no beard, Hamood 5th Dec 12 pm',{timestamp:oldTime});f.advance();assert.equal((await f.service.tick()).worked,false);assert.equal(f.model.calls,0);assert.equal(f.sent.length,0);assert.equal((await f.operations.next(cloud)).worked,false);
});
async function offer(f){await f.receive('customer-message-1','Haircut with no beard');f.advance(100);await f.receive('customer-message-2','With Hamood 5th Dec 12 pm');f.advance(100);await f.receive('customer-message-3','5th Dec on 12 pm with Hamood');assert.equal((await f.service.tick()).reason,'collecting_consecutive_messages');f.advance();assert.equal((await f.service.tick()).waiting,true);await f.finish();assert.equal((await f.service.tick()).sent,true);return f.sent.at(-1);}
test('three consecutive messages produce one availability-checked interactive offer; historical and other customers held',async()=>{const f=await setup(),before=await f.storage.getWhatsAppInbound('old-owner-message',owner),other=await f.storage.getWhatsAppInbound('other-customer-message',owner);const payload=await offer(f);assert.equal(f.model.calls,0);assert.equal(f.sent.length,1);assert.equal(payload.type,'quick_reply');assert.match(payload.content.text,/12:00 pm with Hamood/);assert.ok(!payload.content.text.includes('exact create'));assert.equal((await f.binding.review()).rootProposalId,null);assert.equal((await f.service.tick()).worked,false);assert.deepEqual(await f.storage.getWhatsAppInbound('old-owner-message',owner),before);assert.deepEqual(await f.storage.getWhatsAppInbound('other-customer-message',owner),other);assert.equal((await f.incoming.processNext()).reason,'execution_held');});
for(const interactive of[false,true])test('fresh '+(interactive?'button':'typed')+' confirmation commits once and returns verified appointment',async()=>{const f=await setup(),payload=await offer(f);f.advance();await f.receive('customer-confirm-1','Confirm',{button:interactive?payload.options[0].postbackText:null});f.advance();assert.equal((await f.service.tick()).waiting,true);const job=await f.finish();assert.equal(job.operation,'booking_commit');assert.equal((await f.service.tick()).sent,true);assert.match(f.sent.at(-1).text,/Reference: 99112233/);assert.equal((await f.binding.review()).appointmentId,'99112233');await f.receive('customer-confirm-1','Confirm',{button:interactive?payload.options[0].postbackText:null});assert.equal((await f.service.tick()).worked,false);assert.equal((await f.operations.next(cloud)).worked,false);});
test('old typed Confirm cannot approve a later offer and only triggers fresh availability',async()=>{const f=await setup();const oldTime=String(Math.floor(f.clock()/1000));f.advance(4000);await offer(f);f.advance();await f.receive('customer-old-confirm','Confirm',{timestamp:oldTime});f.advance();assert.equal((await f.service.tick()).waiting,true);const job=await f.finish();assert.equal(job.operation,'booking_prepare');assert.equal((await f.binding.review()).rootProposalId,null);await f.service.tick();assert.equal(f.sent.at(-1).type,'quick_reply');});
test('newer details suppress an old question before provider submission',async()=>{const f=await setup();f.conversation.turn=async()=>{await f.receive('customer-newer-details','With Hamood 5th Dec 12 pm');return{message:'Which day?',plan:{intent:'enquiry'}};};await f.receive('customer-first-message','Haircut with no beard');f.advance();assert.equal((await f.service.tick()).reason,'newer_customer_information');assert.equal(f.sent.length,0);assert.equal((await f.storage.getAutonomyTask('owner_customer_wa_turn_'+H('customer-first-message'),owner)).metadata.state,'superseded');});
test('Change details button does not write and normal Cancel is not an opt-out',async()=>{const f=await setup(),p=await offer(f);f.advance();await f.receive('customer-change-button','Change details',{button:p.options[1].postbackText});f.advance();await f.service.tick();assert.match(f.sent.at(-1).text,/What would you like to change/);assert.equal((await f.binding.review()).rootProposalId,null);assert.equal((await f.operations.next(cloud)).worked,false);});
test('preflight failure preserves structured fields for a new request',async()=>{const f=await setup();let calls=0;const prepare=f.workflow.prepare;f.workflow.prepare=async(...a)=>{calls++;if(calls===1)throw Object.assign(Error('synthetic preflight failure'),{code:'provider_unavailable'});return prepare(...a);};await f.receive('customer-initial-details','Haircut no beard with Hamood 5th Dec 12 pm');f.advance();await f.service.tick();assert.match(f.sent.at(-1).text,/Nothing has been booked/);f.advance();await f.receive('customer-retry-details','5th Dec 12 pm');f.advance();assert.equal((await f.service.tick()).waiting,true);await f.finish();await f.service.tick();assert.match(f.sent.at(-1).content.text,/with Hamood/);assert.equal(f.model.calls,0);});

test('details survive a separate earlier reply and need no repeated service question',async()=>{const f=await setup();await f.receive('customer-service-only','Haircut with no beard');f.advance();await f.service.tick();assert.equal(f.sent.length,1);assert.match(f.sent[0].text,/Which day/);f.advance();await f.receive('customer-following-details','With Hamood 5th Dec 12 pm');f.advance();assert.equal((await f.service.tick()).waiting,true);await f.finish();await f.service.tick();assert.match(f.sent[1].content.text,/12:00 pm with Hamood/);assert.equal(f.model.calls,1);});
test('newer queued explicit clock replaces earlier clock before availability',async()=>{const f=await setup();await f.receive('customer-first-clock','Haircut no beard with Hamood 5th Dec 12 pm');f.advance(100);await f.receive('customer-newer-clock','12:30 pm');f.advance();await f.service.tick();const job=await f.finish();assert.equal(job.request.details.time,'12:30 pm');await f.service.tick();assert.match(f.sent[0].content.text,/12:30 pm/);});
test('button token from an earlier offer cannot authorize changed details',async()=>{const f=await setup(),first=await offer(f);f.advance();await f.receive('customer-new-time','12:30 pm');f.advance();await f.service.tick();await f.finish();await f.service.tick();f.advance();await f.receive('customer-stale-button','Confirm',{button:first.options[0].postbackText});f.advance();await f.service.tick();assert.equal((await f.operations.next(cloud)).worked,false);assert.match(f.sent.at(-1).text,/button is no longer valid/);assert.equal((await f.binding.review()).rootProposalId,null);});
test('fresh test preserves verified identity but isolates history, fields and old approvals',async()=>{const f=await setup();await offer(f);const oldState=await f.service.status(),oldProposal=oldState.proposalId,oldConfirmation=await f.workflow.confirmation(oldProposal);await f.binding.closeWhatsApp();await f.binding.fresh({confirmation:'FRESH_OWNER_CUSTOMER_TEST',notificationsRestored:true});await assert.rejects(()=>f.workflow.confirm({proposalId:oldProposal,confirmation:oldConfirmation.confirmation,approval:'ONE_OWNER_CUSTOMER_TEST'}),{code:'customer_test_offer_superseded'});assert.equal((await f.service.status()).proposalId,null);assert.equal((await f.binding.review()).customer.id,'107005986');await f.binding.activateWhatsApp();f.advance();await f.receive('fresh-first-natural-message','Hello, could I book?');f.advance();await f.service.tick();assert.equal(f.sent.at(-1).text,'How can I help?');assert.equal((await f.operations.next(cloud)).worked,false);assert.equal((await f.binding.review()).rootProposalId,null);assert.notEqual((await f.service.status()).conversationId,oldState.conversationId);});
test('fresh reset refuses an existing submitted booking',async()=>{const f=await setup();await offer(f);f.advance();await f.receive('customer-confirm-real','Confirm');f.advance();await f.service.tick();await f.binding.closeWhatsApp();await assert.rejects(()=>f.binding.fresh({confirmation:'FRESH_OWNER_CUSTOMER_TEST',notificationsRestored:true}),{code:'existing_test_requires_calendar_reconciliation'});});
test('natural unambiguous agreement uses model interpretation and exact current offer',async()=>{const f=await setup();await offer(f);f.model.generate=async()=>({message:JSON.stringify({intent:'confirm',reply:'Yes',explicitConfirmation:true,clearFields:[],service:'',barber:'',date:'',time:''})});f.advance();await f.receive('customer-natural-agreement','That sounds great, please book it for me');f.advance();assert.equal((await f.service.tick()).waiting,true);const j=await f.finish();assert.equal(j.operation,'booking_commit');});

test('held historical/customer traffic cannot starve a fresh authorised owner turn beyond the first 20 records',async()=>{
 const f=await setup(),ids=[];
 for(let i=0;i<35;i++){const id='unrelated-held-message-'+i;ids.push(id);await f.receive(id,'Customer booking request',{from:'447700900002'});f.advance(10);}
 const before=await Promise.all(ids.map(id=>f.storage.getWhatsAppInbound(id,owner)));
 assert.equal((await f.storage.listHeldWhatsAppInbound(owner,'whatsapp_sharp-cuts-web_')).length,20);
 const payload=await offer(f);
 assert.equal(f.sent.length,1);assert.equal(payload.type,'quick_reply');assert.match(payload.content.text,/12:00 pm with Hamood/);
 assert.deepEqual(await Promise.all(ids.map(id=>f.storage.getWhatsAppInbound(id,owner))),before);
 f.advance();await f.receive('customer-overflow-confirm','Confirm',{button:payload.options[0].postbackText});f.advance();
 assert.equal((await f.service.tick()).waiting,true);await f.finish();assert.equal((await f.service.tick()).sent,true);
 assert.match(f.sent.at(-1).text,/Reference: 99112233/);assert.equal((await f.service.tick()).worked,false);
 assert.deepEqual(await Promise.all(ids.map(id=>f.storage.getWhatsAppInbound(id,owner))),before);
});


test('flexible by-midday turn checks live team before an exact offer',async()=>{
 const f=await setup();f.model.generate=async()=>({message:JSON.stringify({intent:'availability',reply:'Which barber?',service:'Haircut (no beard trim)',barber:'',date:'2026-12-05',time:'12:00 pm',clearFields:[]})});
 await f.receive('flexible-owner-message','Haircut without beard tomorrow any time by midday');f.advance();assert.equal((await f.service.tick()).waiting,true);
 const j=await f.operations.next(cloud);assert.equal(j.operation,'availability');assert.equal(j.request.barber,'Hamood');await f.operations.complete({...j,workerId:cloud.workerId,result:{state:'availability_read',...j.request,times:['11:00 am','12:30 pm']}});
 assert.equal((await f.service.tick()).waiting,true);const prepared=await f.finish();assert.equal(prepared.request.details.time,'11:00 am');assert.equal((await f.service.tick()).sent,true);assert.match(f.sent[0].content.text,/11:00 am with Hamood/);assert.equal((await f.binding.review()).rootProposalId,null);
});

test('explicit owner test restriction rejects a different service or slot without a write',async()=>{
 const f=await setup();await f.binding.restrict({confirmation:'LIMIT_OWNER_CUSTOMER_TEST',details:{date:'2026-12-05',time:'11:00 am',service:'Haircut (no beard trim)',barber:'Hamood'}});
 await offer(f);f.advance();await f.receive('out-of-scope-confirm','Confirm');f.advance();await f.service.tick();assert.equal((await f.binding.review()).rootProposalId,null);assert.equal((await f.operations.next(cloud)).worked,false);
});


test('unavailable named-barber preparation falls back to live alternatives, not a write',async()=>{
 const f=await setup();await f.receive('named-full-slot','Haircut no beard with Hamood 5th Dec 12 pm');f.advance();await f.service.tick();const j=await f.operations.next(cloud);assert.equal(j.operation,'booking_prepare');await f.operations.complete({...j,workerId:cloud.workerId,result:{state:'blocked',reason:'slot_unavailable_original_unchanged',submissionRecorded:false}});assert.equal((await f.service.tick()).waiting,true);const read=await f.operations.next(cloud);assert.equal(read.operation,'availability');await f.operations.complete({...read,workerId:cloud.workerId,result:{state:'availability_read',...read.request,times:['12:30 pm']}});const diagnostic=await f.service.tick();assert.equal(diagnostic.sent,true,JSON.stringify(diagnostic));assert.match(f.sent[0].text,/nearest with Hamood is 12:30 pm/);assert.equal((await f.binding.review()).rootProposalId,null);assert.equal((await f.operations.next(cloud)).worked,false);
});


test('database JSON key order does not reject a saved interactive offer',async()=>{
 const f=await setup(true);
 await f.receive('jsonb-order-message','Haircut no beard with Hamood 5th Dec 12 pm');f.advance();await f.service.tick();await f.finish();const sent=await f.service.tick();assert.equal(sent.sent,true,JSON.stringify(sent));assert.equal(f.sent[0].type,'quick_reply');
});


for(const safe of [true,false])test('resume only a proven pre-provider guard failure: '+safe,async()=>{
 const f=await setup(true);await f.receive('guard-recovery-message','Haircut no beard with Hamood 5th Dec 12 pm');f.advance();await f.service.tick();await f.finish();const id='owner_customer_wa_turn_'+H('guard-recovery-message'),task=await f.storage.getAutonomyTask(id,owner),q=await f.workflow.review(task.metadata.response.proposalId);const reply=customerOffer(q),interactive=confirmationButtons(q);await f.storage.updateAutonomyTask(id,owner,{metadata:{...task.metadata,state:'blocked',reply,interactive,offer:{proposalId:q.id,token:offerToken(q),expiresAt:q.expiresAt},result:{sent:false,reason:safe?'customer_reply_binding_required':'provider_outcome_uncertain'}}},task.stateVersion);const result=await f.service.tick();assert.equal(result.sent===true,safe);assert.equal(f.sent.length,safe?1:0);await f.service.tick();assert.equal(f.sent.length,safe?1:0);
});

for(const uncertain of [false,true])test('historical terminal booking failure stays customer-safe while retaining operator evidence: '+uncertain,async()=>{
 const f=await setup();f.workflow.advanceConfirmed=null;await offer(f);f.advance();await f.receive('failed-confirm','Confirm');f.advance();await f.service.tick();const job=await f.operations.next(cloud);await f.operations.complete({...job,workerId:cloud.workerId,result:{state:uncertain?'uncertain':'blocked',reason:'provider_customer_book_now_needs_inspection',submissionRecorded:uncertain}});await f.service.tick();const text=f.sent.at(-1).text;assert.match(text,/haven’t been able to confirm your booking/);assert.doesNotMatch(text,/Fresha|provider|submission|reconcil|shop needs|not repeated|Nothing has been booked|Your appointment is confirmed/);const task=await f.storage.getAutonomyTask('owner_customer_wa_turn_'+H('failed-confirm'),owner);assert.equal(task.metadata.needsReview,true);assert.equal(task.metadata.operatorDiagnostic.reason,'provider_customer_book_now_needs_inspection');assert.equal(task.metadata.operatorDiagnostic.submissionRecorded,uncertain?null:false);assert.equal((await f.operations.next(cloud)).worked,false);
});

test('a verified recovered booking gets exactly one receipt-bound follow-up',async()=>{
 const f=await setup();f.workflow.advanceConfirmed=null;await offer(f);f.advance();await f.receive('recover-confirm','Confirm');f.advance();await f.service.tick();const failed=await f.operations.next(cloud);await f.operations.complete({...failed,workerId:cloud.workerId,result:{state:'blocked',reason:'provider_time_continue_needs_inspection',submissionRecorded:false}});await f.service.tick();assert.equal(f.sent.length,2);const g=await f.binding.review();await f.workflow.reconcile(g.rootProposalId);await f.finish();assert.equal((await f.service.tick()).sent,true);assert.equal(f.sent.length,3);assert.match(f.sent.at(-1).text,/Reference: 99112233/);await f.service.tick();assert.equal(f.sent.length,3);const status=await f.service.status();assert.equal(status.outcomeUpdates.length,1);assert.equal(status.outcomeUpdates[0].state,'submitted');
});

test('cloud WhatsApp confirmation automatically reconciles a lost readback and returns one verified reference',async()=>{
 const f=await setup();await offer(f);f.advance();await f.receive('auto-confirm','Confirm');f.advance();await f.service.tick();
 const failed=await f.operations.next(cloud);await f.operations.complete({...failed,workerId:cloud.workerId,result:{state:'uncertain',reason:'provider_detail_loaded_needs_inspection',submissionRecorded:true}});
 assert.equal((await f.service.tick()).waiting,true);assert.equal(f.sent.length,1);
 const read=await f.operations.next(cloud);assert.equal(read.operation,'booking_reconcile');const q=read.request;
 await f.operations.complete({...read,workerId:cloud.workerId,result:{state:'booking_verified',proposalId:q.proposalId,action:q.action,...q.details,customerRef:q.details.customer.id,walkIn:false,notifications:'provider_settings',customerCreated:false,notificationSafety:{customerId:q.details.customer.id,emailEnabled:true,textEnabled:false,whatsappEnabled:false},appointmentId:'99112233',bookingReference:'TEST1234',cancelled:false}});
 assert.equal((await f.service.tick()).sent,true);assert.match(f.sent.at(-1).text,/Reference: TEST1234/);assert.equal((await f.operations.next(cloud)).worked,false);await f.service.tick();assert.equal(f.sent.length,2);
});

test('customer conversation moves and cancels the same booking only after each fresh confirmation',async()=>{
 const f=await setup();
 await offer(f);f.advance();await f.receive('lifecycle-create','Confirm',{button:wrapped(f.sent.at(-1))});f.advance();await f.service.tick();await f.finish();await f.service.tick();
 f.model.generate=async()=>({message:JSON.stringify({intent:'reschedule',reply:'Checking',date:'2026-12-06',time:'1:00 pm',service:'',barber:'',clearFields:[]})});
 f.advance();await f.receive('lifecycle-move','Move it to 6th Dec at 1 pm');f.advance();assert.equal((await f.service.tick()).waiting,true);
 const availability=await f.operations.next(cloud);assert.equal(availability.operation,'availability');await f.operations.complete({...availability,workerId:cloud.workerId,result:{state:'availability_read',...availability.request,times:['1:00 pm']}});
 assert.equal((await f.service.tick()).waiting,true);const preparation=await f.finish();assert.equal(preparation.request.action,'reschedule');assert.equal(preparation.request.original.appointmentId,'99112233');await f.service.tick();assert.equal((await f.operations.next(cloud)).worked,false);
 f.advance();await f.receive('lifecycle-move-confirm','Confirm',{button:wrapped(f.sent.at(-1)),buttonType:'button'});f.advance();await f.service.tick();const moved=await f.finish();assert.equal(moved.request.action,'reschedule');await f.service.tick();assert.equal((await f.binding.review()).appointmentId,'99112233');assert.match(f.sent.at(-1).text,/2026-12-06/);
 f.model.generate=async()=>({message:JSON.stringify({intent:'cancel',reply:'Checking',date:'',time:'',service:'',barber:'',clearFields:[]})});
 f.advance();await f.receive('lifecycle-cancel','Please cancel my booking');f.advance();await f.service.tick();await f.finish();await f.service.tick();assert.equal((await f.operations.next(cloud)).worked,false);
 f.advance();await f.receive('lifecycle-cancel-confirm','Confirm cancellation',{button:wrapped(f.sent.at(-1)),buttonType:'button'});f.advance();await f.service.tick();const cancelled=await f.finish();assert.equal(cancelled.request.action,'cancel');assert.equal(cancelled.request.original.appointmentId,'99112233');await f.service.tick();assert.match(f.sent.at(-1).text,/Your cancellation is confirmed/);assert.equal((await f.operations.next(cloud)).worked,false);
});

for(const condition of ['uncertain','stopped','expired'])test('outcome notifications protect '+condition,async()=>{const f=await setup();f.workflow.advanceConfirmed=null;await offer(f);f.advance();await f.receive('outcome-confirm','Confirm');f.advance();await f.service.tick();const failed=await f.operations.next(cloud);await f.operations.complete({...failed,workerId:cloud.workerId,result:{state:'blocked',reason:'provider_time_continue_needs_inspection',submissionRecorded:false}});await f.service.tick();let g=await f.binding.review();await f.workflow.reconcile(g.rootProposalId);await f.finish();await f.workflow.review(g.rootProposalId);g=await f.binding.review();const state=await f.service.status();let calls=0;const notifier=createOwnerBookingOutcomeNotifier({storage:f.storage,ownerId:owner,binding:f.binding,workflow:f.workflow,config:f.config,clock:f.clock,fetchImpl:async()=>{calls++;throw Error('network lost');}});if(condition==='stopped')state.stopped=true;if(condition==='expired')g.whatsappExpiresAt=new Date(f.clock()-1).toISOString();await notifier.tick(state,g);await notifier.tick(state,g);assert.equal(calls,condition==='uncertain'?1:0);if(condition==='uncertain')assert.equal((await notifier.report(state,g))[0].state,'uncertain');});

// Sanitised structure of the retained Dec 18 button value. Both supported
// ingress envelopes are exercised; only the wrapped value is incident evidence.
function wrapped(payload,index=0){return JSON.stringify({msgid:payload.msgid,reply:payload.options[index].title+' '+(index+1),postbackText:payload.options[index].postbackText});}
test('real Gupshup wrapped cancellation payload is parsed without trusting its label',()=>{
 const raw='{"msgid":"nova-111111111111111111111111","reply":"Confirm cancellation 1","postbackText":"nova-booking:confirm:111111111111111111111111"}';
 assert.deepEqual(bookingButton(raw),{action:'confirm',token:'111111111111111111111111'});
 assert.equal(bookingButton(raw.replace('nova-111','nova-222')),null);assert.equal(bookingButton('{"reply":"Confirm"}'),null);
});
for(const type of ['button','interactive'])test('wrapped provider confirmation survives ingress '+type,async()=>{
 const f=await setup(),p=await offer(f);f.advance();await f.receive('wrapped-confirm','Confirm',{button:wrapped(p),buttonType:type});f.advance();await f.service.tick();const j=await f.finish();assert.equal(j.operation,'booking_commit');await f.service.tick();
 await f.receive('wrapped-confirm','Confirm',{button:wrapped(p),buttonType:type});f.advance();await f.service.tick();assert.equal((await f.operations.next(cloud)).worked,false);
});
for(const label of ['Confirm','Confirm cancellation','Yes'])test('unreadable button never falls back to typed '+label,async()=>{
 const f=await setup();await offer(f);const before=(await f.service.status()).offer;f.advance();await f.receive('bad-button',label,{button:'{bad json',buttonType:'button'});f.advance();await f.service.tick();assert.equal((await f.operations.next(cloud)).worked,false);assert.deepEqual((await f.service.status()).offer,before);assert.match(f.sent.at(-1).text,/button is no longer valid/);
});
for(const index of [0,1])test('stale wrapped button cannot change or confirm newer offer '+index,async()=>{
 const f=await setup(),first=await offer(f);f.advance();await f.receive('new-time','12:30 pm');f.advance();await f.service.tick();await f.finish();await f.service.tick();const before=(await f.service.status()).offer;
 f.advance();await f.receive('old-button',first.options[index].title,{button:wrapped(first,index)});f.advance();await f.service.tick();assert.equal((await f.operations.next(cloud)).worked,false);assert.deepEqual((await f.service.status()).offer,before);assert.equal((await f.binding.review()).rootProposalId,null);
});
test('ordinary question preserves offer and next typed confirmation binds to it',async()=>{
 const f=await setup();await offer(f);const before=(await f.service.status()).offer;f.advance();await f.receive('price-question','How much does it cost?');f.advance();await f.service.tick();assert.deepEqual((await f.service.status()).offer,before);assert.equal((await f.operations.next(cloud)).worked,false);
 f.advance();await f.receive('after-question-confirm','Confirm');f.advance();await f.service.tick();assert.equal((await f.finish()).operation,'booking_commit');
});
test('offer token binds action customer original appointment and channel, stable under JSONB order',()=>{
 const p={id:'proposal',action:'cancel',details:{customer:{id:'100'},date:'2026-12-19'},original:{appointmentId:'123'},expiresAt:'2026-12-18T22:00:00Z'},scope={contactId:'abc',conversationId:'wa-abc',testRunId:'run1',customerId:'100'};
 const token=offerToken(p,scope);assert.equal(token,offerToken(reorder(p),reorder(scope)));
 for(const changed of [{...scope,contactId:'other'},{...scope,testRunId:'run2'},{...scope,conversationId:'other'}])assert.notEqual(token,offerToken(p,changed));
 assert.notEqual(token,offerToken({...p,action:'reschedule'},scope));assert.notEqual(token,offerToken({...p,original:{appointmentId:'124'}},scope));assert.notEqual(token,offerToken({...p,details:{...p.details,customer:{id:'101'}}},scope));
});

test('fresh cancellation request after expired pending offer uses the verified active booking',async()=>{
 const f=await setup();await offer(f);f.advance();await f.receive('expired-create','Confirm');f.advance();await f.service.tick();await f.finish();await f.service.tick();
 f.model.generate=async()=>({message:JSON.stringify({intent:'cancel',reply:'Checking',service:'',barber:'',date:'',time:'',clearFields:[]})});
 f.advance();await f.receive('cancel-first','Please cancel');f.advance();await f.service.tick();await f.finish();await f.service.tick();const old=f.sent.at(-1);
 f.advance(601000);await f.operations.next(cloud);await f.receive('cancel-fresh','Please cancel my appointment');f.advance();await f.service.tick();const prep=await f.finish();assert.equal(prep.operation,'booking_prepare');assert.equal(prep.request.original.appointmentId,'99112233');await f.service.tick();assert.notEqual(f.sent.at(-1).msgid,old.msgid);
 f.advance();await f.receive('cancel-fresh-button','Confirm cancellation',{button:wrapped(f.sent.at(-1))});f.advance();await f.service.tick();const commit=await f.finish();assert.equal(commit.request.action,'cancel');assert.equal(commit.request.original.appointmentId,'99112233');
});
test('a button batched with newer details cannot approve either offer',async()=>{
 const f=await setup(),p=await offer(f);f.advance();await f.receive('mixed-button','Confirm',{button:wrapped(p)});f.advance(100);await f.receive('mixed-detail','12:30 pm');f.advance();await f.service.tick();const prep=await f.finish();assert.equal(prep.operation,'booking_prepare');assert.equal(prep.request.details.time,'12:30 pm');assert.equal((await f.binding.review()).rootProposalId,null);
});


test('Dec 18 incident: old creation failure cannot report a newer cancellation',async()=>{
 const f=await setup();await offer(f);f.advance();await f.receive('incident-create','Confirm');f.advance();await f.service.tick();await f.finish();await f.service.tick();
 const old=await f.storage.getAutonomyTask('owner_customer_wa_turn_'+H('incident-create'),owner);
 await f.storage.updateAutonomyTask(old.id,owner,{metadata:{...old.metadata,needsReview:true,reply:'Sorry, I haven’t been able to confirm your booking yet.'}},old.stateVersion);
 f.model.generate=async()=>({message:JSON.stringify({intent:'cancel',reply:'Checking',date:'',time:'',service:'',barber:'',clearFields:[]})});
 f.advance();await f.receive('incident-cancel','Cancel my booking');f.advance();await f.service.tick();await f.finish();await f.service.tick();
 f.advance();await f.receive('incident-button','Confirm cancellation',{button:wrapped(f.sent.at(-1)),buttonType:'button'});f.advance();await f.service.tick();await f.finish();await f.service.tick();
 assert.equal(f.sent.filter(x=>x.text?.startsWith('Your cancellation is confirmed')).length,1);
 const state=await f.service.status(),g=await f.binding.review();let calls=0;
 for(let i=0;i<3;i++){const restarted=createOwnerBookingOutcomeNotifier({storage:f.storage,ownerId:owner,binding:f.binding,workflow:f.workflow,config:f.config,clock:f.clock,fetchImpl:async()=>{calls++;throw Error('must not send');}});await restarted.tick(state,g);}
 assert.equal(calls,0);assert.equal((await f.operations.next(cloud)).worked,false);
});

test('quoted typed Confirm cannot approve a different newer offer',async()=>{
 const f=await setup();await offer(f);f.advance();await f.receive('quoted-new-time','12:30 pm');f.advance();await f.service.tick();await f.finish();await f.service.tick();
 f.advance();await f.receive('quoted-old-confirm','Confirm',{replyTo:'old-provider-offer-id'});f.advance();await f.service.tick();const j=await f.operations.next(cloud);assert.equal(j.operation,'booking_prepare');assert.equal((await f.binding.review()).rootProposalId,null);
});
