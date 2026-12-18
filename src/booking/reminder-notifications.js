import {createHash} from 'node:crypto';
import {bookingError as fail} from './fresha-booking-policy.js';
import {reminderEmail} from '../email/sharp-cuts-reminder.js';
import {senderRestriction,SENDER_SUPPORT_POLICY} from '../email/sender-restriction.js';
const hash=v=>createHash('sha256').update(v).digest('hex');
export function createReminderNotifications({storage,ownerId,ownerCustomerTest,workflow,reminders,sender,emailReplies=null,clock=Date.now}){
 const idFor=appointmentId=>'owner_reminder_email_'+hash(ownerId+':'+appointmentId);
 const view=row=>row?.metadata.receipt||{status:row?'outcome_unconfirmed':'not_submitted',accepted:false,delivered:null};
 return{
  async tick(){
   const g=await ownerCustomerTest.review().catch(()=>({configured:false}));
   if(!g.configured||!g.testRunId||g.whatsappClosedAt||!g.notificationsApproved||!Number.isFinite(Date.parse(g.expiresAt))||Date.parse(g.expiresAt)<=clock()||!g.appointmentId||!g.rootProposalId)return{worked:false};
   if(await storage.getAutonomyTask(idFor(g.appointmentId),ownerId))return{worked:false};
   // The fresh owner-only acceptance grant authorises one reminder after the
   // calendar receipt. This never enables general reminders or campaign sends.
   try{return{worked:true,...await this.send({proposalId:g.currentProposalId||g.rootProposalId,confirmation:'SEND_ONE_OWNER_CUSTOMER_REMINDER'})};}
   catch(e){return{worked:false,blocked:true,code:e.code||e.message||'owner_reminder_preflight_failed'};}
  },
  async review(proposalId){const p=await workflow.review(proposalId);if(!p.receipt)throw fail('verified_appointment_required');return view(await storage.getAutonomyTask(idFor(p.receipt.appointmentId),ownerId));},
  async send({proposalId,confirmation}){
   if(confirmation!=='SEND_ONE_OWNER_CUSTOMER_REMINDER'||!sender)throw fail('owner_reminder_send_authority_required');
   const p=await workflow.review(proposalId),g=await ownerCustomerTest.review(),r=p.receipt;
   if(!g.configured||!g.rootProposalId||!g.notificationsApproved||p.state!=='verified'||!r||r.cancelled||Date.parse(r.start)<=clock()||r.customerRef!==g.customer.id||r.customer?.email!==g.customer.email)throw fail('verified_owner_customer_appointment_required');
   const root=await workflow.review(g.rootProposalId);if(root.receipt?.appointmentId!==r.appointmentId)throw fail('owner_test_appointment_mismatch');
   const id=idFor(r.appointmentId),prior=await storage.getAutonomyTask(id,ownerId);if(prior)return{...view(prior),duplicatePrevented:true};
   const grant=await reminders.issue({proposalId}),replyBinding=emailReplies?await emailReplies.prepare(proposalId):null,copy=reminderEmail({appointment:r,link:grant.link,liveTest:true,kind:'confirmation',replyReference:replyBinding?.reference});
   let row;try{row=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner test appointment reminder',objective:'One reminder to the verified owner customer only. No campaign or customer-list activation.',taskType:'reminder_notification',maxSteps:1,maxRetries:0,metadata:{appointmentId:r.appointmentId,proposalId,recipient:g.customer.email,claimedAt:new Date(clock()).toISOString(),state:'claimed',contentHash:hash(copy.html)}});}catch(e){const existing=await storage.getAutonomyTask(id,ownerId);if(existing)return{...view(existing),duplicatePrevented:true};throw e;}
   let receipt;try{receipt=await sender.sendAppointmentReminder({recipient:g.customer.email,...copy,replyTo:replyBinding?.replyTo},{authority:{operation:'owner_customer_reminder',projectId:'sharp-cuts-web',appointmentId:r.appointmentId,customerId:g.customer.id,recipient:g.customer.email,contentHash:hash(copy.html),idempotencyKey:id}});}catch(e){receipt={status:[400,401,403,422,429].includes(e.upstreamStatus)?'rejected':'outcome_unconfirmed',accepted:false,upstreamStatus:e.upstreamStatus||null,providerResponse:e.providerResponse||null,transport:e.transport||null,retryAfterSeconds:e.retryAfterSeconds??null};}
   receipt={...receipt,appointmentId:r.appointmentId,recipient:g.customer.email,checkedAt:new Date(clock()).toISOString(),delivered:null,inboxPlacement:'unknown',audienceMessages:0,automaticRetry:false};receipt.restriction=senderRestriction(receipt);receipt.providerGuidance=SENDER_SUPPORT_POLICY;
   const saved=await storage.updateAutonomyTask(id,ownerId,{status:receipt.accepted?'completed':'blocked',metadata:{...row.metadata,state:receipt.status,receipt}},row.stateVersion);if(!saved)throw fail('reminder_submission_requires_reconciliation');if(receipt.accepted&&emailReplies)await emailReplies.activate();return receipt;
  }
 };
}
