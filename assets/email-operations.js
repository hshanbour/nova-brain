const $=id=>document.getElementById(id),endpoint='/api/business-automation/sharp-cuts/email-operations';
async function request(path,options){const r=await fetch(path,{credentials:'same-origin',...options});if(r.status===401||r.status===403)throw Error('Sign into Nova with your owner account first.');const b=await r.json();if(!r.ok)throw Error(b.error||'Connection check failed.');return b;}
const when=v=>v?new Date(v).toLocaleString():'Not yet';
function cards(id,rows,describe){const parent=$(id);parent.replaceChildren();if(!rows?.length){parent.textContent='No records yet.';return;}for(const row of rows){const p=document.createElement('p');p.textContent=describe(row);parent.append(p);}}
async function refresh(){try{for(const [id,suffix]of[['shop','?mailbox=sharp-cuts'],['nova','']]){const s=await request('/api/integrations/gmail/status'+suffix);$(id).textContent=s.connected?'Connected: '+s.email+' · '+s.scopes.map(x=>x.split('/').pop()).join(', '):'Not connected';}
 const s=await request(endpoint);$('connect').hidden=s.transport==='cloudflare_signed_email';if(s.transport==='cloudflare_signed_email')$('shop').textContent='Cloudflare authenticated email route · '+(s.connected?'configured':'not configured')+' · info@sharpcuts.uk still forwards to the shop Gmail';$('inbox-state').textContent=(s.active?'Owner-only test active until '+when(s.expiresAt):'Owner-only test inactive')+' · Last poll: '+when(s.lastPoll)+(s.booking?.ownerTestActive?' · Verified owner booking test active':' · No active booking-test permission');
 $('error').textContent=s.lastError?'Attention: '+s.lastError.code+' ('+when(s.lastError.at)+')':'';$('activate').disabled=!s.connected||s.active;
 cards('inbound',s.records,r=>`${r.subject||'Email'} — ${r.state} · received ${when(r.receivedAt)}${r.elapsedMs!=null?' · '+(r.elapsedMs/1000).toFixed(1)+'s to processing result':''}${r.result?.messageId?' · Sender reference '+r.result.messageId:''}${r.result?.code?' · '+r.result.code:''}${r.answer?'\nNova: '+r.answer:''}`);
 for(const row of s.records.filter(r=>r.booking?.needsReview&&r.booking.proposalId)){const b=document.createElement('button');b.textContent='Read back uncertain booking — never repeat Save';b.onclick=async()=>{b.disabled=true;try{if(action==='prepare'){await prepareOwnerEmailTest();return;}const r=await request('/api/business-automation/sharp-cuts/booking-operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reconcileBooking',proposalId:row.booking.proposalId})});$('message').textContent='Read-only reconciliation queued: '+r.jobId;}catch(e){$('message').textContent=e.message;} };$('inbound').append(b);}
 cards('schedules',s.schedules?.records,r=>`${r.hours}-hour reminder · appointment ${r.appointmentId} · ${r.state} · due ${when(r.dueAt)}${r.reason?' · '+r.reason:''}`);
 const receipt=s.placements?.receipt;$('placement-summary').textContent=receipt?.accepted?'Nova submitted test '+receipt.campaignId+' at '+when(receipt.completedAt)+' in '+receipt.elapsedMs+' ms. No resend is permitted. Checks below describe whether a NEW send would be allowed; sent status and the test unsubscribe correctly block it.':receipt?'Test result: '+receipt.status+'. Reconcile before any retry.':'No second comparison submitted. The first-round receipt remains available below; Gmail stays unsubscribed.';$('placements').textContent=JSON.stringify(s.placements,null,2);$('placement-prepare').disabled=s.placements?.prepared||s.placements?.preparationUncertain||!s.placements?.checks?.originalHeld||!s.placements?.checks?.previousRoundReconciled||!s.placements?.checks?.gmailOptOutPreserved;$('placement-send').disabled=!s.placements?.ready||Boolean(s.placements?.receipt);
 const n=s.worker?.jobs?.filter(j=>j.operation==='owner_notifications').slice(0,3)||[];notificationControls.title=n.map(j=>j.id+' '+j.status+' '+JSON.stringify(j.result||{})).join('\n');$('worker').textContent=(n[0]?.result?'Owner notification read-back: '+JSON.stringify(n[0].result)+' · ':'')+(s.worker?.workerFresh?'Cloud worker heartbeat current · '+when(s.worker.worker.at):'Cloud worker heartbeat stale or missing; check before testing.');
 $('message').textContent='Updated. Submission is not proof of delivery or Inbox placement.';
 }catch(e){$('message').textContent=e.message;}}
$('refresh').onclick=refresh;
$('connect').onclick=async()=>{try{$('connect').disabled=true;const s=await request('/api/integrations/gmail/oauth/start?mailbox=sharp-cuts',{method:'POST'});location.assign(s.authorizationUrl);}catch(e){$('message').textContent=e.message;$('connect').disabled=false;}};
for(const [id,action]of[['activate','activate'],['pause','pause'],['check','check'],['prepare-schedule','prepareSchedule']])$(id).onclick=async()=>{try{$(id).disabled=true;await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});await refresh();}catch(e){$('message').textContent=e.message;}finally{if(id!=='activate')$(id).disabled=false;}};
$('placement-prepare').onclick=async()=>{const b=$('placement-prepare');b.disabled=true;try{await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preparePlacementTest',confirmation:'PREPARE_YAHOO_OUTLOOK_FOOTER_COMPARISON'})});await refresh();}catch(e){$('message').textContent=e.message+' No automatic retry.';}};
$('placement-send').onclick=async()=>{const b=$('placement-send');b.disabled=true;try{const r=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'sendPlacementTest',confirmation:'SEND_YAHOO_OUTLOOK_FOOTER_COMPARISON'})});await refresh();$('message').textContent='Owner-only campaign: '+r.status+'. Customer campaign J6P5lD remains held.';}catch(e){$('message').textContent=e.message+' No automatic retry.';}};
const notificationControls=document.createElement('div');
async function prepareOwnerEmailTest(){
 const post=(path,body)=>request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),path='/api/business-automation/sharp-cuts/booking-operations';
 const current=await request(endpoint);
 if(!current.booking?.ownerTestActive){
  $('message').textContent='Checking restored notification preferences through the cloud worker. No booking or message is being sent.';
  const job=await post(path,{action:'ownerNotifications',notificationAction:'inspect'});
  let verified=false;
  for(let n=0;n<60;n++){
   await new Promise(resolve=>setTimeout(resolve,2000));
   const status=await request(path),check=status.jobs.find(x=>x.id===job.id);
   if(['blocked','failed'].includes(check?.status))throw Error(check.reason||'Cloud notification check failed; no test was activated.');
   if(check?.status==='completed'){verified=true;break;}
  }
  if(!verified)throw Error('Cloud check is still pending. Refresh before continuing; no booking was created.');
  await post(path,{action:'prepareEmailCustomerTest'});
 }
 if(!current.active)await post(endpoint,{action:'activate'});
 await refresh();
 $('message').textContent='Ready for one new owner email booking test. Email info@sharpcuts.uk from your authorised Yahoo address. Nova will offer live details for your confirmation before saving. WhatsApp and customer campaigns remain held.';
}
for(const [action,label]of [['prepare','Prepare approved owner email test'],['inspect','Read owner notification settings'],['suppress','Apply approved owner test suppression'],['restore','Restore owner notification settings']]){const b=document.createElement('button');b.textContent=label;b.onclick=async()=>{b.disabled=true;try{if(action==='prepare'){await prepareOwnerEmailTest();return;}const r=await request('/api/business-automation/sharp-cuts/booking-operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action==='prepare'?{action:'prepareEmailCustomerTest'}:{action:'ownerNotifications',notificationAction:action})});$('message').textContent=action==='prepare'?'Verified owner test prepared. WhatsApp remains off.':'Cloud notification check queued: '+r.id+' · Refresh for its read-back.';}catch(e){$('message').textContent=e.message;}finally{b.disabled=false;}};notificationControls.append(b);} $('worker').after(notificationControls);
await refresh();
