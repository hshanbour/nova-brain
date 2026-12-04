// Calendar similarity alone is never sufficient to adopt a booking. A lost
// post-save URL needs one novel ID plus exact details and provider audit proof.
export function soleNewBookingId(beforeIds,currentIds){
 if(!Array.isArray(beforeIds)||beforeIds.length===0)throw Error('creation_baseline_missing');
 const added=[...new Set(currentIds)].filter(id=>!beforeIds.includes(id));
 if(added.length!==1||!/^calendar-event-booking-\d{4,20}$/.test(added[0]))throw Error('creation_reference_requires_reconciliation');
 return added[0].slice('calendar-event-booking-'.length);
}
export function creationAuditLabel(submittedAt){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(new Date(submittedAt)).map(x=>[x.type,x.value]));
 return `${Number(p.day)} ${p.month} ${p.year}, ${Number(p.hour)}:${p.minute} ${p.dayPeriod.toLowerCase()}`;
}
export function verifyCreationAudit(text,submittedAt){
 const lines=text.split('\n').map(x=>x.trim()).filter(Boolean),expected=creationAuditLabel(submittedAt);
 if(lines.filter(x=>x==='Appointment created').length!==1||!lines.includes(expected))throw Error('creation_audit_time_mismatch');
 const refs=lines.flatMap(x=>/^Booked by Hamood, reference ([A-Z0-9]{6,12})$/.exec(x)?.slice(1)||[]);
 if(refs.length!==1)throw Error('creation_audit_actor_or_reference_mismatch');
 return {reference:refs[0],providerCreatedLabel:expected};
}
