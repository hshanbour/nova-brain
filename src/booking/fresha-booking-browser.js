import {prepareAppointmentDateTime,verifyAppointmentDate} from './fresha-appointment-date.js';
import {ownerNotifications} from './fresha-owner-notifications.js';
import {verifyFreshaAvailabilityDate} from './fresha-date-control.js';
import {soleNewBookingId,verifyCreationAudit} from './fresha-creation-reconciliation.js';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {bookingHash,assertSameBooking} from './fresha-booking-policy.js';
import {verifyEmailOnlyNotifications} from './fresha-notification-safety.js';

const ORIGIN='https://partners.fresha.com',LOCATION='139805';
const calendar=date=>`${ORIGIN}/calendar?date=${date}&view=day&location_id=${LOCATION}&calendar_selected_resources=e-working`;
function origin(page){const u=new URL(page.url());if(u.origin!==ORIGIN||!u.pathname.startsWith('/calendar')||u.searchParams.get('location_id')!==LOCATION)throw Error('wrong_calendar_origin');return u;}
export async function waitForCustomerCalendar(page,customerId){
 await page.waitForURL(u=>u.origin===ORIGIN&&u.pathname==='/calendar/pick-from-calendar'&&u.searchParams.get('location_id')===LOCATION&&u.searchParams.get('appt_customerId')===customerId,{timeout:30000});
 if(origin(page).searchParams.get('appt_customerId')!==customerId)throw Error('customer_form_binding_mismatch');
}
export async function continueToBookingSummary(page,dialog){
 // Fresha's SPA can leave a scheduled navigation pending after the click.
 // Wait for the actual destination control, then validate the exact form.
 // This is a pre-Save transition; never use this to retry a calendar write.
 await dialog.getByRole('button',{name:'Continue',exact:true}).click({noWaitAfter:true});
 await page.getByRole('button',{name:'Save',exact:true}).waitFor({timeout:30000});
}
export async function openCustomerServicePicker(page,serviceName){
 // This changes an unsaved form only. The 18 December failure completed the
 // transition despite a click timeout and restored an old Suggested times form.
 // Never click View available times twice or accept that form's old selection.
 const service=page.getByRole('button',{name:serviceName,exact:true});
 const completed=page.getByRole('button',{name:'Services , Completed',exact:true});
 const destination=service.or(completed).first();
 try{await page.getByRole('button',{name:'View available times',exact:true}).click({noWaitAfter:true,timeout:15000});}
 catch(error){if(error.name!=='TimeoutError')throw error;await destination.waitFor({timeout:5000});}
 origin(page);
 await destination.waitFor({timeout:30000});
 if(await completed.isVisible()){
  if(!origin(page).pathname.includes('new-appointment'))throw Error('unsaved_service_form_required');
  await completed.click({noWaitAfter:true});
  const existing=page.getByRole('group',{name:'Add more services',exact:true});
  await existing.or(page.getByRole('group',{name:'Select services',exact:true})).first().waitFor();
  if(await existing.isVisible()){
   // The observed restored form has exactly one service. Clear that unsaved
   // selection; don't add the requested haircut on top of a stale service.
   const remove=existing.getByRole('button',{name:'Remove',exact:true});
   if(await remove.count()!==1)throw Error('restored_service_selection_ambiguous');
   await remove.click({noWaitAfter:true});
   const add=existing.getByRole('button',{name:'Add service',exact:true});
   if(await add.isVisible())await add.click({noWaitAfter:true});
  }
 }
 await service.waitFor({timeout:30000});
}
export async function readCreationCandidate(page,j,{pause=()=>new Promise(r=>setTimeout(r,500)),attempts=20}={}){
 // Save's route transition is not proof that the calendar has refreshed. Read
 // the journalled date explicitly before comparing IDs, never the stale list
 // behind a customer form. This is a read, not another Save.
 await page.goto(calendar(j.details.date),{waitUntil:'domcontentloaded',timeout:30000});
 const u=origin(page);if(u.searchParams.get('date')!==j.details.date)throw Error('creation_calendar_date_mismatch');
 await page.getByRole('button',{name:'Add',exact:true}).waitFor({timeout:30000});
 const cards=page.locator('[id^="calendar-event-booking-"]');await cards.first().waitFor({timeout:30000});
 for(let n=0;n<attempts;n++){
  const ids=await cards.evaluateAll(es=>es.map(e=>e.id)),added=[...new Set(ids)].filter(id=>!j.beforeIds.includes(id));
  if(added.length)return soleNewBookingId(j.beforeIds,ids);
  if(n+1<attempts)await pause();
 }
 throw Error('creation_reference_requires_reconciliation');
}
const conflict=text=>/conflict|not available|overlap|double.book/i.test(text);
export function appointmentSummaryPattern(d){const escape=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return new RegExp('^'+escape(d.time)+'\\s*•\\s*'+escape(d.durationMinutes)+'m\\s*•\\s*'+escape(d.barber)+'(?:\\s*Preferred team member)?$');}
export function hasAppointmentSummary(text,d){return new RegExp(appointmentSummaryPattern(d).source,'m').test(text.replace(/\r/g,''));}
export async function verifyCancellationControls(dialog,{customer=false}={}){
 await dialog.getByText('No fee will be charged',{exact:true}).waitFor();
 const count=await dialog.getByRole('checkbox').count();let reviewedNotification=false;
 if(count){
  const notice=dialog.getByRole('checkbox',{name:'Send a cancellation notification',exact:true});
  if(!customer||count!==1||await notice.count()!==1)throw Error('notification_or_fee_requires_inspection');
  await notice.uncheck();if(await notice.isChecked())throw Error('cancellation_notification_not_disabled');
  reviewedNotification=true;
 }
 let text=await dialog.innerText();
 if(reviewedNotification)text=text.replace('Send a cancellation notification','').replace('Send a message informing the client their appointment has been updated','');
 if(/notify|notification|send.*email|charge.*fee.*£[1-9]/i.test(text))throw Error('notification_or_fee_requires_inspection');
 return{notificationDisabled:reviewedNotification,noFee:true};
}
// All writes are journalled BEFORE the UI submission on the existing encrypted
// profile volume. A lost response never licenses a second click on Save.
export function createFreshaBookingBrowser({context,root,verifyBusiness,clock=Date.now,telemetry}){
 const dir=join(root,'booking-journal');let stage='starting',timing;const mark=name=>{timing?.mark(name);return name;};const network=new WeakMap(),preparedPages=new Map();
 function retain(id,fingerprint,p,extra={}){for(const [key,value] of preparedPages){clearTimeout(value.timer);value.p.close().catch(()=>{});preparedPages.delete(key);}const lifetime=extra.beforeIds?120000:10*60000;const entry={p,fingerprint,...extra,expires:clock()+lifetime};entry.timer=setTimeout(()=>{if(preparedPages.get(id)===entry){preparedPages.delete(id);p.close().catch(()=>{});}},lifetime);entry.timer.unref?.();preparedPages.set(id,entry);}
 function observe(p){if(network.has(p)||!p.on)return;const errors=[],pending=new Map();network.set(p,{errors,pending});const info=r=>{try{return{host:new URL(r.url()).hostname,type:r.resourceType()};}catch{return{type:'unknown'};}};p.on('request',r=>pending.set(r,{...info(r),at:clock()}));p.on('requestfinished',r=>pending.delete(r));p.on('requestfailed',r=>{pending.delete(r);errors.push({...info(r),failure:r.failure()?.errorText?.slice(0,100)});if(errors.length>20)errors.shift();});p.on('response',r=>{if(r.status()>=400){errors.push({...info(r.request()),status:r.status()});if(errors.length>20)errors.shift();}});}
 async function load(id){if(!/^fresha_proposal_[a-f0-9]{40}$/.test(id||''))throw Error('invalid_proposal_id');try{return JSON.parse(await readFile(join(dir,id+'.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
 async function save(id,data){await mkdir(dir,{recursive:true,mode:0o700});const path=join(dir,id+'.json');await writeFile(path+'.tmp',JSON.stringify(data),{mode:0o600});await rename(path+'.tmp',path);}
 async function open(date){const p=await context.newPage();observe(p);p.setDefaultTimeout(30000);try{await p.bringToFront();await p.goto(calendar(date),{waitUntil:'domcontentloaded'});origin(p);await p.getByRole('button',{name:'Add',exact:true}).waitFor();return p;}catch(e){await p.close().catch(()=>{});throw e;}}
 async function available(p,d,{select=false}={}){try{
  stage=mark('service_selection');
  if(d.customer){
   stage=mark('customer_profile_navigation');const c=d.customer;if(!/^\d{4,20}$/.test(c.id)||!c.email||!c.name)throw Error('verified_customer_binding_required');
   await p.goto(`${ORIGIN}/clients/list/drawer/clients/${c.id}?client-list-offset=0&client-list-query=${encodeURIComponent(c.email)}`,{waitUntil:'domcontentloaded'});
   const u=new URL(p.url());if(u.origin!==ORIGIN||u.pathname!==`/clients/list/drawer/clients/${c.id}`)throw Error('customer_profile_origin_mismatch');
   stage=mark('customer_profile_loaded');await p.getByRole('button',{name:c.email,exact:true}).waitFor();stage=mark('customer_book_now');await p.getByRole('button',{name:'Book now',exact:true}).click({noWaitAfter:true});
   stage=mark('customer_calendar_navigation');await waitForCustomerCalendar(p,c.id);
   stage=mark('customer_available_times');await openCustomerServicePicker(p,d.service);
  }else{await p.getByRole('button',{name:'Add',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:'Appointment',exact:true}).click({noWaitAfter:true});}
  stage=mark('service_picker');const service=p.getByRole('button',{name:d.service,exact:true});await service.or(p.getByText('View available times',{exact:true})).first().waitFor();if(!await service.isVisible())await p.getByText('View available times',{exact:true}).click({noWaitAfter:true});
  await service.click({noWaitAfter:true});stage=mark('service_continue');await p.getByRole('button',{name:'Continue',exact:true}).click({noWaitAfter:true});stage=mark('team_selection');await p.getByRole('button',{name:'Any team member',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:d.barber,exact:true}).click({noWaitAfter:true});stage=mark('date_verification');await verifyFreshaAvailabilityDate(p,d.date,{select:!!d.customer});
  const dialog=p.getByRole('dialog',{name:'Select a time',exact:true}).or(p.getByRole('dialog',{name:'New appointment',exact:true})),slots=dialog.getByText(/^\d{1,2}:\d{2}\s*(am|pm)$/i),empty=dialog.getByText(/^(?:No available times|No times available|No availability|Fully booked)(?:[.!]?| for .+| on .+)$/i);
  stage=mark('available_times');await slots.first().or(empty).first().waitFor({timeout:30000});const labels=(await slots.allTextContents()).map(t=>t.trim().replace(/\s+/g,' ').toLowerCase());if(!labels.includes(d.time))throw Error('slot_unavailable_original_unchanged');
  if(!select)return;
  stage=mark('time_selection');let card=dialog.getByText(d.time,{exact:true}),found=false;
  for(let n=0;n<6;n++){card=card.locator('..');if(await card.getByRole('button').count()===1&&await card.getByRole('heading').count()===1){await card.getByRole('button').click({noWaitAfter:true});found=true;break;}}
  if(!found)throw Error('time_control_needs_inspection');stage=mark('time_continue');await continueToBookingSummary(p,dialog);stage=mark('save_control');
 }catch(error){try{const u=new URL(p.url());if(u.origin===ORIGIN){await writeFile(join(root,'booking-availability-failure.json'),JSON.stringify({at:new Date(clock()).toISOString(),stage,path:u.pathname,error:String(error.message).slice(0,1600)}),{mode:0o600});const dialogs=p.getByRole('dialog');const target=await dialogs.count()?dialogs.last():p.locator('body');await writeFile(join(root,'booking-availability-failure-controls.txt'),await target.ariaSnapshot({timeout:2000}),{mode:0o600});}}catch{}throw error;} }
 async function validateForm(p,d){origin(p);const dialog=p.getByRole('dialog').filter({hasText:d.service.trim()}).filter({has:p.getByRole('button',{name:/^(Options|Save)$/})});await dialog.waitFor();if(await dialog.getByText('Appointments have a new look',{exact:true}).isVisible())await dialog.getByRole('button',{name:'Dismiss',exact:true}).click({noWaitAfter:true});const text=await dialog.innerText();
  if(!text.includes(d.service.trim())||!text.includes(d.barber)||!text.includes(`${d.durationMinutes}m`))throw Error('booking_form_mismatch');
  if(d.customer){
   if(!text.includes(d.customer.email)||!text.split('\n').some(line=>line.trim()===d.customer.name))throw Error('customer_form_binding_mismatch');
   if(new URL(p.url()).pathname.includes('new-appointment')&&new URL(p.url()).searchParams.get('appt_customerId')!==d.customer.id)throw Error('customer_form_binding_mismatch');
  }else if(!/or leave empty for walk-ins/i.test(text))throw Error('booking_form_mismatch');
  if(!hasAppointmentSummary(text,d))throw Error('booking_summary_mismatch');await verifyAppointmentDate(p,d.date);
  if(conflict(text))throw Error('slot_conflict_original_unchanged');
  if(await dialog.getByRole('checkbox').count())throw Error('notification_controls_require_inspection');
  return dialog;
 }
 async function details(expected,{cancelled=false,detailUrl=null,existingPage=null}={}){
  if(!/^[0-9]{4,20}$/.test(expected.appointmentId||''))throw Error('appointment_reference_required');
  // A saved, exact-ID detail URL does not need the calendar's Add control.
  // Drawer restoration can hide that unrelated control even when details work.
  const p=existingPage||(detailUrl?await context.newPage():await open(expected.date));observe(p);p.setDefaultTimeout(30000);await p.bringToFront();
  try{
   stage=mark('detail_navigation');
   if(cancelled&&!detailUrl)throw Error('cancelled_detail_reference_missing');
   if(detailUrl){const u=new URL(detailUrl);if(u.origin!==ORIGIN||u.searchParams.get('focusedBookingId')!==expected.appointmentId||u.searchParams.get('location_id')!==LOCATION||!u.pathname.includes('/view-appointment/'))throw Error('appointment_url_binding_invalid');await p.goto(detailUrl,{waitUntil:'domcontentloaded'});}
   else{const card=p.locator(`[id="calendar-event-booking-${expected.appointmentId}"]`);await card.waitFor({timeout:30000});const text=await card.innerText();if(!text.includes(expected.customer?.name||'Walk-in')||!text.includes(expected.service.trim()))throw Error('appointment_customer_or_service_mismatch');await card.click({noWaitAfter:true});}
   stage=mark('detail_loaded');const d=p.getByRole('dialog').filter({hasText:expected.service.trim()}).filter({has:p.getByRole('button',{name:'Options',exact:true})});await d.getByRole('button',{name:'Options',exact:true}).waitFor({timeout:60000});if(!hasAppointmentSummary(await d.innerText(),expected))throw Error('booking_summary_mismatch');await verifyAppointmentDate(p,expected.date);
   const u=origin(p);if(u.searchParams.get('focusedBookingId')!==expected.appointmentId||!u.pathname.includes('/view-appointment/'))throw Error('appointment_url_binding_invalid');
   if(cancelled){await d.getByText('Cancelled',{exact:true}).first().waitFor();if(expected.customer){await d.getByRole('button',{name:expected.customer.email,exact:true}).waitFor();}else await d.getByText('Walk in',{exact:true}).waitFor();}
   else{if(await d.getByRole('button',{name:'Cancelled',exact:true}).isVisible())throw Error('original_booking_cancelled');await validateForm(p,expected);}
   return{p,detailUrl:p.url()};
  }catch(e){try{const u=origin(p);if(u.searchParams.get('focusedBookingId')===expected.appointmentId){const n=network.get(p);await writeFile(join(root,'booking-detail-failure.json'),JSON.stringify({stage,appointmentId:expected.appointmentId,expectedTime:expected.time,path:u.pathname,dialogs:await p.getByRole('dialog').count(),networkErrors:n?.errors||[],pending:[...(n?.pending.values()||[])].map(x=>({host:x.host,type:x.type,ageMs:clock()-x.at})),error:String(e.message).slice(0,600)}),{mode:0o600});await writeFile(join(root,'booking-detail-failure-controls.txt'),await p.getByRole('dialog').first().ariaSnapshot({timeout:2000}),{mode:0o600});}}catch{}await p.close();
   // Fresha can leave a deep-linked drawer empty while the calendar still
   // works. One read-only fallback opens the exact journalled calendar card.
   // Never fall back on a mismatch, cancellation, or a retained edit form;
   // never search by name/time or repeat Apply/Save.
   if(e.name==='TimeoutError'&&detailUrl&&!cancelled&&!existingPage){stage=mark('detail_calendar_recovery');return details(expected);}
   throw e;}
 }
 async function identify(j,existingPage=null){
  if(j.appointmentId)return j;
  if(!j.attempted||!j.details||!j.submittedAt||!Array.isArray(j.beforeIds))throw Error('creation_reference_requires_reconciliation');
  stage=mark('creation_reconciliation');const calendarPage=existingPage||await context.newPage();observe(calendarPage);calendarPage.setDefaultTimeout(30000);await calendarPage.bringToFront();
  try{const id=await readCreationCandidate(calendarPage,j);
  // Exact service, staff, time, walk-in state and URL binding are checked first.
  // Then require the provider's creation audit for this account and Save minute.
  const found=await details({...j.details,appointmentId:id},{existingPage:calendarPage});
  await found.p.getByRole('button',{name:'Options',exact:true}).click({noWaitAfter:true});await found.p.getByRole('menuitem',{name:'View appointment activity',exact:true}).click({noWaitAfter:true});const activity=found.p.getByRole('group',{name:'Appointment activity',exact:true});await activity.getByText('Appointment created',{exact:true}).waitFor();const audit=verifyCreationAudit(await activity.innerText(),j.submittedAt);j={...j,appointmentId:id,detailUrl:found.detailUrl,reconciliation:{...audit,source:'Fresha appointment activity',verifiedAt:new Date(clock()).toISOString()}};await save(j.proposalId,j);return j;}finally{if(!existingPage)await calendarPage.close().catch(()=>{});}
 }
 async function verified(q,j,existingPage=null){
  const identifiedNow=!j.appointmentId;
  if(identifiedNow&&q.action!=='create')throw Error('original_appointment_reference_required');
  j=await identify(j,existingPage);const expected={...q.details,appointmentId:j.appointmentId};
  let result;
  // A newly identified creation already passed exact customer/service/date/time
  // read-back and the provider audit in this call. Do not reload the same large
  // application twice more. Previously known IDs still require a fresh read.
  try{result=identifiedNow?{p:existingPage,detailUrl:j.detailUrl}:await details(expected,{cancelled:q.action==='cancel',detailUrl:q.action==='create'&&!existingPage?null:j.detailUrl,existingPage});}
  catch(error){
   if(!['booking_summary_mismatch','booking_date_mismatch'].includes(error.message)||q.action!=='reschedule'||q.original?.appointmentId!==j.appointmentId)throw error;
   // A failed move is not a successful reschedule. Positively read the original
   // exact booking, retaining the attempted journal and requiring new consent.
   const original=await details(q.original,{detailUrl:j.detailUrl});
   try{if(await original.p.getByText('Cancelled',{exact:true}).isVisible())throw Error('original_booking_cancelled');}
   finally{await original.p.close();}
   return{state:'booking_unchanged',proposalId:q.proposalId,action:q.action,appointmentId:j.appointmentId,originalReceipt:{...q.original,observedAt:new Date(clock()).toISOString()},reason:'original_booking_unchanged'};
  }
  let bookingReference=j.reconciliation?.reference||j.receipt?.bookingReference||q.original?.bookingReference||null;
  if(!bookingReference&&q.details.customer){
   await result.p.getByRole('button',{name:'Options',exact:true}).click({noWaitAfter:true});await result.p.getByRole('menuitem',{name:'View appointment activity',exact:true}).click({noWaitAfter:true});
   const activity=result.p.getByRole('group',{name:'Appointment activity',exact:true});await activity.getByText('Appointment created',{exact:true}).waitFor();
   const audit=verifyCreationAudit(await activity.innerText(),j.submittedAt);bookingReference=audit.reference;j={...j,reconciliation:{...audit,source:'Fresha appointment activity',verifiedAt:new Date(clock()).toISOString()}};
  }
  await result.p?.close();
  const receipt={state:'booking_verified',proposalId:q.proposalId,action:q.action,...q.details,appointmentId:j.appointmentId,bookingReference,cancelled:q.action==='cancel',walkIn:!q.details.customer,customerRef:q.details.customer?.id||null,customerCreated:false,notificationSafety:j.notificationSafety||null,notifications:q.details.customer?'provider_settings':false,observedAt:new Date(clock()).toISOString()};
  await save(q.proposalId,{...j,detailUrl:result.detailUrl,receipt});return receipt;
 }
 return{async run(operation,q){let p,j,notificationSafety;timing=telemetry?.begin(operation);stage=mark('business');try{
  if(q.testOnly!==true||!['create','reschedule','cancel'].includes(q.action))throw Error('customer_write_not_released');
  if(!await verifyBusiness())throw Error(verifyBusiness.failureReason||'fresha_reauthentication_required');
  j=await load(q.proposalId);
  const fingerprint=bookingHash({action:q.action,details:q.details,original:q.original});
  if(j&&j.fingerprint!==fingerprint)throw Error('proposal_details_changed');
  if(operation==='booking_reconcile'){if(!j?.attempted)throw Error('no_provider_submission_recorded');return await verified(q,j);}
  if(operation==='booking_commit'&&j?.attempted)return await verified(q,j);
  if(operation==='booking_commit'&&(q.authority?.kind!=='isolated_owner_test'||Date.parse(q.authority.expiresAt)<=clock()))throw Error('booking_authority_expired');
  if(operation==='booking_commit'&&q.details.customer){stage=mark('notification_preflight');if(q.action==='create'&&q.authority.notificationScope){const scope=q.authority.notificationScope;if(scope.customer?.id!==q.details.customer.id||scope.testRunId!==(q.details.customer.testRunId||'legacy')||scope.action!=='suppress')throw Error('notification_scope_binding_mismatch');await ownerNotifications(context,root,scope,clock);}
   notificationSafety=await verifyEmailOnlyNotifications(context,q.details.customer,clock);}
  if(q.action!=='cancel'&&Date.parse(q.details.start)<clock()+60000)throw Error('booking_time_passed');
  if(q.action==='create'){
   // Reuse only the exact, recent unsaved form that Fresha already prepared.
   // Rebuilding it doubled expensive navigation on the shared cloud CPU. The
   // fingerprint, short lifetime, live form conflicts and notification check
   // still fence Save; a process restart simply falls back to fresh preparation.
   let held=operation==='booking_commit'?preparedPages.get(q.proposalId):null;
   if(held){preparedPages.delete(q.proposalId);clearTimeout(held.timer);p=held.p;if(held.fingerprint!==fingerprint)throw Error('prepared_page_binding_expired');if(held.expires<=clock()){await p.close();p=null;held=null;}}
   let beforeIds;
   if(held){
    // A prepared form is not a reservation. Recheck current provider availability
    // after customer confirmation, before journalling or touching Save.
    const check=await open(q.details.date);
    try{await check.locator('[id^="calendar-event-booking-"]').first().waitFor();beforeIds=await check.locator('[id^="calendar-event-booking-"]').evaluateAll(es=>es.map(e=>e.id));await available(check,q.details);}
    finally{await check.close();}
    stage=mark('prepared_form_resume');await p.bringToFront();
   }
   else{stage=mark('calendar');p=await open(q.details.date);stage=mark('calendar_baseline');await p.locator('[id^="calendar-event-booking-"]').first().waitFor();beforeIds=await p.locator('[id^="calendar-event-booking-"]').evaluateAll(es=>es.map(e=>e.id));}
   // Empty/loading calendars are not a safe baseline for duplicate reconciliation.
   if(!beforeIds.length)throw Error('calendar_baseline_not_loaded');
   if(!held)await available(p,q.details,{select:true});stage=mark('form_validation');const d=await validateForm(p,q.details);
   if(operation==='booking_prepare'){
    // An unsaved walk-in form has no selected customer. Retain its control
    // structure privately for adapting the client-selection UI, never logs.
    await writeFile(join(root,'booking-form-controls.txt'),await d.ariaSnapshot(),{mode:0o600});
    retain(q.proposalId,fingerprint,p,{beforeIds});p=null;
    return{state:'booking_prepared',proposalId:q.proposalId,action:q.action,...q.details,walkIn:!q.details.customer,customerRef:q.details.customer?.id||null,notifications:q.details.customer?'provider_settings':false,customerCreated:false};
   }
   j={proposalId:q.proposalId,fingerprint,notificationSafety,details:q.details,beforeIds,attempted:true,submittedAt:new Date(clock()).toISOString()};await save(q.proposalId,j);
   stage=mark('submission');await d.getByRole('button',{name:'Save',exact:true}).click({noWaitAfter:true});await p.waitForURL(u=>!u.pathname.includes('new-appointment'),{timeout:20000}).catch(()=>{});
   // The URL is accepted only when it binds an exact booking, never an appointment-group ID.
   const id=new URL(p.url()).searchParams.get('focusedBookingId');if(/^[0-9]{4,20}$/.test(id||'')&&!beforeIds.includes('calendar-event-booking-'+id)){j={...j,appointmentId:id};await save(q.proposalId,j);}
   stage=mark('readback');return await verified(q,j,p);
  }
  // Changes are permitted only to a newly created, journalled test ID from this
  // executor. A supplied or pre-existing customer booking can never pass this gate.
  const original=q.original;if(!original?.proposalId)throw Error('original_receipt_required');
  const prior=await load(original.proposalId);if(!prior?.receipt||prior.receipt.appointmentId!==original.appointmentId||prior.receipt.cancelled)throw Error('original_journal_binding_invalid');
  assertSameBooking(original,prior.receipt);
  const held=operation==='booking_commit'?preparedPages.get(q.proposalId):null;
  if(held){preparedPages.delete(q.proposalId);clearTimeout(held.timer);p=held.p;if(held.fingerprint!==fingerprint||held.expires<=clock())throw Error('prepared_page_binding_expired');}
  // The availability picker owns an unsaved appointment form. Do not navigate
  // that page into the existing appointment: Fresha can leave its drawer
  // requests pending. Read availability in a disposable page, then load the
  // journal-bound appointment separately. No Save is involved in this check.
  if(q.action==='reschedule'){const check=await open(q.details.date);try{await available(check,q.details);}finally{await check.close();}}
  stage=mark('original_readback');let loaded;
  if(held){await p.close();p=null;loaded=await details(original);p=loaded.p;}
  else{loaded=await details(original,{detailUrl:prior.detailUrl,existingPage:p});p=loaded.p;}
  if(operation==='booking_prepare'){
   if(q.action==='cancel'&&q.details.customer){
    // Inspect the exact confirmation without submitting. Customer dialogs may
    // differ from walk-ins; keep their contents on the private profile volume.
    await p.getByRole('button',{name:'Options',exact:true}).click({noWaitAfter:true});await p.getByRole('menuitem',{name:'Cancel',exact:true}).click({noWaitAfter:true});
    const review=p.getByRole('dialog',{name:'Are you sure you want to cancel?',exact:true});await review.getByText('No fee will be charged',{exact:true}).waitFor();
    await writeFile(join(root,'booking-cancel-review-controls.txt'),await review.ariaSnapshot(),{mode:0o600});
   }else{retain(q.proposalId,fingerprint,p);p=null;}
   return{state:'booking_prepared',proposalId:q.proposalId,action:q.action,...q.details,walkIn:!q.details.customer,customerRef:q.details.customer?.id||null,notifications:q.details.customer?'provider_settings':false,customerCreated:false};
  }
  j={proposalId:q.proposalId,fingerprint,notificationSafety,details:q.details,appointmentId:original.appointmentId,detailUrl:loaded.detailUrl,attempted:true,submittedAt:new Date(clock()).toISOString()};
  if(q.action==='reschedule'){
   stage=mark('date_time_editor');const apply=await prepareAppointmentDateTime(p,original,q.details);
   // Apply can persist the change. Journal first; never repeat an uncertain Apply.
   stage=mark('reschedule_apply');await save(q.proposalId,j);await apply.click({noWaitAfter:true});await apply.waitFor({state:'hidden'});
   stage=mark('reschedule_form');await validateForm(p,q.details);
   const saveButton=p.getByRole('button',{name:'Save',exact:true});
   if(await saveButton.isVisible()){stage=mark('reschedule_save');await saveButton.click({noWaitAfter:true});await saveButton.waitFor({state:'hidden'});}
  }else{
   stage=mark('cancel_confirmation');
   await p.getByRole('button',{name:'Options',exact:true}).click({noWaitAfter:true});await p.getByRole('menuitem',{name:'Cancel',exact:true}).click({noWaitAfter:true});const d=p.getByRole('dialog',{name:'Are you sure you want to cancel?',exact:true});await d.getByText('No fee will be charged',{exact:true}).waitFor();
   await verifyCancellationControls(d,{customer:!!q.details.customer});
   await writeFile(join(root,'booking-cancel-final-controls.txt'),await d.ariaSnapshot(),{mode:0o600});
   await save(q.proposalId,j);await d.getByRole('button',{name:'Cancel appointment',exact:true}).click({noWaitAfter:true});await d.getByRole('button',{name:'Cancel appointment',exact:true}).waitFor({state:'hidden'});
  }
  stage=mark('readback');return await verified(q,j,p);
 }catch(e){const persisted=q?.proposalId?await load(q.proposalId).catch(()=>null):null;await writeFile(join(root,'booking-failure.json'),JSON.stringify({at:new Date(clock()).toISOString(),proposalId:q?.proposalId,operation,stage,submissionRecorded:persisted?.attempted===true,appointmentId:persisted?.appointmentId||null,error:e.name==='TimeoutError'?'timeout':'provider_control',browserOperation:/(?:page|locator)\.[A-Za-z]+/.exec(e.message||'')?.[0]||null}),{mode:0o600}).catch(()=>{});try{if(p&&persisted?.attempted&&stage==='reschedule_save'){origin(p);await writeFile(join(root,'booking-save-failure-controls.txt'),await p.getByRole('dialog').last().ariaSnapshot({timeout:2000}),{mode:0o600});}if(p&&!persisted?.attempted&&origin(p).pathname.includes('new-appointment'))await writeFile(join(root,'booking-failure-controls.txt'),await p.getByRole('dialog').last().ariaSnapshot({timeout:2000}),{mode:0o600});}catch{}return{state:persisted?.attempted?'uncertain':'blocked',proposalId:q?.proposalId,reason:/^[a-z_]{1,80}$/.test(e.message)?e.message:'provider_'+stage+'_needs_inspection',submissionRecorded:persisted?.attempted===true};}finally{await p?.close().catch(()=>{});timing?.end();}}};
}
