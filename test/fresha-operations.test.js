import test from 'node:test';import assert from 'node:assert/strict';
import {createFreshaOperations,BOOKING_SCOPE} from '../src/booking/fresha-operations.js';
import {createFreshaConnectionWorker} from '../src/booking/fresha-connection-worker.js';
test('owner remote login prevents worker navigation and only reports a held heartbeat',async()=>{const calls=[];const worker=createFreshaConnectionWorker({client:{async request(path,payload){calls.push({path,payload});return{worked:false,held:true};}},session:new Proxy({},{get(){throw Error('browser_must_not_be_touched');}}),workerId:'fresha-cloud-test',ownerLoginMode:true});await worker.runOnce();assert.equal(calls.length,1);assert.equal(calls[0].path,'/api/admin/worker/fresha-operations/next');assert.equal(calls[0].payload.connection.state,'owner_intervention_required');});
function fixture(){const rows=new Map();let now=Date.parse('2026-11-21T13:00:00Z');const storage={async listProjects(){return[{id:'sharp-cuts-web'}];},async getAutonomyTask(id,o){const t=rows.get(id);return t?.ownerId===o?structuredClone(t):null;},async createAutonomyTask(t){if(rows.has(t.id))throw Error('duplicate');const row={...t,status:'queued',stateVersion:1,createdAt:new Date(now).toISOString()};rows.set(t.id,row);return structuredClone(row);},async updateAutonomyTask(id,o,p,v){const t=rows.get(id);if(t?.ownerId!==o||t.stateVersion!==v)return null;const row={...t,...p,stateVersion:v+1};rows.set(id,row);return structuredClone(row);},async listAutonomyTasks(o,{executionScope}){return[...rows.values()].filter(x=>x.ownerId===o&&x.metadata?.connectedExecution===executionScope).map(x=>structuredClone(x));}};return{rows,service:createFreshaOperations({storage,ownerId:'owner',clock:()=>now}),advance(){now+=181000;}};}
const worker={workerId:'fresha-unit-worker',connection:{state:'business_visible',localOnly:true}};

for(const success of[false,true])test('unsaved control inspection stores terminal receipt without booking fields: '+success,async()=>{const f=fixture();await f.service.request({operation:'booking_controls',requestId:'unsaved-controls-test'});const w={...worker,connection:{state:'business_visible',localOnly:false}},j=await f.service.next(w);const r=await f.service.complete({...j,workerId:w.workerId,result:success?{state:'controls_inspected',writes:false}:{state:'blocked',reason:'provider_service_needs_inspection'}});assert.equal(r.status,success?'completed':'blocked');assert.equal((await f.service.next(w)).worked,false);});
test('empty availability requires positive provider evidence instead of early loading',async()=>{const f=fixture();await f.service.request({operation:'availability',requestId:'empty-availability-loading',date:'2026-11-22',barber:'Hamood',service:'Haircut'});const c=await f.service.next(worker);const r=await f.service.complete({...c,workerId:worker.workerId,result:{state:'availability_read',date:'2026-11-22',barber:'Hamood',service:'Haircut',times:[]}});assert.equal(r.status,'blocked');});
test('invalid calendar dates cannot enter the provider queue',async()=>{const f=fixture();for(const date of ['2026-99-22','2026-11-31'])await assert.rejects(()=>f.service.request({operation:'availability',requestId:'invalid-date-'+date,date,barber:'Hamood',service:'Haircut'}),{code:'service_barber_future_date_required'});});
test('an availability job cannot accept an unrelated catalogue receipt',async()=>{const f=fixture();await f.service.request({operation:'availability',requestId:'wrong-receipt-kind',date:'2026-11-22',barber:'Hamood',service:'Haircut'});const c=await f.service.next(worker);const r=await f.service.complete({...c,workerId:worker.workerId,result:{state:'catalogue_read',services:[{name:'Haircut'}],staff:['Hamood']}});assert.equal(r.status,'blocked');});
test('empty provider selectors do not count as a verified catalogue',async()=>{const f=fixture();await f.service.request({operation:'catalogue',requestId:'empty-live-catalogue'});const c=await f.service.next(worker);const r=await f.service.complete({...c,workerId:worker.workerId,result:{state:'catalogue_read',services:[],staff:[]}});assert.equal(r.status,'blocked');});
test('new read queue cannot release historical tasks or dispatch writes',async()=>{const f=fixture();f.rows.set('old',{id:'old',ownerId:'owner',projectId:'sharp-cuts-web',status:'queued',metadata:{}});await assert.rejects(()=>f.service.request({operation:'create'}));const j=await f.service.request({operation:'catalogue',requestId:'catalogue-001'});const claim=await f.service.next(worker);assert.equal(claim.taskId,j.id);assert.equal(f.rows.get('old').status,'queued');});
test('pause and unauthenticated provider stop dispatch',async()=>{const f=fixture();await f.service.request({operation:'catalogue',requestId:'catalogue-002'});assert.equal((await f.service.next({...worker,connection:{state:'sign_in_required'}})).worked,false);await f.service.pause(true);assert.equal((await f.service.next(worker)).worked,false);await assert.rejects(()=>f.service.request({operation:'catalogue',requestId:'catalogue-003'}),{code:'booking_paused'});});
test('duplicate request returns same task but changed parameters are rejected',async()=>{const f=fixture();const v={operation:'availability',requestId:'same-availability',date:'2026-11-22',barber:'Hamood',service:'Haircut'};const a=await f.service.request(v);assert.equal((await f.service.request(v)).id,a.id);await assert.rejects(()=>f.service.request({...v,barber:'Other'}),{code:'duplicate_request_conflict'});});
test('one executor only and expired lease requires reconciliation',async()=>{const f=fixture();await f.service.request({operation:'catalogue',requestId:'catalogue-004'});const claims=await Promise.all([f.service.next(worker),f.service.next({...worker,workerId:'fresha-second-worker'})]);assert.equal(claims.filter(x=>x.worked).length,1);f.advance();await f.service.next(worker);assert.equal([...f.rows.values()].find(x=>!x.metadata.control).status,'blocked');});

test('lost claim response recovers only the same live lease to the same verified executor',async()=>{
 const f=fixture();await f.service.request({operation:'catalogue',requestId:'lost-claim-response'});
 const first=await f.service.next(worker),recovered=await f.service.next(worker);
 assert.equal(recovered.recoveredDelivery,true);for(const k of ['taskId','leaseToken','version'])assert.equal(recovered[k],first[k]);
 assert.equal((await f.service.next({...worker,workerId:'fresha-other-worker'})).worked,false);
 assert.equal((await f.service.next({...worker,connection:{state:'sign_in_required'}})).worked,false);
 await f.service.pause(true);assert.equal((await f.service.next(worker)).worked,false);
});
test('receipts are lease-bound and customer-bound and strip private provider payloads',async()=>{const f=fixture();const p={kind:'whatsapp',contactId:'contact-a'},j=await f.service.request({operation:'catalogue',requestId:'customer-request'},p),claim=await f.service.next(worker);await assert.rejects(()=>f.service.complete({...claim,workerId:'fresha-wrong-worker',result:{}}),{code:'receipt_binding_invalid'});await f.service.complete({...claim,workerId:worker.workerId,result:{state:'catalogue_read',services:[{name:'Haircut',durationMinutes:25,priceGbp:20,cookie:'secret'}],staff:['Hamood'],auth:'secret'}});await assert.rejects(()=>f.service.result(j.id,{kind:'whatsapp',contactId:'contact-b'}),{code:'booking_access_denied'});const result=await f.service.result(j.id,p);assert.ok(!JSON.stringify(result).includes('secret'));});
test('mismatched availability receipt cannot become a claimed live slot',async()=>{const f=fixture();await f.service.request({operation:'availability',requestId:'availability-006',date:'2026-11-22',barber:'Hamood',service:'Haircut'});const c=await f.service.next(worker);const r=await f.service.complete({...c,workerId:worker.workerId,result:{state:'availability_read',date:'2026-11-22',barber:'Other',service:'Haircut',times:['2:00 pm']}});assert.equal(r.status,'blocked');assert.equal((await f.service.status()).remindersEnabled,false);});

test('verified cancellation restoration key is durable and cannot be reused with changed preferences',async()=>{
 const f=fixture(),request={approved:true,action:'restore',customer:{id:'107005986',email:'hamodehshanbour@yahoo.com',mobile:'+447960672981'},testRunId:'synthetic'},key={requestId:'synthetic-cancel-restore'};
 const first=await f.service.notifications(request,key),j=await f.service.next(worker);
 await f.service.complete({...j,workerId:worker.workerId,result:{state:'notifications_verified',action:'restore',customerId:request.customer.id,emailEnabled:true,textEnabled:true,whatsappEnabled:true,restorePending:false}});
 assert.equal((await f.service.notifications(request,key)).id,first.id);assert.equal((await f.service.next(worker)).worked,false);
 await assert.rejects(()=>f.service.notifications({...request,action:'suppress'},key),{code:'duplicate_request_conflict'});
});

test('unchanged reschedule recovery requires an exact original read receipt, not a desired-time or another-customer claim',async()=>{
 for(const changed of [null,'time','customerRef','appointmentId']){
  const f=fixture(),original={appointmentId:'99001122',date:'2026-11-22',time:'2:00 pm',start:'2026-11-22T14:00Z',end:'2026-11-22T14:25Z',service:'Haircut',barber:'Hamood',durationMinutes:25,customerRef:'test-customer',cancelled:false},proposalId='fresha_proposal_'+'b'.repeat(40);
  await f.service.enqueueBooking({operation:'booking_reconcile',requestId:'unchanged-recovery-'+String(changed),request:{testOnly:true,action:'reschedule',proposalId,details:{...original,time:'2:30 pm'},original}});
  const j=await f.service.next({...worker,connection:{...worker.connection,localOnly:false}}),observed={...original};if(changed)observed[changed]='wrong';
  const r=await f.service.complete({...j,workerId:worker.workerId,result:{state:'booking_unchanged',proposalId,action:'reschedule',appointmentId:original.appointmentId,originalReceipt:observed,reason:'original_booking_unchanged'}});
  assert.equal(r.status,'blocked');assert.equal(r.result.originalVerified===true,changed===null);assert.notEqual(r.result.state,'booking_verified');
 }
});


test('customer candidate read uses cloud lease only and never accepts an identity grant',async()=>{
 const f=fixture(),q={source:'authenticated_whatsapp_inbound',phone:'+447700900111',contactId:'a'.repeat(64),sourceRecordRef:'b'.repeat(64)};
 const first=await f.service.customerLookup(q);assert.equal((await f.service.customerLookup(q)).id,first.id);assert.equal((await f.service.next(worker)).worked,false);
 const cloud={...worker,connection:{state:'business_visible',localOnly:false}},job=await f.service.next(cloud);assert.equal(job.operation,'customer_lookup');
 const r=await f.service.complete({...job,workerId:cloud.workerId,result:{state:'customer_candidates_read',contactId:q.contactId,sourceRecordRef:q.sourceRecordRef,candidates:[{id:'99001122',email:'never-expose@example.test'}],identityVerified:false,bookingAccessGranted:false}});
 assert.equal(r.status,'completed');assert.equal(r.result.match,'single_exact_contact');assert.equal(r.result.bookingAccessGranted,false);assert.ok(!JSON.stringify(r.result).includes('email'));
 await assert.rejects(()=>f.service.customerLookup({...q,phone:'+447700900112'}),{code:'duplicate_request_conflict'});
 await assert.rejects(()=>f.service.request({operation:'customer_lookup',...q,requestId:'untrusted-lookup'}));
});


test('customer lookup rejects forged identity grants and unrelated contact receipts',async()=>{
 for(const change of [{identityVerified:true},{bookingAccessGranted:true},{contactId:'c'.repeat(64)},{sourceRecordRef:'d'.repeat(64)}]){
  const f=fixture(),q={source:'authenticated_whatsapp_inbound',phone:'+447700900111',contactId:'a'.repeat(64),sourceRecordRef:'b'.repeat(64)};await f.service.customerLookup(q);const claim=await f.service.next({...worker,connection:{state:'business_visible',localOnly:false}});
  const r=await f.service.complete({...claim,workerId:worker.workerId,result:{state:'customer_candidates_read',contactId:q.contactId,sourceRecordRef:q.sourceRecordRef,candidates:[{id:'99001122'}],identityVerified:false,bookingAccessGranted:false,...change}});assert.equal(r.status,'blocked');
 }
});
