import {createHash} from 'node:crypto';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export function offerToken(p,scope={}){return createHash('sha256').update(JSON.stringify(canonical({id:p.id,action:p.action,details:p.details,originalAppointmentId:p.original?.appointmentId||null,expiresAt:p.expiresAt,scope}))).digest('hex').slice(0,24);}
export function customerOffer(p){
 const d=p.details,date=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'}).format(new Date(d.date+'T12:00:00Z'));
 const cost=Number.isFinite(d.priceGbp)?`, ${d.priceFrom?'from ':''}£${d.priceGbp}`:'';
 const service=d.service.replace(/\(no beard trim\s*\)/i,'without beard trim').trim();
 return p.action==='cancel'?`Cancel your ${service} with ${d.barber} on ${date} at ${d.time}? Your booking stays in place until you confirm.`:`${p.action==='reschedule'?'Move your appointment to':'I found'} ${date} at ${d.time} with ${d.barber} for ${service} (${d.durationMinutes} minutes${cost}). ${p.action==='reschedule'?'Confirm the change?':'Shall I book it?'}`;
}
export function confirmationButtons(p,scope={}){const token=offerToken(p,scope);return{type:'quick_reply',msgid:'nova-'+token,content:{type:'text',header:'Sharp Cuts',text:customerOffer(p),caption:'You can also type Confirm or Change details.'},options:[{type:'text',title:p.action==='cancel'?'Confirm cancellation':'Confirm',postbackText:'nova-booking:confirm:'+token},{type:'text',title:'Change details',postbackText:'nova-booking:change:'+token}]};}
export function bookingButton(value){
 if(typeof value!=='string'||value.length>1024)return null;
 let text=value,wrapper=null;
 if(text.startsWith('{')){try{wrapper=JSON.parse(text);}catch{return null;}if(!wrapper||typeof wrapper.postbackText!=='string')return null;text=wrapper.postbackText;}
 const m=/^nova-booking:(confirm|change):([a-f0-9]{24})$/.exec(text);
 if(!m||(wrapper&&wrapper.msgid!=='nova-'+m[2]))return null;
 return{action:m[1],token:m[2]};
}
