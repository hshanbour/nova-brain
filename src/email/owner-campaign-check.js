import {createHash} from 'node:crypto';
import {OWNER_CAMPAIGN} from './owner-campaign-transport.js';
export function createOwnerCampaignCheck({storage,ownerId,sender,connected=false,clock=Date.now}){
 const id='owner_actual_campaign_20261209_'+createHash('sha256').update(ownerId+':'+OWNER_CAMPAIGN).digest('hex');
 const fail=code=>Object.assign(Error(code),{code,statusCode:409});
 async function scope(){if(!connected||!sender||!(await storage.listProjects(ownerId)).some(p=>p.id==='sharp-cuts-web'))throw fail('owner_campaign_scope_required');}
 async function prior(){return(await storage.getActivity(id+'-receipt',ownerId))?.metadata.receipt||(await storage.getActivity(id,ownerId)?{status:'outcome_unconfirmed',automaticRetry:false}:null);}
 return{
  async status(){await scope();const receipt=await prior();return{receipt,...await sender.inspectOwnerCampaign()};},
  async send(input){
   await scope();if(input.confirmation!=='SEND_EXACT_THREE_OWNER_INBOXES')throw fail('owner_campaign_confirmation_required');
   if(clock()>Date.parse('2026-12-11T00:00:00Z'))throw fail('owner_campaign_window_expired');
   const previous=await prior();if(previous)return{...previous,reused:true};
   const checked=await sender.inspectOwnerCampaign();if(!checked.ready)throw fail('owner_campaign_preflight_failed');
   const startedAt=new Date(clock()).toISOString();
   try{await storage.appendActivity({id,ownerId,projectId:'sharp-cuts-web',action:'owner_actual_campaign_claim',status:'pending',summary:'Three authorised owner inboxes only; J6P5lD held.',metadata:{startedAt,checked,authorization:'owner_campaign_acceptance_20261209'}});}catch(e){if(e.code==='23505')return{...await prior(),reused:true};throw e;}
   let result;try{result=await sender.sendOwnerCampaign({authority:{operation:'owner_actual_campaign_20261209',campaignId:OWNER_CAMPAIGN,idempotencyKey:id,creativeHash:checked.creativeHash}});}catch(e){result={accepted:false,status:[400,401,403,422,429].includes(e.upstreamStatus)?'rejected':'outcome_unconfirmed',code:e.code,providerResponse:e.providerResponse||null,retryAfterSeconds:e.retryAfterSeconds??null};}
   const receipt={...result,startedAt,completedAt:new Date(clock()).toISOString(),elapsedMs:clock()-Date.parse(startedAt),automaticRetry:false,inboxPlacement:'unverified',audienceCampaignSent:false};
   await storage.appendActivity({id:id+'-receipt',ownerId,projectId:'sharp-cuts-web',action:'owner_actual_campaign_receipt',status:receipt.accepted?'completed':'blocked',summary:'Owner-only campaign '+receipt.status+'; mailbox inspection required.',metadata:{receipt}});return receipt;
  }
 };
}
