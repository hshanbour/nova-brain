import {createHash,randomUUID} from 'node:crypto';
import {offerToken,customerOffer} from '../whatsapp/booking-interactive.js';

const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=code=>Object.assign(Error(code),{code,statusCode:409});
const affirmative=s=>/^\s*(?:confirm|yes(?: please|,? book it)?|please book it|go ahead|confirm cancellation|نعم|أكد|اكيد)\s*[.!]?\s*$/i.test(s);
const pending=p=>['queued','running'].includes(p.job?.status);

// This adapter is not a new customer identity system. It can only use the
// separately verified, finite owner-customer acceptance grant. Authenticated
// email proves control of that mailbox, not ownership of arbitrary appointments.
export function createShopEmailBooking({storage,ownerId,binding,conversation,workflow,operations,scheduledReminders,clock=Date.now}){
 const get=id=>storage.getAutonomyTask(id,ownerId);
 async function patch(row,change){const next=await storage.updateAutonomyTask(row.id,ownerId,{metadata:{...row.metadata,...change}},row.stateVersion);if(!next)throw fail('email_booking_state_conflict');return next;}
 async function grant(from){const g=await binding.review().catch(()=>null);if(!g?.configured||!g.testRunId||g.whatsappClosedAt||!g.notificationsApproved||Date.parse(g.expiresAt)<=clock()||g.customer?.email!==from)return null;return g;}
 async function state(g){const id='shop_booking_state_'+hash(g.testRunId+':'+g.customer.email);let s=await get(id);if(!s)s=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner customer email booking',objective:'One verified test customer and appointment; exact confirmed offer only.',taskType:'shop_booking_state',maxSteps:1,maxRetries:0,metadata:{testRunId:g.testRunId,conversationId:'sharp-cuts-booking-preview-'+randomUUID(),offer:null,proposalId:null}});return s;}
 return{
  async status(){const g=await binding.review().catch(()=>null);return{connected:true,ownerTestActive:!!(g&&await grant(g.customer?.email)),generalCustomerWrites:false,confirmation:'Reply to the exact offer email; old offers cannot authorise changed details.'};},
  async process(input){
   const g=await grant(input.from);if(!g)return null;
   const a=input.authentication;
   if(!(a?.google||a?.receiver==='cloudflare')||!a.dmarcPass||!a.dkimPass||a.fromDomain?.toLowerCase()!==input.from.split('@')[1]||input.automated||!Number.isFinite(Date.parse(input.receivedAt))||Date.parse(input.receivedAt)<Date.parse(g.createdAt))throw fail('verified_customer_email_required');
   const id='shop_booking_turn_'+hash(g.testRunId+':'+input.id);let t=await get(id),s=await state(g);
   if(t?.metadata.result){
    if(!t.metadata.result.needsReview)return t.metadata.result;
    const checked=await workflow.review(t.metadata.result.proposalId);
    if(checked.state!=='verified'||!checked.receipt)return t.metadata.result;
   }
   if(!t)t=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner email booking turn',objective:'Durable intent before write; provider receipt before success.',taskType:'shop_booking_turn',maxSteps:1,maxRetries:0,metadata:{receivedAt:input.receivedAt,state:'interpreting'}});
   let response=t.metadata.response;
   if(t.metadata.confirmationAttempt&&!response){
    // Reuse the SAME idempotent proposal/commit after a crash, never a new Save.
    const attempt=t.metadata.confirmationAttempt;
    if(t.metadata.notificationJobId){const n=await operations.result(t.metadata.notificationJobId);if(['queued','running'].includes(n.status))return{waiting:true,writeSubmitted:false};if(n.result?.state!=='notifications_verified'||n.result.textEnabled||n.result.whatsappEnabled||!n.result.emailEnabled)throw fail('owner_notification_suppression_not_verified');}
    const p=await workflow.confirm({proposalId:attempt.proposalId,confirmation:attempt.confirmation,approval:'ONE_OWNER_CUSTOMER_TEST'});
    response={proposalId:p.id};t=await patch(t,{response,writeSubmitted:true,state:'waiting'});
   }
   if(!response){
    const local=s.metadata.proposalId?await workflow.review(s.metadata.proposalId):null;
    const outstanding=local&&['preparing','awaiting_confirmation','submitted'].includes(local.state);
    const pId=outstanding?local.id:g.currentProposalId||s.metadata.proposalId||g.rootProposalId;
    const p=pId?await workflow.review(pId):null,offer=s.metadata.offer;
    const token=/\[SC-([a-f0-9]{24})\]/i.exec(input.subject||'')?.[1];
    const confirm=affirmative(input.body),single=(input.messageParts||[input.body]).length===1;
    if(confirm){
     if(single&&offer&&p?.state==='awaiting_confirmation'&&offer.proposalId===p.id&&offer.token===token&&offer.token===offerToken(p)&&Date.parse(p.expiresAt)>clock()&&Date.parse(input.receivedAt)>=Date.parse(offer.sentAt)){
      const c=await workflow.confirmation(p.id);
      t=await patch(t,{confirmationAttempt:{proposalId:p.id,confirmation:c.confirmation,receivedAt:input.receivedAt},state:'confirming'});
      if(p.action==='create'&&operations.notifications){const n=await operations.notifications(await binding.notificationScope('suppress'));await patch(t,{notificationJobId:n.id});return{waiting:true,writeSubmitted:false};}
      const submitted=await workflow.confirm({proposalId:p.id,confirmation:c.confirmation,approval:'ONE_OWNER_CUSTOMER_TEST'});
      response={proposalId:p.id};t=await patch(t,{writeSubmitted:true});s=await patch(s,{offer:null});
     }else response={message:'I haven’t changed the calendar. Please reply Confirm to the latest appointment offer email, or tell me the details you want to change.'};
    }else{
     s=await patch(s,{offer:null});
     response=await conversation.turn({message:input.body,messageParts:input.messageParts,conversationId:s.metadata.conversationId,requestId:'shop-email:'+hash(input.id),testOnly:true,ownerCustomerTest:true,proposalId:pId});
     // Model interpretation alone cannot authorise a calendar write.
     if(response.plan?.intent==='confirm')response={message:'Please reply Confirm to the exact appointment offer email. Nothing has been changed.'};
    }
    t=await patch(t,{response,state:'waiting'});if(response.proposalId)s=await patch(s,{proposalId:response.proposalId});
   }
   let result;
   if(response.proposalId){
    const p=await workflow.review(response.proposalId);
    if(pending(p))return{waiting:true,proposalId:p.id,writeSubmitted:t.metadata.writeSubmitted===true};
    if(p.action==='create'&&p.state!=='submitted'&&p.state!=='verified'&&p.job?.result?.state==='blocked'&&t.metadata.notificationJobId&&!g.appointmentId&&!t.metadata.restorationJobId&&operations.notifications){const n=await operations.notifications(await binding.notificationScope('restore'));t=await patch(t,{restorationJobId:n.id});}
    if(p.receipt&&p.state==='verified'){
     const r=p.receipt;if(r.customerRef!==g.customer.id||r.customer?.email!==g.customer.email)throw fail('email_booking_customer_mismatch');
     if(g.appointmentId&&r.appointmentId!==g.appointmentId)throw fail('email_booking_appointment_mismatch');
     // Schedule approval is the finite owner-only acceptance scope, not general
     // reminder activation. The scheduler reads back Fresha again before send.
     const schedules=await scheduledReminders.activate({confirmation:'SCHEDULE_EXACT_OWNER_TEST_ONLY'});
     // Verified cancellation restores the test preferences in the shared
     // workflow, including when cancellation came from a reminder button.
     result={text:`${r.cancelled?'Your cancellation is confirmed':p.action==='reschedule'?'Your appointment has been moved':'Your appointment is confirmed'}: ${r.service.trim()} with ${r.barber} on ${r.date} at ${r.time}. Reference: ${r.appointmentId}.`,proposalId:p.id,appointmentId:r.appointmentId,calendarChanged:true,receipt:r,schedules:schedules.records};
    }else if(p.state==='awaiting_confirmation'&&Date.parse(p.expiresAt)>clock()){
     const token=offerToken(p);result={text:customerOffer(p)+' Reply Confirm to this email to approve these exact details, or tell me what you want to change. No booking change has been made.',subject:`Sharp Cuts appointment offer [SC-${token}]`,offer:{proposalId:p.id,token,expiresAt:p.expiresAt},proposalId:p.id,calendarChanged:false};
    }else result={text:p.state==='submitted'?'Fresha has not returned a verified result yet. I have not repeated the booking change; the shop needs to reconcile it.':'I could not verify that slot. Nothing has been booked. Please tell me another time to check.',proposalId:p.id,calendarChanged:false,needsReview:p.state==='submitted'};
   }else if(response.jobId){
    const j=await operations.result(response.jobId);if(['queued','running'].includes(j.status))return{waiting:true,writeSubmitted:false};
    // A customer can ask to check a specific slot before confirming. Preserve
    // that selected time instead of sending every slot and asking for it again.
    const plan=response.plan;
    if(j.result?.state==='availability_read'&&!g.appointmentId&&plan?.time&&j.result.times.includes(plan.time)){
     const p=await workflow.prepare({testOnly:true,ownerCustomerTest:true,bookingAction:'create',date:plan.date,time:plan.time,service:plan.service,barber:plan.barber,requestId:'email-slot:'+hash(input.id)});
     await patch(t,{response:{...response,proposalId:p.id},state:'waiting'});await patch(s,{proposalId:p.id});
     return this.process(input);
    }
    result={text:j.result?.state==='availability_read'?`${j.result.barber}: ${j.result.times.join(', ')||'no available times'} on ${j.result.date}. Which time suits you?`:'I could not verify availability. No appointment has been booked.',calendarChanged:false};
   }else result={text:response.message,calendarChanged:false};
   await patch(t,{state:'ready',result});return result;
  },
  async recover(input){
   const g=await grant(input.from);if(!g)return null;
   let t=await get('shop_booking_turn_'+hash(g.testRunId+':'+input.id));
   if(!t?.metadata.result?.needsReview)return t?.metadata.result?.calendarChanged?t.metadata.result:null;
   const p=await workflow.review(t.metadata.result.proposalId);
   if(p.state==='verified'&&p.receipt)return this.process(input);
   // One read-only recovery attempt, never another commit. Persist a claim
   // before enqueueing so an interrupted recovery cannot launch a retry loop.
   if(p.state==='submitted'&&!pending(p)&&!t.metadata.recoveryClaimedAt){
    t=await patch(t,{recoveryClaimedAt:new Date(clock()).toISOString()});
    const r=await workflow.reconcile(p.id);await patch(t,{recoveryJobId:r.jobId});
   }
   return null;
  },
  async sent({from,result,at}){const g=await grant(from);if(!g||!result.offer)return;const s=await state(g);if(s.metadata.proposalId!==result.offer.proposalId)return;await patch(s,{offer:{...result.offer,sentAt:at}});},
 };
}
