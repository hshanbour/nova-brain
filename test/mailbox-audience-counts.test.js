import test from 'node:test';
import assert from 'node:assert/strict';
import {createSenderMarketingClient} from '../src/email/sender-marketing.js';
test('mailbox totals include only active bound-group records without exporting addresses',async()=>{
 const row=(email,status='active',group='safe')=>({email,status:{email:status},subscriber_tags:[{id:group}]});
 const records=[row('a@gmail.com'),row('b@yahoo.co.uk'),row('c@hotmail.com'),row('d@example.test'),row('held@yahoo.com','unsubscribed'),row('outside@gmail.com','active','other')];
 const client=createSenderMarketingClient({config:{configured:true,apiToken:'synthetic',groupId:'safe'},fetchImpl:async()=>Response.json({data:records,meta:{current_page:1,last_page:1,total:records.length}})});
 const result=await client.inspectSuppressionReadiness();
 assert.equal(result.checked,true);assert.equal(result.groupRestricted,1);assert.deepEqual(result.groupActiveByMailboxProvider,{Gmail:1,Yahoo:1,'Microsoft / Outlook':1,Other:1});assert.doesNotMatch(JSON.stringify(result),/@/);
});
