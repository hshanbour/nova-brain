import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreparedPages,retryFreshaRead} from '../src/booking/fresha-prepared-pages.js';
import {readNotificationProof} from '../src/booking/fresha-notification-proof.js';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createFreshaBookingWorkflow} from '../src/booking/fresha-booking-workflow.js';

test('21:33 sequence: claimed form survives 22-second work crossing former two-minute expiry',async()=>{
 let now=Date.parse('2026-12-18T21:31:42.199Z'),closed=0;const timers=[];
 const cache=createPreparedPages({clock:()=>now,schedule(fn,delay){const t={fn,delay};timers.push(t);return t;},cancel(t){t.cancelled=true;}});
 const p={async close(){closed++;}};cache.retain('exact','hash',p,{beforeIds:['old']});
 now=Date.parse('2026-12-18T21:33:36.218Z');const held=await cache.take('exact','hash');
 now+=21580;timers[0].fn();assert.equal(held.p,p);assert.equal(closed,0);assert.equal(timers[0].cancelled,true);assert.equal(await cache.take('exact','hash'),null);
});
test('expired cache is discarded; mismatched proposal never becomes a fresh write',async()=>{
 let now=0,closed=0;const cache=createPreparedPages({clock:()=>now,schedule:()=>({}),cancel(){}}),p={async close(){closed++;}};
 cache.retain('a','hash',p);now=13*60000;assert.equal(await cache.take('a','hash'),null);assert.equal(closed,1);
 cache.retain('b','hash',p);await assert.rejects(cache.take('b','other'),/binding/);assert.equal(closed,2);
});
test('only a timed-out read is retried once; mismatches and repeated timeouts stop',async()=>{
 let count=0;assert.equal(await retryFreshaRead(async()=>{if(++count===1)throw Object.assign(Error('timeout'),{name:'TimeoutError'});return 'loaded';}),'loaded');assert.equal(count,2);
 count=0;await assert.rejects(retryFreshaRead(async()=>{count++;throw Error('wrong_customer');}),/wrong_customer/);assert.equal(count,1);
 count=0;await assert.rejects(retryFreshaRead(async()=>{count++;throw Object.assign(Error('timeout'),{name:'TimeoutError'});}));assert.equal(count,2);
});
test('commit proof is scoped, expires, and is invalidated by restoration without a browser',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-proof-')),customer={id:'99001122',email:'owner@example.test',mobile:'+447700900001',testRunId:'run',notificationPolicy:'email_only_no_sms'},now=Date.parse('2026-12-18T21:30Z');
 const proof={customerId:customer.id,email:customer.email,mobile:customer.mobile,testRunId:'run',pending:true,verifiedAt:new Date(now).toISOString(),expiresAt:new Date(now+600000).toISOString(),observed:{emailEnabled:true,textEnabled:false,whatsappEnabled:false}};
 try{await mkdir(join(root,'notification-recovery'));const file=join(root,'notification-recovery',customer.id+'.json');await writeFile(file,JSON.stringify(proof));assert.equal((await readNotificationProof(root,customer,()=>now)).textEnabled,false);
  await assert.rejects(readNotificationProof(root,{...customer,testRunId:'other'},()=>now));await assert.rejects(readNotificationProof(root,customer,()=>now+600001));
  await writeFile(file,JSON.stringify({...proof,pending:false}));await assert.rejects(readNotificationProof(root,customer,()=>now));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('separate setup precedes form preparation, and failed preparation queues restoration once',async()=>{
 const now=Date.parse('2026-12-18T21:30Z'),storage=createInMemoryStorage();await storage.initialize({owner:{id:'owner'},projects:[{id:'sharp-cuts-web',name:'Test'}]});
 const customer={id:'99001122',testRunId:'run'},jobs=new Map(),calls=[];
 const binding={async customer(){return customer;},async review(){return{configured:true,testRunId:'run',expiresAt:new Date(now+3600000).toISOString()};},async notificationScope(action){return{action,customer};}};
 const operations={async status(){return{workerFresh:true,worker:{localOnly:false,state:'business_visible'},catalogue:{services:[{name:'Haircut',durationMinutes:25}],staff:['Hamood']}};},async result(id){return jobs.get(id);},async notifications(scope,{requestId}){calls.push(scope.action);const j={id:requestId,operation:'owner_notifications',status:'queued'};jobs.set(j.id,j);return j;},async enqueueBooking({operation,request,requestId}){calls.push(operation);const j={id:requestId,operation,request,status:'queued'};jobs.set(j.id,j);return j;}};
 const wf=createFreshaBookingWorkflow({storage,ownerId:'owner',operations,ownerCustomerTest:binding,clock:()=>now});
 const p=await wf.prepare({testOnly:true,ownerCustomerTest:true,requestId:'lifecycle-request',date:'2026-12-19',time:'11:00 am',service:'Haircut',barber:'Hamood'});
 assert.deepEqual(calls,['suppress']);jobs.get(p.jobId).status='completed';jobs.get(p.jobId).result={state:'notifications_verified',emailEnabled:true,textEnabled:false,whatsappEnabled:false,restorePending:true};
 const ready=await wf.review(p.id);assert.deepEqual(calls,['suppress','booking_prepare']);
 Object.assign(jobs.get(ready.jobId),{status:'blocked',result:{state:'blocked',submissionRecorded:false}});
 await wf.review(p.id);await wf.review(p.id);assert.deepEqual(calls,['suppress','booking_prepare','restore']);
 assert.equal((await storage.getAutonomyTask(p.id,'owner')).metadata.state,'expired_unsubmitted');
});
