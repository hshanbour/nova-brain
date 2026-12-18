import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyCustomerCandidates,lookupFreshaCustomer} from '../src/booking/fresha-customer-lookup.js';
import {createFreshaBrowserOperations} from '../src/booking/fresha-browser-operations.js';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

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
 let closed=false;const p={async bringToFront(){},setDefaultTimeout(){},setDefaultNavigationTimeout(){},async goto(){},url(){return'https://unrelated.example/clients/list';},async close(){closed=true;}};
 await assert.rejects(()=>lookupFreshaCustomer({async newPage(){return p;}},{source:'authenticated_whatsapp_inbound',phone:'+447700900111',contactId:'a'.repeat(64)}),/origin_mismatch/);assert.equal(closed,true);
});

test('search result timeout is not mislabeled as business authentication or wrong origin',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-customer-lookup-'));let closed=false,url='about:blank';
 const timeout=Object.assign(Error('private selector content must not be retained'),{name:'TimeoutError'});
 const locator={first(){return this;},or(){return this;},async waitFor(){throw timeout;}};
 const page={async bringToFront(){},setDefaultTimeout(){},setDefaultNavigationTimeout(){},async goto(value){url=value;},url(){return url;},locator(){return locator;},getByText(){return locator;},async close(){closed=true;}};
 try{
  const service=createFreshaBrowserOperations({root,context:{async newPage(){return page;}},verifyBusiness:async()=>true});
  const result=await service.run('customer_lookup',{source:'authenticated_whatsapp_inbound',phone:'+447700900111',contactId:'a'.repeat(64)});
  assert.equal(result.reason,'customer_lookup_search_results_timeout');assert.equal(result.state,'blocked');assert.equal(closed,true);
  const diagnostic=JSON.parse(await readFile(join(root,'last-read-diagnostic.json'),'utf8'));assert.equal(diagnostic.stage,'customer_lookup_search_results');assert.equal(diagnostic.onExpectedOrigin,true);assert.equal(diagnostic.error,'timeout');assert.doesNotMatch(JSON.stringify(diagnostic),/447700|private selector|clients\/list/);
 }finally{await rm(root,{recursive:true,force:true});}
});
