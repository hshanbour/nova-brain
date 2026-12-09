import {createHash} from 'node:crypto';
export const OWNER_CAMPAIGN='31jLLn',OWNER_GROUP='bo0ppz';
export const OWNER_RECIPIENTS=Object.freeze(['hamodehshanbour@yahoo.com','novadigitalservicesuk@gmail.com','hamodehshanbour@outlook.com'].sort());
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=code=>Object.assign(Error(code),{code,statusCode:409});
export function createOwnerCampaignTransport(request){
 async function inspect(){
  const [original,copy,members,validation]=await Promise.all([request('/campaigns/J6P5lD'),request('/campaigns/'+OWNER_CAMPAIGN),request('/groups/'+OWNER_GROUP+'/subscribers'),request('/campaigns/'+OWNER_CAMPAIGN+'/errors')]);
  const a=original.data,b=copy.data,rows=members.data||[],groups=(b?.campaign_groups||[]).map(x=>typeof x==='string'?x:x.id);
  const html=x=>String(x?.html?.html_content??x?.content??'').replace(/\r\n/g,'\n').trim();
  const checks={
   originalHeld:a?.id==='J6P5lD'&&a.status==='DRAFT'&&!a.schedule_time&&!a.sent_time&&a.sent_count===0,
   isolatedDraft:b?.id===OWNER_CAMPAIGN&&b.status==='DRAFT'&&!b.schedule_time&&!b.sent_time&&b.sent_count===0,
   exactGroup:groups.length===1&&groups[0]===OWNER_GROUP&&!b.send_to_all&&!b.segments?.length&&b.recipient_count===3,
   exactRecipients:members.meta?.total===3&&members.links?.next===null&&rows.length===3&&JSON.stringify(rows.map(x=>x.email?.toLowerCase()).sort())===JSON.stringify(OWNER_RECIPIENTS)&&rows.every(x=>x.status?.email==='active'&&!x.bounced_at&&!x.unsubscribed_at),
   sameCreative:!!html(a)&&html(a)===html(b)&&['subject','preheader','from','reply_to'].every(k=>a[k]===b[k])&&b.reply_to==='info@sharpcuts.uk',
   noFollowup:b.auto_followup_active===false||b.auto_followup_active===0,
   providerReady:Array.isArray(validation.errors)&&validation.errors.length===0,
  };
  return{ready:Object.values(checks).every(Boolean),checks,campaignId:OWNER_CAMPAIGN,originalCampaignId:'J6P5lD',recipients:OWNER_RECIPIENTS,subject:b?.subject,creativeHash:hash(html(b)),originalStatus:a?.status,originalSubmitted:a?.sent_count,testStatus:b?.status,testSubmitted:b?.sent_count,errors:(validation.errors||[]).map(x=>String(x.title).slice(0,180)),checkedAt:new Date().toISOString()};
 }
 return{
  inspectOwnerCampaign:inspect,
  async sendOwnerCampaign({authority}){
   if(authority?.operation!=='owner_actual_campaign_20261209'||authority.campaignId!==OWNER_CAMPAIGN||!/^owner_actual_campaign_20261209_[a-f0-9]{64}$/.test(authority.idempotencyKey||''))throw fail('owner_campaign_authority_required');
   const checked=await inspect();if(!checked.ready||checked.creativeHash!==authority.creativeHash)throw fail('owner_campaign_preflight_changed');
   const result=await request('/campaigns/'+OWNER_CAMPAIGN+'/send',{method:'POST',idempotencyKey:authority.idempotencyKey});
   return{accepted:result.message==='Campaign started to send',status:result.message==='Campaign started to send'?'submitted':'outcome_unconfirmed',providerMessage:String(result.message||'No confirmation').slice(0,180),campaignId:OWNER_CAMPAIGN,recipients:OWNER_RECIPIENTS};
  }
 };
}
