const ORIGIN='https://partners.fresha.com';
// The edit dialog appears before the saved contact values hydrate. Wait for
// exact values, not just a visible input. A different contact still fails closed.
export async function waitForNotificationCustomer(d,customer,{attempts=40,pause=()=>new Promise(r=>setTimeout(r,250))}={}){
 await d.getByRole('button',{name:'Country code, United Kingdom +44',exact:true}).first().waitFor();
 for(let i=0;i<attempts;i++){
  const email=(await d.getByRole('textbox',{name:'Email',exact:true}).inputValue()).trim().toLowerCase();
  const phone=(await d.getByRole('textbox',{name:'Phone',exact:true}).inputValue()).replace(/\D/g,'');
  const mobile='+'+(phone.startsWith('44')?phone:'44'+phone.replace(/^0/,''));
  if(email===customer.email.toLowerCase()&&mobile===customer.mobile)return {email,mobile};
  if(i+1<attempts)await pause();
 }
 throw Error('notification_customer_mismatch');
}
export function assertEmailOnlyNotifications(observed,customer){
 if(observed.customerId!==customer.id||observed.email.toLowerCase()!==customer.email.toLowerCase()||observed.mobile!==customer.mobile)throw Error('notification_customer_binding_mismatch');
 if(observed.emailEnabled!==true||observed.textEnabled!==false||observed.whatsappEnabled!==false)throw Error('fresha_sms_or_whatsapp_not_suppressed');
 return {customerId:customer.id,emailEnabled:true,textEnabled:false,whatsappEnabled:false,source:'Fresha client notification settings'};
}
// Read only. No settings are changed by the executor and no permission flag
// can bypass this check. Run immediately before every customer booking write.
export async function verifyEmailOnlyNotifications(context,customer,clock=Date.now){
 if(customer.notificationPolicy!=='email_only_no_sms')throw Error('no_sms_policy_required');
 const p=await context.newPage();p.setDefaultTimeout(30000);await p.bringToFront();
 try{
  const path=`/clients/list/${customer.id}/edit`;
  await p.goto(ORIGIN+path,{waitUntil:'domcontentloaded'});
  const u=new URL(p.url());if(u.origin!==ORIGIN||u.pathname!==path)throw Error('notification_customer_origin_mismatch');
  const d=p.getByRole('dialog',{name:'Edit client',exact:true}).filter({visible:true}).last();await d.waitFor();
  const {email,mobile}=await waitForNotificationCustomer(d,customer);
  await d.getByRole('button',{name:'Settings',exact:true}).click();
  const read=name=>d.getByRole('checkbox',{name,exact:true}).isChecked();
  const evidence=assertEmailOnlyNotifications({customerId:customer.id,email,mobile,emailEnabled:await read('Send email notifications'),textEnabled:await read('Send text message notifications'),whatsappEnabled:await read('Send WhatsApp message notifications')},customer);
  return {...evidence,verifiedAt:new Date(clock()).toISOString()};
 }catch(e){
  if(e.name==='TimeoutError')throw Object.assign(Error('notification_preflight_load_timeout'),{cause:e});
  throw e;
 }finally{await p.close();}
}
