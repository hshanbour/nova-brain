import {createHash} from "node:crypto";
import {createCampaignAcceptanceTransport} from './campaign-acceptance.js';
import {createOwnerCampaignTransport} from './owner-campaign-transport.js';
import {SENDER_FREE_BRANDING,SENDER_FREE_BRANDING_CURRENT} from "./sender-free-branding.js";
import {mailboxProviderCounts} from './sharp-cuts-launch-evidence.js';

const API_ORIGIN="https://api.sender.net";
const FREE_EMAIL_DOMAINS=new Set(["gmail.com","googlemail.com","yahoo.com","outlook.com","hotmail.com","live.com"]);
const PROVIDER_HOSTED_DOMAINS=new Set(["vercel.app"]);
const digest=value=>createHash("sha256").update(String(value)).digest("hex");
const safeId=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{2,80}$/.test(value);

export const SHARP_CUTS_SENDER_PLAN=Object.freeze({
  provider:"Sender.net",
  plan:"Free Forever",
  planEvidence:"Authenticated Sender billing verified Free Forever on 20 November 2026. Sender support (Lucas, 4 December 16:23 GMT) confirms revised limits: 60 API requests/minute shared across standard endpoints, with minute resets and no extended cooldown. The historical type=plan rejection remains recorded; a new send still needs its own receipt.",
  monthlyCostGbp:0,
  subscriberLimit:2500,
  monthlyEmailLimit:15000,
  senderBrandingRequired:true,
  apiAvailable:true,
  webhooksAvailable:false,
  suppressionMode:"provider_status_polling_before_and_after_campaign",
  displayName:"Sharp Cuts",
  sendingDomain:"sharpcuts.uk",
  fromEmail:"info@sharpcuts.uk",
  accountMailbox:"sharpcuts.luton@gmail.com",
});

export function parseSharpCutsSenderConfig(environment={}){
  const values={
    apiToken:environment.NOVA_SHARP_CUTS_SENDER_API_TOKEN||null,
    groupId:environment.NOVA_SHARP_CUTS_SENDER_GROUP_ID||null,
    sendingDomain:environment.NOVA_SHARP_CUTS_SENDER_DOMAIN?.trim().toLowerCase()||SHARP_CUTS_SENDER_PLAN.sendingDomain,
    fromEmail:environment.NOVA_SHARP_CUTS_SENDER_FROM_EMAIL?.trim().toLowerCase()||SHARP_CUTS_SENDER_PLAN.fromEmail,
  };
  if(values.groupId&&!safeId(values.groupId))throw new Error("NOVA_SHARP_CUTS_SENDER_GROUP_ID is invalid.");
  if(!/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(values.sendingDomain))throw new Error("NOVA_SHARP_CUTS_SENDER_DOMAIN must be an owned DNS domain.");
  if(FREE_EMAIL_DOMAINS.has(values.sendingDomain)||[...PROVIDER_HOSTED_DOMAINS].some(domain=>values.sendingDomain===domain||values.sendingDomain.endsWith(`.${domain}`)))throw new Error("Sharp Cuts marketing requires an owned DNS domain; free-mail and provider-hosted domains are not accepted.");
  const match=values.fromEmail.match(/^([^@\s]+)@([^@\s]+)$/);
  if(!match||match[2]!==values.sendingDomain)throw new Error("NOVA_SHARP_CUTS_SENDER_FROM_EMAIL must use the authenticated Sharp Cuts sending domain.");
  if(values.sendingDomain!==SHARP_CUTS_SENDER_PLAN.sendingDomain||values.fromEmail!==SHARP_CUTS_SENDER_PLAN.fromEmail)throw new Error("Sharp Cuts email must use the approved sharpcuts.uk sender identity.");
  const configured=Boolean(values.apiToken);
  return Object.freeze({configured,draftConfigured:configured&&Boolean(values.groupId),liveEnabled:configured&&environment.NOVA_SHARP_CUTS_EMAIL_LIVE_ENABLED==="true",...SHARP_CUTS_SENDER_PLAN,...values,blocker:configured?null:"sender_api_token_required"});
}

export function senderReadiness(config){
  return Object.freeze({
    provider:SHARP_CUTS_SENDER_PLAN.provider,
    plan:SHARP_CUTS_SENDER_PLAN.plan,
    planEvidence:SHARP_CUTS_SENDER_PLAN.planEvidence,
    suitableForCandidateAudience:SHARP_CUTS_SENDER_PLAN.subscriberLimit>=1562,
    displayName:SHARP_CUTS_SENDER_PLAN.displayName,
    configured:config?.configured===true,
    liveEnabled:config?.liveEnabled===true,
    fromEmail:SHARP_CUTS_SENDER_PLAN.fromEmail,
    accountMailbox:SHARP_CUTS_SENDER_PLAN.accountMailbox,
    limits:Object.freeze({subscribers:2500,emailsPerMonth:15000,dailyLimit:null}),
    cost:Object.freeze({currency:"GBP",monthly:0,senderBrandingRequired:true}),
    domain:Object.freeze({required:true,name:SHARP_CUTS_SENDER_PLAN.sendingDomain,status:config?.configured?"configured_provider_probe_required":"dns_prepared_provider_connection_required",gmailAllowedAsFrom:false,vercelAppAllowed:false}),
    suppression:Object.freeze({providerStatusBeforeSend:true,postCampaignPolling:true,realtimeWebhooks:false,reason:"Sender.net webhooks are not included on the free plan."}),
    safeguards:Object.freeze({customerUploadAuthorised:false,campaignDraftAuthorised:false,sendAuthorised:false,automaticSend:false}),
  });
}

function safeProviderError(status){
  const code=status===401?"sender_authentication_required":status===403?"sender_account_restricted":status===429?"sender_rate_limited":new Set([400,422]).has(status)?"sender_request_rejected":"sender_provider_failed";
  const message=status===403?"Sender.net denied this operation.":new Set([400,422]).has(status)?"Sender.net rejected this request.":"Sender.net request failed safely.";
  const error=new Error(message);error.name="SenderMarketingError";error.code=code;error.statusCode=status===429?503:502;error.upstreamStatus=Number.isInteger(status)?status:null;return error;
}

export function createSenderMarketingClient({config,fetchImpl=globalThis.fetch,timeoutMs=10_000,groupBinding=null}={}){
  if(!config?.configured)throw new TypeError("Configured Sharp Cuts Sender.net credentials are required.");
  if(typeof fetchImpl!=="function")throw new TypeError("fetchImpl is required.");
  const request=async(path,{method="GET",body,signal,idempotencyKey,diagnostic=false,ownerAcceptance=false}={})=>{
    const allowed = method==="GET"
      ? /^\/(?:groups(?:\?limit=1|\/bo0ppz\/subscribers)?|subscribers\/novadigitalservicesuk%40gmail\.com|subscribers\?page=[1-9][0-9]{0,2}(?:&limit=100)?|campaigns(?:\/[A-Za-z0-9_-]{2,80}(?:\/(?:emails-sent|errors))?)?)$/.test(path)
      : method==="POST" && /^\/(?:groups|subscribers(?:\/groups\/[A-Za-z0-9_-]{2,80})?|campaigns(?:\/31jLLn\/send)?|message\/send)$/.test(path);
    const ownerSend = ownerAcceptance===true && method==="POST" && /^\/campaigns\/[A-Za-z0-9]{2,30}\/send$/.test(path) && path!=="/campaigns/J6P5lD/send";
    if(!allowed&&!ownerSend)throw new Error("Sender.net endpoint is not allowlisted.");
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
    const combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    try{
      const response=await fetchImpl(`${API_ORIGIN}/v2${path}`,{method,redirect:"error",headers:{Authorization:`Bearer ${config.apiToken}`,Accept:"application/json","Content-Type":"application/json",...(idempotencyKey?{"Idempotency-Key":idempotencyKey}:{})},signal:combined,...(body?{body:JSON.stringify(body)}:{})});
      const numericHeader=name=>{const value=response.headers.get(name);return /^\d+$/.test(value||'')?Number(value):null;};
      const transport={httpStatus:response.status,responseDate:response.headers.get('date'),retryAfter:response.headers.get('retry-after'),rateLimit:Object.fromEntries(['X-RateLimit-Limit','X-RateLimit-Remaining','X-RateLimit-Reset'].map(name=>[name,numericHeader(name)]))};
      if(!response.ok){
        const error=safeProviderError(response.status);
        let data;try{data=await response.json();}catch{}
        const clean=value=>typeof value==='string'?value.split(config.apiToken).join('[credential redacted]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email redacted]').replace(/https?:\/\/[^\s]+/g,'[url redacted]').replace(/[A-Za-z0-9_=-]{60,}/g,'[token redacted]').slice(0,800):null;
        // Retain only safe correlation headers, never cookies or authentication.
        transport.requestIds=Object.fromEntries(['x-request-id','x-correlation-id','cf-ray'].flatMap(name=>{const value=response.headers.get(name);return value&&/^[A-Za-z0-9._:-]{1,128}$/.test(value)&&!value.includes(config.apiToken)?[[name,clean(value)]]:[];}));
        error.providerResponse={success:typeof data?.success==='boolean'?data.success:null,message:clean(data?.message),type:clean(data?.type),code:clean(data?.code)};
        error.transport=transport;error.rateLimit=transport.rateLimit;
        const retry=transport.retryAfter;error.retryAfterSeconds=/^\d+$/.test(retry||'')?Number(retry):null;
        throw error;
      }
      if(diagnostic)return transport;
      return await response.json();
    }catch(error){if(error?.name==="AbortError")throw Object.assign(new Error("Sender.net request timed out safely."),{name:"SenderMarketingError",code:"sender_timeout",statusCode:503});if(error?.name==="SenderMarketingError")throw error;throw Object.assign(new Error("Sender.net request failed safely."),{name:"SenderMarketingError",code:"sender_transport_failed",statusCode:502});}
    finally{clearTimeout(timer);}
  };
  // Kept private to this client. Raw subscriber records never enter the tool
  // registry, model context, persistent activity or the operator's output.
  const inventory=async()=>{
    const records=[];let expectedTotal=null;
    for(let page=1;page<=999;page++){
      let result;try{result=await request("/subscribers?page="+page+"&limit=100");}catch(error){error.paginationEvidence={page,read:records.length,requestedLimit:100,retryAfterSeconds:error.retryAfterSeconds??null};throw error;}
      const total=typeof result.meta?.total==='number'?result.meta.total:/^\d+$/.test(String(result.meta?.total??''))?Number(result.meta.total):NaN;
      const lastPage=Number(result.meta?.last_page),hasLastPage=Number.isSafeInteger(lastPage)&&lastPage>=page&&lastPage<=999;
      const hasNextField=Boolean(result.links&&'next' in result.links);
      if(!Array.isArray(result.data)||!result.meta||Number(result.meta.current_page)!==page ||
        !Number.isSafeInteger(total)||total<0||(!hasNextField&&!hasLastPage)||
        (hasNextField&&hasLastPage&&Boolean(result.links.next)!==(page<lastPage)))throw Object.assign(Error("Incomplete Sender subscriber inventory."),{code:'sender_inventory_incomplete'});
      if(expectedTotal!==null&&total!==expectedTotal)throw Object.assign(Error('Sender inventory changed during reconciliation.'),{code:'sender_inventory_total_mismatch'});
      expectedTotal=total;
      records.push(...result.data);
      const more=hasNextField?Boolean(result.links.next):page<lastPage;
      if(!more){
        if(records.length!==total)throw Object.assign(Error("Sender subscriber total changed during reconciliation."),{code:'sender_inventory_total_mismatch'});
        return records;
      }
      if(!result.data.length)break;
    }
    throw Error("Sender inventory could not be completely reconciled.");
  };
  return Object.freeze({
    ...createOwnerCampaignTransport(request),
    ...createCampaignAcceptanceTransport(request),
    async inspectTestTransport(){
      try{return {checkedAt:new Date().toISOString(),endpoint:'GET /v2/groups?limit=1',...await request('/groups?limit=1',{diagnostic:true}),writes:0};}
      catch(error){return {checkedAt:new Date().toISOString(),endpoint:'GET /v2/groups?limit=1',...error.transport,providerResponse:error.providerResponse||null,code:error.code,writes:0};}
    },
    async audienceBinding(){return config.groupId||await groupBinding?.read()||null;},
    async inspectSuppressionReadiness(){
      try{const rows=await inventory();
      const groupId=config.groupId||await groupBinding?.read()||null;
      const members=groupId?rows.filter(r=>r.subscriber_tags?.some(g=>g.id===groupId)):[];
      return {source:'Sender complete subscriber inventory',checked:true,total:rows.length,
        active:rows.filter(r=>r.status?.email==='active'&&!r.unsubscribed_at&&!r.bounced_at).length,
        restricted:rows.filter(r=>r.status?.email!=='active'||r.unsubscribed_at||r.bounced_at).length,
        groupId,groupCount:members.length,groupRestricted:members.filter(r=>r.status?.email!=='active'||r.unsubscribed_at||r.bounced_at).length,
        groupActiveByMailboxProvider:mailboxProviderCounts(members.filter(r=>r.status?.email==='active'&&!r.unsubscribed_at&&!r.bounced_at)),checkedAt:new Date().toISOString(),
        audienceHash:groupId?digest(JSON.stringify(members.map(r=>String(r.email).trim().toLowerCase()).sort())):null,
        contactsChanged:0};}catch(error){return {checked:false,total:null,restricted:null,reason:['sender_inventory_incomplete','sender_inventory_total_mismatch','sender_authentication_required','sender_account_restricted','sender_rate_limited','sender_request_rejected','sender_provider_failed','sender_timeout','sender_transport_failed'].includes(error.code)?error.code:'sender_inventory_unavailable',...(error.paginationEvidence?{paginationEvidence:error.paginationEvidence}:{}),contactsChanged:0};}
    },
    async inspectPreparedCampaign({campaignId,copy,html}){
      if(!safeId(campaignId))throw new TypeError('Invalid campaign ID.');
      const groupId=config.groupId||await groupBinding?.read()||null;
      const [details,validation]=await Promise.all([request('/campaigns/'+campaignId),request('/campaigns/'+campaignId+'/errors')]);
      const c=details.data;
      if(c?.id!==campaignId)throw Error('Campaign identity mismatch.');
      const groups=(c.campaign_groups||[]).map(g=>typeof g==='string'?g:g.id);
      const sameGroup=Boolean(groupId)&&groups.length===1&&groups[0]===groupId&&!(c.segments?.length)&&!c.send_to_all;
      if(!sameGroup)return {checked:true,campaignId,status:'scope_mismatch',ready:false};
      // Sender's saved HTML editor converts its legacy unsubscribe token to Liquid.
      // Canonicalise only that exact observed conversion; preserve every other byte.
      const normalize=value=>String(value??'').replace(/\r\n/g,'\n').replaceAll('{{ unsubscribe_link }}','{$unsubscribe_link}').trim();
      const canonicalProviderHtml=value=>normalize(value).replace(SENDER_FREE_BRANDING+'</body> </html>','</body></html>').replace(SENDER_FREE_BRANDING_CURRENT+'</body> </html>','</body></html>');
      const actualHtml=c.html?.html_content??c.content??'';
      const copyMatches=c.subject===copy.subject&&c.preheader===copy.preheader&&c.from==='Sharp Cuts'&&c.reply_to===copy.replyTo;
      const expectedNormalized=normalize(html),actualNormalized=canonicalProviderHtml(actualHtml);
      const htmlMatches=actualNormalized===expectedNormalized;
      const htmlComparison={actualLength:actualNormalized.length,expectedLength:expectedNormalized.length,providerBrandingPresent:[SENDER_FREE_BRANDING,SENDER_FREE_BRANDING_CURRENT].some(footer=>String(actualHtml).includes(footer))};
      const errors=(validation.errors||[]).map(e=>String(e.title||'Provider restriction').slice(0,180));
      const warnings=(validation.warnings||[]).map(e=>String(e.title||'Provider warning').slice(0,180));
      const followupDisabled=c.auto_followup_active===false||c.auto_followup_active===0;
      const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
      return {checked:true,campaignId,status:c.status,groupId,recipientCount:count(c.recipient_count),submitted:count(c.sent_count),
        scheduleTime:c.schedule_time??null,sentTime:c.sent_time??null,copyMatches,htmlMatches,htmlHash:digest(actualHtml),htmlComparison,followupDisabled,errors,warnings,
        previewHtml:String(actualHtml).replaceAll('{{ unsubscribe_link }}','https://campaign-statistics.com/unsubscribe_preview/en').replaceAll('{$unsubscribe_link}','https://campaign-statistics.com/unsubscribe_preview/en'),
        ready:c.status==='DRAFT'&&!c.schedule_time&&!c.sent_time&&copyMatches&&htmlMatches&&followupDisabled&&!errors.length,
        opens:count(c.opens),clicks:count(c.clicks),bounces:count(c.bounces_count),delivered:null,contactsChanged:0};
    },
    async prepareDedicatedGroup(){
      if(!groupBinding)throw Error('Durable group binding is unavailable.');
      const title='Nova Sharp Cuts — campaign review';
      const groups=await request('/groups');
      if(!Array.isArray(groups.data)||groups.links?.next)throw Error('Complete Sender group inventory required before creating a group.');
      const bound=config.groupId||await groupBinding.read();
      const found=bound?groups.data.filter(g=>g.id===bound):groups.data.filter(g=>g.title===title);
      if(found.length>1||bound&&!found.length)throw Error('Sender group requires reconciliation.');
      if(found.length===1){await groupBinding.save(found[0].id);return{groupId:found[0].id,title:found[0].title,created:false,bound:true,contactsChanged:0,sent:0};}
      // Durable one-shot claim precedes POST. A timeout never causes another POST.
      // A later invocation can only reconcile the uniquely named provider group.
      await groupBinding.claim();
      const receipt=await request('/groups',{method:'POST',body:{title}});
      if(receipt.success!==true||!safeId(receipt.data?.id))throw Error('Group creation outcome requires reconciliation; do not retry POST.');
      const verify=await request('/groups');
      const matches=Array.isArray(verify.data)?verify.data.filter(g=>g.title===title):[];
      if(verify.links?.next||matches.length!==1||matches[0].id!==receipt.data.id)throw Error('Group verification requires reconciliation.');
      await groupBinding.save(receipt.data.id);
      return{groupId:receipt.data.id,title,created:true,bound:true,contactsChanged:0,sent:0};
    },
    async reconcileAudience({addresses,sharedAddresses,evidence,membershipHash,approvalHash=null}){
      const {planAudienceTransfer}=await import("./sharp-cuts-audience.js");
      const groupId=config.groupId||await groupBinding?.read()||null;
      const read=async()=>planAudienceTransfer({addresses,sharedAddresses,evidence,membershipHash,groupId,providerSubscribers:await inventory()});
      const plan=await read();
      if(!approvalHash)return plan.summary;
      if(!safeId(groupId)||!plan.summary.eligible||plan.summary.unexpectedGroupMembers||
        approvalHash!==plan.summary.approvalHash)throw Error("The reviewed Sharp Cuts audience or destination is unavailable or has changed.");
      // No automatic retry: a timeout may follow a successful write. A new
      // run reconstructs provider membership before it considers another POST.
      let acknowledged=0;
      try{
        for(const email of plan.create){
          const receipt=await request("/subscribers",{method:"POST",body:{email,groups:[groupId],trigger_automation:false}});
          if(receipt.success!==true||!receipt.data?.id)throw Error("Subscriber acknowledgement unavailable.");
          acknowledged++;
        }
        for(let i=0;i<plan.add.length;i+=50){
          const subscribers=plan.add.slice(i,i+50);
          const receipt=await request("/subscribers/groups/"+groupId,{method:"POST",body:{subscribers,trigger_automation:false}});
          if(receipt.success!==true)throw Error("Group acknowledgement unavailable.");
          acknowledged+=subscribers.length;
        }
        const after=await read();
        if(after.summary.approvalHash!==approvalHash||after.summary.unexpectedGroupMembers||after.create.length||after.add.length)throw Error("Membership receipts differ.");
        return {...after.summary,status:"membership_verified",contactsTransferred:acknowledged,sent:0};
      }catch{
        return {...plan.summary,status:"provider_outcome_requires_reconciliation",acknowledged,contactsTransferred:null,sent:0};
      }
    },
    async probe(){const data=await request("/groups?limit=1");return Object.freeze({connected:true,provider:"Sender.net",groupCount:Number.isInteger(data?.meta?.total)?data.meta.total:null,groupsOnProbePage:Array.isArray(data?.data)?data.data.length:null,tokenExposed:false});},
    async inspectCampaignReadiness(){
      const groupId=config.groupId||await groupBinding?.read()||null;
      const groups=await request('/groups'),campaigns=await request('/campaigns');
      const number=value=>Number.isFinite(Number(value))&&value!==null?Number(value):null;
      const rows=Array.isArray(campaigns.data)?campaigns.data:campaigns.data?.id?[campaigns.data]:[];
      const summaries=[];
      for(const item of rows.slice(0,10)){
        if(!safeId(item.id))continue;
        let validation={status:'unavailable'};
        try{const result=await request(`/campaigns/${item.id}/errors`);validation={status:'checked',errors:(result.errors||[]).map(e=>String(e.title||'Unknown provider restriction').slice(0,180)),warnings:(result.warnings||[]).map(e=>String(e.title||'Provider warning').slice(0,180))};}catch(e){validation={status:e.code||'provider_failed'};}
        summaries.push({id:item.id,status:item.status||null,recipientCount:number(item.recipient_count),validation});
      }
      return {source:'Sender API read-only',expectedAudience:1562,groups:(groups.data||[]).map(g=>({id:g.id,title:g.title,total:number(g.recipient_count),active:number(g.active_subscribers),unsubscribed:number(g.unsubscribed_count),bounced:number(g.bounced_count),boundToNova:g.id===groupId})),groupsComplete:!groups.links?.next,campaigns:summaries,campaignsComplete:!campaigns.links?.next&&rows.length<=10,sendPermissionVerified:false,contactsChanged:0};
    },
    async createCampaignDraft(payload,{authority}={}){
      if(!authority||authority.operation!=="create_campaign_draft"||authority.projectId!=="sharp-cuts-web"||authority.audienceSnapshotHash!==payload?.audienceSnapshotHash||authority.copyHash!==payload?.copyHash)throw Object.assign(new Error("Exact owner-authorised campaign-draft authority is required."),{code:"sender_campaign_authority_required",statusCode:403});
      const response=await request("/campaigns",{method:"POST",body:payload.provider});
      if(!safeId(response?.data?.id)||String(response.data.status).toUpperCase()!=="DRAFT")
        throw Object.assign(new Error("Sender draft outcome is unconfirmed. Check existing campaigns before retrying."),{code:"sender_draft_requires_reconciliation"});
      return Object.freeze({created:true,campaignId:response.data.id,status:"DRAFT",sent:false});
    },
    async sendWelcomeTest({recipient,subject,html,text},{authority}={}){
      if(recipient!=='hamodehshanbour@yahoo.com'||authority?.operation!=='welcome_single_test'||authority.projectId!=='sharp-cuts-web'||authority.campaignId!=='J6P5lD'||authority.recipient!==recipient||authority.creativeHash!==digest(JSON.stringify(html)))throw Object.assign(Error('Exact campaign-test authority required.'),{code:'sender_test_authority_required'});
      const previewHtml=html.replaceAll('{$unsubscribe_link}','https://campaign-statistics.com/unsubscribe_preview/en');
      // Sender adds its Free-plan footer and signed one-click unsubscribe headers.
      // The received Yahoo message proved that adding our own footer duplicates it.
      const response=await request('/message/send',{method:'POST',idempotencyKey:authority.idempotencyKey,body:{from:{email:config.fromEmail,name:'Sharp Cuts'},to:{email:recipient,name:'Sharp Cuts owner'},subject,text,html:previewHtml,headers:{charset:'utf-8','Reply-To':config.fromEmail}}});
      if(response?.success!==true||typeof response.emailId!=='string')throw safeProviderError(502);
      return {accepted:true,status:'submitted',provider:'Sender.net',messageId:response.emailId,recipient,customerContacts:0,subscriberUploads:0};
    },
    async sendAppointmentReminder({recipient,subject,html,text,replyTo},{authority}={}){
      if(authority?.operation!=='owner_customer_reminder'||authority.projectId!=='sharp-cuts-web'||authority.recipient!==recipient||!/^\d{4,20}$/.test(authority.customerId||'')||!/^\d{4,20}$/.test(authority.appointmentId||'')||authority.contentHash!==digest(html)||!/^owner_reminder_email_[a-f0-9]{64}$/.test(authority.idempotencyKey||''))throw Object.assign(Error('Exact owner reminder authority required.'),{code:'sender_reminder_authority_required'});
      const response=await request('/message/send',{method:'POST',idempotencyKey:authority.idempotencyKey,body:{from:{email:config.fromEmail,name:'Sharp Cuts'},to:{email:recipient},subject,text,html,headers:{charset:'utf-8','Reply-To':replyTo==='novadigitalservicesuk@gmail.com'?replyTo:config.fromEmail}}});
      if(response?.success!==true||typeof response.emailId!=='string')throw safeProviderError(502);
      return{accepted:true,status:'submitted',provider:'Sender.net',messageId:response.emailId,recipient,subscriberUploads:0};
    },
    async sendCustomerReply({recipient,subject,html,text},{authority}={}){
      if(recipient!=='hamodehshanbour@yahoo.com'||authority?.operation!=='owner_customer_reply'||authority.projectId!=='sharp-cuts-web'||authority.recipient!==recipient||!/^\d{4,20}$/.test(authority.customerId||'')||!/^\d{4,20}$/.test(authority.appointmentId||'')||authority.contentHash!==digest(html)||!/^owner_customer_reply_[a-f0-9]{64}$/.test(authority.idempotencyKey||''))throw Object.assign(Error('Exact owner customer reply authority required.'),{code:'sender_customer_reply_authority_required'});
      const response=await request('/message/send',{method:'POST',idempotencyKey:authority.idempotencyKey,body:{from:{email:config.fromEmail,name:'Sharp Cuts'},to:{email:recipient},subject,text,html,headers:{charset:'utf-8','Reply-To':'novadigitalservicesuk@gmail.com'}}});
      if(response?.success!==true||typeof response.emailId!=='string')throw safeProviderError(502);
      return{accepted:true,status:'submitted',provider:'Sender.net',messageId:response.emailId,recipient,subscriberUploads:0};
    },
    async sendShopTestReply({recipient,subject,html,text},{authority}={}){
      if(!['hamodehshanbour@yahoo.com','hamodehshanbour@outlook.com'].includes(recipient)||authority?.operation!=='owner_shop_email_reply'||authority.projectId!=='sharp-cuts-web'||authority.recipient!==recipient||!authority.inboundId||authority.contentHash!==digest(html)||!/^owner_shop_reply_[a-f0-9]{64}$/.test(authority.idempotencyKey||''))throw Object.assign(Error('Exact owner shop reply authority required.'),{code:'sender_shop_reply_authority_required'});
      const response=await request('/message/send',{method:'POST',idempotencyKey:authority.idempotencyKey,body:{from:{email:config.fromEmail,name:'Sharp Cuts'},to:{email:recipient},subject,text,html,headers:{charset:'utf-8','Reply-To':'info@sharpcuts.uk'}}});
      if(response?.success!==true||typeof response.emailId!=='string')throw safeProviderError(502);
      return{accepted:true,status:'submitted',provider:'Sender.net',messageId:response.emailId,recipient,replyAddress:config.fromEmail,subscriberUploads:0};
    },
    async sendOwnerTest({recipient=SHARP_CUTS_SENDER_PLAN.accountMailbox,subject="Nova Sender integration test — no action required"}={}, {authority}={}){
      if(!authority||authority.operation!=="send_owner_test"||authority.projectId!=="sharp-cuts-web"||authority.recipient!==recipient||recipient!==SHARP_CUTS_SENDER_PLAN.accountMailbox)throw Object.assign(new Error("Exact owner-test authority is required."),{code:"sender_test_authority_required",statusCode:403});
      const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body><main><h1>Sharp Cuts email connection verified</h1><p>This is a single owner-controlled integration test from Nova Preview.</p><p>No customer list was uploaded and no marketing campaign was sent.</p><p>Sharp Cuts, 57 Cheapside, Luton.</p></main></body></html>';
      const response=await request("/message/send",{method:"POST",body:{from:{email:config.fromEmail,name:SHARP_CUTS_SENDER_PLAN.displayName},to:{email:recipient,name:"Sharp Cuts owner"},subject,text:"Sharp Cuts email connection verified. This is a single owner-controlled integration test from Nova Preview. No customer list was uploaded and no marketing campaign was sent.",html,headers:{charset:"utf-8"}}});
      if(response?.success!==true||typeof response?.emailId!=="string")throw safeProviderError(502);
      return Object.freeze({accepted:true,status:"submitted",provider:"Sender.net",messageId:response.emailId,recipient,customerContacts:0,subscriberUploads:0});
    },
    async campaignStatus(campaignId){
      if(!safeId(campaignId))throw new TypeError("campaignId is invalid.");
      const path="/campaigns/"+campaignId;
      const [details,sent,errors]=await Promise.all([
        request(path),request(path+"/emails-sent"),request(path+"/errors"),
      ]);
      const campaign=details.data;
      if(campaign?.id!==campaignId)throw Error("Sender campaign details could not be reconciled.");
      const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
      const total=count(sent?.meta?.total)??count(sent?.data?.total);
      const sentCount=total??count(campaign.sent_count)??(sent?.links?.next===null&&Array.isArray(sent.data)?sent.data.length:null);
      // The campaign details endpoint includes message HTML and recipient group
      // identifiers. Only the documented aggregate fields leave the adapter.
      return Object.freeze({
        campaignId,status:campaign.status??null,scheduledAt:campaign.schedule_time??null,sentAt:campaign.sent_time??null,
        sentCount,opens:count(campaign.opens),clicks:count(campaign.clicks),bounces:count(campaign.bounces_count),
        deliveredCount:null,deliveryEvidence:"sent_records_are_not_delivery_receipts",
        errors:(errors.errors||errors.data||[]).map(item=>({code:String(item?.code||"provider_error"),title:String(item?.title||"Provider restriction").slice(0,180),severity:"error"})),
        warnings:(errors.warnings||[]).map(item=>String(item.title||"Provider warning").slice(0,180)),recipientDetailsExposed:false,
      });
    },
    async sendCampaign(){throw Object.assign(new Error("Sharp Cuts live email sending is disabled."),{code:"sender_live_send_disabled",statusCode:403});},
  });
}

const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);

export function previewSenderCopy(copy){
  // Historical Nova drafts contain a clearly marked placeholder. Produce the
  // actual provider template without altering the original reviewed text.
  const body=copy.body.replaceAll('[VERIFIED FRESHA BOOKING LINK REQUIRED]',String(copy.bookingUrl)).replace(/^Unsubscribe:\s*\[PROVIDER UNSUBSCRIBE LINK REQUIRED BEFORE SEND\]\s*$/gmi,"").trim();
  const booking=String(copy.bookingUrl);
  const link='<a href="'+escapeHtml(booking)+'">Book with the Sharp Cuts team</a>';
  const paragraphs=body.split(/\n\s*\n/).map(p=>'<p>'+escapeHtml(p).replaceAll(escapeHtml(booking),link).replaceAll('\n','<br>')+'</p>').join('');
  const address=body.includes(copy.address)?'':'<p>'+escapeHtml(copy.address)+'</p>';
  const content='<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+escapeHtml(copy.subject)+'</title></head><body><main>'+paragraphs+(body.includes(booking)?'':'<p>'+link+'</p>')+address+'<p><a href="{$unsubscribe_link}">Unsubscribe</a></p></main></body></html>';
  return {subject:copy.subject,from:'Sharp Cuts',reply_to:SHARP_CUTS_SENDER_PLAN.fromEmail,content_type:'html',auto_followup_active:false,google_analytics:0,content};
}

export function buildSenderCampaignDraft({review,config,physicalAddress="Sharp Cuts, 57 Cheapside, Luton, United Kingdom"}={}){
  if(!review||review.projectId!=="sharp-cuts-web")throw new TypeError("Sharp Cuts campaign review is required.");
  if(!config?.configured)throw Object.assign(new Error("An authenticated Sharp Cuts sending domain is required."),{code:"sender_domain_required",statusCode:409});
  if(!config?.draftConfigured)throw Object.assign(new Error("A project-isolated Sender.net recipient group is required before a provider draft can be created."),{code:"sender_group_required",statusCode:409});
  if(review.approval?.approveEnabled!==true||review.audience?.verifiedSendableRecipients<1)throw Object.assign(new Error("A verified sendable audience is required before a Sender.net draft can be created."),{code:"sender_audience_not_verified",statusCode:409});
  const paragraphs=String(review.email.body).split(/\n\n+/).map(value=>`<p>${escapeHtml(value)}</p>`).join("");
  const content=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(review.email.subject)}</title></head><body><main><h1>${escapeHtml(review.offer.title)}</h1>${paragraphs}<p>${escapeHtml(physicalAddress)}</p><p><a href="{$unsubscribe_link}">Unsubscribe</a></p></main></body></html>`;
  const provider={title:"Sharp Cuts · 90+ day reopening win-back",subject:review.email.subject,from:"Sharp Cuts",reply_to:config.fromEmail,preheader:review.email.preheader,content_type:"html",google_analytics:0,auto_followup_active:false,groups:[config.groupId],content};
  return Object.freeze({projectId:"sharp-cuts-web",audienceSnapshotHash:review.approval.immutable.audienceSnapshotHash,copyHash:review.approval.immutable.copyHash,provider:Object.freeze(provider),payloadHash:digest(JSON.stringify(provider)),sendEnabled:false});
}
