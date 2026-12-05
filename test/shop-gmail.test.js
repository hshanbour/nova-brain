import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryStorage} from '../src/storage/in-memory-storage.js';
import {createShopGmail,SHOP_MAILBOX} from '../src/email/shop-gmail.js';

async function fixture(){
 const storage=createInMemoryStorage();await storage.initialize({owner:{id:'owner'},projects:[{id:'sharp-cuts-web'}]});
 await storage.saveGmailConnection({ownerId:'owner',email:'novadigitalservicesuk@gmail.com',encryptedRefreshToken:{unchanged:true}});
 const calls=[];let email=SHOP_MAILBOX;
 const fetchImpl=async(url,opts={})=>{calls.push({url:String(url),method:opts.method});return{ok:true,status:200,json:async()=>String(url).endsWith('/profile')?{emailAddress:email}:String(url).endsWith('/token')?{access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.readonly'}:{messages:[]}};};
 const config={gmail:{configured:true,clientId:'synthetic-client',clientSecret:'synthetic-secret',redirectUri:'https://nova.test/api/integrations/gmail/oauth/callback',tokenEncryptionKey:Buffer.alloc(32,5).toString('base64'),accountEmail:'novadigitalservicesuk@gmail.com'}};
 const service=createShopGmail({config,storage,ownerId:'owner',fetchImpl});return{service,storage,calls,setEmail:e=>email=e};
}
async function connect(service){const s=await service.startOAuth(),u=new URL(s.authorizationUrl);await service.completeOAuth({code:'synthetic-code',state:u.searchParams.get('state'),session:s.session});return u;}
test('shop OAuth is read-only, hinted to the right mailbox, separately encrypted and preserves existing Gmail',async()=>{
 const f=await fixture(),u=await connect(f.service);
 assert.equal(u.searchParams.get('scope'),'https://www.googleapis.com/auth/gmail.readonly');assert.equal(u.searchParams.get('login_hint'),SHOP_MAILBOX);assert.match(u.searchParams.get('state'),/^sharp-cuts\./);
 assert.equal((await f.service.status()).email,SHOP_MAILBOX);assert.equal(f.service.send,undefined);
 assert.deepEqual((await f.storage.getGmailConnection('owner')).encryptedRefreshToken,{unchanged:true});
 const saved=await f.storage.getProjectGmailConnection('owner','sharp-cuts-web');assert.ok(saved.encryptedRefreshToken);assert.doesNotMatch(JSON.stringify(saved),/synthetic-refresh|synthetic-access/);
 assert.equal(await f.storage.getProjectGmailConnection('other','sharp-cuts-web'),null);assert.equal(await f.storage.getProjectGmailConnection('owner','other'),null);
});
test('wrong shop mailbox and changed OAuth state do not replace either connection',async()=>{
 const f=await fixture();f.setEmail('other@example.test');await assert.rejects(()=>connect(f.service),e=>e.code==='gmail_wrong_mailbox');assert.equal(await f.storage.getProjectGmailConnection('owner','sharp-cuts-web'),null);
 const s=await f.service.startOAuth(),state=new URL(s.authorizationUrl).searchParams.get('state');const before=f.calls.length;
 await assert.rejects(()=>f.service.completeOAuth({code:'synthetic-code',state:state.replace('sharp-cuts.',''),session:s.session}),e=>e.code==='gmail_oauth_state_rejected');assert.equal(f.calls.length,before);
 await assert.rejects(()=>f.storage.saveProjectGmailConnection({ownerId:'other',projectId:'sharp-cuts-web'}),/access_denied/);
 assert.equal((await f.storage.getGmailConnection('owner')).email,'novadigitalservicesuk@gmail.com');
});
