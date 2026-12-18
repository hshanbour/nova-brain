export function appointmentDateLabel(date){
 const d=new Date(date+'T12:00:00Z');if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||d.toISOString().slice(0,10)!==date)throw Error('invalid_appointment_date');
 return new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'}).format(d).replace(',','');
}
export async function verifyAppointmentDate(page,date){
 try{await page.getByRole('heading',{level:1,name:appointmentDateLabel(date),exact:true}).waitFor();}catch(cause){throw Object.assign(Error('booking_date_mismatch'),{cause});}
}
// Controls inspected in the real cloud browser on 18 Dec 2026. Selecting a date
// edits the form only; the caller must journal before pressing Apply or Save.
export async function prepareAppointmentDateTime(page,original,target){
 if(target.barber!==original.barber)throw Error('barber_change_requires_verified_editor');
 await verifyAppointmentDate(page,original.date);
 await page.getByRole('heading',{level:1,name:appointmentDateLabel(original.date),exact:true}).getByRole('button').click({noWaitAfter:true});
 const editor=page.getByRole('group',{name:'Edit date and time',exact:true});await editor.waitFor();
 const month=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',month:'long',year:'numeric'}).format(new Date(target.date+'T12:00:00Z'));
 const direction=target.date>original.date?'Next month':'Previous month';
 for(let i=0;i<4&&!await editor.getByRole('heading',{name:month,exact:true}).isVisible();i++){
  const heading=editor.getByRole('grid').getByRole('heading',{level:3}),before=await heading.innerText();
  const parsed=/^([A-Za-z]+) (20\d{2})$/.exec(before),names=['January','February','March','April','May','June','July','August','September','October','November','December'];
  if(!parsed||!names.includes(parsed[1]))throw Error('date_month_unrecognised');
  const next=new Date(Date.UTC(+parsed[2],names.indexOf(parsed[1])+(direction==='Next month'?1:-1),1,12));
  const expected=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',month:'long',year:'numeric'}).format(next);
  await editor.getByRole('button',{name:direction,exact:true}).click({noWaitAfter:true});await editor.getByRole('heading',{name:expected,exact:true}).waitFor();
 }
 await editor.getByRole('heading',{name:month,exact:true}).waitFor();
 const day=editor.locator(`button[data-qa="edit-date-and-time-calendar-day-${target.date}"]`);await day.waitFor();
 if(await day.count()!==1||!await day.isEnabled()||await day.getAttribute('aria-disabled')==='true')throw Error('target_date_unavailable');
 await day.click({noWaitAfter:true});
 const time=editor.getByLabel('Start time',{exact:true});
 const normal=s=>s.replace(/\s/g,'').toLowerCase();
 if(normal(await time.innerText())!==normal(target.time)){
  const label=new RegExp('^'+target.time.replace(' ','\\s*')+'$','i');
  // Fresha exposes irregular available times as exact Suggested times buttons;
  // its dropdown does not necessarily contain every such time. Never round.
  const suggested=editor.getByRole('button',{name:label});
  // Observed 18 Dec: a suggested-time click also closes/applies this editor.
  // Return it as the commit control; the caller journals before clicking it.
  if(await suggested.count()===1&&await suggested.isVisible()){
   if(!await suggested.isEnabled())throw Error('target_time_unavailable');
   if(/conflict|not available|overlap|double.book/i.test(await editor.innerText()))throw Error('edited_slot_conflict');
   if(await editor.getByRole('checkbox').count())throw Error('edited_notification_controls_require_inspection');
   return suggested;
  }
  else{await time.click({noWaitAfter:true});const option=page.getByRole('option',{name:label});await option.waitFor();if(await option.count()!==1)throw Error('time_option_ambiguous');await option.click({noWaitAfter:true});}
 }
 if((await time.innerText()).replace(/\s/g,'').toLowerCase()!==target.time.replace(/\s/g,''))throw Error('edited_time_mismatch');
 if(/conflict|not available|overlap|double.book/i.test(await editor.innerText()))throw Error('edited_slot_conflict');
 if(await editor.getByRole('checkbox').count())throw Error('edited_notification_controls_require_inspection');
 return editor.getByRole('button',{name:'Apply',exact:true});
}
