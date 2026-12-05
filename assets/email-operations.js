const $=id=>document.getElementById(id);
async function request(path,options){const r=await fetch(path,{credentials:'same-origin',...options});if(r.status===401||r.status===403)throw Error('Sign into Nova with your owner account first.');const b=await r.json();if(!r.ok)throw Error(b.error||'Connection check failed.');return b;}
async function refresh(){try{for(const [id,suffix]of[['shop','?mailbox=sharp-cuts'],['nova','']]){const s=await request('/api/integrations/gmail/status'+suffix);$(id).textContent=s.connected?'Connected: '+s.email+' · '+s.scopes.map(x=>x.split('/').pop()).join(', '):'Not connected';}$('message').textContent='Connection records refreshed. This does not prove live mail processing.';}catch(e){$('message').textContent=e.message;}}
$('refresh').onclick=refresh;
$('connect').onclick=async()=>{try{$('connect').disabled=true;const s=await request('/api/integrations/gmail/oauth/start?mailbox=sharp-cuts',{method:'POST'});location.assign(s.authorizationUrl);}catch(e){$('message').textContent=e.message;$('connect').disabled=false;}};
await refresh();
