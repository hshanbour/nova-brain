import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingConversation,bookingTimeLabel} from '../src/booking/customer-conversation.js';
import {createOpenAIModelProvider} from '../src/providers/openai-model-provider.js';
test('customer turn satisfies actual provider contract and queues only an authorised read',async()=>{
 let sent,queued;const messages=[],activities=[];
 const plan={reply:'Checking only.',intent:'availability',service:'Haircut',barber:'Hamood',date:'2026-11-22',time:'',appointmentId:'',explicitConfirmation:false,agreesAlternativeBarber:false};
 const provider=createOpenAIModelProvider({apiKey:'synthetic-test-key',model:'test-model',fetchImpl:async(_url,options)=>{sent=JSON.parse(options.body);return new Response(JSON.stringify({id:'test-response',output_text:JSON.stringify(plan)}));}});
 const storage={async getActivity(){return null;},async ensureConversation(x){return x;},async listMessages(){return[];},async appendMessage(m){messages.push(m);},async appendActivity(a){activities.push(a);}};
 const operations={async status(){return{catalogue:{services:[{name:'Haircut'}],staff:['Hamood']},jobs:[]};},async request(request,principal){queued={request,principal};return{id:'read-receipt'};}};
 const service=createBookingConversation({storage,ownerId:'test-owner',modelProvider:provider,operations,clock:()=>Date.parse('2026-11-21T13:00:00Z')});
 const result=await service.turn({message:'Check tomorrow with Hamood, do not book.',requestId:'provider-contract-test'});
 assert.equal(queued.request.operation,'availability');assert.equal(result.bookingWritten,false);assert.equal(result.jobId,'read-receipt');assert.deepEqual(sent.tools,[]);assert.equal(sent.input.length,1);assert.equal(messages.length,2);assert.equal(activities[0].action,'sharp_cuts_customer_booking_turn');assert.ok(!JSON.stringify(sent).includes('test-owner'));
});

test('natural owner request prepares an isolated proposal but never confirms it',async()=>{
 let prepared,confirmed=false;const plan={reply:'Booked!',intent:'create',service:'Haircut',barber:'Hamood',date:'2026-12-05',time:'14:00'};
 const storage={async getActivity(){return null;},async ensureConversation(x){return x;},async listMessages(){return[];},async appendMessage(){},async appendActivity(){}};
 const service=createBookingConversation({storage,ownerId:'owner',modelProvider:{async generate(){return{message:JSON.stringify(plan)};}},operations:{async status(){return{catalogue:{services:[{name:'Haircut'}],staff:['Hamood']},jobs:[]};}},bookingWorkflow:{async prepare(input){prepared=input;return{id:'proposal',action:'create',details:input};},async confirm(){confirmed=true;}}});
 const result=await service.turn({message:'Prepare a walk-in haircut tomorrow at 2 pm with Hamood',testOnly:true,requestId:'isolated-natural-test'});
 assert.equal(prepared.time,'2:00 pm');assert.equal(prepared.testOnly,true);assert.equal(result.proposalId,'proposal');assert.equal(result.bookingWritten,false);assert.equal(confirmed,false);assert.match(result.message,/No calendar change has been submitted/);assert.ok(!result.message.includes('Booked!'));
});

test('customer clock formatting preserves noon, midnight and minutes and rejects ambiguous input',()=>{
 for(const [input,expected] of [['12 pm','12:00 pm'],['12:00 PM','12:00 pm'],['12:00','12:00 pm'],['00:00','12:00 am'],['14:30','2:30 pm'],['1:05 p.m.','1:05 pm'],['noon','12:00 pm'],['','']])assert.equal(bookingTimeLabel(input),expected);
 for(const input of ['12','13 pm','24:00','12:99 pm','12 or 1 pm'])assert.throws(()=>bookingTimeLabel(input),{code:'invalid_booking_time'});
});

test('different-day request checks real slots for the same booking without silently retaining its old time',async()=>{
 const queued=[];const receipt={service:'Haircut',barber:'Hamood',date:'2026-12-19',time:'11:00 am',appointmentId:'123456',cancelled:false};
 const storage={async getActivity(){return null;},async ensureConversation(x){return x;},async listMessages(){return[];},async appendMessage(){},async appendActivity(){}};
 const conversation=createBookingConversation({storage,ownerId:'owner',clock:()=>Date.parse('2026-12-18T17:00Z'),modelProvider:{async generate(){return{message:JSON.stringify({...receipt,date:'2026-12-20',reply:'Checking',intent:'create',clearFields:[]})};}},bookingWorkflow:{async review(){return{id:'same-booking',state:'verified',receipt,details:receipt};},async prepare(){throw Error('must_check_availability_first');}},operations:{async status(){return{catalogue:{services:[{name:'Haircut'}],staff:['Hamood','Other']},jobs:[]};},async request(q){queued.push(q);return{id:'read-'+queued.length};}}});
 const r=await conversation.turn({message:'Move it to 20th Dec',proposalId:'same-booking',testOnly:true,ownerCustomerTest:true,requestId:'move-date-natural'});
 assert.equal(r.availabilityCriteria.action,'reschedule');assert.equal(r.availabilityCriteria.previousProposalId,'same-booking');assert.equal(r.availabilityCriteria.date,'2026-12-20');assert.equal(r.availabilityCriteria.time,'');assert.equal(r.availabilityCriteria.barber,'Hamood');assert.equal(queued.length,2);
});

test('unverified channel and cross-contact history are denied before reading storage or invoking model',async()=>{
 const blocked=new Proxy({},{get(){throw Error('private_dependency_touched');}});
 const service=createBookingConversation({storage:blocked,modelProvider:blocked,operations:blocked,ownerId:'owner'});
 await assert.rejects(()=>service.turn({message:'Hello',requestId:'guest-turn-test'},{kind:'whatsapp',contactId:'a'.repeat(64)}),{code:'verified_booking_channel_required'});
 await assert.rejects(()=>service.turn({message:'Hello',requestId:'guest-turn-test',conversationId:'whatsapp_sharp-cuts-web_'+'b'.repeat(32)},{kind:'whatsapp',channelVerified:true,contactId:'a'.repeat(64)}),{code:'contact_conversation_required'});
});

for(const controlled of [false,true])test('model receives current scoped booking capabilities: '+controlled,async()=>{
 let context;const storage={async getActivity(){return null;},async ensureConversation(x){return x;},async listMessages(){return[];},async appendMessage(){},async appendActivity(){}};
 const service=createBookingConversation({storage,ownerId:'owner',operations:{async status(){return{workerFresh:true,paused:false,worker:{localOnly:false,state:'business_visible'},catalogue:{services:[],staff:[]},jobs:[]};}},bookingWorkflow:{},modelProvider:{async generate(input){context=input.systemContext;return{message:JSON.stringify({reply:'How can I help?',intent:'enquiry',time:''})};}}});
 await service.turn({message:'Can you help me book?',requestId:'scoped-capability-test',testOnly:controlled,ownerCustomerTest:controlled});
 assert.match(context,/"liveAvailability":true/);assert.ok(context.includes('"create":'+controlled));assert.ok(!context.includes('Customer identity and booking ownership cannot currently be verified'));
});
