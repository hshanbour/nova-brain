import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createFreshaBookingWorkflow} from '../src/booking/fresha-booking-workflow.js';

test('cancelled customer test can recover failed restoration without duplicate jobs or calendar writes',async()=>{
 const storage=createInMemoryStorage();await storage.initialize({owner:{id:'owner'},projects:[{id:'sharp-cuts-web',name:'Synthetic'}]});
 const jobs=new Map([['failed',{id:'failed',status:'blocked',result:{state:'blocked'}}]]);let requests=0;
 const operations={async result(id){return jobs.get(id);},async notifications(scope,{requestId}){assert.equal(scope.action,'restore');requests++;const j={id:requestId,status:'queued'};jobs.set(j.id,j);return j;}};
 const workflow=createFreshaBookingWorkflow({storage,ownerId:'owner',operations,ownerCustomerTest:{async recordReceipt(){},async notificationScope(action){return{action};}}});
 await storage.createAutonomyTask({id:'cancelled-test',ownerId:'owner',projectId:'sharp-cuts-web',title:'Synthetic',objective:'Synthetic',taskType:'fresha_proposal',metadata:{connectedExecution:'sharp_cuts_booking_proposals_v1',principal:'owner_preview',action:'cancel',state:'verified',restorationJobId:'failed',receipt:{customer:{id:'synthetic'},cancelled:true}}});
 const a=await workflow.restoreNotifications('cancelled-test'),b=await workflow.restoreNotifications('cancelled-test');assert.equal(a.id,b.id);assert.equal(requests,1);
 jobs.set(a.id,{...a,status:'completed',result:{state:'notifications_verified',restorePending:false}});assert.equal((await workflow.restoreNotifications('cancelled-test')).status,'completed');assert.equal(requests,1);
 await assert.rejects(()=>workflow.restoreNotifications('cancelled-test',{kind:'whatsapp',contactId:'other'}));
 const row=await storage.getAutonomyTask('cancelled-test','owner');await storage.updateAutonomyTask(row.id,'owner',{metadata:{...row.metadata,receipt:{...row.metadata.receipt,cancelled:false}}},row.stateVersion);
 await assert.rejects(()=>workflow.restoreNotifications('cancelled-test'),{code:'verified_customer_cancellation_required'});
});
