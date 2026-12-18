import test from "node:test";
import assert from "node:assert/strict";
import {readConfig} from "../src/config/env.js";
import {createInMemoryStorage} from "../src/storage/in-memory-storage.js";
import {createSharpCutsWhatsAppCoexistenceService} from "../src/whatsapp/sharp-cuts-coexistence.js";
import {createPersistentLocalWorker} from "../src/autonomy/persistent-local-worker.js";
import {createProjectAutomationControls} from "../src/automation/project-automation-controls.js";
import {createAgent} from '../src/agent/agent.js';
import {createToolRegistry} from '../src/tools/tool-registry.js';
import {receiptHash,reconcileDeliveryEvidence} from '../src/whatsapp/delivery-evidence.js';

test('early callback survives missing submission binding; reconciliation has no provider call',async()=>{
  const {storage,service,calls}=await fixture(),sid='wamid.early-receipt',gs='gs-early-receipt-123';
  await service.receive(payload('Synthetic early callback',sid),'Bearer '+TOKEN);
  await storage.claimWhatsAppOutbound({ownerId:OWNER,inboundSid:sid,bodyHash:'a'.repeat(64)});
  const event=payload();const value=event.entry[0].changes[0].value;delete value.messages;
  value.statuses=[{id:'wamid.meta-early',gs_id:gs,status:'delivered'}];
  await service.receive(event,'Bearer '+TOKEN);
  await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.listActivity(OWNER)).filter(e=>e.action==='sharp_cuts_whatsapp_provider_receipt').length,1);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'sending');
  const bound=await storage.updateWhatsAppOutbound(sid,OWNER,{status:'submitted',providerMessageSid:gs});
  assert.equal((await reconcileDeliveryEvidence(storage,OWNER,bound)).status,'delivered');
  const review=await service.deliveryReview();assert.equal(review.records[0].providerEvidence[0].status,'delivered');
  assert.equal(review.records[0].ownerConfirmedReceipt,false);assert.equal(calls.length,0);
  assert.doesNotMatch(JSON.stringify(await storage.listActivity(OWNER)),/wamid.meta-early|447700900111/);
  assert.deepEqual(await storage.listProjectWhatsAppOutbound('other-owner','whatsapp_sharp-cuts-web_'),[]);
  await assert.rejects(service.reconcileDelivery({recordRef:'0'.repeat(64)}),e=>e.statusCode===404);
});

test('human confirmation is separate and cannot reconcile provider status; stronger receipt is monotonic',async()=>{
  const {storage,service,calls}=await fixture(),sid='wamid.confirmed-receipt',gs='gs-confirmed-receipt-123';
  await service.receive(payload('Synthetic confirmation',sid),'Bearer '+TOKEN);
  await storage.claimWhatsAppOutbound({ownerId:OWNER,inboundSid:sid,bodyHash:'b'.repeat(64)});
  await storage.updateWhatsAppOutbound(sid,OWNER,{status:'submitted',providerMessageSid:gs});
  await storage.appendActivity({id:`wa-owner-receipt-${receiptHash(`${OWNER}:${gs}`)}`,ownerId:OWNER,projectId:'sharp-cuts-web',action:'sharp_cuts_whatsapp_owner_receipt_confirmed',status:'completed',summary:'Synthetic owner confirmation.',metadata:{}});
  let review=await service.deliveryReview();assert.equal(review.records[0].ownerConfirmedReceipt,true);
  assert.equal((await service.reconcileDelivery({recordRef:review.records[0].recordRef})).providerStatus,'submitted');
  const event=payload(),value=event.entry[0].changes[0].value;delete value.messages;
  value.statuses=[{id:'wamid.meta-confirm',gs_id:gs,status:'failed'}];await service.receive(event,'Bearer '+TOKEN);
  value.statuses[0].status='delivered';await service.receive(event,'Bearer '+TOKEN);
  value.statuses[0].status='failed';await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'delivered');
  value.statuses[0].status='read';await service.receive(event,'Bearer '+TOKEN);
  value.statuses[0].status='sent';await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'read');assert.equal(calls.length,0);
});

test('untrusted callback cannot retain evidence; failed persistence requests retry before state changes',async()=>{
  const {storage,service}=await fixture(),sid='wamid.receipt-retry',gs='gs-receipt-retry-123';
  await service.receive(payload('Synthetic retry',sid),'Bearer '+TOKEN);
  await storage.claimWhatsAppOutbound({ownerId:OWNER,inboundSid:sid,bodyHash:'c'.repeat(64)});
  await storage.updateWhatsAppOutbound(sid,OWNER,{status:'submitted',providerMessageSid:gs});
  const event=payload(),value=event.entry[0].changes[0].value;delete value.messages;value.statuses=[{id:'wamid.retry-meta',gs_id:gs,status:'delivered'}];
  await assert.rejects(service.receive(event,'Bearer wrong'));
  assert.equal((await storage.listActivity(OWNER)).filter(e=>e.action==='sharp_cuts_whatsapp_provider_receipt').length,0);
  const failing=createSharpCutsWhatsAppCoexistenceService({config:readConfig(ENV),ownerId:OWNER,storage:{...storage,appendActivity:async()=>{throw Error('storage unavailable');}},novaTurn:async()=>{throw Error('unexpected');}});
  await assert.rejects(failing.receive(event,'Bearer '+TOKEN),/storage unavailable/);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'submitted');
  await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'delivered');
});

test('actual Brain produces a scoped WhatsApp draft and receipt without private owner context or send',async()=>{
 const storage=createInMemoryStorage();await storage.initialize({owner:{id:OWNER,facts:{secret:'PRIVATE OWNER FACT'},preferences:{}},projects:[{id:'sharp-cuts-web',name:'Sharp Cuts'},{id:'private',name:'PRIVATE PROJECT'}]});
 let inputSeen,sends=0;const agent=createAgent({storage,ownerId:OWNER,toolRegistry:createToolRegistry(),modelProvider:{name:'synthetic',async generate(input){inputSeen=input;return{type:'final',message:'Use the official Sharp Cuts team booking page.'};}}});
 const service=createSharpCutsWhatsAppCoexistenceService({config:readConfig(ENV),storage,ownerId:OWNER,automationControls:{async allows(){return true;}},novaTurn:input=>agent.run(input),fetchImpl:async()=>{sends++;throw Error('Forbidden send');}});
 await service.receive(payload('Where can I book?','wamid.synthetic-brain-123'),`Bearer ${TOKEN}`);const result=await service.processNext();
 assert.equal(result.sent,false);assert.equal(result.status,'awaiting_owner_review');assert.equal(sends,0);assert.deepEqual(inputSeen.tools,[]);assert.doesNotMatch(JSON.stringify(inputSeen),/PRIVATE OWNER FACT|PRIVATE PROJECT/);assert.match(JSON.stringify(inputSeen),/fresha/);
 const runs=await storage.listRuns(OWNER);assert.equal(runs[0].projectId,'sharp-cuts-web');assert.ok(runs[0].id);
});

test('actual worker tick holds a paused backlog and processes only an isolated fresh draft with no provider request',async()=>{
  const storage=createInMemoryStorage();await storage.initialize({owner:{id:OWNER},projects:[{id:'sharp-cuts-web',name:'Sharp Cuts'}]});
  const controls=createProjectAutomationControls({storage,ownerId:OWNER});let modelCalls=0,providerCalls=0;
  const service=createSharpCutsWhatsAppCoexistenceService({config:readConfig(ENV),storage,ownerId:OWNER,automationControls:controls,
    fetchImpl:async()=>{providerCalls++;throw Error('No network allowed');},
    novaTurn:async input=>{modelCalls++;await storage.appendMessage({id:input.assistantMessageId,ownerId:OWNER,conversationId:input.conversationId,role:'assistant',content:'Synthetic safe draft.'});return{id:input.assistantMessageId,message:'Synthetic safe draft.'};}});
  await service.receive(payload('Synthetic booking enquiry','wamid.synthetic-held-123'),`Bearer ${TOKEN}`);
  const worker=createPersistentLocalWorker({registry:{},branch:'codex/combined-nova-preview-d5b5-c5bd',client:{async request(path){
    if(path==='/api/admin/worker/auto-dispatch/next')return{dispatched:false,channelPolling:['sharp_cuts_whatsapp']};
    if(path==='/api/admin/worker/sharp-cuts/whatsapp/tick')return service.processNext({workerId:'synthetic-current-worker'});
    throw Error('Unexpected path '+path);
  }}});
  const before=await storage.getWhatsAppInbound('wamid.synthetic-held-123',OWNER);
  await worker.runOnce();assert.equal(modelCalls,0);assert.equal(providerCalls,0);
  assert.deepEqual(await storage.getWhatsAppInbound('wamid.synthetic-held-123',OWNER),before,'pause does not claim or mutate queued records');
  // Separate empty fixture, not replay of the held record.
  const fresh=await fixture();await fresh.service.receive(payload('Fresh synthetic enquiry','wamid.synthetic-fresh-123'),`Bearer ${TOKEN}`);
  const freshWorker=createPersistentLocalWorker({registry:{},branch:'codex/combined-nova-preview-d5b5-c5bd',client:{async request(path){
    if(path==='/api/admin/worker/auto-dispatch/next')return{dispatched:false,channelPolling:['sharp_cuts_whatsapp']};
    if(path==='/api/admin/worker/sharp-cuts/whatsapp/tick')return fresh.service.processNext({workerId:'fresh-synthetic-worker'});
    throw Error('Unexpected path');
  }}});
  await freshWorker.runOnce();assert.equal((await fresh.storage.getWhatsAppInbound('wamid.synthetic-fresh-123',OWNER)).status,'awaiting_owner_review');
  assert.equal((await storage.getWhatsAppInbound('wamid.synthetic-held-123',OWNER)).status,before.status);
  assert.equal(providerCalls,0);assert.equal(fresh.calls.length,1);
});

test('execution hold defaults closed and pausing during generation prevents outbound even in owner-test mode',async()=>{
  for(const mode of ['missing_controls','execution_held','pause_during_generation']){
    const storage=createInMemoryStorage();await storage.initialize({owner:{id:OWNER},projects:[{id:'sharp-cuts-web',name:'Sharp Cuts'}]});let allowed=true,generated=0,sends=0;
    const config=readConfig({...ENV,NOVA_SHARP_CUTS_WHATSAPP_MODE:'owner_test',NOVA_SHARP_CUTS_WHATSAPP_TEST_RECIPIENTS:'+447700900111',NOVA_SHARP_CUTS_WHATSAPP_OUTBOUND_ENABLED:'true',NOVA_SHARP_CUTS_WHATSAPP_EXECUTION_ENABLED:mode==='execution_held'?undefined:'true'});
    const service=createSharpCutsWhatsAppCoexistenceService({config,storage,ownerId:OWNER,automationControls:mode==='missing_controls'?null:{async allows(){return allowed;}},fetchImpl:async()=>{sends++;throw Error('No network allowed');},novaTurn:async input=>{generated++;allowed=false;return{id:input.assistantMessageId,message:'Synthetic reply'};}});
    await service.receive(payload(),`Bearer ${TOKEN}`);
    let selection={};
    if(mode==='pause_during_generation'){
      const [record]=(await service.reviewHeld()).records;
      const review=await service.prepareHeldDraft({recordRef:record.recordRef});
      selection={recordRef:record.recordRef,approvedReplyHash:review.replyHash};
    }
    const result=await service.processNext(selection);assert.equal(sends,0);assert.equal(result.sent,false);
    assert.equal(generated,mode==='pause_during_generation'?1:0);
    assert.equal((await service.status()).sendEnabled,false);
  }
  const config=readConfig({...ENV,NOVA_SHARP_CUTS_WHATSAPP_MODE:'owner_test',NOVA_SHARP_CUTS_WHATSAPP_TEST_RECIPIENTS:'+447700900111'});
  assert.equal(config.sharpCutsWhatsApp.sendEnabled,false,'owner_test alone is not permission to send');
});

const OWNER="owner-1",TOKEN="w".repeat(40),ENV={
  NOVA_SHARP_CUTS_WHATSAPP_PROVIDER:"gupshup_coexistence",
  NOVA_SHARP_CUTS_WHATSAPP_NUMBER:"+441582510565",
  NOVA_SHARP_CUTS_WHATSAPP_PROJECT_ID:"sharp-cuts-web",
  NOVA_SHARP_CUTS_WHATSAPP_PUBLIC_BASE_URL:"https://preview.example",
  NOVA_SHARP_CUTS_WHATSAPP_PHONE_NUMBER_ID:"123456789012345",
  NOVA_SHARP_CUTS_WHATSAPP_APP_ID:"4005ef9e-581e-41f4-9b04-e0797e0463d2",
  NOVA_SHARP_CUTS_WHATSAPP_APP_NAME:"SharpCutsNova",
  NOVA_SHARP_CUTS_WHATSAPP_API_KEY:"api-"+"a".repeat(32),
  NOVA_SHARP_CUTS_WHATSAPP_WEBHOOK_TOKEN:TOKEN,
  NOVA_SHARP_CUTS_WHATSAPP_IDENTITY_KEY:Buffer.alloc(32,8).toString("base64"),
  NOVA_SHARP_CUTS_WHATSAPP_EXECUTION_ENABLED:"true",
  NOVA_SHARP_CUTS_WHATSAPP_MODE:"draft_only",
};
const payload=(body="Can I book a haircut?",id="wamid.test-123456789")=>({gs_app_id:ENV.NOVA_SHARP_CUTS_WHATSAPP_APP_ID,object:"whatsapp_business_account",entry:[{id:"waba",changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{display_phone_number:"441582510565",phone_number_id:ENV.NOVA_SHARP_CUTS_WHATSAPP_PHONE_NUMBER_ID},contacts:[{wa_id:"447700900111"}],messages:[{from:"447700900111",id,timestamp:"1793450000",type:"text",text:{body}}]}}]}]});

async function fixture(){
  const storage=createInMemoryStorage();await storage.initialize({owner:{id:OWNER,fullName:"Owner",preferences:{},facts:{}},projects:[{id:"sharp-cuts-web",name:"Sharp Cuts",description:""}],memories:[]});
  const calls=[],service=createSharpCutsWhatsAppCoexistenceService({automationControls:{async allows(){return true;}},config:readConfig(ENV),storage,ownerId:OWNER,async novaTurn(input){calls.push(input);await storage.appendMessage({id:input.assistantMessageId,conversationId:input.conversationId,ownerId:OWNER,role:"assistant",content:"You can book through the verified Sharp Cuts Fresha page."});return{id:input.assistantMessageId,runId:"run-wa",message:"You can book through the verified Sharp Cuts Fresha page."};},logger:{error(){}}});
  return{storage,service,calls};
}

test("Sharp Cuts Coexistence config is disabled by default and all-or-none",()=>{
  const disabled=readConfig({}).sharpCutsWhatsApp;assert.equal(disabled.configured,false);assert.equal(disabled.number,"+441582510565");assert.equal(disabled.sendEnabled,false);
  assert.throws(()=>readConfig({NOVA_SHARP_CUTS_WHATSAPP_PROVIDER:"gupshup_coexistence"}),/all eight/i);
  const configured=readConfig(ENV).sharpCutsWhatsApp;assert.equal(configured.configured,true);assert.equal(configured.mode,"draft_only");assert.equal(configured.sendEnabled,false);
  assert.throws(()=>readConfig({...ENV,NOVA_SHARP_CUTS_WHATSAPP_NUMBER:"+447700900999"}),/verified Sharp Cuts number/);
});

test("authenticated inbound messages produce project-scoped owner-review drafts without sending",async()=>{
  const{storage,service,calls}=await fixture();
  await assert.rejects(()=>service.receive(payload(),"Bearer wrong"),error=>error.code==="sharp_cuts_whatsapp_webhook_unauthorized");
  const accepted=await service.receive(payload(),`Bearer ${TOKEN}`);assert.equal(accepted.queued,1);
  const processed=await service.processNext({workerId:"worker-test"});assert.equal(processed.status,"awaiting_owner_review");assert.equal(processed.sent,false);assert.match(processed.conversationId,/^whatsapp_sharp-cuts-web_/);
  assert.equal(calls.length,1);assert.equal(calls[0].context.projectId,"sharp-cuts-web");assert.equal(calls[0].context.externalActionsAllowed,false);assert.equal(calls[0].context.verifiedBusinessProfile.bookingSystem,"Fresha");
  const inbound=await storage.getWhatsAppInbound("wamid.test-123456789",OWNER);assert.equal(inbound.status,"awaiting_owner_review");assert.doesNotMatch(JSON.stringify(await storage.listActivity(OWNER,{projectId:"sharp-cuts-web",limit:20})),/447700900111/);
});

test("authenticated Gupshup URL-validation probe is accepted without weakening event identity checks",async()=>{
  const{service}=await fixture(),probe={gs_app_id:ENV.NOVA_SHARP_CUTS_WHATSAPP_APP_ID,entry:[{changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:"provider-validation"}}}]}]};
  assert.deepEqual(await service.receive(probe,{sourceIp:"34.202.224.208"}),{accepted:true,queued:0,duplicates:0,ignored:0,echoes:0,verification:true,acknowledgedOnly:true});
  await assert.rejects(()=>service.receive(probe,{sourceIp:"203.0.113.10"}),error=>error.code==="sharp_cuts_whatsapp_webhook_unauthorized");
  const platformProbe={entry:[{changes:[{field:"platform-event",value:{type:"connectivity-check"}}]}]};
  assert.equal((await service.receive(platformProbe,{sourceIp:"34.202.224.208"})).acknowledgedOnly,true);
  const mixed=payload("New enquiry","wamid.mixed.callback");
  mixed.entry[0].changes.unshift(platformProbe.entry[0].changes[0]);
  assert.equal((await service.receive(mixed,{sourceIp:"34.202.224.208"})).queued,1);
  const mockMessage={gs_app_id:ENV.NOVA_SHARP_CUTS_WHATSAPP_APP_ID,entry:[{changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:"provider-validation"},messages:[{id:"wamid.provider-validation",from:"447700900111",type:"text",text:{body:"probe"}}]}}]}]};
  const ignored=await service.receive(mockMessage,{sourceIp:"34.202.224.208"});assert.equal(ignored.queued,0);assert.equal(ignored.ignored,1);assert.equal(ignored.acknowledgedOnly,true);
  await assert.rejects(()=>service.receive(mockMessage,`Bearer ${TOKEN}`),error=>error.code==="sharp_cuts_whatsapp_target_mismatch");
});

test("Sharp Cuts worker cannot claim another WhatsApp project's queued message",async()=>{
  const{storage,service}=await fixture();
  await storage.claimWhatsAppInbound({messageSid:"SM"+"1".repeat(32),ownerId:OWNER,conversationId:"whatsapp_other_project",contactId:"other",contactCiphertext:"opaque",bodyHash:"b".repeat(64)});
  assert.deepEqual(await service.processNext({workerId:"worker-test"}),{worked:false});
});

test("STOP is captured without AI generation or outbound send",async()=>{
  const{storage,service,calls}=await fixture();await service.receive(payload("STOP","wamid.stop-123456789"),`Bearer ${TOKEN}`);
  const processed=await service.processNext({workerId:"worker-test"});assert.equal(processed.status,"opt_out_received");assert.equal(calls.length,0);assert.equal((await storage.getWhatsAppInbound("wamid.stop-123456789",OWNER)).status,"opt_out_received");
});

test("Business App echo is monitored without exposing message contents",async()=>{
  const{storage,service}=await fixture(),echoPayload={gs_app_id:ENV.NOVA_SHARP_CUTS_WHATSAPP_APP_ID,entry:[{changes:[{field:"smb_message_echoes",value:{messaging_product:"whatsapp",metadata:{phone_number_id:ENV.NOVA_SHARP_CUTS_WHATSAPP_PHONE_NUMBER_ID},message_echoes:[{id:"wamid.echo-123456789",from:"441582510565",to:"447700900111",type:"text",text:{body:"private staff reply"}}]}}]}]};
  const result=await service.receive(echoPayload,`Bearer ${TOKEN}`);assert.equal(result.echoes,1);const activity=await storage.listActivity(OWNER,{projectId:"sharp-cuts-web",limit:20});assert.doesNotMatch(JSON.stringify(activity),/private staff reply|447700900111/);
});

test("owner test sends only to the exact allowlisted number and records the provider result",async()=>{
  const sent=[];const storage=createInMemoryStorage();await storage.initialize({owner:{id:OWNER,fullName:"Owner",preferences:{},facts:{}},projects:[{id:"sharp-cuts-web",name:"Sharp Cuts",description:""}],memories:[]});
  const config=readConfig({...ENV,NOVA_SHARP_CUTS_WHATSAPP_OUTBOUND_ENABLED:"true",NOVA_SHARP_CUTS_WHATSAPP_MODE:"owner_test",NOVA_SHARP_CUTS_WHATSAPP_TEST_RECIPIENTS:"+447700900111"});
  const service=createSharpCutsWhatsAppCoexistenceService({automationControls:{async allows(){return true;}},config,storage,ownerId:OWNER,fetchImpl:async(url,options)=>{sent.push({url,options});return{ok:true,status:200,async json(){return{status:"submitted",messageId:"gs-test-message-123"};}};},async novaTurn(input){await storage.appendMessage({id:input.assistantMessageId,conversationId:input.conversationId,ownerId:OWNER,role:"assistant",content:"Book securely through the Sharp Cuts Fresha page."});return{id:input.assistantMessageId,runId:"run-owner-test",message:"Book securely through the Sharp Cuts Fresha page."};},logger:{error(){}}});
  await service.receive(payload("A held message","wamid.historical-owner-test"),{sourceIp:"34.202.224.208"});
  await service.receive(payload(),{sourceIp:"34.202.224.208"});
  assert.equal((await service.processNext({workerId:"worker-owner-test"})).reason,'specific_reply_approval_required');
  const [held,selected]=(await service.reviewHeld()).records;
  const review=await service.prepareHeldDraft({recordRef:selected.recordRef});
  const permitted={workerId:"worker-owner-test",recordRef:selected.recordRef,approvedReplyHash:review.replyHash};
  assert.equal((await service.processNext({...permitted,approvedReplyHash:'a'.repeat(64)})).reason,'reviewed_reply_changed_or_missing');
  const result=await service.processNext(permitted);
  assert.equal(result.providerStatus,"submitted");assert.equal(result.delivered,false);
  assert.equal(result.status,"replied");assert.equal(result.sent,true);assert.equal(sent.length,1);assert.equal(sent[0].url,"https://api.gupshup.io/wa/api/v1/msg");
  assert.equal(JSON.parse(new URLSearchParams(sent[0].options.body).get('message')).text,review.draft);
  assert.equal(sent[0].options.headers.apikey,ENV.NOVA_SHARP_CUTS_WHATSAPP_API_KEY);assert.doesNotMatch(JSON.stringify(await storage.listActivity(OWNER,{projectId:"sharp-cuts-web",limit:20})),/447700900111/);
  assert.equal((await service.reviewHeld()).records.find(item=>item.recordRef===held.recordRef).attemptCount,0);
});

test('V3 delivery events match the Gupshup submission receipt, not the Meta wamid',async()=>{
  const {storage,service}=await fixture(),sid='wamid.delivery-input',gs='gs-delivery-receipt-123';
  await service.receive(payload('Synthetic delivery fixture',sid),'Bearer '+TOKEN);
  await storage.claimWhatsAppOutbound({ownerId:OWNER,inboundSid:sid,bodyHash:'a'.repeat(64)});
  await storage.updateWhatsAppOutbound(sid,OWNER,{status:'submitted',providerMessageSid:gs});
  const event=payload();const value=event.entry[0].changes[0].value;
  delete value.messages;delete value.contacts;
  value.statuses=[{id:'wamid.different-meta-id',gs_id:gs,status:'delivered'}];
  const wrongApp=structuredClone(event);wrongApp.gs_app_id='another-app';
  await assert.rejects(service.receive(wrongApp,'Bearer '+TOKEN),error=>error.code==='sharp_cuts_whatsapp_app_mismatch');
  const wrongPhone=structuredClone(event);wrongPhone.entry[0].changes[0].value.metadata.phone_number_id='unrelated';
  await assert.rejects(service.receive(wrongPhone,'Bearer '+TOKEN),error=>error.code==='sharp_cuts_whatsapp_target_mismatch');
  await assert.rejects(service.receive(event,'Bearer wrong'),error=>error.code==='sharp_cuts_whatsapp_webhook_unauthorized');
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'submitted');
  await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'delivered');
  value.statuses[0].status='sent';await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'delivered','late sent cannot regress delivered');
  value.statuses=[{id:gs,gs_id:'gs-unrelated-receipt',status:'read'}];
  await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'delivered','gs_id must not fall back to another id');
  value.statuses=[{id:gs,status:'read'}];await service.receive(event,'Bearer '+TOKEN);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'read','legacy id remains supported');
  assert.equal(await storage.getWhatsAppOutbound(sid,'different-owner'),null);
});

test("persistent worker polls the isolated Sharp Cuts WhatsApp queue",async()=>{
  const paths=[],worker=createPersistentLocalWorker({registry:{},branch:"codex/combined-nova-preview-d5b5-c5bd",client:Object.freeze({async request(path){paths.push(path);if(path==="/api/admin/worker/auto-dispatch/next")return{dispatched:false,channelPolling:["sharp_cuts_whatsapp"]};if(path==="/api/admin/worker/sharp-cuts/whatsapp/tick")return{worked:true,status:"awaiting_owner_review"};throw new Error("unexpected");}})}),result=await worker.runOnce();
  assert.equal(result.stepType,"sharp_cuts_whatsapp_inbound");assert.deepEqual(paths,["/api/admin/worker/auto-dispatch/next","/api/admin/worker/sharp-cuts/whatsapp/tick"]);
});

test('an unupgraded database cannot lease a Sharp Cuts record or call a provider',async()=>{
  let claims=0;
  const storage={provider:'postgres',async supportsSharpCutsWhatsAppReview(){return false;},async claimNextWhatsAppInbound(){claims++;}};
  const service=createSharpCutsWhatsAppCoexistenceService({config:readConfig(ENV),ownerId:OWNER,storage,
    automationControls:{async allows(){return true;}},novaTurn:async()=>{throw Error('unexpected');},fetchImpl:async()=>{throw Error('unexpected');}});
  assert.deepEqual(await service.processNext(),{worked:false,reason:'whatsapp_review_migration_required',sent:false});
  assert.equal(claims,0);
});

test('provider binding inspection uses the read-only app endpoint and never returns account contacts',async()=>{
  const config=readConfig(ENV),requests=[];
  let response={ok:true,status:200,json:async()=>({status:'success',business:{id:config.sharpCutsWhatsApp.appId,email:'private@example.test'}})};
  const service=createSharpCutsWhatsAppCoexistenceService({config,ownerId:OWNER,storage:createInMemoryStorage(),novaTurn:async()=>{throw Error('unexpected');},
    fetchImpl:async(url,options)=>{requests.push({url,method:options.method});return response;}});
  assert.deepEqual(await service.verifyProviderBinding(),{verified:true,httpStatus:200,appId:config.sharpCutsWhatsApp.appId,reason:'configured_app_confirmed'});
  assert.equal(requests[0].url,`https://api.gupshup.io/wa/app/${config.sharpCutsWhatsApp.appId}/business`);
  assert.equal(requests[0].method,'GET');
  response={ok:true,status:200,json:async()=>({status:'success',business:{id:'unrelated-app'}})};
  assert.equal((await service.verifyProviderBinding()).reason,'app_identity_mismatch');
  response={ok:false,status:401};
  assert.deepEqual(await service.verifyProviderBinding(),{verified:false,httpStatus:401,reason:'provider_http_error'});
});


test('held reply review reuses Brain drafting without claiming, decrypting, sending or altering backlog',async()=>{
 const {storage,service,calls}=await fixture();const sid='wamid.review-held-test';
 await service.receive(payload('Where can I book?',sid),'Bearer '+TOKEN);
 const before=await storage.getWhatsAppInbound(sid,OWNER),inbox=await service.reviewHeld();
 assert.equal(inbox.records.length,1);assert.doesNotMatch(JSON.stringify(inbox),/447700900111|contactCiphertext/);
 const first=await service.prepareHeldDraft({recordRef:inbox.records[0].recordRef});assert.equal(first.sent,false);assert.equal(first.queueUnchanged,true);assert.equal(calls.length,1);
 assert.equal(calls[0].context.channel,'whatsapp');assert.equal(calls[0].context.externalActionsAllowed,false);assert.equal(calls[0].context.projectId,'sharp-cuts-web');
 assert.deepEqual(await storage.getWhatsAppInbound(sid,OWNER),before);
 const repeat=await service.prepareHeldDraft({recordRef:inbox.records[0].recordRef});assert.equal(repeat.duplicate,true);assert.equal(calls.length,1);
 await assert.rejects(service.prepareHeldDraft({recordRef:'0'.repeat(64)}));
});


test('deployed processing check exercises a fresh queue record and preserves every held record',async()=>{
 const f=await fixture();await f.service.receive(payload('Held original','wamid.historical-held-123'), 'Bearer '+TOKEN);
 const before=await f.service.reviewHeld();const result=await f.service.processingCheck();
 assert.equal(result.status,'awaiting_owner_review');assert.equal(result.attemptCount,1);assert.equal(result.sent,false);assert.equal(result.providerCalls,0);assert.equal(result.backlogUnchanged,true);assert.equal(result.liveWebhookTest,false);assert.equal(result.windowsDispatchTest,false);assert.ok(result.draft);
 assert.deepEqual(await f.service.reviewHeld(),before);
});

test('uncertain outbound receipts require reconciliation and cannot report a reply or retry',async()=>{
  const {storage,service:input}=await fixture();
  const sid='wamid.uncertain-receipt';await input.receive(payload('Book?',sid),'Bearer '+TOKEN);
  const [record]=(await input.reviewHeld()).records;const review=await input.prepareHeldDraft({recordRef:record.recordRef});
  await storage.claimWhatsAppOutbound({ownerId:OWNER,inboundSid:sid,bodyHash:review.replyHash});
  await storage.updateWhatsAppOutbound(sid,OWNER,{status:'uncertain',errorCode:'network_error'});
  let sends=0;const service=createSharpCutsWhatsAppCoexistenceService({ownerId:OWNER,storage,automationControls:{async allows(){return true;}},config:readConfig({...ENV,NOVA_SHARP_CUTS_WHATSAPP_OUTBOUND_ENABLED:'true',NOVA_SHARP_CUTS_WHATSAPP_MODE:'owner_test',NOVA_SHARP_CUTS_WHATSAPP_TEST_RECIPIENTS:'+447700900111'}),novaTurn:async()=>assert.fail('must reuse approved copy'),fetchImpl:async()=>{sends++;throw Error('unexpected send');},logger:{error(){}}});
  const result=await service.processNext({recordRef:record.recordRef,approvedReplyHash:review.replyHash});
  assert.equal(result.errorCode,'sharp_cuts_whatsapp_reconcile_required');assert.equal(result.status,'failed');assert.equal(sends,0);
  assert.equal((await storage.getWhatsAppOutbound(sid,OWNER)).status,'uncertain');assert.equal((await storage.getWhatsAppInbound(sid,OWNER)).status,'failed');
});

test('redelivery repairs interrupted receipt and the generic worker cannot claim a Sharp Cuts record',async()=>{
  const f=await fixture();const original=f.storage.claimWhatsAppInbound.bind(f.storage);let first=true;
  const storage={...f.storage,claimWhatsAppInbound:async input=>{if(first){first=false;throw Error('database interrupted');}return original(input);}};
  const service=createSharpCutsWhatsAppCoexistenceService({config:readConfig(ENV),ownerId:OWNER,storage,automationControls:{async allows(){return true;}},novaTurn:async()=>assert.fail()});
  await assert.rejects(service.receive(payload(),'Bearer '+TOKEN),/database interrupted/);
  assert.equal((await service.receive(payload(),'Bearer '+TOKEN)).queued,1);
  assert.equal((await service.receive(payload(),'Bearer '+TOKEN)).duplicates,1);
  const record=await storage.getWhatsAppInbound('wamid.test-123456789',OWNER);
  assert.equal((await storage.listMessages(record.conversationId,OWNER)).length,1);
  assert.equal(await storage.claimNextWhatsAppInbound({ownerId:OWNER,workerId:'generic',leaseMs:1000}),null);
});

test('read-only intake review counts all recent records, paginates beyond twenty and never leases or sends',async()=>{
 const {storage,service,calls}=await fixture();
 for(let i=0;i<25;i++)await service.receive(payload('Synthetic booking request '+i,'wamid.audit-'+String(i).padStart(3,'0')),'Bearer '+TOKEN);
 const before=await storage.listHeldWhatsAppInbound(OWNER,'whatsapp_sharp-cuts-web_',{limit:200});
 const a=await service.intakeReview({limit:20});assert.equal(a.total,25);assert.equal(a.contacts,1);assert.equal(a.byStatus.queued,25);assert.equal(a.records.length,20);assert.equal(a.nextOffset,20);
 const b=await service.intakeReview({offset:a.nextOffset,limit:20});assert.equal(b.records.length,5);assert.equal(b.nextOffset,null);assert.equal(new Set([...a.records,...b.records].map(r=>r.recordRef)).size,25);
 assert.equal(a.generalCustomerAutomationEnabled,false);assert.equal(a.catchUpSendingAllowed,false);assert.equal(a.existingCalendarReconciled,false);assert.match(a.apologyDraft,/https:\/\/www.fresha.com/);assert.ok(a.records.every(r=>r.attemptCount===0&&!r.providerSubmission&&!r.bookingReceipt&&r.contactHint.startsWith('…')));
 assert.doesNotMatch(JSON.stringify(a),/contactCiphertext|447700900111|identityKey|apiKey/);
 assert.deepEqual(await storage.listHeldWhatsAppInbound(OWNER,'whatsapp_sharp-cuts-web_',{limit:200}),before);assert.equal(calls.length,0);
 assert.deepEqual((await storage.reviewProjectWhatsAppInbound('another-owner','whatsapp_sharp-cuts-web_',{since:new Date(Date.now()-86400000).toISOString()})).records,[]);
 await assert.rejects(service.intakeReview({limit:201}),e=>e.code==='whatsapp_review_window_invalid');
});


test('candidate lookup derives exact encrypted contact from owned intake, leaves queue unchanged',async()=>{
 const {storage,service,calls}=await fixture(),sid='wamid.lookup-contact';await service.receive(payload('My number is +447700900999',sid),'Bearer '+TOKEN);
 const row=await storage.getWhatsAppInbound(sid,OWNER),review=await service.intakeReview(),ref=review.records.find(r=>r.conversationId===row.conversationId).recordRef;
 const q=await service.customerLookupSource(ref);assert.equal(q.phone,'+447700900111');assert.equal(q.contactId,row.contactId);assert.equal(q.sourceRecordRef,ref);assert.equal(q.source,'authenticated_whatsapp_inbound');
 assert.deepEqual(await storage.getWhatsAppInbound(sid,OWNER),row);assert.equal(calls.length,0);await assert.rejects(()=>service.customerLookupSource('0'.repeat(64)),e=>e.code==='whatsapp_record_not_found');
});
