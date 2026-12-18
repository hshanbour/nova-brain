import {bookingTimeLabel} from './customer-conversation.js';
const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
export const fields=['service','barber','date','time'];
// Parse only unambiguous, explicitly supplied catalogue names and clocks.
// The model still handles other languages and intent; these fields are evidence,
// not permission to write or evidence of calendar availability.
export function explicitBookingFields(text,catalogue,now=Date.now()){
 const s=String(text||'').toLowerCase(),out={};
 const staff=(catalogue?.staff||[]).filter(n=>new RegExp('\\b'+n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','i').test(s));if(staff.length===1&&!/\b(?:not|except|anyone but)\b/i.test(s))out.barber=staff[0];
 const services=catalogue?.services||[];const exact=services.filter(x=>s.includes(x.name.toLowerCase()));if(exact.length===1)out.service=exact[0].name;
 if(/hair\s*cut/.test(s)&&/(?:no|without)\s+beard/.test(s)){const match=services.filter(x=>/haircut.*no beard/i.test(x.name));if(match.length===1)out.service=match[0].name;}
 const clock=[...s.matchAll(/\b(\d{1,2}(?::[0-5]\d)?\s*[ap]\.?m\.?)\b/g)];const times=[...new Set(clock.map(m=>{try{return bookingTimeLabel(m[1]);}catch{return null;}}).filter(Boolean))];if(times.length===1)out.time=times[0];
 if(/\bnoon\b/.test(s))out.time='12:00 pm';
 const iso=s.match(/\b(20\d{2}-\d{2}-\d{2})\b/);if(iso)out.date=iso[1];
 else{const d=s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?\b/);if(d){const year=+(d[3]||new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric'}).format(now)),month=months.indexOf(d[2].slice(0,3))+1,date=`${year}-${String(month).padStart(2,'0')}-${d[1].padStart(2,'0')}`;const parsed=new Date(date+'T12:00:00Z');if(Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date)out.date=date;}}
 return out;
}
export function mergeBookingFields(known,plan,explicit={}){const next={...known};for(const k of plan.clearFields||[])if(fields.includes(k))delete next[k];for(const k of fields)if(plan[k])next[k]=plan[k];return{...next,...explicit};}
export function missingBookingQuestion(slots){const missing=['service','date','time'].filter(k=>!slots[k]);const wording={service:'Which haircut would you like?',barber:'Which barber would you prefer?',date:'Which day would you like?',time:'What time would suit you?'};return wording[missing[0]]||null;}
