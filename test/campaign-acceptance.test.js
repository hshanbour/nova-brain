import {createHash} from 'node:crypto';
import test from 'node:test';import assert from 'node:assert/strict';
import {createCampaignAcceptance,createCampaignAcceptanceTransport,campaignCopyHtml} from '../src/email/campaign-acceptance.js';
import {SENDER_FREE_BRANDING_CURRENT} from '../src/email/sender-free-branding.js';
import {OWNER_RECIPIENTS} from '../src/email/owner-campaign-transport.js';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
test('copy removes only the known editor footer; customer unsubscribe and business content remain',()=>{const c={html:{html_content:'<html><body><p>Sharp Cuts</p><a href="{$unsubscribe_link}">Unsubscribe</a>'+SENDER_FREE_BRANDING_CURRENT+'</body></html>'}};const before=c.html.html_content;assert.equal(campaignCopyHtml(c),'<html><body><p>Sharp Cuts</p><a href="{$unsubscribe_link}">Unsubscribe</a></body></html>');assert.equal(c.html.html_content,before);assert.equal(campaignCopyHtml({content:'<p>Powered by Sender.net</p>'}),'<p>Powered by Sender.net</p>');});
function fixture(){const calls=[],base={status:'DRAFT',sent_count:0,title:'Sharp Cuts — Welcome Back',subject:'Welcome back',preheader:'Sharp Cuts',from:'Sharp Cuts',reply_to:'info@sharpcuts.uk',html:{html_content:'<html>Book now · Book through WhatsApp</html>'},auto_followup_active:false,disable_click_tracking:true};const data={'/subscribers/novadigitalservicesuk%40gmail.com':{data:{email:'novadigitalservicesuk@gmail.com',status:{email:'unsubscribed'},unsubscribed_at:'2026-12-18T14:31:50Z'}},'/campaigns/J6P5lD':{data:{...base,id:'J6P5lD',campaign_groups:['b8xDkj']}},'/groups/bo0ppz/subscribers':{meta:{total:3},links:{next:null},data:OWNER_RECIPIENTS.map(email=>({email,status:{email:email==='novadigitalservicesuk@gmail.com'?'unsubscribed':'active'}}))}};const sender=createCampaignAcceptanceTransport(async(path,options)=>{calls.push({path,options});if(path==='/campaigns'&&options?.method==='POST'){const c={...base,id:'test18',campaign_groups:['bo0ppz'],recipient_count:2};data['/campaigns/test18']={data:c};data['/campaigns/test18/errors']={errors:[]};return{data:c};}if(path==='/campaigns/test18/send')return{message:'Campaign started to send'};if(!data[path])throw Error('unexpected '+path);return data[path];});return{calls,data,sender:{...sender,campaignStatus:async()=>({submitted:2,delivered:null})}};}
async function service(f){const storage=createInMemoryStorage();await storage.initialize({owner:{id:'o'},projects:[{id:'sharp-cuts-web'}]});await storage.appendActivity({id:'owner_acceptance_20261218_'+createHash('sha256').update('o:J6P5lD').digest('hex')+'-receipt',ownerId:'o',projectId:'sharp-cuts-web',action:'owner_campaign_acceptance_receipt',status:'completed',summary:'Historical first round',metadata:{receipt:{accepted:true,campaignId:'2kGJ3z',completedAt:'2026-12-18T14:27:58.988Z'}}});return{storage,s:createCampaignAcceptance({storage,ownerId:'o',sender:f.sender,connected:true,clock:()=>Date.parse('2026-12-18T15:00Z')})};}
test('Nova prepares and sends one real-route owner copy, never J6P5lD; repeated commands reuse receipts',async()=>{const f=fixture(),{s}=await service(f);await s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'});await s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'});assert.equal((await s.status()).ready,true);await Promise.allSettled([s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'}),s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'})]);await s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'});assert.deepEqual(f.calls.filter(x=>x.options?.method==='POST').map(x=>x.path),['/campaigns','/campaigns/test18/send']);assert.equal((await s.status()).receipt.accepted,true);});
test('changed audience, unsubscribe, extra page, customer campaign or unsynced/poorly branded creative cannot send',async()=>{for(const mutate of [f=>f.data['/groups/bo0ppz/subscribers'].data[0].email='customer@example.test',f=>f.data['/groups/bo0ppz/subscribers'].data[0].status.email='unsubscribed',f=>f.data['/groups/bo0ppz/subscribers'].links.next='page2',f=>f.data['/campaigns/test18'].data.campaign_groups=['b8xDkj'],f=>f.data['/campaigns/test18'].data.html={html_content:'changed'},f=>f.data['/campaigns/J6P5lD'].data.title='Nova Welcome',f=>f.data['/campaigns/test18'].data.disable_click_tracking=false]){const f=fixture(),{s}=await service(f);await s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'});mutate(f);await assert.rejects(()=>s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'}));assert.equal(f.calls.filter(x=>x.path.endsWith('/send')).length,0);}await assert.rejects(()=>fixture().sender.inspectAcceptance('J6P5lD'));});
test('uncertain preparation never creates a second campaign; uncertain send never resends',async()=>{for(const phase of ['prepareAcceptance','sendAcceptance']){const f=fixture();let calls=0;f.sender[phase]=async()=>{calls++;throw Error('timeout');};const {s}=await service(f);if(phase==='prepareAcceptance'){await assert.rejects(()=>s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'}));await assert.rejects(()=>s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'}));assert.equal((await s.status()).preparationUncertain,true);}else{await s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'});assert.equal((await s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'})).status,'outcome_unconfirmed');await s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'});}assert.equal(calls,1);}});

test('comparison preserves the Gmail opt-out, exposes historical evidence and submits only two active inboxes',async()=>{
 const f=fixture(),{s}=await service(f),before=structuredClone(f.data['/groups/bo0ppz/subscribers']);
 await s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'});
 const result=await s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'});
 assert.deepEqual(result.recipients,['hamodehshanbour@outlook.com','hamodehshanbour@yahoo.com']);
 assert.deepEqual(f.data['/groups/bo0ppz/subscribers'],before);
 const status=await s.status();assert.equal(status.round,'20261218r2');assert.equal(status.previousRound.receipt.campaignId,'2kGJ3z');assert.equal(status.previousRound.receipt.completedAt,'2026-12-18T14:27:58.988Z');
 assert.equal(status.checks.gmailOptOutPreserved,true);
 assert.equal(f.calls.some(c=>c.options?.method==='POST'&&/subscribers|groups\//.test(c.path)),false);
 assert.deepEqual(f.calls.find(c=>c.path==='/campaigns'&&c.options?.method==='POST').options.body.groups,['bo0ppz']);
});

test('Gmail resubscription, an unexpected third active recipient, or a missing prior receipt fail closed',async()=>{
 for(const mutate of [f=>{f.data['/groups/bo0ppz/subscribers'].data.find(r=>r.email==='novadigitalservicesuk@gmail.com').status.email='active';},f=>{f.data['/groups/bo0ppz/subscribers'].data.push({email:'other@example.test',status:{email:'active'}});f.data['/groups/bo0ppz/subscribers'].meta.total=4;}]){
  const f=fixture(),{s}=await service(f);mutate(f);await assert.rejects(()=>s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'}));assert.equal(f.calls.some(c=>c.options?.method==='POST'),false);
 }
 const f=fixture(),storage=createInMemoryStorage();await storage.initialize({owner:{id:'o'},projects:[{id:'sharp-cuts-web'}]});const s=createCampaignAcceptance({storage,ownerId:'o',sender:f.sender,connected:true,clock:()=>Date.parse('2026-12-18T15:00Z')});
 await assert.rejects(()=>s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'}),{code:'owner_acceptance_previous_round_requires_reconciliation'});
 assert.equal(f.calls.some(c=>c.options?.method==='POST'),false);
});

test('old three-inbox commands and old transport authority cannot create or submit the comparison',async()=>{
 const f=fixture(),{s}=await service(f);
 await assert.rejects(()=>s.prepare({confirmation:'PREPARE_EXACT_THREE_OWNER_INBOXES'}));
 await assert.rejects(()=>s.send({confirmation:'SEND_EXACT_THREE_OWNER_INBOXES'}));
 await assert.rejects(()=>f.sender.prepareAcceptance({idempotencyKey:'owner_acceptance_20261218_'+'a'.repeat(64)+'-prepare'}));
 assert.equal(f.calls.some(c=>c.options?.method==='POST'),false);
});

test('provider group may retain the suppressed Gmail record or omit it; global unsubscribe is always required',async()=>{
 for(const retainsGmail of [true,false]){
  const f=fixture();if(!retainsGmail){const group=f.data['/groups/bo0ppz/subscribers'];group.data=group.data.filter(row=>row.email!=='novadigitalservicesuk@gmail.com');group.meta.total=2;}
  const {s}=await service(f),before=structuredClone(f.data);await s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'});const status=await s.status();
  assert.equal(status.ready,true);assert.equal(status.audienceEvidence.total,retainsGmail?3:2);assert.equal(status.audienceEvidence.gmailGlobal.emailStatus,'unsubscribed');
  assert.equal(status.audienceEvidence.readOnly,true);assert.deepEqual(f.data['/groups/bo0ppz/subscribers'],before['/groups/bo0ppz/subscribers']);
  await s.send({confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'});assert.equal(f.calls.filter(c=>c.path.endsWith('/send')).length,1);
 }
});

test('global active or unavailable Gmail status blocks even when group omits it; evidence never exposes unexpected contacts',async()=>{
 for(const globalState of ['active','unavailable']){
  const f=fixture(),group=f.data['/groups/bo0ppz/subscribers'];group.data=group.data.filter(row=>row.email!=='novadigitalservicesuk@gmail.com');group.meta.total=2;
  if(globalState==='active')f.data['/subscribers/novadigitalservicesuk%40gmail.com'].data.status.email='active';else delete f.data['/subscribers/novadigitalservicesuk%40gmail.com'];
  const {s}=await service(f),status=await s.status();assert.equal(status.checks.exactRecipients,true);assert.equal(status.checks.gmailOptOutPreserved,false);await assert.rejects(()=>s.prepare({confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'}));assert.equal(f.calls.some(c=>c.options?.method==='POST'),false);
 }
 const f=fixture(),group=f.data['/groups/bo0ppz/subscribers'];group.data.push({email:'private-other-customer@example.test',status:{email:'active'}});group.meta.total=4;
 const result=await f.sender.inspectAcceptanceSource();assert.equal(result.checks.exactRecipients,false);assert.equal(result.audienceEvidence.unexpectedRecordCount,1);assert.equal(JSON.stringify(result).includes('private-other-customer'),false);
});

test('meta-only pagination is accepted only when it proves the complete single page',async()=>{
 const f=fixture(),group=f.data['/groups/bo0ppz/subscribers'];delete group.links;group.meta.current_page=1;group.meta.last_page=1;
 assert.equal((await f.sender.inspectAcceptanceSource()).ready,true);group.meta.last_page=2;assert.equal((await f.sender.inspectAcceptanceSource()).checks.exactRecipients,false);
});
