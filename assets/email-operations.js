const $=id=>document.getElementById(id),endpoint='/api/business-automation/sharp-cuts/email-operations';
async function request(path,options){const r=await fetch(path,{credentials:'same-origin',...options});if(r.status===401||r.status===403)throw Error('Sign into Nova with your owner account first.');const b=await r.json();if(!r.ok)throw Error(b.error||'Connection check failed.');return b;}
const when=v=>v?new Date(v).toLocaleString():'Not yet';
function cards(id,rows,describe){const parent=$(id);parent.replaceChildren();if(!rows?.length){parent.textContent='No records yet.';return;}for(const row of rows){const p=document.createElement('p');p.textContent=describe(row);parent.append(p);}}
async function refresh(){try{for(const [id,suffix]of[['shop','?mailbox=sharp-cuts'],['nova','']]){const s=await request('/api/integrations/gmail/status'+suffix);$(id).textContent=s.connected?'Connected: '+s.email+' · '+s.scopes.map(x=>x.split('/').pop()).join(', '):'Not connected';}
 const s=await request(endpoint);if(s.transport==='cloudflare_signed_email')$('shop').textContent='Cloudflare authenticated email route · '+(s.connected?'configured':'not configured')+' · info@sharpcuts.uk still forwards to the shop Gmail';$('inbox-state').textContent=(s.active?'Owner-only test active until '+when(s.expiresAt):'Owner-only test inactive')+' · Last poll: '+when(s.lastPoll)+(s.booking?.ownerTestActive?' · Verified owner booking test active':' · No active booking-test permission');
 $('error').textContent=s.lastError?'Attention: '+s.lastError.code+' ('+when(s.lastError.at)+')':'';$('activate').disabled=!s.connected||s.active;
 cards('inbound',s.records,r=>`${r.subject||'Email'} — ${r.state} · received ${when(r.receivedAt)}${r.elapsedMs!=null?' · '+(r.elapsedMs/1000).toFixed(1)+'s to processing result':''}${r.result?.messageId?' · Sender reference '+r.result.messageId:''}${r.result?.code?' · '+r.result.code:''}${r.answer?'\nNova: '+r.answer:''}`);
 cards('schedules',s.schedules?.records,r=>`${r.hours}-hour reminder · appointment ${r.appointmentId} · ${r.state} · due ${when(r.dueAt)}${r.reason?' · '+r.reason:''}`);
 $('worker').textContent=s.worker?.workerFresh?'Cloud worker heartbeat current · '+when(s.worker.worker.at):'Cloud worker heartbeat stale or missing; check before testing.';
 $('message').textContent='Updated. Submission is not proof of delivery or Inbox placement.';
 }catch(e){$('message').textContent=e.message;}}
$('refresh').onclick=refresh;
$('connect').onclick=async()=>{try{$('connect').disabled=true;const s=await request('/api/integrations/gmail/oauth/start?mailbox=sharp-cuts',{method:'POST'});location.assign(s.authorizationUrl);}catch(e){$('message').textContent=e.message;$('connect').disabled=false;}};
for(const [id,action]of[['activate','activate'],['pause','pause'],['check','check'],['prepare-schedule','prepareSchedule']])$(id).onclick=async()=>{try{$(id).disabled=true;await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});await refresh();}catch(e){$('message').textContent=e.message;}finally{if(id!=='activate')$(id).disabled=false;}};
await refresh();
