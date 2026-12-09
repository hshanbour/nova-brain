import test from 'node:test';
import assert from 'node:assert/strict';
import {assertEmailOnlyNotifications,verifyEmailOnlyNotifications,waitForNotificationCustomer} from '../src/booking/fresha-notification-safety.js';
const customer={id:'99001122',email:'owner@example.test',mobile:'+447700900001',notificationPolicy:'email_only_no_sms'};
const safe={customerId:customer.id,email:customer.email,mobile:customer.mobile,emailEnabled:true,textEnabled:false,whatsappEnabled:false};
test('waits for hydrated exact identity and never accepts another customer',async()=>{
 let ready=false,waits=0;
 const d={getByRole(role,{name}){return{first(){return this;},async waitFor(){},async inputValue(){return ready?(name==='Email'?customer.email:'7700900001'):'';}};}};
 assert.equal((await waitForNotificationCustomer(d,customer,{attempts:3,pause:async()=>{waits++;ready=true;}})).mobile,customer.mobile);
 assert.equal(waits,1);
 await assert.rejects(()=>waitForNotificationCustomer(d,{...customer,email:'other@example.test'},{attempts:2,pause:async()=>{}}),/customer_mismatch/);
});
test('no SMS gate requires observed suppression and exact customer; approval cannot bypass it',()=>{
 assert.equal(assertEmailOnlyNotifications(safe,customer).textEnabled,false);
 for(const change of [{textEnabled:true},{whatsappEnabled:true},{textEnabled:undefined},{emailEnabled:false}])assert.throws(()=>assertEmailOnlyNotifications({...safe,...change},customer),/not_suppressed/);
 for(const change of [{customerId:'99001123'},{email:'other@example.test'},{mobile:'+447700900002'}])assert.throws(()=>assertEmailOnlyNotifications({...safe,...change},customer),/binding_mismatch/);
});
test('worker reads exact customer settings without saving, even when SMS remains on',async()=>{
 let url='',closed=0;const clicks=[];
 const d={filter({visible}){assert.equal(visible,true);return this;},last(){return this;},async waitFor(){},getByRole(role,{name}){return{first(){return this;},async waitFor(){},async inputValue(){return name==='Email'?customer.email:'07700900001';},async click(){clicks.push(name);assert.equal(name,'Settings');},async isChecked(){return name!=='Send WhatsApp message notifications';}};}};
 const p={async bringToFront(){clicks.push('focus');},setDefaultTimeout(){},async goto(u){url=u;},url(){return url;},getByRole(){return d;},async close(){closed++;}};
 await assert.rejects(()=>verifyEmailOnlyNotifications({newPage:async()=>p},customer),/not_suppressed/);
 assert.equal(url,'https://partners.fresha.com/clients/list/99001122/edit');assert.deepEqual(clicks,['focus','Settings']);assert.equal(closed,1);
});
