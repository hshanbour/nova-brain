import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWelcomeTest,WELCOME_TEST_RECIPIENT} from '../src/automation/sharp-cuts-welcome-test.js';
import {DEFAULT_WELCOME_COPY,welcomeEmailHtml} from '../src/automation/sharp-cuts-welcome-review.js';
import {createSenderMarketingClient,parseSharpCutsSenderConfig} from '../src/email/sender-marketing.js';
import {continuityToolAllowed} from '../src/identity/continuity-preview.js';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function fixture({connected=true,ready=true,fail=false,clock=()=>new Date(),projects=true,run=true,placementTest=false,approval=null}={}){
 const rows=new Map(),calls=[];
 const storage={getRun:async(id,owner)=>run&&owner==='test-owner'?{conversationId:'normal-chat'}:null,listProjects:async()=>projects?[{id:'sharp-cuts-web'}]:[],getActivity:async(id,owner)=>owner==='test-owner'?rows.get(id):null,appendActivity:async e=>{if(rows.has(e.id))throw Object.assign(Error('duplicate'),{code:'23505'});rows.set(e.id,e);}};
 const service=createWelcomeTest({storage,ownerId:'test-owner',connected,placementTest,clock,welcome:{readTestPreparation:async()=>({copy:DEFAULT_WELCOME_COPY,review:{id:'saved',creativeHash:hash(welcomeEmailHtml(DEFAULT_WELCOME_COPY))},preparation:{provider:{ready,submitted:0}}})},senderClient:{sendWelcomeTest:async input=>{calls.push(input);if(fail)throw (typeof fail==='object'?Object.assign(Error('rejected'),fail):Object.assign(Error('timeout'),{code:'sender_timeout'}));return {accepted:true,status:'submitted',messageId:'synthetic-id',recipient:input.recipient};}}});
 storage.getApproval=async()=>approval;
 return {service,rows,calls};
}
const input={recipient:WELCOME_TEST_RECIPIENT},context={runId:'run-1'};
test('normal Nova approval resumption derives conversation from owner-scoped run; concurrent and later requests send once',async()=>{
 const f=fixture();const r=await Promise.all([f.service.send(input,context),f.service.send(input,context)]);assert.equal(f.calls.length,1);assert.equal(f.rows.size,2);const receipt=await f.service.read();assert.equal(receipt.conversationId,'normal-chat');assert.equal(receipt.delivered,null);assert.equal(receipt.audienceMessages,0);assert.equal(receipt.messageId,'synthetic-id');assert.equal((await f.service.send(input,context)).reused,true);assert.equal(f.calls.length,1);
});
test('wrong recipient, nonconnected environment, foreign workspace, missing run and unsynced draft fail before claim',async()=>{
 for(const opts of [{connected:false},{ready:false},{projects:false},{run:false}]){const f=fixture(opts);await assert.rejects(f.service.send(input,context));assert.equal(f.calls.length,0);assert.equal(f.rows.size,0);}
 const f=fixture();await assert.rejects(f.service.send({recipient:'customer@example.test'},context));assert.equal(f.calls.length,0);
});
test('ambiguous provider result is retained and never automatically retried',async()=>{
 const f=fixture({fail:true});assert.equal((await f.service.send(input,context)).status,'outcome_unconfirmed');assert.equal((await f.service.send(input,context)).retryAllowed,false);assert.equal(f.calls.length,1);
});
test('provider request has one recipient, exact finished creative, no groups/subscribers/campaign sends',async()=>{
 const calls=[],config=parseSharpCutsSenderConfig({NOVA_SHARP_CUTS_SENDER_API_TOKEN:'synthetic'});
 const client=createSenderMarketingClient({config,fetchImpl:async(url,options)=>{calls.push({url,headers:options.headers,body:JSON.parse(options.body)});return Response.json({success:true,emailId:'synthetic-id'});}});
 const html=welcomeEmailHtml(DEFAULT_WELCOME_COPY),args={recipient:WELCOME_TEST_RECIPIENT,subject:'[TEST] Welcome',html,text:'Test'};
 await assert.rejects(client.sendWelcomeTest(args));assert.equal(calls.length,0);
 const receipt=await client.sendWelcomeTest(args,{authority:{operation:'welcome_single_test',projectId:'sharp-cuts-web',campaignId:'J6P5lD',recipient:WELCOME_TEST_RECIPIENT,creativeHash:hash(html),idempotencyKey:'synthetic-once'}});
 assert.equal(receipt.status,'submitted');assert.equal(calls[0].headers['Idempotency-Key'],'synthetic-once');assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.sender.net/v2/message/send');assert.deepEqual(calls[0].body.to,{email:WELCOME_TEST_RECIPIENT,name:'Sharp Cuts owner'});assert.equal(calls[0].body.groups,undefined);assert.equal(calls[0].body.headers['Reply-To'],'info@sharpcuts.uk');assert.doesNotMatch(calls[0].body.html,/Powered by Sender/);assert.match(calls[0].body.html,/<p class="headline"/);assert.match(calls[0].body.html,/logo_hq.jpg/);assert.match(calls[0].body.html,/unsubscribe_preview/);
 assert.equal(continuityToolAllowed({name:'sharp_cuts_welcome_test_send',riskLevel:'HIGH_IMPACT'},{connected:false}),false);assert.equal(continuityToolAllowed({name:'sharp_cuts_welcome_test_send',riskLevel:'HIGH_IMPACT'},{connected:true}),true);assert.equal(continuityToolAllowed({name:'sharp_cuts_campaign_send',riskLevel:'HIGH_IMPACT'},{connected:true}),false);
});

test('confirmed 429 permits bounded approved recovery after cooldown, without erasing receipts',async()=>{
 let now=Date.parse('2026-11-20T16:00:00Z');const f=fixture({clock:()=>new Date(now),fail:{code:'sender_rate_limited',upstreamStatus:429,retryAfterSeconds:600}});
 await f.service.send(input,context);now+=301000;
 await f.service.send(input,{runId:'run-2'});assert.equal(f.calls.length,1);
 now+=300000;await f.service.send(input,context);assert.equal(f.calls.length,1);
 await Promise.all([f.service.send(input,{runId:'run-2'}),f.service.send(input,{runId:'run-3'})]);
 assert.equal(f.calls.length,2);assert.equal(f.rows.size,4);assert.equal((await f.service.read()).attempt,2);
 now+=3600000;await f.service.send(input,{runId:'run-4'});assert.equal(f.calls.length,3);assert.equal((await f.service.read()).attempt,3);assert.equal(f.rows.size,6);now+=3600000;await f.service.send(input,{runId:'run-5'});assert.equal(f.calls.length,3);
});

test('placement test requires reconciled original, sends once across concurrent runs and never retries rejection',async()=>{
 for(const fail of [false,{upstreamStatus:429,retryAfterSeconds:1}]){
  let now=Date.parse('2026-11-20T18:00:00Z');const f=fixture({placementTest:true,fail,clock:()=>new Date(now)});
  await assert.rejects(f.service.send(input,context),/Reconcile/);assert.equal(f.calls.length,0);
  const oldId='welcome-test-'+hash(['test-owner','J6P5lD',WELCOME_TEST_RECIPIENT,'2026-11-20']).slice(0,32)+'-receipt';
  f.rows.set(oldId,{metadata:{receipt:{accepted:true,messageId:'original-message',checkedAt:'2026-11-20T18:00:00Z'}}});
  await assert.rejects(f.service.send(input,context),/cooldown/);now+=301000;
  await Promise.all([f.service.send(input,context),f.service.send(input,{runId:'run-2'})]);
  now+=3600000;await f.service.send(input,{runId:'run-3'});
  assert.equal(f.calls.length,1);assert.equal(f.rows.get(oldId).metadata.receipt.messageId,'original-message');
  assert.match(f.calls[0].subject,/^\[TEST 2\]/);assert.match(f.calls[0].text,/Book via WhatsApp/);assert.match(f.calls[0].text,/Unsubscribe preview/);
  assert.equal((await f.service.read()).inboxPlacement,'unknown');
 }
});

test('plan restriction cannot be retried after short header or next-day deadline; other 429 respects body/reset',async()=>{
 for(const type of ['plan','rate_limit']){
  let now=Date.parse('2026-11-20T17:17:40Z');const f=fixture({clock:()=>new Date(now),fail:{upstreamStatus:429,retryAfterSeconds:96,providerResponse:{type,message:'Rate limit exceeded. Retry after 2026-11-21T17:04:51Z.'},rateLimit:{'X-RateLimit-Reset':1795280691}}});
  await f.service.send(input,context);now+=3600000;await f.service.send(input,{runId:'run-2'});assert.equal(f.calls.length,1);
  now=Date.parse('2026-11-21T18:00:00Z');await f.service.send(input,{runId:'run-3'});assert.equal(f.calls.length,type==='plan'?1:2);
 }
});

test('renewed placement approval permits one recovery only; accepted, ambiguous, rejected and claimed outcomes never resend',async()=>{
 const oldId='welcome-test-'+hash(['test-owner','J6P5lD',WELCOME_TEST_RECIPIENT,'2026-11-20']).slice(0,32);
 const approved={ownerId:'test-owner',status:'approved',tool:'sharp_cuts_welcome_placement_test',runId:'run-new',arguments:input,createdAt:'2026-12-05T12:00:00Z'};
 for(const fail of [false,true,{upstreamStatus:429,providerResponse:{type:'plan'}}]){
  const f=fixture({placementTest:true,fail,clock:()=>new Date('2026-12-05T13:00:00Z'),approval:approved});
  f.rows.set(oldId+'-receipt',{metadata:{receipt:{accepted:true,messageId:'original',checkedAt:'2026-11-20T16:59:13Z'}}});
  const historical={status:'rejected',accepted:false,upstreamStatus:429,messageId:null,checkedAt:'2026-11-20T17:17:40Z',providerResponse:{type:'plan',message:'Retry after 2026-11-21T17:04:51Z.'}};
  f.rows.set(oldId+'-placement-review-receipt',{metadata:{receipt:historical}});
  const ctx={runId:'run-new',approvalId:'approval-new'};
  await Promise.all([f.service.send(input,ctx),f.service.send(input,ctx)]);
  assert.equal(f.calls.length,1);
  const receipt=await f.service.read();assert.equal(receipt.authorization,'owner_placement_acceptance_20261205');assert.ok(receipt.elapsedMs>=0);assert.equal(receipt.startedAt,'2026-12-05T13:00:00.000Z');
  await f.service.send(input,ctx);assert.equal(f.calls.length,1);
  assert.deepEqual(f.rows.get(oldId+'-placement-review-receipt').metadata.receipt,historical);
  f.rows.delete(receipt.attemptId+'-receipt');
  assert.equal((await f.service.send(input,ctx)).status,'outcome_unconfirmed');assert.equal(f.calls.length,1);
 }
});

test('historical placement rejection is not reopened without exact renewed owner approval',async()=>{
 const oldId='welcome-test-'+hash(['test-owner','J6P5lD',WELCOME_TEST_RECIPIENT,'2026-11-20']).slice(0,32);
 const good={ownerId:'test-owner',status:'approved',tool:'sharp_cuts_welcome_placement_test',runId:'run-new',arguments:input,createdAt:'2026-12-05T12:00:00Z'};
 for(const change of [{ownerId:'other'},{status:'pending'},{runId:'old-run'},{createdAt:'2026-11-20T17:00:00Z'},{arguments:{recipient:'other@example.test'}},{tool:'sharp_cuts_campaign_send'}]){
  const f=fixture({placementTest:true,approval:{...good,...change},clock:()=>new Date('2026-12-05T13:00:00Z')});
  f.rows.set(oldId+'-placement-review-receipt',{metadata:{receipt:{status:'rejected',accepted:false,upstreamStatus:429,checkedAt:'2026-11-20T17:17:40Z',providerResponse:{type:'plan'}}}});
  assert.equal((await f.service.send(input,{runId:'run-new',approvalId:'approval'})).reused,true);assert.equal(f.calls.length,0);
 }
});
