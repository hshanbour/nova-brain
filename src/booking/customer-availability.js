import {bookingTimeLabel} from './customer-conversation.js';

export function timeMinutes(value){const m=/^(\d{1,2}):([0-5]\d) (am|pm)$/.exec(value||'');return m?((+m[1]%12)+(m[3]==='pm'?12:0))*60+(+m[2]):null;}
export function spokenTimeWindow(text){
 const s=String(text||'').toLowerCase().replace(/mid\s*day/g,'noon');
 const m=/\b(by|before|after|from)\s+(noon|midnight|\d{1,2}(?::[0-5]\d)?\s*[ap]m)\b/.exec(s);
 if(m)return{kind:m[1]==='from'?'after':m[1],time:bookingTimeLabel(m[2])};
 if(/\b(any time|anytime|whenever|earliest)\b/.test(s))return{kind:'any',time:''};
 return null;
}
export function availabilityDecision(criteria,results){
 const valid=results.filter(j=>j.status==='completed'&&j.result?.state==='availability_read'&&j.result.date===criteria.date&&j.result.service===criteria.service);
 if(valid.length!==results.length)return{blocked:true,message:'I couldn’t complete every availability check. Nothing has been booked; I won’t guess a free slot.'};
 const all=valid.flatMap(j=>j.result.times.map(time=>({barber:j.result.barber,time,minute:timeMinutes(time)}))).filter(x=>x.minute!==null).sort((a,b)=>a.minute-b.minute||a.barber.localeCompare(b.barber));
 const window=criteria.window,limit=timeMinutes(window?.time),exact=timeMinutes(criteria.time);
 const fits=x=>window?.kind==='before'?x.minute<limit:window?.kind==='by'?x.minute<=limit:window?.kind==='after'?x.minute>=limit:true;
 const preferred=criteria.barber?all.filter(x=>x.barber===criteria.barber):all;
 const format=x=>`${x.time} with ${x.barber}`;
 if(exact!==null&&!window){
  const match=preferred.find(x=>x.minute===exact);if(match)return{selection:match};
  const others=criteria.barber?all.filter(x=>x.minute===exact&&x.barber!==criteria.barber):[];
  const nearest=[...preferred].sort((a,b)=>Math.abs(a.minute-exact)-Math.abs(b.minute-exact)||a.minute-b.minute).slice(0,2);
  return{message:`For ${criteria.service.trim()} on ${criteria.date}, ${criteria.barber||'the team'} has no free ${criteria.time} slot.${others.length?' At that time I can offer '+others.map(format).join(' or ')+'.':''}${nearest.length?' The nearest '+(criteria.barber?'with '+criteria.barber+' ':'')+'is '+nearest.map(format).join(' or ')+'.':''} Which option would you prefer?`,choices:[...others,...nearest]};
 }
 const available=preferred.filter(fits);
 if(window&&available.length)return{selection:available[0]};
 if(!available.length)return{message:`I found no available ${criteria.service.trim()} slots${criteria.barber?' with '+criteria.barber:''} on ${criteria.date}${window?.time?' '+window.kind+' '+window.time:''}. Would you like another day${criteria.barber?' or a different barber':''}?`,choices:[]};
 // A day-only enquiry gets actual choices before asking for the customer's time.
 const choices=available.slice(0,6);
 return{message:`For ${criteria.service.trim()} on ${criteria.date}, I can offer ${choices.map(format).join('; ')}. What time suits you?`,choices};
}
