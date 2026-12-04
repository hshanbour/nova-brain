import {createHash} from 'node:crypto';
export function offerToken(p){return createHash('sha256').update(JSON.stringify({id:p.id,action:p.action,details:p.details,expiresAt:p.expiresAt})).digest('hex').slice(0,24);}
export function customerOffer(p){
 const d=p.details,date=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'}).format(new Date(d.date+'T12:00:00Z'));
 const cost=Number.isFinite(d.priceGbp)?`, ${d.priceFrom?'from ':''}£${d.priceGbp}`:'';
 const service=d.service.replace(/\(no beard trim\s*\)/i,'without beard trim').trim();
 return p.action==='cancel'?`Cancel your ${service} with ${d.barber} on ${date} at ${d.time}? Your booking stays in place until you confirm.`:`${p.action==='reschedule'?'Move your appointment to':'I found'} ${date} at ${d.time} with ${d.barber} for ${service} (${d.durationMinutes} minutes${cost}). ${p.action==='reschedule'?'Confirm the change?':'Shall I book it?'}`;
}
export function confirmationButtons(p){const token=offerToken(p);return{type:'quick_reply',msgid:'nova-'+token,content:{type:'text',header:'Sharp Cuts',text:customerOffer(p),caption:'You can also type Confirm or Change details.'},options:[{type:'text',title:p.action==='cancel'?'Confirm cancellation':'Confirm',postbackText:'nova-booking:confirm:'+token},{type:'text',title:'Change details',postbackText:'nova-booking:change:'+token}]};}
export function bookingButton(value){const m=/^nova-booking:(confirm|change):([a-f0-9]{24})$/.exec(String(value||''));return m?{action:m[1],token:m[2]}:null;}
