import {isDeepStrictEqual} from 'node:util';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {createInMemoryStorage} from '../storage/in-memory-storage.js';
import {retainDeliveryEvidence,deliveryEvidence,reconcileDeliveryEvidence} from './delivery-evidence.js';
import {SHARP_CUTS_PUBLIC_BOOKING_PROFILE} from '../booking/sharp-cuts-booking.js';

const PROJECT_ID="sharp-cuts-web";
const CONVERSATION_PREFIX=`whatsapp_${PROJECT_ID}_`;
const BODY_LIMIT=4096;
const LEASE_MS=120_000;
const STOP=/^\s*(?:stop|unsubscribe|cancel|end|quit)\s*[.!]?\s*$/i;
const GUPSHUP_WEBHOOK_IPS=new Set(["34.202.224.208","52.66.99.126","15.206.217.7","3.126.35.181","3.6.228.131","18.193.1.225","3.68.131.220","63.176.209.228","63.183.31.123"]);
const VERIFIED_PROFILE=SHARP_CUTS_PUBLIC_BOOKING_PROFILE;

export class SharpCutsWhatsAppError extends Error{
  constructor(message,{code="sharp_cuts_whatsapp_error",statusCode=400,category="validation",retryable=false}={}){super(message);this.name="SharpCutsWhatsAppError";this.code=code;this.statusCode=statusCode;this.category=category;this.retryable=retryable;}
}

const hash=value=>createHash("sha256").update(String(value)).digest("hex");
const identityKey=key=>createHmac("sha256",key).update("nova-sharp-cuts-whatsapp-contact-v1").digest();
function encryptContact(value,key){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",identityKey(key),iv),ciphertext=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]);return["v1",iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),ciphertext.toString("base64url")].join(".");}
function decryptContact(value,key){try{const[version,iv,tag,ciphertext]=String(value||"").split(".");if(version!=="v1"||!iv||!tag||!ciphertext)throw new Error("invalid");const decipher=createDecipheriv("aes-256-gcm",identityKey(key),Buffer.from(iv,"base64url"));decipher.setAuthTag(Buffer.from(tag,"base64url"));return Buffer.concat([decipher.update(Buffer.from(ciphertext,"base64url")),decipher.final()]).toString("utf8");}catch{throw new SharpCutsWhatsAppError("The persisted WhatsApp contact binding is invalid.",{code:"sharp_cuts_whatsapp_contact_binding_invalid",statusCode:500,category:"storage"});}}
function secureEqual(expected,actual){const left=Buffer.from(String(expected||"")),right=Buffer.from(String(actual||""));return left.length===right.length&&left.length>0&&timingSafeEqual(left,right);}
function e164(value){const digits=String(value||"").replace(/\D/g,"");if(!/^\d{8,15}$/.test(digits))throw new SharpCutsWhatsAppError("The WhatsApp contact identifier is invalid.",{code:"sharp_cuts_whatsapp_contact_invalid"});return`+${digits}`;}
function safeText(value){const text=String(value||"").trim();if(!text||Buffer.byteLength(text)>BODY_LIMIT)throw new SharpCutsWhatsAppError("The WhatsApp text is empty or too large.",{code:"sharp_cuts_whatsapp_text_invalid"});return text;}
function providerId(value){const text=String(value||"").trim();if(!/^[A-Za-z0-9._:-]{8,512}$/.test(text))throw new SharpCutsWhatsAppError("The WhatsApp provider message identifier is invalid.",{code:"sharp_cuts_whatsapp_message_invalid"});return text;}
function changes(payload){return(payload?.entry||[]).flatMap(entry=>entry?.changes||[]).filter(change=>new Set(["messages","smb_message_echoes"]).has(change?.field)&&change?.value?.messaging_product==="whatsapp").map(change=>change.value);}

export function createSharpCutsWhatsAppCoexistenceService({config,storage,ownerId,novaTurn,automationControls=null,bookingConfirmationDelivery=null,fetchImpl=globalThis.fetch,logger=console,clock=Date.now}={}){
  if(!config||!storage||!ownerId||typeof novaTurn!=="function")throw new TypeError("Sharp Cuts WhatsApp dependencies are required.");
  const settings=config.sharpCutsWhatsApp;
  const executionAllowed=async()=>settings.executionEnabled===true && typeof automationControls?.allows==="function" && await automationControls.allows(PROJECT_ID,"messaging")===true;
  const contactId=number=>createHmac("sha256",settings.identityKeyBytes).update(`${PROJECT_ID}:${number}`).digest("hex");
  const finish=async(claim,patch)=>{const saved=await storage.finishWhatsAppInbound({messageSid:claim.messageSid,ownerId,workerId:claim.leaseOwner,leaseToken:claim.leaseToken,...patch});if(!saved)throw new SharpCutsWhatsAppError("The WhatsApp worker lease was fenced.",{code:"sharp_cuts_whatsapp_lease_stale",statusCode:409,category:"storage",retryable:true});return saved;};
  const providerIpAuthorised=({sourceIp}={})=>settings.provider==="gupshup_coexistence"&&GUPSHUP_WEBHOOK_IPS.has(String(sourceIp||"").trim());
  const webhookAuthorised=({authorization,sourceIp}={})=>secureEqual(`Bearer ${settings.webhookToken}`,authorization)||providerIpAuthorised({sourceIp});
  async function sendOwnerTest({to,text,inboundSid,interactive,verifiedProposalId}){
    if(verifiedProposalId){if(!bookingConfirmationDelivery)throw new SharpCutsWhatsAppError("Booking confirmation delivery is unavailable.",{code:"booking_confirmation_delivery_required"});return bookingConfirmationDelivery({proposalId:verifiedProposalId,body:text,to,send:()=>sendOwnerTest({to,text,inboundSid,interactive})});}
    if(settings.provider!=="gupshup_coexistence"||settings.mode!=="owner_test"||!settings.testRecipients.includes(to))throw new SharpCutsWhatsAppError("This recipient is not authorised for the Sharp Cuts owner test.",{code:"sharp_cuts_whatsapp_test_recipient_forbidden",statusCode:403,category:"authorization"});
    if(!settings.sendEnabled||!await executionAllowed())throw new SharpCutsWhatsAppError("Sharp Cuts WhatsApp execution is held.",{code:"sharp_cuts_whatsapp_execution_held",statusCode:403,category:"authorization"});
    const payload=interactive||{type:'text',text,previewUrl:false},bodyHash=interactive?hash(JSON.stringify(payload)):hash(text);
    const claimed=await storage.claimWhatsAppOutbound({ownerId,inboundSid,bodyHash});
    if(!claimed?.claimed){
      const previous=claimed?.message;
      if(previous?.bodyHash===bodyHash&&previous.providerMessageSid&&['submitted','queued','sent','delivered','read'].includes(previous.status))return previous;
      throw new SharpCutsWhatsAppError("An earlier outbound attempt must be reconciled before any retry.",{code:"sharp_cuts_whatsapp_reconcile_required",statusCode:409,category:"provider"});
    }
    const body=new URLSearchParams({channel:"whatsapp",source:settings.number.replace(/\D/g,""),destination:to.replace(/\D/g,""),message:JSON.stringify(payload),"src.name":settings.appName});let response;
    if(!await executionAllowed()){await storage.updateWhatsAppOutbound(inboundSid,ownerId,{status:"blocked",errorCode:"automation_paused"});throw new SharpCutsWhatsAppError("Sharp Cuts WhatsApp execution is held.",{code:"sharp_cuts_whatsapp_execution_held",statusCode:403,category:"authorization"});}
    try{response=await fetchImpl("https://api.gupshup.io/wa/api/v1/msg",{method:"POST",headers:{apikey:settings.apiKey,"content-type":"application/x-www-form-urlencoded"},body:body.toString(),signal:AbortSignal.timeout(15_000)});}catch{await storage.updateWhatsAppOutbound(inboundSid,ownerId,{status:"uncertain",errorCode:"network_error"});throw new SharpCutsWhatsAppError("The owner-test delivery outcome is uncertain; Nova will not retry automatically.",{code:"sharp_cuts_whatsapp_send_uncertain",statusCode:502,category:"provider"});}
    const value=await response.json().catch(()=>null);
    if(response.ok&&value?.status==="submitted"&&value.messageId){
      const row=await storage.updateWhatsAppOutbound(inboundSid,ownerId,{status:"submitted",providerMessageSid:String(value.messageId)});
      return reconcileDeliveryEvidence(storage,ownerId,row);
    }
    const uncertain=response.status>=500||response.ok;
    await storage.updateWhatsAppOutbound(inboundSid,ownerId,{status:uncertain?"uncertain":"failed",errorCode:`gupshup_${response.status}`});
    throw new SharpCutsWhatsAppError(uncertain?"Submission has no conclusive provider receipt. Reconcile before retrying.":"Gupshup rejected the owner-test reply.",{code:uncertain?"sharp_cuts_whatsapp_send_uncertain":"sharp_cuts_whatsapp_provider_rejected",statusCode:502,category:"provider"});
  }
  return Object.freeze({
    async customerLookupSource(recordRef){
      if(!/^[a-f0-9]{64}$/.test(recordRef||''))throw new SharpCutsWhatsAppError('Invalid inbound reference.',{code:'whatsapp_record_invalid'});
      const since=new Date(clock()-31*86400000).toISOString();
      for(let offset=0;offset<4000;offset+=200){
        const page=await storage.reviewProjectWhatsAppInbound(ownerId,CONVERSATION_PREFIX,{since,offset,limit:200});
        const row=page.records.find(r=>hash(r.messageSid)===recordRef);
        if(row){const phone=decryptContact(row.contactCiphertext,settings.identityKeyBytes);if(row.contactId!==contactId(phone)||row.conversationId!==CONVERSATION_PREFIX+row.contactId.slice(0,32))throw new SharpCutsWhatsAppError('Contact binding mismatch.',{code:'whatsapp_contact_binding_invalid'});return{source:'authenticated_whatsapp_inbound',phone,contactId:row.contactId,sourceRecordRef:recordRef};}
        if(offset+page.records.length>=page.total||!page.records.length)break;
      }
      throw new SharpCutsWhatsAppError('Recent inbound evidence was not found.',{code:'whatsapp_record_not_found',statusCode:404});
    },
    async intakeReview({since=new Date(clock()-7*86400000).toISOString(),offset=0,limit=100}={}){
      const start=Date.parse(since);if(!Number.isFinite(start)||start>clock()||start<clock()-31*86400000||!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>200)throw new SharpCutsWhatsAppError('Choose a bounded recent intake window.',{code:'whatsapp_review_window_invalid'});
      const page=await storage.reviewProjectWhatsAppInbound(ownerId,CONVERSATION_PREFIX,{since:new Date(start).toISOString(),limit,offset});
      const records=await Promise.all(page.records.map(async row=>{
        const ref=hash(row.messageSid),[message,outbound,turn]=await Promise.all([storage.getWhatsAppMessage({ownerId,conversationId:row.conversationId,messageId:'whatsapp-user-'+ref.slice(0,40)}),storage.getWhatsAppOutbound(row.messageSid,ownerId),storage.getAutonomyTask('owner_customer_wa_turn_'+ref,ownerId)]);
        let contactHint='Unavailable';try{contactHint='…'+decryptContact(row.contactCiphertext,settings.identityKeyBytes).slice(-4);}catch{}
        const proposal=turn?.metadata?.response?.proposalId?await storage.getAutonomyTask(turn.metadata.response.proposalId,ownerId):null;
        const receipt=proposal?.projectId===PROJECT_ID&&proposal.metadata?.state==='verified'?proposal.metadata.receipt:null;
        return {recordRef:ref,conversationId:row.conversationId,contactRef:row.contactId.slice(0,12),contactHint,receivedAt:row.createdAt,status:row.status,attemptCount:row.attemptCount,errorCode:row.errorCode||null,message:message?.content||null,providerSubmission:outbound?{status:outbound.status,providerMessageId:outbound.providerMessageSid,submittedAt:outbound.createdAt}:null,bookingReceipt:receipt?.appointmentId?{appointmentId:receipt.appointmentId,cancelled:receipt.cancelled===true,observedAt:receipt.observedAt}:null,customerTestState:turn?.metadata?.state||null,staleReplyWindow:clock()-Date.parse(row.createdAt)>=86400000,needsReview:!outbound||!['delivered','read'].includes(outbound.status)};
      }));
      return {projectId:PROJECT_ID,since:new Date(start).toISOString(),checkedAt:new Date(clock()).toISOString(),total:page.total,contacts:page.contacts,byStatus:page.byStatus,offset,nextOffset:offset+records.length<page.total?offset+records.length:null,records,generalCustomerAutomationEnabled:false,existingCalendarReconciled:false,catchUpSendingAllowed:false,apologyDraft:'Sorry for the delayed WhatsApp reply — a technical issue affected our booking responses. You can book directly with Sharp Cuts here: '+VERIFIED_PROFILE.bookingUrl+' If you have already booked or no longer need an appointment, no action is needed. — The Sharp Cuts team'};
    },
    async deliveryReview(){
      const rows=await storage.listProjectWhatsAppOutbound(ownerId,CONVERSATION_PREFIX);
      return {projectId:PROJECT_ID,sendingEnabled:false,historicalQueueHeld:true,records:await Promise.all(rows.map(async row=>{
        const events=await deliveryEvidence(storage,ownerId,row.providerMessageSid);
        const confirmation=await storage.getActivity(`wa-owner-receipt-${hash(`${ownerId}:${row.providerMessageSid}`)}`,ownerId);
        return {recordRef:hash(row.inboundSid),providerMessageId:row.providerMessageSid,providerStatus:row.status,updatedAt:row.updatedAt,
          ownerConfirmedReceipt:confirmation?.projectId===PROJECT_ID&&confirmation.action==='sharp_cuts_whatsapp_owner_receipt_confirmed',
          providerEvidence:events.map(e=>({status:e.metadata.providerStatus,receivedAt:e.createdAt,identifier:e.metadata.identifier})),
          reconciliation:events.length?'authenticated_receipts_available':'no_retained_provider_receipt'};
      }))};
    },
    async reconcileDelivery({recordRef}={}){
      if(!/^[a-f0-9]{64}$/.test(recordRef||''))throw new SharpCutsWhatsAppError('A delivery record reference is required.');
      const row=(await storage.listProjectWhatsAppOutbound(ownerId,CONVERSATION_PREFIX)).find(row=>hash(row.inboundSid)===recordRef);
      if(!row)throw new SharpCutsWhatsAppError('The project delivery record was not found.',{statusCode:404});
      const updated=await reconcileDeliveryEvidence(storage,ownerId,row);
      return {recordRef,providerStatus:updated.status,sent:false,source:'retained_authenticated_provider_receipts',providerCalls:0};
    },
    async processingCheck(){
      // Exercise the deployed handler and real Brain, but never the held queue.
      // The fixture has no real contact, provider key or network send capability.
      const before=await storage.listHeldWhatsAppInbound(ownerId,CONVERSATION_PREFIX);
      const fixture=createInMemoryStorage(),id=randomUUID(),sid=`synthetic-${id}`;
      await fixture.initialize({owner:{id:ownerId},projects:[{id:PROJECT_ID,name:'Sharp Cuts'}]});
      let generated=null,providerCalls=0;
      const isolated=createSharpCutsWhatsAppCoexistenceService({
        config:{sharpCutsWhatsApp:{...settings,configured:true,receiveEnabled:true,executionEnabled:true,sendEnabled:false,mode:'draft_only',apiKey:null,webhookToken:'synthetic-check-only',identityKeyBytes:randomBytes(32),testRecipients:[]}},
        storage:fixture,ownerId,automationControls:{async allows(){return true;}},logger,
        fetchImpl:async()=>{providerCalls++;throw Error('Synthetic processing cannot contact a provider.');},
        novaTurn:async input=>{
          await storage.ensureConversation({id:`synthetic_wa_check_${id}`,ownerId,title:'Synthetic WhatsApp processing check · unsent'});
          generated=await novaTurn({...input,conversationId:`synthetic_wa_check_${id}`});
          return generated;
        },
      });
      await isolated.receive({gs_app_id:settings.appId,entry:[{changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:settings.phoneNumberId},messages:[{id:sid,from:'447700900111',type:'text',text:{body:'Synthetic processing check: where can I book a haircut with the Sharp Cuts team? Do not contact anyone.'}}]}}]}]},'Bearer synthetic-check-only');
      const result=await isolated.processNext({workerId:`synthetic-check-${id}`});
      const record=await fixture.getWhatsAppInbound(sid,ownerId);
      const after=await storage.listHeldWhatsAppInbound(ownerId,CONVERSATION_PREFIX);
      const receipt={projectId:PROJECT_ID,testId:id,source:'synthetic_in_memory_queue_real_brain',status:result.status,attemptCount:record?.attemptCount||0,runId:generated?.runId||null,draft:generated?.message||null,providerCalls,sent:false,backlogUnchanged:JSON.stringify(before)===JSON.stringify(after),liveWebhookTest:false,windowsDispatchTest:false};
      await storage.appendActivity({ownerId,projectId:PROJECT_ID,runId:receipt.runId,action:'sharp_cuts_whatsapp_processing_check',status:result.status==='awaiting_owner_review'&&receipt.backlogUnchanged?'completed':'failed',summary:'Synthetic deployed-handler processing check; no historical queue release or provider send.',metadata:receipt});
      return receipt;
    },
    // Deliberately separate from processNext: review does not lease, consume,
    // decrypt recipients, schedule, or deliver anything from the held backlog.
    async reviewHeld(){
      const rows=await storage.listHeldWhatsAppInbound(ownerId,CONVERSATION_PREFIX);
      return {projectId:PROJECT_ID,queueHeld:true,sendingEnabled:false,records:rows.map(row=>({recordRef:hash(row.messageSid),receivedAt:row.createdAt,status:row.status,attemptCount:row.attemptCount}))};
    },
    async prepareHeldDraft({recordRef}={}){
      if(!/^[a-f0-9]{64}$/.test(recordRef||''))throw new SharpCutsWhatsAppError('A review record reference is required.');
      const rows=await storage.listHeldWhatsAppInbound(ownerId,CONVERSATION_PREFIX),record=rows.find(row=>hash(row.messageSid)===recordRef);
      if(!record)throw new SharpCutsWhatsAppError('The held Sharp Cuts record was not found.',{statusCode:404});
      const userMessage=await storage.getWhatsAppMessage({ownerId,conversationId:record.conversationId,messageId:`whatsapp-user-${recordRef.slice(0,40)}`});
      if(!userMessage)throw new SharpCutsWhatsAppError('The original message is unavailable.',{code:'sharp_cuts_whatsapp_message_missing'});
      if(STOP.test(userMessage.content))return{recordRef,status:'opt_out_requires_staff_review',draft:null,sent:false,queueUnchanged:true};
      const reviewConversation=`review_${CONVERSATION_PREFIX}${recordRef.slice(0,32)}`,assistantMessageId=`review-whatsapp-assistant-${recordRef.slice(0,40)}`;
      await storage.ensureConversation({id:reviewConversation,ownerId,title:'Sharp Cuts WhatsApp · unsent reply review'});
      const existing=await storage.getWhatsAppMessage({ownerId,conversationId:reviewConversation,messageId:assistantMessageId});
      let result=existing?{id:existing.id,message:existing.content}:null;
      if(!result)result=await novaTurn({message:userMessage.content,conversationId:reviewConversation,requestId:`sharp-cuts-review:${recordRef}`,userMessageId:`review-whatsapp-user-${recordRef.slice(0,40)}`,assistantMessageId,context:{channel:'whatsapp',projectId:PROJECT_ID,externalActionsAllowed:false,verifiedBusinessProfile:VERIFIED_PROFILE}});
      const draft=safeText(result.message);
      if(!existing)await storage.appendActivity({ownerId,projectId:PROJECT_ID,runId:result.runId||null,action:'sharp_cuts_whatsapp_reply_review_prepared',tool:'sharp_cuts_automation_reply_review',status:'completed',summary:'Prepared an unsent reply review without releasing the original inbound record.',metadata:{recordRef,reviewConversation,assistantMessageId,queueUnchanged:true,sent:false}});
      return{recordRef,status:'draft_for_review',draft,replyHash:hash(draft),reviewConversation,runId:result.runId||null,duplicate:Boolean(existing),sent:false,queueUnchanged:true};
    },
    async status(){const allowed=await executionAllowed();return Object.freeze({projectId:PROJECT_ID,number:"+44 1582 510565",provider:settings.provider||"gupshup_coexistence",configured:settings.configured===true,coexistenceRequired:true,businessAppPreserved:true,receiveEnabled:settings.receiveEnabled===true,mode:settings.mode||"disabled",aiReplyPolicy:settings.mode==="owner_test"?"allowlisted_owner_test_only":"draft_then_owner_review",humanTakeover:"business_app_remains_authoritative",sendEnabled:settings.sendEnabled===true&&allowed,executionHeld:!allowed,campaignsEnabled:false,spendAuthorisedGbp:0,webhookAuthentication:settings.provider==="gupshup_coexistence"?"vercel_verified_provider_ip_or_shared_bearer":"provider_custom_bearer_header",projectIsolation:"conversation_and_worker_prefix_enforced",nextAction:settings.configured?"complete_owner_controlled_inbound_test":"complete_official_gupshup_coexistence_signup"});},
    async verifyProviderBinding(){
      // Return only a comparison result. The Gupshup business response also
      // contains account contact information unrelated to webhook diagnosis.
      if(!settings.configured||settings.provider!=="gupshup_coexistence"||!settings.appId||!settings.apiKey){
        return{verified:false,reason:"binding_unavailable"};
      }
      let response;
      try{
        response=await fetchImpl(`https://api.gupshup.io/wa/app/${encodeURIComponent(settings.appId)}/business`,{
          method:"GET",headers:{accept:"application/json",apikey:settings.apiKey},
          redirect:"error",signal:AbortSignal.timeout(5000),
        });
        if(!response.ok)return{verified:false,httpStatus:response.status,reason:"provider_http_error"};
        const payload=await response.json();
        if(payload?.status!=="success"||!payload.business?.id)return{verified:false,httpStatus:response.status,reason:"app_identity_unavailable"};
        const verified=payload.business.id===settings.appId;
        return{verified,httpStatus:response.status,appId:settings.appId,reason:verified?"configured_app_confirmed":"app_identity_mismatch"};
      }catch{
        return{verified:false,httpStatus:response?.status||null,reason:response?"provider_response_unreadable":"provider_unreachable"};
      }
    },
    async receive(payload,requestIdentity){
      const identity=typeof requestIdentity==="string"?{authorization:requestIdentity}:requestIdentity;
      if(!settings.configured||!settings.receiveEnabled)throw new SharpCutsWhatsAppError("Sharp Cuts WhatsApp inbound processing is not enabled.",{code:"sharp_cuts_whatsapp_not_enabled",statusCode:503,category:"configuration"});
      if(!webhookAuthorised(identity))throw new SharpCutsWhatsAppError("WhatsApp webhook authentication failed.",{code:"sharp_cuts_whatsapp_webhook_unauthorized",statusCode:401,category:"authorization"});
      const providerSource=providerIpAuthorised(identity),allChanges=(payload?.entry||[]).flatMap(entry=>entry?.changes||[]),platformProbe=providerSource&&allChanges.length>0&&allChanges.every(change=>change?.field==="platform-event");
      if(platformProbe)return{accepted:true,queued:0,duplicates:0,ignored:0,echoes:0,verification:true,acknowledgedOnly:true};
      if(settings.provider==="gupshup_coexistence"&&String(payload?.gs_app_id||"")!==settings.appId)throw new SharpCutsWhatsAppError("The webhook app identity does not match Sharp Cuts.",{code:"sharp_cuts_whatsapp_app_mismatch",statusCode:403,category:"authorization"});
      const values=changes(payload),verificationProbe=providerSource&&values.length>0&&values.every(value=>!(value?.messages?.length||value?.message_echoes?.length||value?.statuses?.length));
      if(verificationProbe)return{accepted:true,queued:0,duplicates:0,ignored:0,echoes:0,verification:true,acknowledgedOnly:true};
      let accepted=0,duplicates=0,ignored=0,echoes=0,statusReceived=0,statusMatched=0;
      for(const value of values){
        if(String(value?.metadata?.phone_number_id||"")!==settings.phoneNumberId){
          if(providerSource){ignored+=(value?.messages?.length||0)+(value?.message_echoes?.length||0)+(value?.statuses?.length||0)||1;continue;}
          throw new SharpCutsWhatsAppError("The webhook phone identity does not match Sharp Cuts.",{code:"sharp_cuts_whatsapp_target_mismatch",statusCode:403,category:"authorization"});
        }
        for(const echo of value.message_echoes||[]){providerId(echo.id);echoes+=1;await storage.appendActivity({ownerId,projectId:PROJECT_ID,action:"sharp_cuts_whatsapp_business_app_echo",status:"completed",summary:"A staff reply from the preserved WhatsApp Business App was observed.",metadata:{providerMessageHash:hash(echo.id),source:"business_app_echo"}});}
        for(const message of value.messages||[]){
          const interaction=message?.interactive?.button_reply||(message?.type==='button'?{id:message.button?.payload,title:message.button?.text}:null);
          const content=message?.type==='text'?message.text?.body:interaction?.title;
          if(typeof content!=='string'){ignored+=1;continue;}
          const messageSid=providerId(message.id),from=e164(message.from),text=safeText(content),personId=contactId(from),conversationId=`${CONVERSATION_PREFIX}${personId.slice(0,32)}`;
          // Persist the deterministic transcript first. A retried callback can
          // complete a failed queue insert without creating a second message.
          await storage.ensureConversation({id:conversationId,ownerId,title:`Sharp Cuts WhatsApp · ${personId.slice(0,8)}`});
          await storage.appendMessage({id:`whatsapp-user-${hash(messageSid).slice(0,40)}`,conversationId,ownerId,role:"user",content:text});
          const seconds=Number(message.timestamp),providerSentAt=Number.isFinite(seconds)&&seconds>0?new Date(seconds*1000).toISOString():null;
          if(!await storage.getActivity('wa-input-'+hash(messageSid),ownerId))await storage.appendActivity({id:'wa-input-'+hash(messageSid),ownerId,projectId:PROJECT_ID,action:'sharp_cuts_customer_input',status:'completed',summary:'Authenticated customer message timing and reply binding.',metadata:{providerSentAt,receivedAt:new Date(clock()).toISOString(),interactionType:interaction?'button':'text',buttonId:typeof interaction?.id==='string'?interaction.id.slice(0,1025):null,replyTo:message.context?.id||null}});
          const claimed=await storage.claimWhatsAppInbound({messageSid,ownerId,conversationId,contactId:personId,contactCiphertext:encryptContact(from,settings.identityKeyBytes),bodyHash:hash(text)});
          if(!claimed?.claimed){duplicates+=1;continue;}
          accepted+=1;
        }
        for(const status of value.statuses||[]){
          // V3 exposes Meta's wamid as id and the submission receipt as gs_id.
          // Match the latter when present; never fall back to a different row.
          const receiptId=status?.gs_id||status?.id;
          const nextStatus=String(status?.status||'').toLowerCase();
          const mappedStatus=nextStatus==='enqueued'?'queued':nextStatus;
          if(!receiptId||!['queued','sent','delivered','read','failed','undelivered'].includes(mappedStatus)){ignored+=1;continue;}
          const safeId=providerId(receiptId),patch={status:mappedStatus,errorCode:status.errors?.[0]?.code?String(status.errors[0].code).slice(0,32):null};
          await retainDeliveryEvidence(storage,ownerId,safeId,patch,status.gs_id?'gupshup':'legacy');
          const receipt=await storage.updateWhatsAppOutboundByProviderSid(safeId,ownerId,patch);
          statusReceived++;if(receipt)statusMatched++;
          const appliedId=`wa-receipt-result-${hash(`${ownerId}:${safeId}:${mappedStatus}:${receipt?.status||'unmatched'}`)}`;
          try{await storage.appendActivity({id:appliedId,ownerId,projectId:PROJECT_ID,action:'sharp_cuts_whatsapp_receipt_processed',status:receipt?'completed':'pending',summary:receipt?'Provider receipt matched to a stored submission.':'Authenticated provider receipt retained pending a matching submission.',metadata:{providerMessageHash:hash(safeId),providerStatus:mappedStatus,matched:Boolean(receipt),storedStatus:receipt?.status||null}});}catch(error){if(error?.code!=='23505')throw error;}
          // Operational diagnostics only: no contacts, contents, IDs or payload.
          logger.info?.('sharp_cuts_whatsapp_delivery_status',{status:mappedStatus,matched:Boolean(receipt),identifier:status.gs_id?'gupshup':'legacy'});
        }
      }
      return{accepted:true,queued:accepted,duplicates,ignored,echoes,...(statusReceived?{statusReceipts:{received:statusReceived,matched:statusMatched,unmatched:statusReceived-statusMatched}}:{}),...(providerSource&&accepted===0&&echoes===0&&ignored>0?{acknowledgedOnly:true}:{})};
    },
    async processNext({workerId=`sharp-cuts-whatsapp-${randomUUID()}`,recordRef,targetMessageSid=null,approvedReplyHash,interactive,bookingReply=false}={}){
      if(!settings.configured||!settings.receiveEnabled)return{worked:false,reason:"not_enabled"};
      if(!await executionAllowed())return{worked:false,reason:"execution_held",sent:false};
      if(storage.provider==="postgres"&&await storage.supportsSharpCutsWhatsAppReview()!==true){
        return{worked:false,reason:"whatsapp_review_migration_required",sent:false};
      }
      let target=null,reviewed=null,verifiedProposalId=null;
      if(settings.sendEnabled===true&&settings.mode==="owner_test"){
        if(!/^[a-f0-9]{64}$/.test(recordRef||'')||!/^[a-f0-9]{64}$/.test(approvedReplyHash||''))return{worked:false,sent:false,reason:'specific_reply_approval_required'};
        target=targetMessageSid&&hash(targetMessageSid)===recordRef?await storage.getWhatsAppInbound(targetMessageSid,ownerId):(await storage.listHeldWhatsAppInbound(ownerId,CONVERSATION_PREFIX)).find(row=>hash(row.messageSid)===recordRef);
        if(target&&(!target.conversationId.startsWith(CONVERSATION_PREFIX)||target.status!=='queued'||target.leaseToken))target=null;
        if(!target||clock()-new Date(target.createdAt).getTime()>24*60*60*1000)return{worked:false,sent:false,reason:'fresh_owner_test_record_required'};
        if(!settings.testRecipients.includes(decryptContact(target.contactCiphertext,settings.identityKeyBytes)))return{worked:false,sent:false,reason:'recipient_not_allowlisted'};
        reviewed=await storage.getWhatsAppMessage({ownerId,conversationId:`review_${CONVERSATION_PREFIX}${recordRef.slice(0,32)}`,messageId:`review-whatsapp-assistant-${recordRef.slice(0,40)}`});
        if(reviewed?.role!=='assistant'||hash(safeText(reviewed.content))!==approvedReplyHash)return{worked:false,sent:false,reason:'reviewed_reply_changed_or_missing'};
      }
      if(interactive||bookingReply){const turn=await storage.getAutonomyTask('owner_customer_wa_turn_'+recordRef,ownerId);if(turn?.projectId!==PROJECT_ID||turn.metadata.state!=='ready'||turn.metadata.reply!==reviewed?.content||!isDeepStrictEqual(turn.metadata.interactive||null,interactive||null))return{worked:false,sent:false,reason:'customer_reply_binding_required'};verifiedProposalId=turn.metadata.verifiedProposalId||null;}
      const claim=await storage.claimNextWhatsAppInbound({ownerId,workerId,leaseMs:LEASE_MS,conversationPrefix:CONVERSATION_PREFIX,messageSid:target?.messageSid||null});if(!claim)return{worked:false};
      try{
        const userMessageId=`whatsapp-user-${hash(claim.messageSid).slice(0,40)}`,assistantMessageId=`whatsapp-assistant-${hash(claim.messageSid).slice(0,40)}`,userMessage=await storage.getWhatsAppMessage({ownerId,conversationId:claim.conversationId,messageId:userMessageId});
        if(!userMessage)throw new SharpCutsWhatsAppError("The queued Sharp Cuts WhatsApp message is missing.",{code:"sharp_cuts_whatsapp_message_missing",statusCode:500,category:"storage",retryable:true});
        if(STOP.test(userMessage.content)&&!(bookingReply&&/^cancel[.!]?$/i.test(userMessage.content.trim()))){await finish(claim,{status:"opt_out_received",errorCode:null});await storage.appendActivity({ownerId,projectId:PROJECT_ID,action:"sharp_cuts_whatsapp_opt_out_received",status:"completed",summary:"A WhatsApp opt-out was captured and no automated reply was sent.",metadata:{conversationId:claim.conversationId,contactId:claim.contactId}});return{worked:true,status:"opt_out_received",conversationId:claim.conversationId};}
        let assistant=await storage.getWhatsAppMessage({ownerId,conversationId:claim.conversationId,messageId:assistantMessageId}),runId=claim.runId;
        if(reviewed)assistant=await storage.appendMessage({id:assistantMessageId,conversationId:claim.conversationId,ownerId,role:'assistant',content:reviewed.content});
        if(!assistant){const result=await novaTurn({message:userMessage.content,conversationId:claim.conversationId,requestId:`sharp-cuts-whatsapp:${hash(claim.messageSid)}`,userMessageId,assistantMessageId,context:{channel:"whatsapp",projectId:PROJECT_ID,personId:claim.contactId,externalActionsAllowed:false,verifiedBusinessProfile:VERIFIED_PROFILE}});assistant={id:result.id||assistantMessageId,content:safeText(result.message)};runId=result.runId||null;const checkpoint=await storage.checkpointWhatsAppInbound({messageSid:claim.messageSid,ownerId,workerId:claim.leaseOwner,leaseToken:claim.leaseToken,runId,assistantMessageId:assistant.id});if(!checkpoint)throw new SharpCutsWhatsAppError("The WhatsApp worker lease was fenced after drafting.",{code:"sharp_cuts_whatsapp_lease_stale",statusCode:409,category:"storage",retryable:true});}
        const reply=safeText(assistant.content),to=decryptContact(claim.contactCiphertext,settings.identityKeyBytes);
        if(!await executionAllowed()){await finish(claim,{status:"awaiting_owner_review",runId,assistantMessageId:assistant.id,errorCode:"automation_paused"});return{worked:true,status:"awaiting_owner_review",sent:false,reason:"execution_held"};}
        if(settings.sendEnabled===true&&settings.mode==="owner_test"&&settings.testRecipients.includes(to)){
          const outbound=await sendOwnerTest({to,text:reply,inboundSid:claim.messageSid,interactive,verifiedProposalId});
          await finish(claim,{status:"replied",runId,assistantMessageId:assistant.id,errorCode:null});
          await storage.appendActivity({ownerId,projectId:PROJECT_ID,runId,action:"sharp_cuts_whatsapp_owner_test_reply_submitted",status:"completed",summary:"Nova submitted one reply to an allowlisted owner-controlled WhatsApp test number.",metadata:{conversationId:claim.conversationId,outboundStatus:outbound.status}});
          return{worked:true,status:"replied",conversationId:claim.conversationId,sent:true,providerMessageId:outbound.providerMessageSid,providerStatus:outbound.status,submittedAt:outbound.createdAt,delivered:["delivered","read"].includes(outbound.status)};
        }
        await finish(claim,{status:"awaiting_owner_review",runId,assistantMessageId:assistant.id,errorCode:null});
        await storage.appendActivity({ownerId,projectId:PROJECT_ID,runId,action:"sharp_cuts_whatsapp_reply_drafted",status:"completed",summary:"Nova prepared a project-scoped WhatsApp reply for owner review; nothing was sent.",metadata:{conversationId:claim.conversationId,replyHash:hash(assistant.content),sendEnabled:false}});
        return{worked:true,status:"awaiting_owner_review",conversationId:claim.conversationId,replyHash:hash(assistant.content),sent:false};
      }catch(error){if(error?.code==="sharp_cuts_whatsapp_lease_stale")return{worked:true,status:"fenced",errorCode:error.code};const retryable=error?.retryable===true&&claim.attemptCount<3;await finish(claim,{status:retryable?"queued":"failed",errorCode:error?.code||"processing_failed",nextAttemptAt:retryable?new Date(clock()+1000*2**(claim.attemptCount-1)).toISOString():null});logger.error("Sharp Cuts WhatsApp processing failed",{code:error?.code||"processing_failed",category:error?.category||"unknown",retryable});return{worked:true,status:retryable?"retrying":"failed",errorCode:error?.code||"processing_failed"};}
    },
  });
}
