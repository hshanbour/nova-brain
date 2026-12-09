import {SENDER_FREE_BRANDING} from "../src/email/sender-free-branding.js";
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from 'node:crypto';
import {buildSharpCutsWinbackReview} from "../src/automation/sharp-cuts-campaign.js";
import {buildSenderCampaignDraft,createSenderMarketingClient,parseSharpCutsSenderConfig,senderReadiness,SHARP_CUTS_SENDER_PLAN} from "../src/email/sender-marketing.js";

const CONFIG=parseSharpCutsSenderConfig({
  NOVA_SHARP_CUTS_SENDER_API_TOKEN:"provider-secret-token",
  NOVA_SHARP_CUTS_SENDER_GROUP_ID:"group_90day",
  NOVA_SHARP_CUTS_SENDER_DOMAIN:"sharpcuts.uk",
  NOVA_SHARP_CUTS_SENDER_FROM_EMAIL:"info@sharpcuts.uk",
});

test('appointment reminder uses one transactional recipient and no campaign endpoint',async()=>{
 const calls=[],html='<p>Exact appointment reminder</p>',recipient='owner@example.test';
 const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return Response.json({success:true,emailId:'synthetic-reminder'});}});
 const authority={operation:'owner_customer_reminder',projectId:'sharp-cuts-web',recipient,customerId:'99001122',appointmentId:'99112233',contentHash:createHash('sha256').update(html).digest('hex'),idempotencyKey:'owner_reminder_email_'+'a'.repeat(64)};
 await assert.rejects(()=>client.sendAppointmentReminder({recipient,subject:'Test',html,text:'Test'},{authority:{...authority,recipient:'other@example.test'}}));assert.equal(calls.length,0);
 const r=await client.sendAppointmentReminder({recipient,subject:'Test',html,text:'Test'},{authority});assert.equal(r.status,'submitted');assert.equal(calls.length,1);assert.equal(new URL(calls[0].url).pathname.endsWith('/message/send'),true);assert.deepEqual(calls[0].body.to,{email:recipient});assert.equal(calls[0].body.from.email,'info@sharpcuts.uk');assert.equal(r.delivered,undefined);
});

test('suppression readiness reads complete inventory and exposes counts only',async()=>{
  const calls=[];
  const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{
    calls.push(options.method||'GET');
    return Response.json({data:[{email:'private@example.test',status:{email:'active'}},{email:'suppressed@example.test',status:{email:'unsubscribed'},unsubscribed_at:'2026-11-01'}],meta:{current_page:1,total:2},links:{next:null}});
  }});
  const r=await client.inspectSuppressionReadiness();
  assert.equal(r.total,2);assert.equal(r.active,1);assert.equal(r.restricted,1);assert.equal(r.contactsChanged,0);assert.deepEqual(calls,['GET']);assert.doesNotMatch(JSON.stringify(r),/@/);
});

test('observed Sender meta-only pagination proves completion without a links.next field',async()=>{
 const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async()=>Response.json({data:[{status:{email:'active'}},{status:{email:'unsubscribed'}}],meta:{current_page:1,last_page:1,total:'2'}})});
 const result=await client.inspectSuppressionReadiness();assert.equal(result.checked,true);assert.equal(result.total,2);assert.equal(result.restricted,1);
 const inconsistent=createSenderMarketingClient({config:CONFIG,fetchImpl:async()=>Response.json({data:[],meta:{current_page:1,last_page:2,total:0},links:{next:null}})});
 const blocked=await inconsistent.inspectSuppressionReadiness();assert.equal(blocked.checked,false);assert.equal(blocked.reason,'sender_inventory_incomplete');
});

test("Sender.net free readiness fits the candidate audience but fails closed without an owned domain",()=>{
  const empty=parseSharpCutsSenderConfig({}),status=senderReadiness(empty);
  assert.equal(status.suitableForCandidateAudience,true);assert.equal(status.cost.monthly,0);assert.equal(status.limits.subscribers,2500);assert.equal(status.limits.emailsPerMonth,15000);
  assert.equal(status.plan,"Free Forever");assert.match(status.planEvidence,/verified Free Forever/);
  assert.equal(status.domain.gmailAllowedAsFrom,false);assert.equal(status.suppression.realtimeWebhooks,false);assert.equal(status.safeguards.sendAuthorised,false);
  const tokenOnly=parseSharpCutsSenderConfig({NOVA_SHARP_CUTS_SENDER_API_TOKEN:"x"});assert.equal(tokenOnly.configured,true);assert.equal(tokenOnly.draftConfigured,false);assert.equal(tokenOnly.sendingDomain,"sharpcuts.uk");assert.equal(tokenOnly.fromEmail,"info@sharpcuts.uk");
  for(const domain of ["gmail.com","sharp-cuts-web-blue.vercel.app"]){assert.throws(()=>parseSharpCutsSenderConfig({NOVA_SHARP_CUTS_SENDER_API_TOKEN:"x",NOVA_SHARP_CUTS_SENDER_GROUP_ID:"group_1",NOVA_SHARP_CUTS_SENDER_DOMAIN:domain,NOVA_SHARP_CUTS_SENDER_FROM_EMAIL:`hello@${domain}`}),/owned DNS domain/);}
  assert.equal(SHARP_CUTS_SENDER_PLAN.displayName,"Sharp Cuts");assert.equal(SHARP_CUTS_SENDER_PLAN.sendingDomain,"sharpcuts.uk");assert.equal(SHARP_CUTS_SENDER_PLAN.fromEmail,"info@sharpcuts.uk");assert.equal(SHARP_CUTS_SENDER_PLAN.accountMailbox,"sharpcuts.luton@gmail.com");
  assert.throws(()=>parseSharpCutsSenderConfig({NOVA_SHARP_CUTS_SENDER_API_TOKEN:"x",NOVA_SHARP_CUTS_SENDER_GROUP_ID:"group_1",NOVA_SHARP_CUTS_SENDER_DOMAIN:"another-owned.example",NOVA_SHARP_CUTS_SENDER_FROM_EMAIL:"hello@another-owned.example"}),/approved sharpcuts\.uk sender identity/);
});

test("Sender client exposes only bounded safe probes and never sends",async()=>{
  const calls=[],client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({data:[{id:"private-group-id",title:"private"}]});}}),probe=await client.probe();
  assert.deepEqual(probe,{connected:true,provider:"Sender.net",groupCount:null,groupsOnProbePage:1,tokenExposed:false});assert.equal(calls[0].url,"https://api.sender.net/v2/groups?limit=1");assert.equal(calls[0].options.headers.Authorization,"Bearer provider-secret-token");assert.doesNotMatch(JSON.stringify(probe),/provider-secret|private-group/);
  await assert.rejects(()=>client.sendCampaign("campaign_1"),error=>error.code==="sender_live_send_disabled");
});

test("provider failures are redacted and never expose secrets or response bodies",async()=>{
  const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async()=>new Response(JSON.stringify({error:"provider-secret-token leaked body"}),{status:401,headers:{"content-type":"application/json"}})});
  await assert.rejects(()=>client.probe(),error=>{assert.equal(error.code,"sender_authentication_required");assert.doesNotMatch(`${error.message}${JSON.stringify(error)}`,/provider-secret|leaked body/);return true;});
});

test("provider account restrictions are classified without exposing the response body",async()=>{
  const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async()=>new Response(JSON.stringify({error:"private provider review detail"}),{status:403,headers:{"content-type":"application/json"}})});
  await assert.rejects(()=>client.sendOwnerTest({recipient:"sharpcuts.luton@gmail.com"},{authority:{operation:"send_owner_test",projectId:"sharp-cuts-web",recipient:"sharpcuts.luton@gmail.com"}}),error=>{assert.equal(error.code,"sender_account_restricted");assert.equal(error.upstreamStatus,403);assert.equal(error.statusCode,502);assert.doesNotMatch(`${error.message}${JSON.stringify(error)}`,/private provider review detail|provider-secret-token/);return true;});
});

test("campaign draft uses Sharp Cuts identity, authenticated-domain address and mandatory unsubscribe",()=>{
  const audience={segment:"inactive_more_than_90_days",rawIdentifiersRetained:false,candidateProfiles:3,email:{uniqueRecipientCandidates:2,duplicateAddressProfilesExcluded:1},futureDateProxyExcluded:0,verifiedEligibility:{email:2},evidence:{futureBooking:"authoritative"},audienceSnapshotHash:"a".repeat(64)};
  const review=buildSharpCutsWinbackReview(audience,{sender:{connected:true,identity:"Sharp Cuts",provider:"Sender.net",verifiedDailyRecipientLimit:2500,config:CONFIG}});
  assert.equal(review.approval.approveEnabled,true);assert.equal(review.audience.verifiedSendableRecipients,2);
  const draft=buildSenderCampaignDraft({review,config:CONFIG});
  assert.equal(draft.provider.from,"Sharp Cuts");assert.equal(draft.provider.reply_to,"info@sharpcuts.uk");assert.equal(draft.provider.auto_followup_active,false);assert.deepEqual(draft.provider.groups,["group_90day"]);assert.match(draft.provider.content,/\{\$unsubscribe_link\}/);assert.match(draft.provider.content,/57 Cheapside/);assert.equal(draft.sendEnabled,false);assert.doesNotMatch(JSON.stringify(draft),/provider-secret-token/);
  assert.doesNotMatch(JSON.stringify(review),/provider-secret-token|group_90day/);
});

test("token-only connection can probe but cannot create a provider draft",()=>{
  const config=parseSharpCutsSenderConfig({NOVA_SHARP_CUTS_SENDER_API_TOKEN:"provider-secret-token"});
  assert.equal(config.configured,true);assert.equal(config.draftConfigured,false);
  assert.throws(()=>buildSenderCampaignDraft({review:{projectId:"sharp-cuts-web",approval:{approveEnabled:true},audience:{verifiedSendableRecipients:1}},config}),error=>error.code==="sender_group_required");
});

test("campaign draft creation requires exact immutable authority and still does not send",async()=>{
  const payload={projectId:"sharp-cuts-web",audienceSnapshotHash:"a".repeat(64),copyHash:"b".repeat(64),provider:{subject:"Review only"}},calls=[];
  const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({data:{id:"campaign_1",status:"DRAFT"}});}});
  await assert.rejects(()=>client.createCampaignDraft(payload),error=>error.code==="sender_campaign_authority_required");assert.equal(calls.length,0);
  const result=await client.createCampaignDraft(payload,{authority:{operation:"create_campaign_draft",projectId:"sharp-cuts-web",audienceSnapshotHash:payload.audienceSnapshotHash,copyHash:payload.copyHash}});
  assert.deepEqual(result,{created:true,campaignId:"campaign_1",status:"DRAFT",sent:false});assert.equal(calls.length,1);
});

test("owner test is one-recipient transactional mail and never uploads a subscriber",async()=>{
  const calls=[],client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({success:true,message:"Email sent",emailId:"owner-test-1"});}});
  await assert.rejects(()=>client.sendOwnerTest(),error=>error.code==="sender_test_authority_required");
  const result=await client.sendOwnerTest({recipient:"sharpcuts.luton@gmail.com"},{authority:{operation:"send_owner_test",projectId:"sharp-cuts-web",recipient:"sharpcuts.luton@gmail.com"}});
  assert.equal(result.accepted,true);assert.equal(result.subscriberUploads,0);assert.equal(calls.length,1);assert.equal(calls[0].url,"https://api.sender.net/v2/message/send");const body=JSON.parse(calls[0].options.body);assert.equal(body.from.email,"info@sharpcuts.uk");assert.equal(body.from.name,"Sharp Cuts");assert.equal(body.to.email,"sharpcuts.luton@gmail.com");assert.doesNotMatch(JSON.stringify(body),/groups|subscribers/);
});


test('campaign inspection keeps 1562 membership intact and reports provider errors rather than assuming readiness',async()=>{
 const calls=[];const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{
  calls.push([url,options.method]);return Response.json(url.endsWith('/groups')?{data:[{id:'group_90day',title:'Sharp Cuts',recipient_count:1562,active_subscribers:1550,unsubscribed_count:10,bounced_count:2}],links:{next:null}}:url.endsWith('/campaigns')?{data:[{id:'draft_1',status:'DRAFT',recipient_count:1562}],links:{next:null}}:{errors:[{title:'Account verification required'}],warnings:[]});
 }});
 const r=await client.inspectCampaignReadiness();assert.equal(r.groups[0].total,1562);assert.equal(r.groups[0].active,1550);assert.equal(r.contactsChanged,0);assert.equal(r.sendPermissionVerified,false);assert.deepEqual(r.campaigns[0].validation.errors,['Account verification required']);assert.ok(calls.every(x=>x[1]==='GET'));
});

test('sent reporting uses provider pagination total and never equates sent with delivered',async()=>{
 const documents={
   '/v2/campaigns/campaign_1':{data:{id:'campaign_1',status:'SENT',sent_time:'2026-11-01 13:00:00',opens:30,clicks:7,bounces_count:2,html:{html_body:'must-not-return'}}},
   '/v2/campaigns/campaign_1/errors':{errors:[{title:'No subscribers selected'}],warnings:[{title:'SPF warning'}]},
   '/v2/campaigns/campaign_1/emails-sent':{data:[{email:'must-not-return@example.invalid'}],meta:{total:1562},links:{next:'page-2'}},
 };
 const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{
   assert.equal(options.method,'GET');
   return Response.json(documents[new URL(url).pathname]);
 }});
 const r=await client.campaignStatus('campaign_1');
 assert.equal(r.status,'SENT');assert.equal(r.sentCount,1562);assert.equal(r.deliveredCount,null);
 assert.deepEqual([r.opens,r.clicks,r.bounces],[30,7,2]);assert.equal(r.sentAt,'2026-11-01 13:00:00');
 assert.equal(r.errors.length,1);assert.equal(r.warnings.length,1);assert.doesNotMatch(JSON.stringify(r),/must-not-return/);
});

test('campaign report refuses details for a different campaign',async()=>{
 const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async()=>Response.json({data:{id:'other_campaign'}})});
 await assert.rejects(()=>client.campaignStatus('campaign_1'),/could not be reconciled/);
});

test('prepared campaign verification rejects copy changes, broader groups, follow-ups and schedules',async()=>{
 const copy={subject:'Reviewed subject',preheader:'Reviewed preview',replyTo:'info@sharpcuts.uk'},html='<p>Reviewed creative</p><a href="{$unsubscribe_link}">Unsubscribe</a>';
 const baseline={id:'draft_1',subject:copy.subject,preheader:copy.preheader,reply_to:copy.replyTo,from:'Sharp Cuts',campaign_groups:['group_90day'],segments:[],status:'DRAFT',schedule_time:null,sent_time:null,auto_followup_active:false,html:{html_content:html},recipient_count:1240,sent_count:0};
 const verify=async patch=>{const calls=[];const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{calls.push(options.method);return Response.json(url.endsWith('/errors')?{errors:[],warnings:[]}:{data:{...baseline,...patch}});}});const result=await client.inspectPreparedCampaign({campaignId:'draft_1',copy,html});assert.ok(calls.every(x=>x==='GET'));return result;};
 assert.equal((await verify({})).ready,true);
 assert.equal((await verify({html:{html_content:html.replace('{$unsubscribe_link}','{{ unsubscribe_link }}')}})).ready,true);
 assert.equal((await verify({html:{html_content:html.replace('{$unsubscribe_link}','https://wrong.example')}})).ready,false);
 for(const patch of [{subject:'Changed'},{html:{html_content:html+'<p>Extra</p>'}},{campaign_groups:['group_90day','unrelated']},{send_to_all:true},{auto_followup_active:true},{schedule_time:'2026-12-01'},{status:'SENT'}])assert.equal((await verify(patch)).ready,false);
});

test('group fingerprint uses actual members while preserving provider restrictions',async()=>{
 const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url)=>{assert.equal(new URL(url).searchParams.get('limit'),'100');return Response.json({data:[{email:'member@example.test',status:{email:'active'},subscriber_tags:[{id:'group_90day'}]},{email:'held@example.test',status:{email:'unsubscribed'},subscriber_tags:[]}],meta:{current_page:1,last_page:1,total:2}});}});
 const r=await client.inspectSuppressionReadiness();assert.equal(r.groupCount,1);assert.equal(r.groupRestricted,0);assert.equal(r.restricted,1);assert.match(r.audienceHash,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(r),/@/);
});

test('exact provider Free footer is recognised but unexpected footer edits fail closed',async()=>{
 const copy={subject:'S',preheader:'P',replyTo:'info@sharpcuts.uk'},html='<html><body>Approved</body></html>';
 const verify=async(content)=>{const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async url=>Response.json(url.endsWith('/errors')?{errors:[],warnings:[]}:{data:{id:'draft_1',subject:'S',preheader:'P',reply_to:copy.replyTo,from:'Sharp Cuts',campaign_groups:['group_90day'],status:'DRAFT',auto_followup_active:false,html:{html_content:content}}})});return client.inspectPreparedCampaign({campaignId:'draft_1',copy,html});};
 const persisted=html.replace('</body></html>',SENDER_FREE_BRANDING+'</body> </html>');
 assert.equal((await verify(persisted)).htmlMatches,true);
 assert.equal((await verify(persisted.replace('https://www.sender.net/?','https://www.sender.net/created-by/email/?'))).htmlMatches,true);
 assert.equal((await verify(persisted.replace('https://www.sender.net/?','https://unexpected.example/?'))).htmlMatches,false);
 assert.equal((await verify(persisted.replace('Powered by Sender.net','Other message'))).htmlMatches,false);
 assert.equal((await verify(persisted.replace('Approved','Changed'))).htmlMatches,false);
});

test('read-only transport diagnostic preserves provider reason/cooldown and never exposes credentials or subscriber data',async()=>{
 const calls=[];const client=createSenderMarketingClient({config:CONFIG,fetchImpl:async(url,options)=>{calls.push({url,method:options.method});return Response.json({success:false,message:'Daily limit reached for private@example.test with provider-secret-token',type:'daily_limit',data:{email:'private@example.test'}},{status:429,headers:{'Retry-After':'120','X-RateLimit-Limit':'100','X-RateLimit-Remaining':'0','X-RateLimit-Reset':'1795278963',Date:'Fri, 20 Nov 2026 16:46:22 GMT'}});}});
 const r=await client.inspectTestTransport();assert.equal(r.httpStatus,429);assert.equal(r.providerResponse.type,'daily_limit');assert.match(r.providerResponse.message,/Daily limit/);assert.equal(r.retryAfter,'120');assert.equal(r.rateLimit['X-RateLimit-Remaining'],0);assert.doesNotMatch(JSON.stringify(r),/private@example|provider-secret-token/);assert.deepEqual(calls,[{url:'https://api.sender.net/v2/groups?limit=1',method:'GET'}]);
 const ok=createSenderMarketingClient({config:CONFIG,fetchImpl:async()=>Response.json({data:[{private:'hidden'}]},{headers:{'X-RateLimit-Remaining':'99'}})});const probe=await ok.inspectTestTransport();assert.equal(probe.httpStatus,200);assert.equal(probe.data,undefined);assert.equal(probe.rateLimit['X-RateLimit-Remaining'],99);
});
