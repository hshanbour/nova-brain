import {createHash} from 'node:crypto';
import {reminderEmail} from '../email/sharp-cuts-reminder.js';
const hash=v=>createHash('sha256').update(v).digest('hex');
export const SCHEDULE_SCOPE='sharp_cuts_owner_reminder_schedule_v1';
const fail=code=>Object.assign(Error(code),{code,statusCode:409});
// No general activation: only the already verified owner customer's exact test
// appointment may be scheduled. Every due send requires another cloud read-back.
export function createScheduledReminders({storage,ownerId,binding,workflow,reminders,sender,clock=Date.now}){
 const rows=()=>storage.listAutonomyTasks(ownerId,{executionScope:SCHEDULE_SCOPE,limit:100});
 async function patch(row,change){const next=await storage.updateAutonomyTask(row.id,ownerId,{metadata:{...row.metadata,...change}},row.stateVersion);if(!next)throw fail('reminder_schedule_conflict');return next;}
 async function attention(row,code,{reconciliation=false}={}){if(row.metadata.reason===code)return;await patch(row,{reason:code,reconciliationBlocked:reconciliation,lastFailureAt:new Date(clock()).toISOString()});await storage.appendActivity({ownerId,projectId:'sharp-cuts-web',action:'scheduled_email_attention',status:'blocked',summary:'Sharp Cuts reminder needs review: '+code,metadata:{appointmentId:row.metadata.appointmentId,code,automaticRetry:false}});}
 async function appointment(){const g=await binding.review();if(!g.configured||!g.appointmentId||!g.currentProposalId&&!g.rootProposalId)throw fail('owner_test_appointment_required');const p=await workflow.review(g.currentProposalId||g.rootProposalId),r=p.receipt;if(p.state!=='verified'||!r||r.appointmentId!==g.appointmentId||r.customerRef!==g.customer?.id||r.customer?.email!==g.customer?.email||g.customer.email!=='hamodehshanbour@yahoo.com')throw fail('owner_test_receipt_required');return{g,p,r};}
 const version=r=>hash(JSON.stringify([r.appointmentId,r.start,r.end,r.barber,r.service,r.customerRef,r.cancelled]));
 const terminal=new Set(['submitted','rejected','outcome_unconfirmed','stopped','missed']);
 async function reconcilePlan({activate=false}={}){
  const {g,p,r}=await appointment(),revision=version(r),all=await rows();
  const sameAppointment=all.filter(row=>row.metadata.appointmentId===r.appointmentId&&row.metadata.customerId===g.customer.id&&row.metadata.recipient===g.customer.email);
  // Approval follows only this exact customer/appointment through a verified
  // reschedule. It never activates another appointment or replays an unknown send.
  const uncertain=sameAppointment.some(row=>['submitting','outcome_unconfirmed'].includes(row.metadata.state));
  const inherited=sameAppointment.some(row=>row.metadata.active&&!terminal.has(row.metadata.state));
  const active=(activate||inherited)&&g.notificationsApproved===true&&!uncertain;
  for(const row of all)if(!terminal.has(row.metadata.state)&&row.metadata.state!=='submitting'&&(row.metadata.appointmentId!==r.appointmentId||row.metadata.revision!==revision||r.cancelled))await patch(row,{state:'stopped',reason:r.cancelled?'appointment_cancelled':'appointment_changed',active:false});
  if(r.cancelled||Date.parse(r.start)<=clock())return;
  for(const hours of [24,3]){
   const id='owner_reminder_email_'+hash(ownerId+':scheduled:'+revision+':'+hours),dueAt=new Date(Date.parse(r.start)-hours*3600000).toISOString();let row=await storage.getAutonomyTask(id,ownerId);
   if(!row)row=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:`Owner test ${hours}-hour appointment reminder`,objective:'Exact owner test appointment only; other customer reminders stay disabled.',taskType:'scheduled_reminder',maxSteps:1,maxRetries:0,metadata:{connectedExecution:SCHEDULE_SCOPE,appointmentId:r.appointmentId,customerId:g.customer.id,recipient:g.customer.email,revision,proposalId:p.id,hours,dueAt,active,state:Date.parse(dueAt)<clock()?'missed':active?'scheduled':'held',reason:Date.parse(dueAt)<clock()?'due_time_already_passed':null}});
   else if(active&&row.metadata.state==='held')await patch(row,{active:true,state:Date.parse(dueAt)<clock()?'missed':'scheduled'});
   if(uncertain&&!terminal.has(row.metadata.state))await attention(row,'prior_send_requires_reconciliation');
  }
 }
 return{
  async status(){const all=await rows();return{generalCustomerSending:false,intervalsHours:[24,3],records:all.map(r=>({id:r.id,...Object.fromEntries(['appointmentId','hours','dueAt','state','reason','active','receipt'].map(k=>[k,r.metadata[k]??null]))}))};},
  async prepare(){await reconcilePlan();return this.status();},
  async activate({confirmation}){if(confirmation!=='SCHEDULE_EXACT_OWNER_TEST_ONLY')throw fail('owner_schedule_confirmation_required');await reconcilePlan({activate:true});return this.status();},
  async tick(){let all=await rows();if(!all.some(r=>r.metadata.active&&!terminal.has(r.metadata.state)))return{worked:false};
   try{await reconcilePlan();}catch(e){const code=e.code||'reminder_schedule_reconciliation_failed';for(const row of all)if(row.metadata.active&&!terminal.has(row.metadata.state))await attention(row,code,{reconciliation:true});return{worked:false,blocked:true,code};}all=await rows();
   for(const row of all)if(row.metadata.reconciliationBlocked&&!terminal.has(row.metadata.state))await patch(row,{reason:null,reconciliationBlocked:false,recoveredAt:new Date(clock()).toISOString()});all=await rows();
   for(let row of all){const m=row.metadata;if(!m.active||terminal.has(m.state)||Date.parse(m.dueAt)>clock())continue;
    if(m.state==='submitting'){if(clock()-Date.parse(m.submittedAt)>300000)await attention(row,'provider_submission_requires_reconciliation');continue;} // Never replay an unknown send.
    if(m.reason==='prior_send_requires_reconciliation')continue;
    if(clock()-Date.parse(m.dueAt)>30*60000){await patch(row,{state:'missed',reason:'send_window_expired'});continue;}
    try{
     if(m.state==='scheduled'){
      row=await patch(row,{state:'readback_claimed',claimedAt:new Date(clock()).toISOString()});
      const read=await workflow.reconcile(m.proposalId);await patch(row,{state:'reading',readJobId:read.jobId});return{worked:true,state:'reading'};
     }
     if(m.state==='readback_claimed'){if(clock()-Date.parse(m.claimedAt)>300000){await attention(row,'readback_dispatch_unconfirmed');const latest=await storage.getAutonomyTask(row.id,ownerId);await patch(latest,{state:'outcome_unconfirmed'});}continue;}
     if(m.state!=='reading')continue;
     const p=await workflow.review(m.proposalId);if(p.job?.id!==m.readJobId||['queued','running'].includes(p.job?.status))continue;
     const r=p.job?.result;if(p.job?.status!=='completed'||r?.state!=='booking_verified')throw fail('scheduled_reminder_readback_failed');
     if(version(r)!==m.revision||r.cancelled||Date.parse(r.start)<=clock()){await patch(row,{state:'stopped',reason:'appointment_changed_before_send'});continue;}
     const {g,r:current}=await appointment();if(!g.notificationsApproved||version(current)!==m.revision)throw fail('scheduled_reminder_authority_changed');
     const grant=await reminders.issue({proposalId:m.proposalId}),copy=reminderEmail({appointment:r,link:grant.link,liveTest:true});
     copy.subject=`Your Sharp Cuts appointment in ${m.hours} hours — ${r.date}`;
     row=await patch(row,{state:'submitting',submittedAt:new Date(clock()).toISOString()});
     const result=await sender.sendAppointmentReminder({recipient:m.recipient,...copy},{authority:{operation:'owner_customer_reminder',projectId:'sharp-cuts-web',customerId:m.customerId,appointmentId:m.appointmentId,recipient:m.recipient,contentHash:hash(copy.html),idempotencyKey:row.id}});
     row=await patch(row,{state:result.accepted?'submitted':'rejected',reason:null,receipt:{...result,at:new Date(clock()).toISOString(),inboxPlacement:'unverified',automaticRetry:false}});if(!result.accepted)await attention(row,'provider_submission_rejected');return{worked:true,state:result.accepted?'submitted':'rejected'};
    }catch(e){if(e.code==='reminder_schedule_conflict')continue;await patch(row,{state:[400,401,403,422,429].includes(e.upstreamStatus)?'rejected':'outcome_unconfirmed',reason:e.code||'scheduled_reminder_failed',receipt:{accepted:false,at:new Date(clock()).toISOString(),code:e.code||'scheduled_reminder_failed',upstreamStatus:e.upstreamStatus||null,automaticRetry:false}});await storage.appendActivity({ownerId,projectId:'sharp-cuts-web',action:'scheduled_email_attention',status:'blocked',summary:'Sharp Cuts reminder requires review; automatic retry stopped.',metadata:{appointmentId:m.appointmentId,code:e.code||'scheduled_reminder_failed'}});return{worked:true,blocked:true};}
   }return{worked:false};
  }
 };
}
