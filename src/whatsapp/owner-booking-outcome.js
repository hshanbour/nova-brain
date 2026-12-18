import {createHash} from 'node:crypto';
import {deliveryEvidence} from './delivery-evidence.js';
const H=s=>createHash('sha256').update(s).digest('hex');
// Receipt-bound follow-up to the owner test after a failed initial response.
// Separate durable outbox: preserve the original message and provider receipt.
export function createOwnerBookingOutcomeNotifier({storage,ownerId,binding,workflow,config,clock=Date.now,fetchImpl=globalThis.fetch}){
 const save=(t,m)=>storage.updateAutonomyTask(t.id,ownerId,{metadata:{...t.metadata,...m}},t.stateVersion);
 return{async tick(state,g){
  if(!g.configured||!g.rootProposalId||state.stopped||g.whatsappClosedAt||Date.parse(g.whatsappExpiresAt)<=clock())return{worked:false};
  let source=null;
  for(const ref of [...(state.processed||[])].reverse()){
   const t=await storage.getAutonomyTask('owner_customer_wa_turn_'+ref,ownerId);
   if(t?.projectId==='sharp-cuts-web'&&t.metadata.writeSubmitted===true&&t.metadata.confirmationAttempt?.proposalId===g.rootProposalId&&t.metadata.result?.sent===true&&(t.metadata.needsReview||t.metadata.reply==='I could not verify the Fresha result. I have not repeated the change. The shop needs to review this request.')){source=t;break;}
  }
  const receivedAt=Date.parse(source?.metadata.receivedAt);
  if(!source||!Number.isFinite(receivedAt)||clock()-receivedAt>=86400000)return{worked:false};
  const p=await workflow.review(g.currentProposalId||g.rootProposalId),r=p.receipt;g=await binding.review();
  if(p.state!=='verified'||!r||r.customerRef!==g.customer.id||(r.customer?.testRunId||null)!==(g.testRunId||null)||r.appointmentId!==g.appointmentId)return{worked:false};
  const id='owner_wa_booking_outcome_'+H(source.id+':'+p.id),existing=await storage.getAutonomyTask(id,ownerId);
  if(existing)return{worked:false,outcome:existing.metadata};
  const text=`${r.cancelled?'Your cancellation is confirmed':'Your appointment is confirmed'} — ${r.service.trim()} with ${r.barber}, ${r.date} at ${r.time}. Reference: ${r.bookingReference||r.appointmentId}.`;
  let t;try{t=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner test verified booking update',objective:'One receipt-bound update; no historical queue.',taskType:'owner_whatsapp_booking_outcome',maxRetries:0,maxSteps:1,metadata:{state:'sending',sourceRef:source.metadata.recordRef,proposalId:p.id,appointmentId:r.appointmentId,body:text,claimedAt:new Date(clock()).toISOString()}});}catch(e){if(await storage.getAutonomyTask(id,ownerId))return{worked:false};throw e;}
  const fresh=await binding.review();if(fresh.whatsapp!==g.whatsapp||fresh.testRunId!==g.testRunId||fresh.whatsappClosedAt||Date.parse(fresh.whatsappExpiresAt)<=clock()){await save(t,{state:'blocked',reason:'test_authority_changed'});return{worked:false};}
  const s=config.sharpCutsWhatsApp;if(!s.configured||s.provider!=='gupshup_coexistence'){await save(t,{state:'blocked',reason:'provider_unavailable'});return{worked:false};}
  let response;try{response=await fetchImpl('https://api.gupshup.io/wa/api/v1/msg',{method:'POST',headers:{apikey:s.apiKey,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({channel:'whatsapp',source:s.number.replace(/\D/g,''),destination:g.whatsapp.replace(/\D/g,''),'src.name':s.appName,message:JSON.stringify({type:'text',text,previewUrl:false})}).toString(),signal:AbortSignal.timeout(15000)});}catch{await save(t,{state:'uncertain',reason:'provider_outcome_unknown'});return{worked:true,sent:false};}
  const value=await response.json().catch(()=>null),sent=response.ok&&value?.status==='submitted'&&!!value.messageId;
  await save(t,{state:sent?'submitted':response.status>=500||response.ok?'uncertain':'rejected',providerMessageId:sent?String(value.messageId):null,providerHttpStatus:response.status,submittedAt:new Date(clock()).toISOString()});
  return{worked:true,sent,providerMessageId:sent?value.messageId:null};
 },async report(state,g){const results=[];for(const ref of state.processed||[]){for(const proposalId of new Set([g.rootProposalId,g.currentProposalId].filter(Boolean))){const t=await storage.getAutonomyTask('owner_wa_booking_outcome_'+H('owner_customer_wa_turn_'+ref+':'+proposalId),ownerId);if(t)results.push({...t.metadata,deliveryEvidence:(await deliveryEvidence(storage,ownerId,t.metadata.providerMessageId)).map(e=>({status:e.metadata.providerStatus,at:e.createdAt}))});}}return results;}};
}
