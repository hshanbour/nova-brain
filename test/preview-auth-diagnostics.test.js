import test from 'node:test';
import assert from 'node:assert/strict';
import {safeAuthFailure} from '../src/identity/preview-auth.js';
import {createPreviewAuth} from '../src/identity/preview-auth.js';
import {Readable} from 'node:stream';
test('auth diagnostics distinguish rejection, origin, and outage without leaking provider bodies',()=>{
  assert.equal(safeAuthFailure(401,{code:'INVALID_EMAIL_OR_PASSWORD'}).code,'INVALID_EMAIL_OR_PASSWORD');
  assert.equal(safeAuthFailure(403,{code:'INVALID_ORIGIN'}).code,'INVALID_ORIGIN');
  assert.equal(safeAuthFailure(429,{}).code,'AUTH_RATE_LIMITED');
  assert.equal(safeAuthFailure(503,{}).code,'AUTH_SERVICE_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(safeAuthFailure(400,{code:'secret',message:'password/token/private',token:'private'})),/secret|token|private/);
});
test('account recovery preserves same-origin and exact owner checks and delegates verification to Neon',async()=>{
 let calls=0;
 const auth=createPreviewAuth({environment:{DATABASE_URL:'postgres://fixture:fixture@localhost/test',NOVA_PREVIEW_OWNER_EMAIL:'owner@example.invalid'},proxy:async({path,request})=>{calls++;assert.equal(path,'email-otp/reset-password');const body=await request.json();assert.equal(body.otp,'synthetic');return Response.json({success:true});}});
 async function send(email,origin){const req=Readable.from([JSON.stringify({email,password:'synthetic password',otp:'synthetic'})]);Object.assign(req,{method:'POST',url:'/api/auth/email-otp/reset-password',headers:{host:'nova.test',origin,'content-type':'application/json'}});const res={setHeader(){},end(s){this.body=s;}};await auth.handle(req,res);return res;}
 assert.equal((await send('other@example.invalid','https://nova.test')).statusCode,403);
 assert.equal((await send('owner@example.invalid','https://evil.test')).statusCode,403);assert.equal(calls,0);
 const ok=await send('owner@example.invalid','https://nova.test');assert.equal(ok.statusCode,200);assert.equal(calls,1);assert.doesNotMatch(ok.body,/synthetic|password|otp/);
});
