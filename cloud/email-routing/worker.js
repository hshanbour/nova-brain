import PostalMime from 'postal-mime';
const allowed=new Set(['hamodehshanbour@yahoo.com','hamodehshanbour@outlook.com']);
// Remove RFC comments before interpreting results. Cloudflare puts ordinary
// explanatory SPF comments here; semicolons inside comments are not methods.
function withoutComments(value){let out='',depth=0,quoted=false,escape=false;
 for(const ch of value){if(escape){if(!depth)out+=ch;escape=false;continue;}if(ch==='\\'){escape=true;if(!depth)out+=ch;continue;}if(!depth&&ch==='"'){quoted=!quoted;out+=ch;continue;}if(!quoted&&ch==='('){if(++depth>8)return null;continue;}if(!quoted&&ch===')'){if(!depth)return null;depth--;if(!depth)out+=' ';continue;}if(!depth)out+=ch;}
 return depth||quoted||escape?null:out;
}
// Only Cloudflare's FIRST receiving authentication field is authoritative.
export function authResult(headers,from){
 const first=headers.find(h=>h.key.toLowerCase()==='authentication-results')?.value||'';
 if(!/^mx\.cloudflare\.net\s*;/i.test(first))return null;
 const clean=withoutComments(first);if(clean===null||clean.includes('"'))return null;
 const parts=clean.split(';').slice(1).map(s=>s.trim());
 const dmarc=parts.filter(s=>/^dmarc\s*=/i.test(s));
 if(dmarc.length!==1||!/^dmarc=pass(?:\s|$)/i.test(dmarc[0])||!parts.some(s=>/^dkim=pass(?:\s|$)/i.test(s)))return null;
 const domain=from.split('@')[1],claimed=/\bheader\.from=([^\s;]+)/i.exec(dmarc[0])?.[1];
 if(claimed&&claimed.toLowerCase()!==domain)return null;
 return{receiver:'cloudflare',dmarcPass:true,dkimPass:true,fromDomain:domain};
}
export default{
 async email(message,env,ctx){
  // Preserve all existing shop delivery, including mail outside the test.
  await message.forward('sharpcuts.luton@gmail.com');
  if(message.to!=='info@sharpcuts.uk'||message.rawSize>262144||!env.NOVA_EMAIL_KEY)return;
  const mail=await PostalMime.parse(message.raw),from=mail.from?.address?.toLowerCase();
  if(!allowed.has(from))return;
  const auth=authResult(mail.headers,from);if(!auth)return;
  const auto=mail.headers.find(h=>h.key==='auto-submitted')?.value||'no';
  if(auto.toLowerCase()!=='no'||mail.headers.some(h=>h.key==='precedence'&&/bulk|list|junk/i.test(h.value)))return;
  const body=(mail.text||'').split(/\n(?:On .+wrote:|>)/)[0].trim().slice(0,2000);if(!body||!mail.messageId)return;
  const payload=JSON.stringify({from,to:message.to,messageId:mail.messageId,subject:(mail.subject||'').slice(0,180),body,receivedAt:new Date().toISOString(),authentication:auth,automated:false});
  const at=String(Date.now()),enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.NOVA_EMAIL_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=[...new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(at+'.'+payload)))].map(b=>b.toString(16).padStart(2,'0')).join('');
  const res=await fetch('https://scnovawa.vercel.app/api/customer/sharp-cuts/email-inbound',{method:'POST',headers:{'content-type':'application/json','x-nova-email-time':at,'x-nova-email-signature':sig},body:payload,signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('nova_email_ingress_'+res.status); // no message/secret logs
 }
};
