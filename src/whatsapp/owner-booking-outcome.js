import {createBookingConfirmationDelivery,bookingConfirmationText} from './booking-confirmation-delivery.js';
import {createHash} from 'node:crypto';
import {deliveryEvidence} from './delivery-evidence.js';
const H=s=>createHash('sha256').update(s).digest('hex');
// Receipt-bound follow-up to the owner test after a failed initial response.
// Separate durable outbox: preserve the original message and provider receipt.
export function createOwnerBookingOutcomeNotifier({storage,ownerId,binding,workflow,config,clock=Date.now,fetchImpl=globalThis.fetch}){
 const delivery=createBookingConfirmationDelivery({storage,ownerId,binding,workflow,clock});
 return{async tick(state,g){
  if(!g.configured||!g.rootProposalId||state.stopped||g.whatsappClosedAt||Date.parse(g.whatsappExpiresAt)<=clock())return{worked:false};
  let source=null;
  for(const ref of [...(state.processed||[])].reverse()){
   const t=await storage.getAutonomyTask('owner_customer_wa_turn_'+ref,ownerId);
   if(t?.projectId==='sharp-cuts-web'&&t.metadata.writeSubmitted===true&&t.metadata.confirmationAttempt?.proposalId&&t.metadata.result?.sent===true&&(t.metadata.needsReview||t.metadata.reply==='I could not verify the Fresha result. I have not repeated the change. The shop needs to review this request.')){source=t;break;}
  }
  const receivedAt=Date.parse(source?.metadata.receivedAt);
  if(!source||!Number.isFinite(receivedAt)||clock()-receivedAt>=86400000)return{worked:false};
  const p=await workflow.review(source.metadata.confirmationAttempt.proposalId),r=p.receipt;g=await binding.review();
  if(g.currentProposalId!==p.id||p.state!=='verified'||!r||r.customerRef!==g.customer.id||(r.customer?.testRunId||null)!==(g.testRunId||null)||r.appointmentId!==g.appointmentId)return{worked:false};
  const id='owner_wa_booking_outcome_'+H(source.id+':'+p.id),existing=await storage.getAutonomyTask(id,ownerId);
  if(existing)return{worked:false,outcome:existing.metadata};
  const text=bookingConfirmationText(r),s=config.sharpCutsWhatsApp;
  if(!s.configured||s.provider!=='gupshup_coexistence')return{worked:false,reason:'provider_unavailable'};
  try{
   const result=await delivery.deliver({proposalId:p.id,body:text,to:g.whatsapp,send:async()=>{
    const response=await fetchImpl('https://api.gupshup.io/wa/api/v1/msg',{method:'POST',headers:{apikey:s.apiKey,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({channel:'whatsapp',source:s.number.replace(/\D/g,''),destination:g.whatsapp.replace(/\D/g,''),'src.name':s.appName,message:JSON.stringify({type:'text',text,previewUrl:false})}).toString(),signal:AbortSignal.timeout(15000)});
    const value=await response.json().catch(()=>null);
    if(!response.ok||value?.status!=='submitted'||!value.messageId)throw Object.assign(Error('provider outcome not accepted'),{code:response.status>=500||response.ok?'provider_outcome_unknown':'provider_rejected'});
    return {status:'submitted',providerMessageSid:String(value.messageId),createdAt:new Date(clock()).toISOString()};
   }});
   return{worked:!result.duplicate,sent:!result.duplicate,providerMessageId:result.providerMessageSid};
  }catch(e){return{worked:false,sent:false,reason:e.code||'provider_outcome_unknown'};}

 },async report(state,g){const results=[],seen=new Set();for(const ref of state.processed||[]){const source=await storage.getAutonomyTask('owner_customer_wa_turn_'+ref,ownerId);const id=source?.metadata.confirmationAttempt?.proposalId;if(id&&!seen.has(id)){seen.add(id);const m=await delivery.report(id);if(m)results.push({...m,deliveryEvidence:(await deliveryEvidence(storage,ownerId,m.providerMessageId)).map(e=>({status:e.metadata.providerStatus,at:e.createdAt}))});}}for(const ref of state.processed||[]){for(const proposalId of new Set([g.rootProposalId,g.currentProposalId].filter(Boolean))){const t=await storage.getAutonomyTask('owner_wa_booking_outcome_'+H('owner_customer_wa_turn_'+ref+':'+proposalId),ownerId);if(t)results.push({...t.metadata,deliveryEvidence:(await deliveryEvidence(storage,ownerId,t.metadata.providerMessageId)).map(e=>({status:e.metadata.providerStatus,at:e.createdAt}))});}}return results;}};
}
