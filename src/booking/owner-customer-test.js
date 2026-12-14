import {bookingError as fail,bookingHash} from './fresha-booking-policy.js';
import {randomUUID} from 'node:crypto';
const ID='sharp_cuts_owner_customer_test_20261204',SCOPE='owner_customer_test_v1';
// This is an owner-controlled acceptance grant, not general customer identity.
// A different WhatsApp number is never inferred to own a Fresha record.
export function createOwnerCustomerTest({storage,ownerId,clock=Date.now}) {
 const get=()=>storage.getAutonomyTask(ID,ownerId);
 const getProposal=id=>typeof id==='string'?storage.getAutonomyTask(id,ownerId):null;
 function validate(row,{allowExpired=false}={}){if(row?.ownerId!==ownerId||row.projectId!=='sharp-cuts-web'||row.metadata?.scope!==SCOPE||!Number.isFinite(Date.parse(row.metadata.expiresAt))||(!allowExpired&&Date.parse(row.metadata.expiresAt)<=clock()))throw fail('owner_customer_test_not_configured');return row.metadata;}
 return {
  async configure(input){
   if(input.confirmation!=='VERIFIED_EXISTING_OWNER_CUSTOMER_ONLY'||!/^\d{4,20}$/.test(input.customerId||'')||!/^\S+@\S+\.\S+$/.test(input.email||'')||!/^\+\d{10,15}$/.test(input.mobile||'')||!/^\+\d{10,15}$/.test(input.whatsapp||'')||!input.name||input.name.length>100)throw fail('verified_customer_details_required');
   const customer={id:input.customerId,name:input.name,email:input.email.toLowerCase(),mobile:input.mobile};
   const previous=await get();if(previous){const m=validate(previous);if(bookingHash(m.customer)!==bookingHash(customer)||m.whatsapp!==input.whatsapp)throw fail('customer_test_binding_change_requires_review');if(input.notificationsApproved===true&&!m.notificationsApproved){if(m.rootProposalId)throw fail('submitted_customer_test_cannot_change');const updated=await storage.updateAutonomyTask(ID,ownerId,{metadata:{...m,notificationsApproved:true}},previous.stateVersion);if(!updated)throw fail('customer_test_confirmation_conflict');}return this.review();}
   await storage.createAutonomyTask({id:ID,ownerId,projectId:'sharp-cuts-web',title:'Owner-only customer acceptance test',objective:'One new appointment only; unrelated bookings, bulk sends and historical queues remain held.',taskType:'owner_customer_test',maxSteps:1,maxRetries:0,metadata:{scope:SCOPE,customer,whatsapp:input.whatsapp,notificationsApproved:input.notificationsApproved===true,evidence:'Existing Fresha client profile verified in signed-in account; owner authorised customer-only test',createdAt:new Date(clock()).toISOString(),expiresAt:new Date(clock()+48*3600000).toISOString(),rootProposalId:null}});
   return this.review();
  },
  async recordReceipt(proposalId,receipt){const row=await get(),m=validate(row);if(!m.rootProposalId||(m.appointmentId?m.appointmentId!==receipt.appointmentId:m.rootProposalId!==proposalId))throw fail("owner_test_appointment_mismatch");if(m.latestObservedAt&&Date.parse(m.latestObservedAt)>=Date.parse(receipt.observedAt))return;const saved=await storage.updateAutonomyTask(ID,ownerId,{metadata:{...m,appointmentId:receipt.appointmentId,currentProposalId:proposalId,latestObservedAt:receipt.observedAt}},row.stateVersion);if(!saved)throw fail("customer_test_receipt_conflict");},
  async review(){const row=await get();if(!row)return{configured:false};return{configured:true,...validate(row)};},
  async notificationScope(action){const m=validate(await get(),{allowExpired:action!=='suppress'});if(!['inspect','suppress','restore'].includes(action)||!m.notificationsApproved)throw fail('notification_scope_denied');return{customer:m.customer,testRunId:m.testRunId||'legacy',action,expiresAt:m.expiresAt,approved:true};},
  async customer(){const m=validate(await get());if(m.whatsappClosedAt)throw fail('owner_customer_test_closed');return{...m.customer,testRunId:m.testRunId||null,notificationsApproved:m.notificationsApproved,notificationPolicy:"email_only_no_sms"};},
  async assertActive(customer){const m=validate(await get());if(m.whatsappClosedAt||customer.id!==m.customer.id||(customer.testRunId||null)!==(m.testRunId||null))throw fail('customer_test_offer_superseded');},
  async fresh({confirmation,notificationsRestored,notificationJobId}){
   if(confirmation!=='FRESH_OWNER_CUSTOMER_TEST'||notificationsRestored!==true)throw fail('restored_preferences_confirmation_required');
   const row=await get(),m=validate(row,{allowExpired:true});
   if(m.rootProposalId||m.appointmentId){
    // A past cancellation is evidence, not a caller-supplied reset flag. Follow
    // the exact proposal and executor receipts before retiring this grant.
    const p=m.currentProposalId?await getProposal(m.currentProposalId):null,pm=p?.metadata,r=pm?.receipt;
    const scoped=t=>t?.ownerId===ownerId&&t.projectId==='sharp-cuts-web';
    if(!scoped(p)||pm.connectedExecution!=='sharp_cuts_booking_proposals_v1'||pm.state!=='verified'||pm.action!=='cancel'||pm.rootId!==m.rootProposalId||r?.state!=='booking_verified'||r.cancelled!==true||r.appointmentId!==m.appointmentId||r.customerRef!==m.customer.id||bookingHash(r.customer?.testRunId||null)!==bookingHash(m.testRunId||null))throw fail('existing_test_requires_calendar_reconciliation');
    const cancel=await getProposal(pm.jobId),restore=await getProposal(pm.restorationJobId),inspection=await getProposal(notificationJobId);
    const operation=t=>scoped(t)&&t.status==='completed'&&t.metadata?.connectedExecution==='sharp_cuts_fresha_operations_v1';
    if(!operation(cancel)||cancel.metadata.result?.cancelled!==true||cancel.metadata.result?.appointmentId!==m.appointmentId||cancel.metadata.request?.proposalId!==p.id)throw fail('existing_test_requires_calendar_reconciliation');
    const restored=t=>operation(t)&&t.metadata.operation==='owner_notifications'&&t.metadata.request?.customer?.id===m.customer.id&&(t.metadata.request?.testRunId||'legacy')===(m.testRunId||'legacy')&&t.metadata.result?.state==='notifications_verified'&&t.metadata.result.customerId===m.customer.id&&t.metadata.result.emailEnabled===true&&t.metadata.result.textEnabled===true&&t.metadata.result.whatsappEnabled===true&&t.metadata.result.restorePending===false;
    if(!restored(restore)||restore.metadata.request.action!=='restore'||!restored(inspection)||!['inspect','restore'].includes(inspection.metadata.request.action)||!Number.isFinite(Date.parse(inspection.metadata.result.observedAt))||clock()-Date.parse(inspection.metadata.result.observedAt)>300000||Date.parse(inspection.metadata.result.observedAt)>clock())throw fail('fresh_notification_readback_required');
   }else if(!m.whatsappClosedAt&&Date.parse(m.expiresAt)>clock())throw fail('close_previous_test_first');
   const id='owner_customer_test_archive_'+(m.testRunId||'legacy');if(!await storage.getAutonomyTask(id,ownerId))await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Previous owner customer test',objective:'Preserved history; all old offers invalid.',taskType:'customer_test_archive',maxSteps:1,maxRetries:0,metadata:m});
   const at=new Date(clock()).toISOString(),testRunId=randomUUID();
   const metadata={scope:SCOPE,customer:m.customer,whatsapp:m.whatsapp,notificationsApproved:m.notificationsApproved,evidence:m.evidence,testRunId,createdAt:at,expiresAt:new Date(clock()+72*3600000).toISOString(),rootProposalId:null,notificationsRestoredAt:at};
   const saved=await storage.updateAutonomyTask(ID,ownerId,{metadata},row.stateVersion);if(!saved)throw fail('customer_test_confirmation_conflict');return this.review();
  },
  async closeWhatsApp(){const row=await get(),m=validate(row);const saved=await storage.updateAutonomyTask(ID,ownerId,{metadata:{...m,whatsappExpiresAt:new Date(clock()).toISOString(),whatsappClosedAt:new Date(clock()).toISOString()}},row.stateVersion);if(!saved)throw fail("customer_test_confirmation_conflict");return this.review();},
  async activateWhatsApp(){const row=await get(),m=validate(row);if(!m.notificationsApproved)throw fail('customer_notification_destination_approval_required');if(m.whatsappClosedAt)throw fail('owner_whatsapp_test_closed');if(m.whatsappStartedAt)return this.review();const saved=await storage.updateAutonomyTask(ID,ownerId,{metadata:{...m,whatsappStartedAt:new Date(clock()).toISOString(),whatsappExpiresAt:new Date(Math.min(Date.parse(m.expiresAt),clock()+24*3600000)).toISOString()}},row.stateVersion);if(!saved)throw fail('customer_test_confirmation_conflict');return this.review();},
  async claim(proposalId){const row=await get(),m=validate(row);if(!m.notificationsApproved)throw fail('customer_notification_destination_approval_required');if(m.rootProposalId&&m.rootProposalId!==proposalId)throw fail('single_customer_test_already_claimed');if(m.rootProposalId)return;const saved=await storage.updateAutonomyTask(ID,ownerId,{metadata:{...m,rootProposalId:proposalId}},row.stateVersion);if(!saved)throw fail('customer_test_confirmation_conflict');},
 };
}
