import {prepareAppointmentDateTime} from './fresha-appointment-date.js';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// Read controls on an unsaved, customer-free form. Date/time changes are local
// to that new form. No Save, checkout, existing appointment or notification
// setting is touched by this probe.
export async function inspectAppointmentControls(context,root){
 const p=await context.newPage();p.setDefaultTimeout(30000);await p.bringToFront();let stage='calendar';
 const capture=async name=>writeFile(join(root,'inspection-'+name+'.txt'),await p.getByRole('dialog').last().ariaSnapshot(),{mode:0o600});
 try{
  await p.goto('https://partners.fresha.com/calendar?view=day&location_id=139805&calendar_selected_resources=e-working',{waitUntil:'domcontentloaded'});
  const u=new URL(p.url());if(u.origin!=='https://partners.fresha.com'||u.searchParams.get('location_id')!=='139805')throw Error('inspection_origin_mismatch');
  await p.getByRole('button',{name:'Add',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:'Appointment',exact:true}).click({noWaitAfter:true});
  const service=p.getByRole('button',{name:'Haircut (no beard trim )',exact:true});await service.or(p.getByText('View available times',{exact:true})).first().waitFor();if(!await service.isVisible())await p.getByText('View available times',{exact:true}).click({noWaitAfter:true});
  await service.click({noWaitAfter:true});await p.getByRole('button',{name:'Continue',exact:true}).click({noWaitAfter:true});
  stage='times';const dialog=p.getByRole('dialog').last();await dialog.getByText('Available times',{exact:true}).waitFor();const first=dialog.getByText(/^\d{1,2}:\d{2}\s*(am|pm)$/i).first();await first.waitFor();let card=first,selected=false;
  for(let n=0;n<6;n++){card=card.locator('..');if(await card.getByRole('button').count()===1&&await card.getByRole('heading').count()===1){await card.getByRole('button').click({noWaitAfter:true});selected=true;break;}}
  if(!selected)throw Error('inspection_time_control_unknown');await p.getByRole('button',{name:'Continue',exact:true}).click({noWaitAfter:true});await p.getByRole('button',{name:'Save',exact:true}).waitFor();
  if(!new URL(p.url()).pathname.includes('new-appointment'))throw Error('inspection_unsaved_form_required');
  stage='summary';await capture('summary');const summary=await p.getByRole('dialog').last().innerText(),parts=/^(\d{1,2}:\d{2} (?:am|pm))\s*•\s*(\d+)m\s*•\s*(.+)$/m.exec(summary);if(!parts)throw Error('inspection_summary_unrecognised');
  const dateButton=p.getByRole('heading',{level:1}).getByRole('button');if(await dateButton.count()!==1)throw Error('inspection_date_control_ambiguous');
  stage='date';await dateButton.click({noWaitAfter:true});await capture('date');
  await writeFile(join(root,'inspection-date-inputs.json'),JSON.stringify(await p.getByRole('dialog').last().locator('input').evaluateAll(es=>es.map(e=>({type:e.type,placeholder:e.placeholder,ariaLabel:e.getAttribute('aria-label'),value:e.value})))),{mode:0o600});
  await writeFile(join(root,'inspection-date-buttons.json'),JSON.stringify(await p.getByRole('group',{name:'Edit date and time',exact:true}).getByRole('button').evaluateAll(es=>es.map(e=>({text:e.textContent,attributes:Object.fromEntries([...e.attributes].filter(a=>/aria|data-qa/.test(a.name)).map(a=>[a.name,a.value]))})))),{mode:0o600});
  await p.getByRole('group',{name:'Edit date and time',exact:true}).getByRole('button',{name:'Back',exact:true}).click({noWaitAfter:true});
  stage='service';await service.click({noWaitAfter:true});await p.getByLabel('Start time',{exact:true}).waitFor();await capture('service');await p.getByRole('group',{name:'Edit service',exact:true}).getByRole('button',{name:'Back',exact:true}).click({noWaitAfter:true});
  stage='different_day_form';const date=new Date().toISOString().slice(0,10),next=new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10);const apply=await prepareAppointmentDateTime(p,{date,barber:parts[3].trim()},{date:next,barber:parts[3].trim(),time:'5:50 pm'});
  if(!new URL(p.url()).pathname.includes('new-appointment'))throw Error('inspection_unsaved_form_required');
  await apply.click({noWaitAfter:true});await p.getByRole('group',{name:'Edit date and time',exact:true}).waitFor({state:'hidden'});await p.getByRole('button',{name:'Save',exact:true}).waitFor();await capture('different-day-unsaved-summary');
  return{state:'controls_inspected',writes:false,stage};
 }catch(e){await writeFile(join(root,'inspection-failure.json'),JSON.stringify({stage,error:String(e.message).slice(0,1000)}),{mode:0o600});await capture('failed-controls').catch(()=>{});throw e;}finally{await p.close();}
}
