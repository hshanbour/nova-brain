import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyCustomerCandidates,lookupFreshaCustomer} from '../src/booking/fresha-customer-lookup.js';

test('exact phone candidates do not authenticate identity or grant booking access',()=>{
 const result=verifyCustomerCandidates('+447700900111',[{id:'99001122',countryCode:'+44',phone:'07700 900111'},{id:'99001123',countryCode:'+44',phone:'07700900112'}]);
 assert.deepEqual(result.candidates,[{id:'99001122'}]);assert.equal(result.match,'single_exact_contact');assert.equal(result.identityVerified,false);assert.equal(result.bookingAccessGranted,false);
 assert.equal(verifyCustomerCandidates('+447700900111',[{id:'99001122',countryCode:'+44',phone:'07700900111'},{id:'99001123',countryCode:'+44',phone:'+447700900111'}]).match,'ambiguous_contact');
 assert.equal(verifyCustomerCandidates('+447700900111',[{id:'99001122',countryCode:'+44',phone:'07700900112'}]).match,'no_exact_contact');
 assert.throws(()=>verifyCustomerCandidates('+447700900111',[{id:'99001122',countryCode:'+1',phone:'07700900111'}]),/profile_unverified/);
});
test('unverified and unsupported phone sources never open a browser',async()=>{
 const context={newPage(){throw Error('must_not_open');}};
 for(const request of [{phone:'+447700900111'}, {source:'authenticated_whatsapp_inbound',phone:'+17700900111',contactId:'a'.repeat(64)}])await assert.rejects(()=>lookupFreshaCustomer(context,request),/scope_invalid/);
});
test('unexpected search navigation fails closed and closes the read-only tab',async()=>{
 let closed=false;const p={setDefaultTimeout(){},setDefaultNavigationTimeout(){},async goto(){},url(){return'https://unrelated.example/clients/list';},async close(){closed=true;}};
 await assert.rejects(()=>lookupFreshaCustomer({async newPage(){return p;}},{source:'authenticated_whatsapp_inbound',phone:'+447700900111',contactId:'a'.repeat(64)}),/origin_mismatch/);assert.equal(closed,true);
});
