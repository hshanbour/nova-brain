import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
const SCOPE='sharp_cuts_cloud_inbox_v1',ALLOWED=['hamodehshanbour@yahoo.com','hamodehshanbour@outlook.com'];
const fail=(code,statusCode=403)=>Object.assign(Error(code),{code,statusCode});
export function createCloudShopInbox({storage,ownerId,key,clock=Date.now}){
 const configured=typeof key==='string'&&key.length>=43;
 return{
  async status(){return{connected:configured,email:'sharpcuts.luton@gmail.com',transport:'cloudflare_signed_email',receivingAddress:'info@sharpcuts.uk'};},
  async receive(raw,headers){
   if(!configured)throw fail('cloud_email_not_configured',503);
   const at=headers['x-nova-email-time'],sig=headers['x-nova-email-signature'];
   if(!/^\d{13}$/.test(at||'')||Math.abs(clock()-Number(at))>300000||!/^[a-f0-9]{64}$/.test(sig||''))throw fail('invalid_email_signature');
   const expected=createHmac('sha256',key).update(at+'.'+raw).digest('hex');if(!timingSafeEqual(Buffer.from(expected),Buffer.from(sig)))throw fail('invalid_email_signature');
   let m;try{m=JSON.parse(raw);}catch{throw fail('invalid_email_payload',400);}
   if(!m||!Number.isFinite(Date.parse(m.receivedAt)))throw fail('invalid_email_payload',400);
   if(m.to!=='info@sharpcuts.uk'||!ALLOWED.includes(m.from)||m.authentication?.receiver!=='cloudflare'||!m.authentication.dmarcPass||!m.authentication.dkimPass||m.authentication.fromDomain!==m.from.split('@')[1]||m.automated||typeof m.messageId!=='string'||m.messageId.length>998||!/^<[^<>\s]+>$/.test(m.messageId)||typeof m.body!=='string'||!m.body.trim()||m.body.length>2000||typeof m.subject!=='string'||m.subject.length>180||Math.abs(clock()-Date.parse(m.receivedAt))>300000)throw fail('email_not_in_test_scope',400);
   const id='cloud_shop_mail_'+createHash('sha256').update(m.from+':'+m.messageId).digest('hex');
   const existing=await storage.getAutonomyTask(id,ownerId);if(existing)return{accepted:true,duplicate:true};
   try{await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Authenticated owner test email',objective:'Cloudflare intake; no execution in webhook.',taskType:'cloud_email',maxSteps:1,maxRetries:0,metadata:{connectedExecution:SCOPE,message:{id,threadId:m.from,from:m.from,to:m.to,subject:m.subject,body:m.body,receivedAt:m.receivedAt,automated:false,authentication:m.authentication}}});}catch(e){if(!await storage.getAutonomyTask(id,ownerId))throw e;}
   return{accepted:true,duplicate:false};
  },
  async search(){const rows=await storage.listAutonomyTasks(ownerId,{executionScope:SCOPE,limit:100});return{messages:rows.sort((a,b)=>Date.parse(b.metadata.message.receivedAt)-Date.parse(a.metadata.message.receivedAt)).map(r=>({id:r.id}))};},
  async readCustomerReply({messageId}){const r=await storage.getAutonomyTask(messageId,ownerId);if(r?.metadata.connectedExecution!==SCOPE)throw fail('email_not_found',404);return r.metadata.message;},
 };
}
