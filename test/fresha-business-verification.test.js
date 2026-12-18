import test from 'node:test';
import assert from 'node:assert/strict';
import {createBusinessVerification} from '../src/booking/fresha-business-verification.js';
test('transient account check fails closed but can recover on the next 15-second poll',async()=>{
 let now=0,calls=0;const verify=createBusinessVerification({clock:()=>now,read:async()=>++calls===1?{verified:false,reason:'fresha_business_check_temporarily_unavailable'}:{verified:true}});
 assert.equal(await verify(),false);assert.equal(verify.current(),false);
 now=14999;assert.equal(await verify(),false);assert.equal(calls,1);
 now=15000;assert.equal(await verify(),true);assert.equal(calls,2);assert.equal(verify.failureReason,null);
 now+=599999;assert.equal(await verify(),true);assert.equal(calls,2);
 now++;assert.equal(await verify(),true);assert.equal(calls,3);
});
test('a login redirect or unavailable account never reuses expired positive evidence',async()=>{
 let now=0,result={verified:true};const verify=createBusinessVerification({clock:()=>now,read:async()=>result});
 assert.equal(await verify(),true);now=600000;result={verified:false,reason:'fresha_reauthentication_required'};
 assert.equal(await verify(),false);assert.equal(verify.current(),false);assert.equal(verify.failureReason,'fresha_reauthentication_required');
 result={verified:true};verify.reset();assert.equal(await verify(),true);
});
test('concurrent account checks share one read and an exception grants no access',async()=>{
 let calls=0,finish;const verify=createBusinessVerification({read:()=>{calls++;return new Promise(r=>finish=r);}});
 const a=verify(),b=verify();finish({verified:true});assert.deepEqual(await Promise.all([a,b]),[true,true]);assert.equal(calls,1);
 const failed=createBusinessVerification({read:async()=>{throw Error('timeout');}});assert.equal(await failed(),false);
});
