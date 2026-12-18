import {createHash} from 'node:crypto';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=code=>Object.assign(Error(code),{code});
export const bookingConfirmationText=r=>`${r.cancelled?'Your cancellation is confirmed':'Your appointment is confirmed'} — ${r.service.trim()} with ${r.barber}, ${r.date} at ${r.time}. Reference: ${r.bookingReference||r.appointmentId}.`;
export const confirmationDeliveryId=(ownerId,g,p)=>'booking_confirmation_'+hash([ownerId,'sharp-cuts-web',g.testRunId,g.customer.id,g.whatsapp,p.id,p.action,p.receipt.appointmentId]);

// Both reply paths claim this SAME operation key before contacting the provider.
// PostgreSQL's unique primary key is the cross-process lock. There is deliberately
// no expired-lease resend: a crash/network timeout may follow provider acceptance.
export function createBookingConfirmationDelivery({storage,ownerId,binding,workflow,clock=Date.now}){
 const stamp=()=>new Date(clock()).toISOString();
 return {async deliver({proposalId,body,to,send}){
  const p=await workflow.review(proposalId),g=await binding.review(),r=p.receipt;
  if(!g.configured||g.whatsappClosedAt||Date.parse(g.whatsappExpiresAt)<=clock()||g.whatsapp!==to||g.currentProposalId!==p.id||p.state!=='verified'||!r||r.proposalId!==p.id||r.action!==p.action||r.customerRef!==g.customer.id||(r.customer?.testRunId||null)!==(g.testRunId||null)||r.appointmentId!==g.appointmentId||body!==bookingConfirmationText(r))throw fail('booking_confirmation_binding_invalid');
  const id=confirmationDeliveryId(ownerId,g,p);
  const existing=async()=>{
   const row=await storage.getAutonomyTask(id,ownerId),m=row?.metadata;
   if(m?.body===body&&m.state==='submitted'&&m.result?.providerMessageSid)return {...m.result,duplicate:true};
   throw fail('booking_confirmation_reconciliation_required');
  };
  if(await storage.getAutonomyTask(id,ownerId))return existing();
  let task;
  try{task=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Verified booking customer confirmation',objective:'One operation, one durable provider submission across all reply paths.',taskType:'booking_confirmation_delivery',maxRetries:0,maxSteps:1,metadata:{state:'sending',proposalId:p.id,action:p.action,appointmentId:r.appointmentId,testRunId:g.testRunId,customerId:g.customer.id,body,claimedAt:stamp()}});}
  catch(e){if(await storage.getAutonomyTask(id,ownerId))return existing();throw e;}
  const persist=async metadata=>{const saved=await storage.updateAutonomyTask(id,ownerId,{metadata:{...task.metadata,...metadata}},task.stateVersion);if(!saved)throw fail('booking_confirmation_receipt_conflict');task=saved;};
  try{
   const fresh=await binding.review();
   if(fresh.currentProposalId!==p.id||fresh.testRunId!==g.testRunId||fresh.whatsapp!==to||fresh.whatsappClosedAt||Date.parse(fresh.whatsappExpiresAt)<=clock())throw fail('booking_confirmation_authority_changed');
   const result=await send();
   if(!result?.providerMessageSid||!['submitted','queued','sent','delivered','read'].includes(result.status))throw fail('booking_confirmation_provider_outcome_unknown');
   await persist({state:'submitted',result,providerMessageId:result.providerMessageSid,submittedAt:stamp()});
   return result;
  }catch(e){
   // Never release the claim even when receipt persistence fails after a send.
   if(task.metadata.state!=='submitted')await persist({state:'uncertain',reason:/^[a-z_]{1,100}$/.test(e.code||'')?e.code:'provider_outcome_unknown',failedAt:stamp()}).catch(()=>{});
   throw e;
  }
 },async report(proposalId){
  const p=await workflow.review(proposalId),g=await binding.review();
  if(!p.receipt)return null;
  return (await storage.getAutonomyTask(confirmationDeliveryId(ownerId,g,p),ownerId))?.metadata||null;
 }};
}
