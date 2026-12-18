import {createBookingConfirmationDelivery,bookingConfirmationText} from './booking-confirmation-delivery.js';
import {createOwnerBookingOutcomeNotifier} from './owner-booking-outcome.js';
import {createHash,createHmac,randomUUID} from 'node:crypto';
import {createSharpCutsWhatsAppCoexistenceService} from './sharp-cuts-coexistence.js';
import {deliveryEvidence} from './delivery-evidence.js';
import {confirmationButtons,customerOffer,offerToken,bookingButton} from './booking-interactive.js';
import {availabilityDecision} from '../booking/customer-availability.js';
import {unconfirmedBookingMessage} from '../booking/customer-status.js';
const hash=s=>createHash('sha256').update(s).digest('hex'),PREFIX='whatsapp_sharp-cuts-web_',STATE='owner_customer_whatsapp_state_v1';
const isConfirm=s=>/^\s*(?:confirm(?: cancellation)?|yes(?: please|,? book it)?|نعم|أكد|اكيد)\s*[.!]?\s*$/i.test(s);
const isStop=s=>/^\s*(stop|unsubscribe|quit|end)\s*[.!]?\s*$/i.test(s);
export function createOwnerCustomerBookingTest({storage,ownerId,config,binding,conversation,workflow,operations,clock=Date.now,fetchImpl=globalThis.fetch}){
 const confirmations=createBookingConfirmationDelivery({storage,ownerId,binding,workflow,clock});
 const outcomes=createOwnerBookingOutcomeNotifier({storage,ownerId,binding,workflow,config,clock,fetchImpl});
 const stamp=()=>new Date(clock()).toISOString();
 async function patch(row,metadata){const r=await storage.updateAutonomyTask(row.id,ownerId,{metadata:{...row.metadata,...metadata}},row.stateVersion);if(!r)throw Error('customer_test_turn_conflict');return r;}
 async function held(g){
  const contact=createHmac('sha256',config.sharpCutsWhatsApp.identityKeyBytes).update('sharp-cuts-web:'+g.whatsapp).digest('hex');
  const rows=(await storage.listHeldWhatsAppInbound(ownerId,PREFIX,{contactId:contact,since:g.whatsappStartedAt,limit:100})).filter(r=>r.contactId===contact&&Date.parse(r.createdAt)>=Date.parse(g.whatsappStartedAt)&&clock()-Date.parse(r.createdAt)<24*3600000);
  const accepted=[];
  for(const r of rows){
   const input=(await storage.getActivity('wa-input-'+hash(r.messageSid),ownerId))?.metadata;
   const sentAt=Date.parse(input?.providerSentAt||'');
   // A delayed callback from the abandoned test must not seed this conversation.
   if(g.testRunId&&(!Number.isFinite(sentAt)||sentAt<Math.floor(Date.parse(g.whatsappStartedAt)/1000)*1000))continue;
   accepted.push({...r,providerSentAt:Number.isFinite(sentAt)?sentAt:Date.parse(r.createdAt)});
  }
  return accepted.sort((a,b)=>a.providerSentAt-b.providerSentAt||Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.messageSid.localeCompare(b.messageSid));
 }
 const taskFor=r=>storage.getAutonomyTask('owner_customer_wa_turn_'+hash(r.messageSid),ownerId);
 const textFor=r=>storage.getWhatsAppMessage({ownerId,conversationId:r.conversationId,messageId:'whatsapp-user-'+hash(r.messageSid).slice(0,40)});
 async function consumeMerged(records,latestRef){for(const r of records){if(hash(r.messageSid)===latestRef)continue;const claim=await storage.claimNextWhatsAppInbound({ownerId,workerId:'owner-customer-coalescer',leaseMs:30000,conversationPrefix:PREFIX,messageSid:r.messageSid});if(claim)await storage.finishWhatsAppInbound({messageSid:r.messageSid,ownerId,workerId:claim.leaseOwner,leaseToken:claim.leaseToken,status:'awaiting_owner_review',errorCode:'merged_into_customer_turn'});}}
 async function samePreparation(p,requestId,previousProposalId){return workflow.prepare({testOnly:true,ownerCustomerTest:true,bookingAction:p.action,previousProposalId:previousProposalId||null,...p.details,requestId});}
 return{
 async tick(){
  await workflow.maintenance?.();
  const g=await binding.review().catch(()=>({configured:false}));if(!g.configured||!g.whatsappStartedAt||Date.parse(g.whatsappExpiresAt)<=clock())return{worked:false,reason:'owner_customer_test_held'};
  if(g.currentProposalId)await workflow.review(g.currentProposalId);
  const stateId=g.testRunId?STATE+'_'+g.testRunId:STATE;let state=await storage.getAutonomyTask(stateId,ownerId);if(state){const update=await outcomes.tick(state.metadata,g);if(update.worked)return update;}
  let rows=await held(g);if(!rows.length)return{worked:false};
  if(!state)state=await storage.createAutonomyTask({id:stateId,ownerId,projectId:'sharp-cuts-web',title:'Owner customer WhatsApp test',objective:'Fresh owner-only conversation; historical queue held.',taskType:'customer_test_conversation',maxRetries:0,maxSteps:1,metadata:{conversationId:'sharp-cuts-booking-preview-'+randomUUID(),proposalId:null,processed:[],latest:null}});
  if(state.metadata.processed.length>=20||state.metadata.stopped)return{worked:false,reason:'owner_test_limit_or_optout'};
  // A submitted calendar action is always reconciled before newer requests.
  // Otherwise combine all consecutive queued input; don't send an older question.
  let record=rows.at(-1);for(const r of rows){const t=await taskFor(r);if(t?.metadata.confirmationAttempt||t?.metadata.writeSubmitted){record=r;rows=[r];break;}}
  if(clock()-Date.parse(record.createdAt)<1800)return{worked:false,reason:'collecting_consecutive_messages'};
  const ref=hash(record.messageSid),id='owner_customer_wa_turn_'+ref;let task=await taskFor(record);
  const messages=await Promise.all(rows.map(textFor));if(messages.some(m=>!m))return{worked:false,reason:'inbound_text_unavailable'};
  if(messages.some(m=>isStop(m.content))){await patch(state,{stopped:true,offer:null,latest:{at:stamp(),state:'opt_out',recordRef:ref}});return{worked:false,reason:'customer_opt_out'};}
  const last=messages.at(-1).content,combined=messages.map(m=>m.content).join('\n').slice(0,2000);
  const inputs=await Promise.all(rows.map(async r=>(await storage.getActivity('wa-input-'+hash(r.messageSid),ownerId))?.metadata||{}));
  const interaction=inputs.at(-1),isButton=i=>i.interactionType==='button'||i.buttonId!=null;
  const hasButton=inputs.some(isButton),button=bookingButton(interaction.buttonId);
  const offerScope={contactId:record.contactId,conversationId:record.conversationId,testRunId:g.testRunId||'legacy',customerId:g.customer.id};
  let pId=state.metadata.proposalId||g.currentProposalId||g.rootProposalId,p=pId?await workflow.review(pId):null;
  if(p?.state==='verified'&&g.currentProposalId&&g.currentProposalId!==pId){pId=g.currentProposalId;p=await workflow.review(pId);}
  if(task?.metadata.confirmationAttempt&&!task.metadata.response){const observed=await workflow.review(task.metadata.confirmationAttempt.proposalId);task=await patch(task,{state:'waiting',writeSubmitted:true,response:{proposalId:observed.id,jobId:observed.jobId,plan:{intent:'confirm'}}});}
  if(!task){
   task=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner WhatsApp booking turn',objective:'Coalesced customer request; exact receipt before success.',taskType:'customer_test_turn',maxRetries:0,maxSteps:1,metadata:{state:'interpreting',recordRef:ref,batchRefs:rows.map(r=>hash(r.messageSid)),receivedAt:rows[0].createdAt,startedAt:stamp(),timing:{queueMs:clock()-Date.parse(rows[0].createdAt)}}});
   let response;try{
    const offer=state.metadata.offer,confirm=(button?.action==='confirm'||(!hasButton&&isConfirm(last)));
    const noNewDetails=rows.length===1;
    const sourceTime=Date.parse(interaction.providerSentAt||'');
    const validOffer=offer&&p&&offer.proposalId===p.id&&offer.token===offerToken(p,offerScope)&&p.details.customer?.id===g.customer.id&&Date.parse(p.expiresAt)>clock()&&p.state==='awaiting_confirmation'&&(hasButton||!interaction.replyTo||interaction.replyTo===offer.providerMessageId)&&sourceTime>=Math.floor(Date.parse(offer.sentAt)/1000)*1000;
    if(hasButton&&noNewDetails&&(!button||!validOffer||button.token!==offer.token)){
     // A provider button is never typed approval, even if its visible title is Confirm.
     response={message:'That button is no longer valid. Please use the latest appointment offer, or tell me what you would like to do.',plan:{intent:'enquiry'}};
     task=await patch(task,{confirmationRejected:!button?'unreadable_button':'stale_or_unbound_button'});
    }else if(confirm&&noNewDetails&&validOffer&&(!hasButton||button?.token===offer.token)){
     // Durable intent precedes write. A crash resumes receipt inspection only.
     task=await patch(task,{confirmationAttempt:{proposalId:p.id,offerToken:offer.token,at:stamp()}});
     const c=await workflow.confirmation(p.id),dispatched=await workflow.confirm({proposalId:p.id,confirmation:c.confirmation,approval:'ONE_OWNER_CUSTOMER_TEST'});
     response={proposalId:p.id,jobId:dispatched.jobId,plan:{intent:'confirm'}};task=await patch(task,{writeSubmitted:true});state=await patch(state,{offer:null});
    }else if((button?.action==='change'&&noNewDetails&&validOffer&&button.token===offer.token)||(!hasButton&&/^change details[.!]?$/i.test(last.trim()))){
     state=await patch(state,{offer:null});response={message:'What would you like to change: the day, time or barber?',plan:{intent:'enquiry'}};
    }else if(!hasButton&&(confirm||/^\s*(continue|ready)\s*[.!]?\s*$/i.test(last))&&p&&!p.receipt){
     // Expired/old confirmation is not consent. Recheck the same exact details,
     // then send a new offer with its own token; never submit a calendar write.
     state=await patch(state,{offer:null});const fresh=await samePreparation(p,'refresh-offer:'+ref,g.currentProposalId||g.rootProposalId);response={proposalId:fresh.id,plan:{intent:'create'}};
    }else if(!hasButton&&confirm&&p?.receipt){response={message:p.receipt.cancelled?'Your appointment is already cancelled.':`Your appointment is already booked. Reference ${p.receipt.bookingReference||p.receipt.appointmentId}.`,plan:{intent:'enquiry'}};
    }else{
     const spoken=messages.filter((m,i)=>!isButton(inputs[i])).map(m=>m.content);
     const conversationProposalId=p?.original&&!p.receipt?g.currentProposalId:pId;
     response=spoken.length?await conversation.turn({message:spoken.join('\n').slice(0,2000),messageParts:spoken,conversationId:state.metadata.conversationId,requestId:'owner-wa:'+ref,testOnly:true,ownerCustomerTest:true,proposalId:conversationProposalId}):{message:'Please use the latest appointment offer.',plan:{intent:'enquiry'}};
     const changed=response.proposalId&&response.proposalId!==pId||response.availabilityJobs?.length||(response.plan?.clearFields||[]).length||['create','reschedule','cancel'].includes(response.plan?.intent)||['service','barber','date','time'].some(k=>response.plan?.[k]&&response.plan[k]!==p?.details?.[k]);
     if(changed)state=await patch(state,{offer:null});
     // A model interpretation never grants authority to a stale typed Confirm.
     if(response.plan?.intent==='confirm'){
      const plan=response.plan,unchanged=['service','barber','date','time'].every(k=>!plan[k]||plan[k]===p?.details?.[k]);
      const clear=(plan.clearFields||[]).length>0,conditional=/\b(?:but|unless|if|instead|not|don't|change)\b/i.test(last);
      if(plan.explicitConfirmation===true&&validOffer&&noNewDetails&&unchanged&&!clear&&!conditional&&!hasButton){
       task=await patch(task,{confirmationAttempt:{proposalId:p.id,offerToken:offer.token,at:stamp(),source:'customer_semantic_confirmation'}});
       const c=await workflow.confirmation(p.id),dispatched=await workflow.confirm({proposalId:p.id,confirmation:c.confirmation,approval:'ONE_OWNER_CUSTOMER_TEST'});
       response={proposalId:p.id,jobId:dispatched.jobId,plan:{intent:'confirm'}};task=await patch(task,{writeSubmitted:true});state=await patch(state,{offer:null});
      }else response={message:'Please confirm the latest appointment details, or tell me what you would like to change.',plan:{intent:'enquiry'}};
     }
    }
   }catch(e){
    if(task.metadata.confirmationAttempt){const q=await workflow.review(task.metadata.confirmationAttempt.proposalId);if(['submitted','verified'].includes(q.state)){response={proposalId:q.id,jobId:q.jobId,plan:{intent:'confirm'}};task=await patch(task,{writeSubmitted:true});}else{task=await patch(task,{confirmationAttempt:null});response={message:'I could not complete that confirmation. No booking change was submitted. I’ll need to check the time again.',plan:{intent:'enquiry'},error:e.code||'booking_preflight_failed'};}}
    else response={message:'I could not check that time just now. Nothing has been booked. Your requested details are saved for the next check.',plan:{intent:'enquiry'},error:e.code||'booking_preflight_failed'};
   }
   task=await patch(task,{state:'waiting',response,interpretedAt:stamp(),timing:{...task.metadata.timing,modelMs:response.timing?.modelMs||0}});if(response.proposalId)state=await patch(state,{proposalId:response.proposalId});
  }
  // This exact failure occurs before claiming inbound or calling Gupshup.
  // Resume only the saved identical reply after fixing its structural binding;
  // provider rejections and uncertain submissions remain blocked.
  if(task.metadata.state==='blocked'&&task.metadata.result?.reason==='customer_reply_binding_required'&&!task.metadata.result?.providerMessageId&&record.status==='queued')task=await patch(task,{state:'ready',reason:null});
  if(task.metadata.state==='interpreting'||task.metadata.state==='blocked')return{worked:false,reason:task.metadata.reason||'turn_needs_reconciliation'};
  let reply=task.metadata.reply,interactive=task.metadata.interactive||null,offer=null;let r=task.metadata.response;
  if(!reply&&r.proposalId){
   const q=await workflow.review(r.proposalId);
   if(q.action==='create'&&q.job?.result?.reason==='slot_unavailable_original_unchanged'&&q.job.result.submissionRecorded===false&&!task.metadata.writeSubmitted){
    const status=await operations.status(),jobs=[];
    for(const [i,barber] of status.catalogue.staff.entries())jobs.push((await operations.request({operation:'availability',date:q.details.date,service:q.details.service,barber,requestId:'alternatives:'+ref+':'+i})).id);
    r={...r,proposalId:null,availabilityJobs:jobs,availabilityCriteria:{date:q.details.date,service:q.details.service,barber:q.details.barber,time:q.details.time,window:null}};
    task=await patch(task,{response:r});state=await patch(state,{proposalId:null,offer:null});
   }
  }
  if(!reply&&r.availabilityJobs&&!r.proposalId){
   const reads=await Promise.all(r.availabilityJobs.map(id=>operations.result(id)));
   if(reads.some(j=>['queued','running'].includes(j.status)))return{worked:false,waiting:true};
   const decision=availabilityDecision(r.availabilityCriteria,reads);
   if(decision.selection){
    const c=r.availabilityCriteria,s=decision.selection;
    const q=await workflow.prepare({testOnly:true,ownerCustomerTest:true,bookingAction:c.action||'create',previousProposalId:c.previousProposalId||null,agreesAlternativeBarber:c.agreesAlternativeBarber===true,date:c.date,service:c.service,barber:s.barber,time:s.time,requestId:'availability-offer:'+ref});
    r={...r,proposalId:q.id};task=await patch(task,{response:r,availabilityDecision:decision});state=await patch(state,{proposalId:q.id});
   }else{reply=decision.message;task=await patch(task,{state:'ready',reply,interactive:null,offer:null,readyAt:stamp(),availabilityDecision:decision});}
  }
  if(!reply){
   if(r.proposalId){const q=task.metadata.writeSubmitted&&workflow.advanceConfirmed?await workflow.advanceConfirmed(r.proposalId):await workflow.review(r.proposalId);if(['queued','running'].includes(q.job?.status))return{worked:false,waiting:true};
    if(q.job?.status==='blocked'){
     reply=unconfirmedBookingMessage(q.action);
     task=await patch(task,{needsReview:true,operatorDiagnostic:{proposalId:q.id,jobId:q.job.id,reason:q.job.result?.reason||q.job.reason||'booking_result_unverified',submissionRecorded:q.job.result?.submissionRecorded??null,at:stamp()}});
    }
    else if(q.receipt){reply=bookingConfirmationText(q.receipt);task=await patch(task,{verifiedProposalId:q.id});}
    else if(q.state==='awaiting_confirmation'&&Date.parse(q.expiresAt)>clock()){reply=customerOffer(q);interactive=confirmationButtons(q,offerScope);offer={proposalId:q.id,token:offerToken(q,offerScope),scope:offerScope,action:q.action,expiresAt:q.expiresAt};}
    else reply='That time check has expired. Nothing has been booked. Reply Continue and I’ll check your saved details again.';
    task=await patch(task,{timing:{...task.metadata.timing,availabilityQueueMs:q.job?.timing?.queueWaitMs??null,availabilityExecutionMs:q.job?.timing?.executionMs??null}});
   }else if(r.jobId){const j=await operations.result(r.jobId);if(['queued','running'].includes(j.status))return{worked:false,waiting:true};reply=j.result?.state==='availability_read'?`${j.result.barber} is available at ${j.result.times.slice(0,12).join(', ')||'no times'} on ${j.result.date}. Which time suits you?`:'I couldn’t check availability. No booking has been made.';}
   else reply=r.message;
   task=await patch(task,{state:'ready',reply,interactive,offer,readyAt:stamp()});
  }else offer=task.metadata.offer||null;
  const batchIds=new Set(rows.map(x=>x.messageSid));const newer=(await held(g)).filter(x=>!batchIds.has(x.messageSid));
  if(newer.length&&!task.metadata.writeSubmitted){await patch(task,{state:'superseded',reason:'newer_customer_information'});return{worked:false,reason:'newer_customer_information'};}
  const reviewConversation='review_'+PREFIX+ref.slice(0,32),messageId='review-whatsapp-assistant-'+ref.slice(0,40);await storage.ensureConversation({id:reviewConversation,ownerId,title:'Owner customer test reply'});if(!await storage.getWhatsAppMessage({ownerId,conversationId:reviewConversation,messageId}))await storage.appendMessage({id:messageId,ownerId,conversationId:reviewConversation,role:'assistant',content:reply});
  const settings=config.sharpCutsWhatsApp,service=createSharpCutsWhatsAppCoexistenceService({config:{...config,sharpCutsWhatsApp:{...settings,mode:'owner_test',executionEnabled:true,sendEnabled:true,testRecipients:[g.whatsapp]}},storage,ownerId,fetchImpl,clock,bookingConfirmationDelivery:confirmations.deliver,automationControls:{async allows(project,channel){const current=await binding.review();if(project!=='sharp-cuts-web'||channel!=='messaging'||Date.parse(current.whatsappExpiresAt)<=clock())return false;return task.metadata.writeSubmitted===true||(await held(current)).every(x=>batchIds.has(x.messageSid));}},novaTurn:async()=>{throw Error('Only the saved customer reply may be submitted.');}});
  const providerStarted=clock();const result=await service.processNext({workerId:'owner-customer-test',recordRef:ref,targetMessageSid:record.messageSid,approvedReplyHash:hash(reply.trim()),interactive,bookingReply:true});
  const timing={...task.metadata.timing,providerSubmitMs:clock()-providerStarted,totalToSubmissionMs:clock()-Date.parse(task.metadata.receivedAt||record.createdAt),deliveryMs:null};
  await patch(task,{state:result.sent?'submitted':'blocked',result,timing,submittedAt:stamp()});
  if(result.sent){await consumeMerged(rows,ref);state=await patch(state,{processed:[...new Set([...state.metadata.processed,...rows.map(x=>hash(x.messageSid))])],offer:offer?{...offer,sentAt:stamp(),providerMessageId:result.providerMessageId}:state.metadata.offer,latest:{at:stamp(),recordRef:ref,reply,result,timing}});}
  else await patch(state,{latest:{at:stamp(),recordRef:ref,reply,result,timing}});
  return result;
 },
 async reportFailure(error){const g=await binding.review();const row=await storage.getAutonomyTask(g.testRunId?STATE+'_'+g.testRunId:STATE,ownerId);if(row)await patch(row,{latest:{at:stamp(),state:'blocked',reason:/^[a-z_]{1,80}$/.test(error.code||error.message||'')?(error.code||error.message):'customer_test_execution_failed'}});},
 async status(){const g=await binding.review(),row=await storage.getAutonomyTask(g.testRunId?STATE+'_'+g.testRunId:STATE,ownerId),pending=[],history=[];
  if(g.configured&&g.whatsappStartedAt)for(const r of await held(g)){const ref=hash(r.messageSid),t=await taskFor(r);pending.push({recordRef:ref,receivedAt:r.createdAt,state:t?.metadata.state||'queued',reason:t?.metadata.reason||null,startedAt:t?.metadata.startedAt||null,proposalId:t?.metadata.response?.proposalId||null,jobId:t?.metadata.response?.jobId||null,plan:t?.metadata.response?.plan||null});}
  for(const ref of(row?.metadata.processed||[]).slice(-20)){const t=await storage.getAutonomyTask('owner_customer_wa_turn_'+ref,ownerId);if(t){const events=await deliveryEvidence(storage,ownerId,t.metadata.result?.providerMessageId),delivered=events.filter(e=>['delivered','read'].includes(e.metadata.providerStatus)).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))[0];history.push({recordRef:ref,state:t.metadata.state,receivedAt:t.metadata.receivedAt||null,startedAt:t.metadata.startedAt,interpretedAt:t.metadata.interpretedAt||null,submittedAt:t.metadata.submittedAt||null,timing:{...t.metadata.timing,deliveryCallbackMs:delivered&&t.metadata.submittedAt?Math.max(0,Date.parse(delivered.createdAt)-Date.parse(t.metadata.submittedAt)):null},deliveryEvidence:delivered?{status:delivered.metadata.providerStatus,callbackReceivedAt:delivered.createdAt}:null,plan:t.metadata.response?.plan||null});}}
  return{testRunId:g.testRunId||null,closed:!!g.whatsappClosedAt,...(row?.metadata||{processed:[],latest:null,proposalId:null}),pending,history,outcomeUpdates:await outcomes.report(row?.metadata||{},g)};}
 };
}
