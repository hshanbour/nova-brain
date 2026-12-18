import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApi} from '../src/http/api.js';

async function call(api,url,method='GET',body={}){const request=Readable.from(method==='POST'?[JSON.stringify(body)]:[]);Object.assign(request,{url,method,headers:{host:'nova.test',origin:'https://nova.test','content-type':'application/json'}});const response={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=JSON.parse(body);}};await api.handle(request,response);return response;}

test('intake review is owner/workspace scoped, read-only and forwards bounded pagination to the service',async()=>{
 let actor={role:'owner',ownerId:'owner',workspaceId:'owner'},reads=0,initialized=0;const options={ownerId:'owner',connectedPreview:true,continuityPreview:true,config:{allowedOrigins:[],maxBodyBytes:4096},initialize:async()=>initialized++,authorizeConsole:async()=>actor,sharpCutsWhatsAppService:{async status(){return{mode:'draft_only',sendEnabled:false};},async intakeReview(input){reads++;assert.deepEqual(input,{since:'2026-12-18T00:00:00Z',offset:20,limit:20});return{total:25,records:[],catchUpSendingAllowed:false};}}};
 const api=createApi(options),url='/api/business-automation/sharp-cuts/whatsapp/intake-review?since=2026-12-18T00%3A00%3A00Z&offset=20&limit=20';
 const ok=await call(api,url);assert.equal(ok.statusCode,200);assert.equal(ok.body.dispatchHold,'connected_preview_recovery_hold');assert.equal(ok.body.configuration.mode,'draft_only');assert.equal(ok.body.catchUpSendingAllowed,false);assert.equal(ok.headers['Cache-Control'],'no-store');assert.equal(reads,1);
 actor={role:'owner',ownerId:'other',workspaceId:'other'};assert.equal((await call(api,url)).statusCode,403);actor={role:'owner',ownerId:'owner',workspaceId:'other'};assert.equal((await call(api,url)).statusCode,403);actor={role:'guest',ownerId:'owner',workspaceId:'owner'};assert.equal((await call(api,url)).statusCode,403);assert.equal(reads,1);assert.equal(initialized,1);
 actor={role:'owner',ownerId:'owner',workspaceId:'owner'};assert.equal((await call(api,url,'POST')).statusCode,403);assert.equal(reads,1);assert.equal((await call(createApi({...options,authorizeConsole:null}),url)).statusCode,403);assert.equal((await call(createApi({...options,connectedPreview:false}),url)).statusCode,403);
});


test('contact lookup is owner-only and takes phone solely from persisted webhook evidence',async()=>{
 let actor={role:'owner',ownerId:'owner',workspaceId:'owner'},reads=0,queued=0;const ref='a'.repeat(64),source={source:'authenticated_whatsapp_inbound',phone:'+447700900111',contactId:'b'.repeat(64),sourceRecordRef:ref};
 const api=createApi({ownerId:'owner',connectedPreview:true,continuityPreview:true,config:{allowedOrigins:[],maxBodyBytes:4096},authorizeConsole:async()=>actor,initialize:async()=>{},sharpCutsWhatsAppService:{async customerLookupSource(input){reads++;assert.equal(input,ref);return source;}},freshaOperations:{async customerLookup(input){queued++;assert.deepEqual(input,source);return{id:'test-job',status:'queued',result:null};}}});
 const path='/api/business-automation/sharp-cuts/whatsapp/customer-lookup',r=await call(api,path,'POST',{recordRef:ref,phone:'+447700900999'});assert.equal(r.statusCode,200,JSON.stringify(r.body));assert.equal(r.body.bookingAccessGranted,false);assert.equal(r.body.readOnly,true);assert.doesNotMatch(JSON.stringify(r.body),/447700/);assert.equal(queued,1);
 actor={role:'owner',ownerId:'other',workspaceId:'other'};assert.equal((await call(api,path,'POST',{recordRef:ref})).statusCode,403);actor={role:'guest',ownerId:'owner',workspaceId:'owner'};assert.equal((await call(api,path,'POST',{recordRef:ref})).statusCode,403);assert.equal(reads,1);assert.equal(queued,1);
});
