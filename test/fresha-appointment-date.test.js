import test from 'node:test';import assert from 'node:assert/strict';
import {appointmentDateLabel,prepareAppointmentDateTime} from '../src/booking/fresha-appointment-date.js';
test('appointment label uses the exact London day and rejects impossible dates',()=>{assert.equal(appointmentDateLabel('2026-12-19'),'Sat 19 Dec');assert.equal(appointmentDateLabel('2027-01-02'),'Sat 2 Jan');assert.throws(()=>appointmentDateLabel('2026-12-32'));});
for(const blocked of[false,true])test('date editor selects a full ISO date and exact time but never presses Apply: '+blocked,async()=>{
 const clicks=[];let selected=null;
 const control=name=>({async waitFor(){},async isVisible(){return true;},async count(){return 1;},async isEnabled(){return !blocked;},async getAttribute(){return blocked?'true':null;},async innerText(){return name==='time'?'1:30 pm':'';},async click(){if(name==='Apply')throw Error('must_not_apply_before_journal');clicks.push(name);},getByRole(){return control('date');}});
 const editor={async waitFor(){},getByRole(role,{name}={}){return role==='checkbox'?{async count(){return 0;}}:control(name);},locator(selector){selected=selector;return control('day');},getByLabel(){return control('time');},async innerText(){return 'Edit date and time';}};
 const page={getByRole(role,{name}={}){return role==='group'?editor:control(role==='heading'?'heading':'option');}};
 const original={date:'2026-12-19',barber:'Hamood'},target={date:'2026-12-21',barber:'Hamood',time:'1:30 pm'};
 if(blocked)await assert.rejects(()=>prepareAppointmentDateTime(page,original,target),/target_date_unavailable/);else assert.ok(await prepareAppointmentDateTime(page,original,target));
 assert.equal(selected,'button[data-qa="edit-date-and-time-calendar-day-2026-12-21"]');assert.ok(!clicks.includes('Apply'));if(blocked)assert.ok(!clicks.includes('day'));
});
for(const mode of ['suggested','dropdown','unchanged'])test('exact time uses observed suggestions or dropdown without rounding: '+mode,async()=>{
 const clicks=[];let value=mode==='unchanged'?'5:50 pm':'6:00 pm';
 const time={async innerText(){return value;},async click(){clicks.push('dropdown');}};
 const target={async count(){return mode==='suggested'?1:0;},async isVisible(){return mode==='suggested';},async isEnabled(){return true;},async click(){value='5:50 pm';clicks.push('suggested');}};
 const option={async waitFor(){},async count(){return 1;},async click(){value='5:50 pm';clicks.push('option');}};
 const control={async waitFor(){},async isVisible(){return true;},async count(){return 1;},async isEnabled(){return true;},async getAttribute(){return null;},async click(){},getByRole(){return this;}};
 const editor={...control,locator(){return control;},getByLabel(){return time;},async innerText(){return 'Edit date and time';},getByRole(role,{name}={}){if(role==='checkbox')return{async count(){return 0;}};return name instanceof RegExp?target:control;}};
 const page={getByRole(role){return role==='group'?editor:role==='option'?option:control;}};
 await prepareAppointmentDateTime(page,{date:'2026-12-18',barber:'Hamood'},{date:'2026-12-19',barber:'Hamood',time:'5:50 pm'});
 assert.deepEqual(clicks,mode==='dropdown'?['dropdown','option']:[]);
});


