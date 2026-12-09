import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const ORIGIN='https://partners.fresha.com';
const labels={email:'Send email notifications',text:'Send text message notifications',whatsapp:'Send WhatsApp message notifications'};
// Temporary settings are limited to the explicitly approved owner test record.
// Snapshot before Save; restore only those two notification flags, never phone,
// marketing consent, email settings or another customer's data.
export async function ownerNotifications(context,root,q,clock=Date.now){
 const c=q.customer;
 if(!q.approved||c?.id!=='107005986'||c.email!=='hamodehshanbour@yahoo.com'||c.mobile!=='+447960672981'||!['inspect','suppress','restore'].includes(q.action))throw Error('owner_notification_scope_denied');
 if(q.action==='suppress'&&Date.parse(q.expiresAt)<=clock())throw Error('notification_approval_expired');
 const folder=join(root,'notification-recovery'),file=join(folder,c.id+'.json');
 let saved;try{saved=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 if(saved&&(saved.customerId!==c.id||saved.email!==c.email||saved.mobile!==c.mobile))throw Error('notification_snapshot_mismatch');
 async function persist(value){await mkdir(folder,{recursive:true,mode:0o700});await writeFile(file+'.tmp',JSON.stringify(value),{mode:0o600});await rename(file+'.tmp',file);saved=value;}
 const p=await context.newPage();p.setDefaultTimeout(15000);
 async function open(){const path='/clients/list/'+c.id+'/edit';await p.goto(ORIGIN+path,{waitUntil:'domcontentloaded',timeout:30000});const u=new URL(p.url());if(u.origin!==ORIGIN||u.pathname!==path)throw Error('notification_origin_mismatch');const d=p.getByRole('dialog',{name:'Edit client',exact:true}).filter({visible:true}).last();await d.waitFor();const email=await d.getByRole('textbox',{name:'Email',exact:true}).inputValue();const phone=(await d.getByRole('textbox',{name:'Phone',exact:true}).inputValue()).replace(/\D/g,'');await d.getByRole('button',{name:'Country code, United Kingdom +44',exact:true}).first().waitFor();const mobile='+'+(phone.startsWith('44')?phone:'44'+phone.replace(/^0/,''));if(email.toLowerCase()!==c.email||mobile!==c.mobile)throw Error('notification_customer_mismatch');await d.getByRole('button',{name:'Settings',exact:true}).click();return d;}
 const read=async d=>Object.fromEntries(await Promise.all(Object.entries(labels).map(async([key,name])=>[key,await d.getByRole('checkbox',{name,exact:true}).isChecked()])));
 try{let d=await open(),observed=await read(d),target=null;
  if(q.action==='suppress'){
   if(saved?.pending&&saved.testRunId!==q.testRunId)throw Error('previous_notification_restore_required');
   if(!saved?.pending)await persist({customerId:c.id,email:c.email,mobile:c.mobile,testRunId:q.testRunId,original:observed,pending:true,preparedAt:new Date(clock()).toISOString()});
   if(!saved.original.email)throw Error('email_notifications_not_enabled');target={...observed,text:false,whatsapp:false};
  }else if(q.action==='restore'&&saved?.pending){target={...observed,text:saved.original.text,whatsapp:saved.original.whatsapp};}
  if(target&&(target.text!==observed.text||target.whatsapp!==observed.whatsapp)){
   await d.getByRole('checkbox',{name:labels.text,exact:true}).setChecked(target.text);
   await d.getByRole('checkbox',{name:labels.whatsapp,exact:true}).setChecked(target.whatsapp);
   // Inspect only this known owner's form if Fresha changes its Save control.
   await writeFile(join(root,'owner-notification-controls.txt'),await d.ariaSnapshot(),{mode:0o600});
   await d.getByRole('button',{name:'Save',exact:true}).click();await d.waitFor({state:'hidden'});d=await open();observed=await read(d);
   if(observed.text!==target.text||observed.whatsapp!==target.whatsapp||observed.email!==target.email)throw Error('notification_readback_failed');
  }
  if(q.action==='restore'&&saved?.pending)await persist({...saved,pending:false,restoredAt:new Date(clock()).toISOString()});
  return{state:'notifications_verified',action:q.action,customerId:c.id,emailEnabled:observed.email,textEnabled:observed.text,whatsappEnabled:observed.whatsapp,restorePending:!!saved?.pending,observedAt:new Date(clock()).toISOString()};
 }catch(e){try{const u=new URL(p.url());await writeFile(join(root,'owner-notification-failure.json'),JSON.stringify({action:q.action,at:new Date(clock()).toISOString(),path:u.pathname,onExpectedOrigin:u.origin===ORIGIN,error:String(e.message).slice(0,1500)}),{mode:0o600});if(u.origin===ORIGIN&&u.pathname==='/clients/list/'+c.id+'/edit')await writeFile(join(root,'owner-notification-failure-controls.txt'),await p.getByRole('dialog',{name:'Edit client',exact:true}).filter({visible:true}).last().ariaSnapshot({timeout:2000}),{mode:0o600});}catch{}throw e;}finally{await p.close().catch(()=>{});}
}
