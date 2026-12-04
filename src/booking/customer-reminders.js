import {reminderEmail} from '../email/sharp-cuts-reminder.js';
import {CUSTOMER_PUBLIC_ORIGIN} from '../http/customer-public-surface.js';
import {randomBytes,createHash,createHmac} from 'node:crypto';
const SCOPE='sharp_cuts_reminder_reviews_v1',PROJECT='sharp-cuts-web';
const digest=v=>createHash('sha256').update(v).digest('hex');
const fail=code=>Object.assign(Error(code),{code,statusCode:409});
// An unguessable, expiring appointment capability is separate from owner login.
// Launch is held: issuer currently accepts only owner-approved isolated tests.
export function createCustomerReminders({storage,ownerId,workflow,operations,modelProvider,linkSecret,clock=Date.now}){
 const tokenFor=nonce=>{if(!linkSecret)throw fail('reminder_link_key_unavailable');return createHmac('sha256',linkSecret).update('nova:sharp-cuts:appointment-reminder:v1:'+ownerId+':'+nonce).digest('base64url');};
 const get=id=>storage.getAutonomyTask(id,ownerId);
 async function load(token){if(!/^[A-Za-z0-9_-]{43}$/.test(token||''))throw fail('reminder_link_invalid');const row=await get('reminder_'+digest(token));if(row?.projectId!==PROJECT||row.metadata?.scope!==SCOPE||Date.parse(row.metadata.expiresAt)<=clock()||row.metadata.revoked)throw fail('reminder_link_expired_or_invalid');const binding=await get(row.metadata.bindingId);if(binding?.metadata?.activeGrant!==row.id)throw fail('reminder_link_superseded');return row;}
 async function patch(row,change){const saved=await storage.updateAutonomyTask(row.id,ownerId,{metadata:{...row.metadata,...change}},row.stateVersion);if(!saved)throw fail('reminder_changed_refresh_before_action');return saved;}
 async function sync(row){const m=row.metadata;if(!m.pending||!m.pending.jobId)return row;const p=await workflow.review(m.pending.proposalId);if(p.job?.id!==m.pending.jobId||['queued','running'].includes(p.job?.status))return row;
  if(p.job?.result?.state==='booking_verified'){
   const receipt=p.job.result;if(receipt.appointmentId!==m.appointmentId)throw fail('appointment_binding_mismatch');
   return patch(row,{proposalId:p.id,receipt,pending:null,prepared:null,revision:m.revision+(m.pending.kind==='refresh'?0:1),attendance:m.pending.kind==='confirm'?'confirmed':m.attendance,lastResult:{kind:m.pending.kind,appointmentId:m.appointmentId,at:new Date(clock()).toISOString(),receipt},requests:{...m.requests,[m.pending.requestId]:{...m.requests[m.pending.requestId],state:'verified',kind:m.pending.kind}}});
  }
  if(p.job?.status==='blocked')return patch(row,{lastError:p.job.reason||p.job.result?.reason||'provider_readback_pending'});
  return row;
 }
 const view=row=>{const m=row.metadata;return{testOnly:true,customer:m.receipt.customer?.name||'Isolated test customer',readOnly:m.readOnly===true,appointmentId:m.appointmentId,appointment:Object.fromEntries(Object.entries(m.receipt).filter(([k])=>k!=='customer')),revision:m.revision,attendance:m.attendance||'not_confirmed',cancelled:m.receipt.cancelled,expiresAt:m.expiresAt,pending:m.pending?{kind:m.pending.kind}:null,prepared:m.prepared?{action:m.prepared.action,proposalId:m.prepared.proposalId}:null,lastResult:m.lastResult||null,error:m.lastError||null,sendingEnabled:false};};
 function presentation(row,token){const link=CUSTOMER_PUBLIC_ORIGIN+'/customer-reminder.html#token='+token;return{token,...view(row),link,email:reminderEmail({appointment:row.metadata.receipt,link})};}
 return{
  async issue({proposalId,readOnly=false}){const p=await workflow.review(proposalId);if(!p.testOnly||p.state!=='verified'||!p.receipt||(p.receipt.cancelled&&!readOnly))throw fail('verified_active_isolated_test_required');const bindingId='reminder_binding_'+digest(p.receipt.appointmentId);let binding=await get(bindingId);if(binding?.metadata?.activeGrant){const existing=await get(binding.metadata.activeGrant);if(!existing?.metadata?.nonce)throw fail('reminder_link_already_issued_use_existing_preview');const token=tokenFor(existing.metadata.nonce);const row=await load(token);if(row.metadata.readOnly!==!!readOnly)throw fail('reminder_scope_change_forbidden');return presentation(row,token);}if(!binding)binding=await storage.createAutonomyTask({id:bindingId,ownerId,projectId:PROJECT,title:'Reminder appointment binding',objective:'One active capability per isolated test appointment',taskType:'reminder_binding',maxSteps:1,maxRetries:0,metadata:{scope:SCOPE,activeGrant:null}});const nonce=randomBytes(32).toString('hex'),token=tokenFor(nonce),id='reminder_'+digest(token);const row=await storage.createAutonomyTask({id,ownerId,projectId:PROJECT,title:'Isolated customer reminder review',objective:'Unsent; exact owner-approved test appointment only',taskType:'reminder_review',maxSteps:1,maxRetries:0,metadata:{scope:SCOPE,bindingId,nonce,readOnly:readOnly===true,testOnly:true,customerRef:'synthetic:'+randomBytes(16).toString('hex'),proposalId:p.id,appointmentId:p.receipt.appointmentId,receipt:p.receipt,revision:1,expiresAt:new Date(clock()+24*3600000).toISOString(),requests:{},sendingEnabled:false}});await patch(binding,{activeGrant:id});return presentation(row,token);},
  async review(token){return view(await sync(await load(token)));},
  async action(token,input){let row=await sync(await load(token)),m=row.metadata;const requestId=String(input.requestId||'');if(!/^[a-zA-Z0-9_-]{12,100}$/.test(requestId))throw fail('request_id_required');const old=m.requests[requestId];const fingerprint=digest(JSON.stringify({action:input.action,date:input.date||null,time:input.time||null,barber:input.barber||null,revision:input.revision}));if(old){if(old.fingerprint&&old.fingerprint!==fingerprint)throw fail('duplicate_request_conflict');return view(row);}
   if(m.readOnly)throw fail('read_only_reminder_preview');if(input.revision!==m.revision)throw fail('appointment_changed_review_again');if(m.pending)throw fail('action_pending_reconcile_before_retry');if(m.receipt.cancelled)throw fail('appointment_already_cancelled');if(Date.parse(m.receipt.start)<=clock())throw fail('appointment_time_passed');
   if(input.action==='confirm'||input.action==='refresh'){
    row=await patch(row,{pending:{kind:input.action,requestId,proposalId:m.proposalId},requests:{...m.requests,[requestId]:{state:'pending',fingerprint}},lastError:null});
    const dispatched=await workflow.reconcile(m.proposalId);row=await patch(row,{pending:{...row.metadata.pending,jobId:dispatched.jobId}});return view(row);
   }
   if(input.action==='availability'){
    const barber=input.barber||m.receipt.barber;if(barber!==m.receipt.barber&&input.agreesAlternativeBarber!==true)throw fail('barber_agreement_required');const job=await operations.request({operation:'availability',date:input.date,service:m.receipt.service,barber,requestId:'reminder:'+row.id+':'+requestId});row=await patch(row,{availabilityJob:job.id,requests:{...m.requests,[requestId]:{state:'reading',fingerprint}},lastError:null});return{...view(row),availabilityJob:job.id};
   }
   if(input.action==='prepare_reschedule'||input.action==='prepare_cancel'){
    const action=input.action==='prepare_cancel'?'cancel':'reschedule';if(action==='reschedule'){
     if(input.date!==m.receipt.date||(input.barber&&input.barber!==m.receipt.barber))throw fail('another_date_or_barber_requires_shop_review');
     if(!m.availabilityJob)throw fail('fresh_availability_required');const job=await operations.result(m.availabilityJob);const d=job.result;if(job.status!=='completed'||d?.state!=='availability_read'||d.date!==input.date||d.barber!==(input.barber||m.receipt.barber)||!d.times.includes(input.time)||clock()-Date.parse(d.observedAt)>5*60000)throw fail('fresh_availability_required');
    }
    // A customer grant cannot create a booking, choose another booking ID or
    // change service. Server constructs the original proposal from its binding.
    const p=await workflow.prepare({testOnly:true,bookingAction:action,previousProposalId:m.proposalId,date:input.date,time:input.time,barber:input.barber||m.receipt.barber,service:m.receipt.service,agreesAlternativeBarber:input.agreesAlternativeBarber===true,requestId:'reminder:'+row.id+':'+requestId});row=await patch(row,{prepared:{action,proposalId:p.id},requests:{...m.requests,[requestId]:{state:'prepared',fingerprint}},lastError:null});return view(row);
   }
   if(input.action==='commit'){
    if(input.confirmed!==true||!m.prepared)throw fail('final_confirmation_required');const p=await workflow.confirmation(m.prepared.proposalId);if(p.state!=='awaiting_confirmation'||p.original?.appointmentId!==m.appointmentId)throw fail('exact_appointment_review_required');
    row=await patch(row,{pending:{kind:m.prepared.action,proposalId:p.id,requestId},requests:{...m.requests,[requestId]:{state:'pending',fingerprint}},lastError:null});
    const dispatched=await workflow.confirm({proposalId:p.id,confirmation:p.confirmation,approval:p.details.customer?'ONE_OWNER_CUSTOMER_TEST':'ONE_ISOLATED_WALK_IN_NO_MESSAGES'});row=await patch(row,{pending:{...row.metadata.pending,jobId:dispatched.jobId}});return view(row);
   }
   throw fail('reminder_action_invalid');
  },
  async recover(token){let r=await load(token);if(!r.metadata.pending)return view(r);const pending=r.metadata.pending,p=await workflow.review(pending.proposalId);if(p.original&&p.original.appointmentId!==r.metadata.appointmentId)throw fail('appointment_binding_mismatch');const dispatched=await workflow.reconcile(p.id);r=await patch(r,{pending:{...pending,jobId:dispatched.jobId},lastError:null});return view(r);},
  async prepared(token){const r=await load(token);if(!r.metadata.prepared)return null;const p=await workflow.review(r.metadata.prepared.proposalId);if(p.original?.appointmentId!==r.metadata.appointmentId)throw fail('appointment_binding_mismatch');return{action:p.action,details:p.details,state:p.state,error:p.job?.reason||null};},
  async availability(token){const r=await load(token);if(!r.metadata.availabilityJob)return null;const j=await operations.result(r.metadata.availabilityJob);return{state:j.status,times:j.result?.times||[],date:j.result?.date,barber:j.result?.barber,error:j.reason};},
  async chat(token,message){const r=await sync(await load(token));if(typeof message!=='string'||!message.trim()||message.length>1000)throw fail('message_required');const p=r.metadata;if((p.chatCount||0)>=30)throw fail('customer_chat_limit_reached');const history=(p.chat||[]).slice(-12);const result=await modelProvider.generate({message,stage:'intake',context:{},tools:[],toolResults:[],conversationHistory:history,signal:AbortSignal.timeout(20000),systemContext:`You are Nova for Sharp Cuts. This is an isolated customer reminder preview. Discuss only this customer's appointment below. No owner memory, other projects, customer list or tools are available. A chat reply never executes a booking change. Explain which Confirm attendance / Reschedule / Cancel review button to use; ask only for missing date or time. Never claim a saved change or sent message. Original barber and service stay unless the customer agrees otherwise. Reply in the customer's language. Appointment: ${JSON.stringify(view(r))}`});await patch(r,{chatCount:(p.chatCount||0)+1,chat:[...history,{role:'user',content:message},{role:'assistant',content:result.message}].slice(-12)});return{message:result.message,actionExecuted:false};}
 };
}
