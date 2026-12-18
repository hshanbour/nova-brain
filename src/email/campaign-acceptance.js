import {createHash} from 'node:crypto';
import {OWNER_GROUP,OWNER_RECIPIENTS} from './owner-campaign-transport.js';
import {SENDER_FREE_BRANDING,SENDER_FREE_BRANDING_CURRENT} from './sender-free-branding.js';
const ROUND='20261218r2',PREVIOUS_ROUND='20261218',SOURCE='J6P5lD';
const OPTED_OUT='novadigitalservicesuk@gmail.com';
const RECIPIENTS=Object.freeze(OWNER_RECIPIENTS.filter(email=>email!==OPTED_OUT));
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=code=>Object.assign(Error(code),{code,statusCode:409});
const html=c=>String(c?.html?.html_content??c?.content??'').replace(/\r\n/g,'\n').replaceAll('{{ unsubscribe_link }}','{$unsubscribe_link}').trim();
// Sender's editor saves a footer; campaign delivery adds its mandatory footer.
// Remove only the exact observed editor block from a NEW copy's payload. The
// original draft stays intact and Sender still supplies its required branding.
export const campaignCopyHtml=c=>html(c).replace(SENDER_FREE_BRANDING,'').replace(SENDER_FREE_BRANDING_CURRENT,'');
const comparable=c=>campaignCopyHtml(c).replace(/>\s+</g,'><');
const held=c=>c?.status==='DRAFT'&&!c.schedule_time&&!c.sent_time&&c.sent_count===0;
const groups=c=>(c?.campaign_groups||[]).map(g=>typeof g==='string'?g:g.id);
export function createCampaignAcceptanceTransport(request){
 async function source(){
  const [original,members,optOut]=await Promise.all([request('/campaigns/'+SOURCE),request('/groups/'+OWNER_GROUP+'/subscribers'),request('/subscribers/'+encodeURIComponent(OPTED_OUT)).catch(error=>({error:{code:error.code||'subscriber_read_failed',httpStatus:error.upstreamStatus||null}}))]);
  const a=original.data,rows=Array.isArray(members.data)?members.data:[],globalGmail=optOut.data;
  const total=Number(members.meta?.total),complete=Number.isInteger(total)&&total===rows.length&&(members.links?.next===null||(members.links?.next===undefined&&Number(members.meta?.current_page)===1&&Number(members.meta?.last_page)===1));
  const expectedGroup=rows.length===2?RECIPIENTS:OWNER_RECIPIENTS;
  const groupGmail=rows.find(x=>x.email?.toLowerCase()===OPTED_OUT);
  const safeRow=row=>({email:row.email.toLowerCase(),emailStatus:typeof row.status?.email==='string'?row.status.email.slice(0,40):null,bounced:Boolean(row.bounced_at),unsubscribedAt:row.unsubscribed_at&&Number.isFinite(Date.parse(row.unsubscribed_at))?new Date(row.unsubscribed_at).toISOString():null});
  const audienceEvidence={groupId:OWNER_GROUP,total:Number.isInteger(total)?total:null,returned:rows.length,complete,hasNextPage:Boolean(members.links?.next),currentPage:members.meta?.current_page??null,lastPage:members.meta?.last_page??null,ownerRecords:rows.filter(row=>OWNER_RECIPIENTS.includes(row.email?.toLowerCase())).map(safeRow),unexpectedRecordCount:rows.filter(row=>!OWNER_RECIPIENTS.includes(row.email?.toLowerCase())).length,gmailGlobal:globalGmail?.email?.toLowerCase()===OPTED_OUT?safeRow(globalGmail):{verified:false,error:optOut.error||null},readOnly:true};
  const checks={originalHeld:a?.id===SOURCE&&held(a),originalAudience:JSON.stringify(groups(a))===JSON.stringify(['b8xDkj'])&&!a.send_to_all&&!a.segments?.length,
   branded:a?.from==='Sharp Cuts'&&a?.reply_to==='info@sharpcuts.uk'&&[a?.title,a?.subject,a?.preheader,html(a)].every(x=>typeof x==='string'&&!/\bnova\b/i.test(x))&&html(a).includes('Book now')&&html(a).includes('Book through WhatsApp'),
   exactRecipients:complete&&[2,3].includes(rows.length)&&JSON.stringify(rows.map(x=>x.email?.toLowerCase()).sort())===JSON.stringify(expectedGroup)&&rows.filter(x=>x.email?.toLowerCase()!==OPTED_OUT).every(x=>x.status?.email==='active'&&!x.bounced_at&&!x.unsubscribed_at),
   gmailOptOutPreserved:globalGmail?.email?.toLowerCase()===OPTED_OUT&&globalGmail.status?.email==='unsubscribed'&&(!groupGmail||groupGmail.status?.email==='unsubscribed'),
   noFollowup:a?.auto_followup_active===false||a?.auto_followup_active===0};
  return{a,checks,audienceEvidence,ready:Object.values(checks).every(Boolean)};
 }
 async function inspect(campaignId){
  if(campaignId===SOURCE||!/^[A-Za-z0-9]{2,30}$/.test(campaignId||''))throw fail('owner_test_campaign_required');
  const s=await source(),[copy,validation]=await Promise.all([request('/campaigns/'+campaignId),request('/campaigns/'+campaignId+'/errors')]),b=copy.data;
  const checks={...s.checks,isolatedDraft:b?.id===campaignId&&held(b),exactGroup:JSON.stringify(groups(b))===JSON.stringify([OWNER_GROUP])&&!b.send_to_all&&!b.segments?.length&&b.recipient_count===2,
   sameCreative:comparable(s.a)===comparable(b)&&['subject','preheader','from','reply_to'].every(k=>s.a[k]===b[k]),noTestFollowup:b?.auto_followup_active===false||b?.auto_followup_active===0,providerReady:Array.isArray(validation.errors)&&validation.errors.length===0,
   directLinks:(s.a?.disable_click_tracking===true||s.a?.disable_click_tracking===1)&&(b?.disable_click_tracking===true||b?.disable_click_tracking===1)};
  return{ready:Object.values(checks).every(Boolean),checks,audienceEvidence:s.audienceEvidence,campaignId,originalCampaignId:SOURCE,creativeHash:hash(html(b)),originalStatus:s.a?.status,originalSubmitted:s.a?.sent_count,testStatus:b?.status,testSubmitted:b?.sent_count,recipients:RECIPIENTS,excluded:[{email:OPTED_OUT,reason:'Existing test unsubscribe preserved'}],subject:b?.subject,tracking:{original:s.a?.disable_click_tracking??null,test:b?.disable_click_tracking??null},errors:(validation.errors||[]).map(x=>String(x.title).slice(0,180)),checkedAt:new Date().toISOString()};
 }
 return{
  async inspectAcceptanceSource(){const s=await source();return{ready:s.ready,checks:s.checks,audienceEvidence:s.audienceEvidence,originalCampaignId:SOURCE,creativeHash:hash(html(s.a)),recipients:RECIPIENTS,excluded:[{email:OPTED_OUT,reason:'Existing test unsubscribe preserved'}]};},
  async prepareAcceptance({idempotencyKey}){
   if(!/^owner_acceptance_20261218r2_[a-f0-9]{64}-prepare$/.test(idempotencyKey||''))throw fail('owner_acceptance_authority_required');
   const s=await source();if(!s.ready)throw fail('owner_acceptance_source_not_ready');
   const a=s.a,result=await request('/campaigns',{method:'POST',idempotencyKey,body:{title:'Sharp Cuts — Welcome Back',subject:a.subject,preheader:a.preheader,from:a.from,reply_to:a.reply_to,content_type:'html',content:campaignCopyHtml(a),groups:[OWNER_GROUP],segments:[],google_analytics:0,auto_followup_active:false,disable_click_tracking:true}});
   const b=result.data;if(!b||b.id===SOURCE||!/^[A-Za-z0-9]{2,30}$/.test(b.id||'')||!held(b))throw fail('owner_acceptance_creation_uncertain');
   return{campaignId:b.id,created:true,status:'DRAFT',creativeHash:hash(html(a)),customerCampaignSent:false};
  },
  inspectAcceptance:inspect,
  async sendAcceptance({campaignId,creativeHash,idempotencyKey}){
   if(!/^owner_acceptance_20261218r2_[a-f0-9]{64}-send$/.test(idempotencyKey||''))throw fail('owner_acceptance_authority_required');
   const checked=await inspect(campaignId);if(!checked.ready||checked.creativeHash!==creativeHash)throw fail('owner_acceptance_preflight_changed');
   const result=await request('/campaigns/'+campaignId+'/send',{method:'POST',idempotencyKey,ownerAcceptance:true});
   return{accepted:result.message==='Campaign started to send',status:result.message==='Campaign started to send'?'submitted':'outcome_unconfirmed',providerMessage:String(result.message||'No confirmation').slice(0,180),campaignId,recipients:RECIPIENTS};
  }
 };
}
export function createCampaignAcceptance({storage,ownerId,sender,connected=false,clock=Date.now}){
 const id='owner_acceptance_'+ROUND+'_'+hash(ownerId+':'+SOURCE);
 const event=async(suffix)=>await storage.getActivity(id+suffix,ownerId);
 const previousId='owner_acceptance_'+PREVIOUS_ROUND+'_'+hash(ownerId+':'+SOURCE);
 const previousReceipt=async()=>(await storage.getActivity(previousId+'-receipt',ownerId))?.metadata?.receipt;
 // A bounded comparison after the already reconciled first round, never a
 // general-purpose reset. An ambiguous or missing earlier send blocks it.
 const previousReconciled=receipt=>receipt?.accepted===true&&receipt.campaignId==='2kGJ3z';
 async function requirePrevious(){if(!previousReconciled(await previousReceipt()))throw fail('owner_acceptance_previous_round_requires_reconciliation');}
 async function scope(){if(!connected||!sender||!(await storage.listProjects(ownerId)).some(p=>p.id==='sharp-cuts-web'))throw fail('owner_campaign_scope_required');}
 function window(){if(clock()>Date.parse('2026-12-20T00:00:00Z'))throw fail('owner_acceptance_window_expired');}
 async function record(suffix,action,status,metadata){return storage.appendActivity({id:id+suffix,ownerId,projectId:'sharp-cuts-web',action,status,summary:'Sharp Cuts owner-only campaign acceptance; J6P5lD customer send held.',metadata});}
 return{
  async status(){await scope();const p=await event('-prepared'),receipt=(await event('-receipt'))?.metadata.receipt,earlier=await previousReceipt();let checked=p?.metadata.campaignId?await sender.inspectAcceptance(p.metadata.campaignId):await sender.inspectAcceptanceSource();checked={...checked,checks:{...checked.checks,previousRoundReconciled:previousReconciled(earlier)}};let delivery=null;if(receipt?.accepted)delivery=await sender.campaignStatus(receipt.campaignId);return{round:ROUND,comparison:'Known duplicate editor footer removed; provider mandatory branding retained. Gmail test opt-out preserved.',previousRound:{round:PREVIOUS_ROUND,receipt:earlier||null},prepared:!!p,preparationUncertain:!p&&!!(await event('-prepare')),receipt:receipt||((await event('-send'))?{status:'outcome_unconfirmed',automaticRetry:false}:null),...checked,ready:!!p&&checked.ready&&previousReconciled(earlier),delivery};},
  async prepare(input){await scope();window();if(input.confirmation!=='PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON')throw fail('owner_acceptance_confirmation_required');const prior=await event('-prepared');if(prior)return{...prior.metadata,reused:true};if(await event('-prepare'))throw fail('owner_acceptance_creation_requires_reconciliation');await requirePrevious();const s=await sender.inspectAcceptanceSource();if(!s.ready)throw fail('owner_acceptance_source_not_ready');try{await record('-prepare','owner_campaign_acceptance_prepare','pending',{startedAt:new Date(clock()).toISOString(),source:s,authorization:'owner_campaign_acceptance_20261218r2'});}catch(e){if(e.code==='23505')throw fail('owner_acceptance_creation_requires_reconciliation');throw e;}const result=await sender.prepareAcceptance({idempotencyKey:id+'-prepare'});await record('-prepared','owner_campaign_acceptance_prepared','completed',result);return result;},
  async send(input){await scope();window();if(input.confirmation!=='SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON')throw fail('owner_campaign_confirmation_required');const previous=(await event('-receipt'))?.metadata.receipt;if(previous)return{...previous,reused:true};if(await event('-send'))throw fail('owner_acceptance_send_requires_reconciliation');await requirePrevious();const p=await event('-prepared');if(!p)throw fail('owner_acceptance_prepare_required');const checked=await sender.inspectAcceptance(p.metadata.campaignId);if(!checked.ready)throw fail('owner_acceptance_preflight_failed');const startedAt=new Date(clock()).toISOString();try{await record('-send','owner_campaign_acceptance_claim','pending',{startedAt,checked,authorization:'owner_campaign_acceptance_20261218r2'});}catch(e){if(e.code==='23505')throw fail('owner_acceptance_send_requires_reconciliation');throw e;}
   let result;try{result=await sender.sendAcceptance({campaignId:checked.campaignId,creativeHash:checked.creativeHash,idempotencyKey:id+'-send'});}catch(e){result={campaignId:checked.campaignId,accepted:false,status:[400,401,403,422,429].includes(e.upstreamStatus)?'rejected':'outcome_unconfirmed',code:e.code||'provider_outcome_unconfirmed',providerResponse:e.providerResponse||null,retryAfterSeconds:e.retryAfterSeconds??null};}
   const receipt={...result,startedAt,completedAt:new Date(clock()).toISOString(),elapsedMs:clock()-Date.parse(startedAt),creativeHash:checked.creativeHash,automaticRetry:false,inboxPlacement:'unverified',audienceCampaignSent:false,execution:'Nova cloud HTTP handler; no local worker'};
   await record('-receipt','owner_campaign_acceptance_receipt',receipt.accepted?'completed':'blocked',{receipt});return receipt;
  }
 };
}
