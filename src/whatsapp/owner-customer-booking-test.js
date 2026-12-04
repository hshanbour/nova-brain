import {createHash,createHmac,randomUUID} from 'node:crypto';
import {createSharpCutsWhatsAppCoexistenceService} from './sharp-cuts-coexistence.js';
const hash=s=>createHash('sha256').update(s).digest('hex'),PREFIX='whatsapp_sharp-cuts-web_',STATE='owner_customer_whatsapp_state_v1';
// Fresh, provider-authenticated messages from the single verified test number
// only. The historical queue and ordinary automation controls remain held.
export function createOwnerCustomerBookingTest({storage,ownerId,config,binding,conversation,workflow,operations,clock=Date.now,fetchImpl=globalThis.fetch}){
 async function patch(row,metadata){const r=await storage.updateAutonomyTask(row.id,ownerId,{metadata:{...row.metadata,...metadata}},row.stateVersion);if(!r)throw Error('customer_test_turn_conflict');return r;}
 return{async tick(){
  const g=await binding.review().catch(()=>({configured:false}));if(!g.configured||!g.whatsappStartedAt||Date.parse(g.whatsappExpiresAt)<=clock())return{worked:false,reason:'owner_customer_test_held'};
  const settings=config.sharpCutsWhatsApp,contact=createHmac('sha256',settings.identityKeyBytes).update('sharp-cuts-web:'+g.whatsapp).digest('hex');
  const rows=(await storage.listHeldWhatsAppInbound(ownerId,PREFIX)).filter(r=>r.contactId===contact&&Date.parse(r.createdAt)>=Date.parse(g.whatsappStartedAt)&&clock()-Date.parse(r.createdAt)<24*3600000).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
  if(!rows.length)return{worked:false};let state=await storage.getAutonomyTask(STATE,ownerId);if(!state)state=await storage.createAutonomyTask({id:STATE,ownerId,projectId:'sharp-cuts-web',title:'Owner customer WhatsApp test',objective:'Fresh owner-only conversation, max 20 replies; historical queue held.',taskType:'customer_test_conversation',maxRetries:0,maxSteps:1,metadata:{conversationId:'sharp-cuts-booking-preview-'+randomUUID(),proposalId:null,processed:[],latest:null}});
  if(state.metadata.processed.length>=20||state.metadata.stopped)return{worked:false,reason:'owner_test_limit_or_optout'};
  const record=rows[0],ref=hash(record.messageSid),id='owner_customer_wa_turn_'+ref;let task=await storage.getAutonomyTask(id,ownerId);
  const message=await storage.getWhatsAppMessage({ownerId,conversationId:record.conversationId,messageId:'whatsapp-user-'+ref.slice(0,40)});if(!message)return{worked:false,reason:'inbound_text_unavailable'};
  if(/^\s*(stop|unsubscribe|quit|end)\s*[.!]?\s*$/i.test(message.content)){await patch(state,{stopped:true,latest:{at:new Date(clock()).toISOString(),state:'opt_out',recordRef:ref}});return{worked:false,reason:'customer_opt_out'};}
  const recoverTime=task?.metadata.state==='blocked'&&task.metadata.reason==='invalid_booking_time'&&!task.metadata.response&&!task.metadata.result&&!task.metadata.timeFormatRecovery;
  if(!task||recoverTime){
   if(recoverTime)task=await patch(task,{state:'interpreting',timeFormatRecovery:'canonical_clock_v1',previousReason:task.metadata.reason,reason:null});
   else task=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner WhatsApp booking turn',objective:'Bounded verified customer test; no owner memory.',taskType:'customer_test_turn',maxRetries:0,maxSteps:1,metadata:{state:'interpreting',recordRef:ref,startedAt:new Date(clock()).toISOString()}});
   let p=state.metadata.proposalId||g.currentProposalId||g.rootProposalId;if(state.metadata.proposalId&&g.currentProposalId){const selected=await workflow.review(state.metadata.proposalId);if(selected.state==="verified")p=g.currentProposalId;}
   // Only customer-facing catalogue and this conversation enter the existing
   // Nova booking engine. Its owner principal is used internally solely for
   // the separately bound one-appointment acceptance grant.
   let response;try{response=await conversation.turn({message:message.content,conversationId:state.metadata.conversationId,requestId:'owner-wa:'+ref,testOnly:true,ownerCustomerTest:true,proposalId:p});}catch(e){await patch(task,{state:'blocked',reason:String(e.code||'booking_turn_failed').slice(0,80)});return{worked:false,reason:'booking_turn_failed'};}
   if(response.plan?.intent==='confirm'&&response.plan.explicitConfirmation===true&&p){const c=await workflow.confirmation(p);if(c.state==='awaiting_confirmation'&&c.details.customer?.id===g.customer.id){const dispatched=await workflow.confirm({proposalId:p,confirmation:c.confirmation,approval:'ONE_OWNER_CUSTOMER_TEST'});response={...response,proposalId:p,jobId:dispatched.jobId};}}
   task=await patch(task,{state:'waiting',response});if(response.proposalId)state=await patch(state,{proposalId:response.proposalId});
  }
  if(task.metadata.state==='blocked'||task.metadata.state==='interpreting')return{worked:false,reason:task.metadata.reason||'turn_needs_reconciliation'};
  let reply=task.metadata.reply;const r=task.metadata.response;
  if(!reply){
   if(r.proposalId){const p=await workflow.review(r.proposalId);if(['queued','running'].includes(p.job?.status))return{worked:false,waiting:true};if(p.job?.status==='blocked')reply='I could not verify the Fresha result. I have not repeated the change. The shop needs to review this request.';else if(p.receipt){const a=p.receipt;reply=`Fresha ${a.cancelled?'cancellation verified':'appointment verified'}: ${a.appointmentId}. ${a.service}, ${a.barber}, ${a.date} at ${a.time}.`;}else reply=`Please confirm this exact ${p.action}: ${p.details.service} with ${p.details.barber}, ${p.details.date} at ${p.details.time}, ${p.details.durationMinutes} minutes. Reply “confirm” to proceed. Nothing has been saved yet.`;
   }else if(r.jobId){const j=await operations.result(r.jobId);if(['queued','running'].includes(j.status))return{worked:false,waiting:true};reply=j.result?.state==='availability_read'?`${j.result.barber}: ${j.result.times.slice(0,30).join(', ')||'no available times'} on ${j.result.date}. Which time would you like? Nothing is reserved yet.`:'I could not verify live availability. No booking has been made.';}
   else reply=r.message;
   task=await patch(task,{state:'ready',reply});
  }
  const reviewConversation='review_'+PREFIX+ref.slice(0,32),messageId='review-whatsapp-assistant-'+ref.slice(0,40);await storage.ensureConversation({id:reviewConversation,ownerId,title:'Owner customer test reply'});if(!await storage.getWhatsAppMessage({ownerId,conversationId:reviewConversation,messageId}))await storage.appendMessage({id:messageId,ownerId,conversationId:reviewConversation,role:'assistant',content:reply});
  const service=createSharpCutsWhatsAppCoexistenceService({config:{...config,sharpCutsWhatsApp:{...settings,mode:'owner_test',executionEnabled:true,sendEnabled:true,testRecipients:[g.whatsapp]}},storage,ownerId,fetchImpl,automationControls:{async allows(project,channel){const current=await binding.review();return project==='sharp-cuts-web'&&channel==='messaging'&&Date.parse(current.whatsappExpiresAt)>clock();}},novaTurn:async()=>{throw Error('Only the persisted customer reply may be submitted.');}});
  const result=await service.processNext({workerId:'owner-customer-test',recordRef:ref,approvedReplyHash:hash(reply.trim())});await patch(task,{state:result.sent?'submitted':'blocked',result});await patch(state,{processed:[...new Set([...state.metadata.processed,ref])],latest:{at:new Date(clock()).toISOString(),recordRef:ref,reply,result}});return result;
 },async reportFailure(error){const row=await storage.getAutonomyTask(STATE,ownerId);if(row)await patch(row,{latest:{at:new Date(clock()).toISOString(),state:"blocked",reason:/^[a-z_]{1,80}$/.test(error.code||error.message||"")?(error.code||error.message):"customer_test_execution_failed"}});},async status(){
  const row=await storage.getAutonomyTask(STATE,ownerId),g=await binding.review();const pending=[];
  if(g.configured&&g.whatsappStartedAt){const contact=createHmac('sha256',config.sharpCutsWhatsApp.identityKeyBytes).update('sharp-cuts-web:'+g.whatsapp).digest('hex');
   for(const r of (await storage.listHeldWhatsAppInbound(ownerId,PREFIX)).filter(r=>r.contactId===contact&&Date.parse(r.createdAt)>=Date.parse(g.whatsappStartedAt))){const ref=hash(r.messageSid),t=await storage.getAutonomyTask('owner_customer_wa_turn_'+ref,ownerId);pending.push({recordRef:ref,receivedAt:r.createdAt,state:t?.metadata.state||'queued',reason:t?.metadata.reason||null,startedAt:t?.metadata.startedAt||null,proposalId:t?.metadata.response?.proposalId||null,jobId:t?.metadata.response?.jobId||null,plan:t?.metadata.response?.plan||null});}
  }return{...(row?.metadata||{processed:[],latest:null}),pending};}};
}
