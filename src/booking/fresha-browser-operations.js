import {inspectAppointmentControls} from './fresha-control-inspection.js';
import {lookupFreshaCustomer} from './fresha-customer-lookup.js';
import {verifyFreshaAvailabilityDate} from './fresha-date-control.js';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createFreshaBookingBrowser} from './fresha-booking-browser.js';
import {ownerNotifications} from './fresha-owner-notifications.js';
const LOCATION='139805',origin='https://partners.fresha.com';
export function readFreshaSelector(snapshot,{team=false}={}){
 const blocks=[];let current;
 for(const line of snapshot.split('\n')){const match=/^\s*- button ("(?:[^"\\]|\\.)*")/.exec(line);if(match){current={name:JSON.parse(match[1]),lines:[]};blocks.push(current);}else if(current)current.lines.push(line);}
 if(team)return blocks.map(x=>x.name).filter(x=>x!=='Any team member');
 return blocks.flatMap(x=>{const text=x.lines.join('\n'),duration=/\b(\d+)m\b/.exec(text),price=/(from )?£(\d+(?:\.\d+)?)/.exec(text);return duration&&price?[{name:x.name,durationMinutes:Number(duration[1]),priceGbp:Number(price[2]),priceFrom:!!price[1]}]:[];});
}
export function createFreshaBrowserOperations({context,root,verifyBusiness,telemetry}){
 const bookings=createFreshaBookingBrowser({context,root,verifyBusiness,telemetry});
 return{async run(operation,request){let p,stage='business';const timing=operation.startsWith('booking_')?null:telemetry?.begin(operation),mark=name=>{timing?.mark(name);return name;};try{
 if(['booking_prepare','booking_commit','booking_reconcile'].includes(operation))return await bookings.run(operation,request);
 if(!await verifyBusiness())return{state:'blocked',reason:verifyBusiness.failureReason||'fresha_reauthentication_required'};
 if(operation==='booking_controls')return await inspectAppointmentControls(context,root);
 if(operation==='owner_notifications')return await ownerNotifications(context,root,request);
 if(operation==='customer_lookup'){stage=mark('customer_lookup');return await lookupFreshaCustomer(context,request);}
 const date=operation==='availability'?request.date:new Date().toISOString().slice(0,10);
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(date))throw Error('invalid_date');
 stage=mark('calendar');p=await context.newPage();await p.bringToFront();p.setDefaultTimeout(12000);p.setDefaultNavigationTimeout(30000);await p.goto(origin+'/calendar?date='+date+'&view=day&location_id='+LOCATION+'&calendar_selected_resources=e-working',{waitUntil:'domcontentloaded'});
 const u=new URL(p.url());if(u.origin!==origin||u.searchParams.get('location_id')!==LOCATION)throw Error('wrong_calendar');
 stage=mark('add_menu');await p.getByRole('button',{name:'Add',exact:true}).click({noWaitAfter:true});stage=mark('appointment_menu');await p.getByRole('button',{name:'Appointment',exact:true}).click({noWaitAfter:true});stage=mark('available_times');
 // Inspect only the new, unsaved appointment drawer. Never export the calendar
 // or an existing customer's booking as troubleshooting data.
 if(new URL(p.url()).pathname.includes('new-appointment'))await writeFile(join(root,'new-appointment-controls.txt'),await p.getByRole('dialog').last().ariaSnapshot(),{mode:0o600});
 // Fresha's December drawer opens directly on services; November first
 // required View available times. Accept only either observed UI state.
 const serviceControl=p.getByRole('button',{name:'Haircut (no beard trim )',exact:true});
 await serviceControl.or(p.getByText('View available times',{exact:true})).first().waitFor();
 if(!await serviceControl.isVisible())await p.getByText('View available times',{exact:true}).click({noWaitAfter:true});
 stage=mark('service_selector');const dialog=p.getByRole('dialog').last();await dialog.getByRole('button',{name:'Haircut (no beard trim )',exact:true}).waitFor();
 if(operation==='catalogue'){
 const serviceSnapshot=await dialog.ariaSnapshot();await writeFile(join(root,'service-selector.txt'),serviceSnapshot,{mode:0o600});
 const services=readFreshaSelector(serviceSnapshot);
 stage=mark('service_continue');await dialog.getByRole('button',{name:'Haircut (no beard trim )',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:'Continue',exact:true}).or(p.getByRole('button',{name:'Save',exact:true})).first().waitFor();await writeFile(join(root,'service-chosen-controls.txt'),await p.getByRole('dialog').last().ariaSnapshot(),{mode:0o600});await p.getByRole('button',{name:'Continue',exact:true}).click({noWaitAfter:true});stage=mark('team_selector');await p.getByRole('button',{name:'Any team member',exact:true}).click({noWaitAfter:true});const hamood=p.getByRole('button',{name:'Hamood',exact:true});await hamood.waitFor();let team=hamood;for(let depth=0;depth<6;depth++){team=team.locator('..');if(await team.getByRole('button',{name:'Any team member',exact:true}).count()===1&&await team.getByRole('button',{name:'Hamood',exact:true}).count()===1&&await team.getByRole('button').count()<=12)break;}await writeFile(join(root,'team-selector.txt'),await team.ariaSnapshot(),{mode:0o600});const staff=readFreshaSelector(await team.ariaSnapshot(),{team:true});return{state:'catalogue_read',services,staff};
 }
 if(operation!=='availability')throw Error('unsupported_operation');
 await dialog.getByRole('button',{name:request.service,exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:'Continue',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:'Any team member',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:request.barber,exact:true}).click({noWaitAfter:true});stage=mark('date_selector');await verifyFreshaAvailabilityDate(p,date);
 stage=mark('time_selector');const d=p.getByRole('dialog',{name:'Select a time',exact:true}).or(p.getByRole('dialog',{name:'New appointment',exact:true}));await d.getByText('Available times',{exact:true}).waitFor();const times=d.getByText(/^\d{1,2}:\d{2}\s*(am|pm)$/i);const empty=d.getByText(/^(?:No available times|No times available|No availability|Fully booked)(?:[.!]?| for .+| on .+)$/i);await times.first().or(empty).first().waitFor({timeout:15000});const observedTimes=(await times.allTextContents()).map(x=>x.trim().replace(/\s+/g,' ').toLowerCase());const emptyVerified=observedTimes.length===0&&await empty.isVisible().catch(()=>false);await writeFile(join(root,'availability-selector.txt'),await d.ariaSnapshot(),{mode:0o600});if(!observedTimes.length&&!emptyVerified)throw Error('availability_not_loaded');return{state:'availability_read',...request,times:observedTimes,emptyVerified};
 }catch(e){if(operation==='customer_lookup'&&/^customer_lookup_[a-z_]+$/.test(e.operationStage||''))stage=e.operationStage;if(p&&operation==='availability'){try{if(new URL(p.url()).origin===origin&&new URL(p.url()).pathname.includes('new-appointment'))await writeFile(join(root,'availability-selector.txt'),await p.getByRole('dialog').last().ariaSnapshot({timeout:2000}),{mode:0o600});}catch{ /* Diagnostics must never hide the original failure or strand its lease. */ }}await writeFile(join(root,'last-read-diagnostic.json'),JSON.stringify({operation,stage,at:new Date().toISOString(),error:e.name==='TimeoutError'?'timeout':'selector_or_navigation',onExpectedOrigin:operation==='customer_lookup'?e.onExpectedOrigin===true:p?new URL(p.url()).origin===origin:false}),{mode:0o600}).catch(()=>{});return{state:'blocked',reason:/^[a-z_]+$/.test(e.message)?e.message:'provider_'+stage+'_needs_inspection'};}finally{await p?.close().catch(()=>{});timing?.end();}}};
}
