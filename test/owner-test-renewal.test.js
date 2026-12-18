import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createOwnerCustomerTest} from '../src/booking/owner-customer-test.js';
const ID='sharp_cuts_owner_customer_test_20261204';
async function fixture(){
 const now=Date.parse('2026-12-14T11:00Z'),storage=createInMemoryStorage({clock:()=>new Date(now)});
 await storage.initialize({owner:{id:'owner'},projects:[{id:'sharp-cuts-web',name:'Synthetic'}]});
 const customer={id:'99001122',name:'Synthetic',email:'owner@example.test',mobile:'+447700900001'};
 const seed=async(id,metadata)=>{const t=await storage.createAutonomyTask({id,ownerId:'owner',projectId:'sharp-cuts-web',title:'Synthetic',objective:'Test',taskType:'test',maxSteps:1,maxRetries:0,metadata});return storage.updateAutonomyTask(id,'owner',{status:'completed'},t.stateVersion);};
 const result={state:'notifications_verified',action:'restore',customerId:customer.id,emailEnabled:true,textEnabled:true,whatsappEnabled:true,restorePending:false,observedAt:new Date(now).toISOString()};
 const op={connectedExecution:'sharp_cuts_fresha_operations_v1',operation:'owner_notifications',request:{action:'restore',customer,testRunId:'old-run'},result};
 await seed('restore',op);await seed('inspect',{...op,request:{...op.request,action:'inspect'},result:{...result,action:'inspect'}});
 const receipt={state:'booking_verified',cancelled:true,appointmentId:'12345678',customerRef:customer.id,customer:{...customer,testRunId:'old-run'}};
 await seed('cancel-job',{connectedExecution:'sharp_cuts_fresha_operations_v1',operation:'booking_commit',request:{proposalId:'cancel-proposal'},result:receipt});
 await seed('cancel-proposal',{connectedExecution:'sharp_cuts_booking_proposals_v1',state:'verified',action:'cancel',rootId:'root-proposal',jobId:'cancel-job',restorationJobId:'restore',receipt});
 await seed(ID,{scope:'owner_customer_test_v1',customer,whatsapp:'+447700900002',notificationsApproved:true,testRunId:'old-run',rootProposalId:'root-proposal',currentProposalId:'cancel-proposal',appointmentId:'12345678',expiresAt:new Date(now-1000).toISOString()});
 const binding=createOwnerCustomerTest({storage,ownerId:'owner',clock:()=>now});
 const mutate=async(id,fn)=>{const t=await storage.getAutonomyTask(id,'owner');await storage.updateAutonomyTask(id,'owner',{metadata:fn(t.metadata)},t.stateVersion);};
 const renew=()=>binding.fresh({confirmation:'FRESH_OWNER_CUSTOMER_TEST',notificationsRestored:true,notificationJobId:'inspect'});
 return{storage,binding,mutate,renew,now};
}
test('verified cancellation and restored settings retire the exact old grant, preserving its receipts',async()=>{
 const f=await fixture(),r=await f.renew();assert.equal(r.appointmentId,undefined);assert.equal(r.rootProposalId,null);assert.notEqual(r.testRunId,'old-run');assert.equal(r.whatsappStartedAt,undefined);
 assert.equal((await f.storage.getAutonomyTask('owner_customer_test_archive_old-run','owner')).metadata.appointmentId,'12345678');
 assert.equal((await f.storage.getAutonomyTask('cancel-proposal','owner')).metadata.receipt.cancelled,true);
 await assert.rejects(()=>f.binding.assertActive({id:r.customer.id,testRunId:'old-run'}),{code:'customer_test_offer_superseded'});
 await assert.rejects(()=>f.renew(),{code:'close_previous_test_first'});
});

for(const uncertain of [false,true])test('failed creation retirement requires exact no-Save journal reconciliation: '+uncertain,async()=>{
 const f=await fixture();let grant=await f.storage.getAutonomyTask(ID,'owner');
 await f.mutate(ID,m=>({...m,appointmentId:null,currentProposalId:null}));
 const metadata={connectedExecution:'sharp_cuts_fresha_operations_v1',operation:'booking_reconcile',request:{proposalId:'root-proposal'},result:{state:uncertain?'uncertain':'blocked',reason:uncertain?'provider_readback_timeout':'no_provider_submission_recorded',submissionRecorded:uncertain}};
 const job=await f.storage.createAutonomyTask({id:'no-save-proof',ownerId:'owner',projectId:'sharp-cuts-web',title:'Test',objective:'Test',taskType:'test',metadata});await f.storage.updateAutonomyTask(job.id,'owner',{status:'blocked'},job.stateVersion);
 await f.storage.createAutonomyTask({id:'root-proposal',ownerId:'owner',projectId:'sharp-cuts-web',title:'Test',objective:'Test',taskType:'test',metadata:{connectedExecution:'sharp_cuts_booking_proposals_v1',state:'failed_before_submission',action:'create',details:{customer:{...grant.metadata.customer,testRunId:'old-run'}},noSubmissionJobId:job.id,restorationJobId:'restore'}});
 if(uncertain)await assert.rejects(f.renew(),{code:'existing_test_requires_calendar_reconciliation'});
 else{const fresh=await f.renew();assert.equal(fresh.rootProposalId,null);assert.notEqual(fresh.testRunId,'old-run');assert.ok(await f.storage.getAutonomyTask('no-save-proof','owner'));}
});
for(const [name,id,change] of [
 ['unconfirmed cancellation','cancel-proposal',m=>({...m,state:'submitted'})],
 ['different appointment','cancel-job',m=>({...m,result:{...m.result,appointmentId:'87654321'}})],
 ['different customer','cancel-proposal',m=>({...m,receipt:{...m.receipt,customerRef:'another'}})],
 ['different run','restore',m=>({...m,request:{...m.request,testRunId:'other-run'}})],
 ['restoration still pending','restore',m=>({...m,result:{...m.result,restorePending:true}})],
 ['stale inspection','inspect',m=>({...m,result:{...m.result,observedAt:'2026-12-13T00:00Z'}})],
 ['suppression is not restoration','inspect',m=>({...m,request:{...m.request,action:'suppress'}})]
])test('renewal refuses '+name,async()=>{const f=await fixture();await f.mutate(id,change);await assert.rejects(()=>f.renew());assert.equal((await f.storage.getAutonomyTask(ID,'owner')).metadata.testRunId,'old-run');});
