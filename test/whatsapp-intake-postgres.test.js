import test from 'node:test';
import assert from 'node:assert/strict';
import {createPostgresStorage} from '../src/storage/postgres-storage.js';

test('Postgres owner queue selection applies owner/project/contact/time before its bound, without leasing',async()=>{
 const calls=[],sqlClient={async query(sql,params){calls.push({sql,params});return[];}},storage=createPostgresStorage({sqlClient});
 await storage.listHeldWhatsAppInbound('owner-a','whatsapp_sharp-cuts-web_',{contactId:'contact-a',since:'2026-12-18T14:00:00.000Z',limit:100});
 assert.equal(calls.length,1);const q=calls[0];assert.match(q.sql,/^SELECT /);assert.match(q.sql,/owner_id=\$1 AND starts_with\(conversation_id,\$2\)/);assert.match(q.sql,/contact_id=\$3/);assert.match(q.sql,/created_at >= \$4/);assert.match(q.sql,/ORDER BY created_at ASC,message_sid ASC LIMIT \$5/);assert.deepEqual(q.params,['owner-a','whatsapp_sharp-cuts-web_','contact-a','2026-12-18T14:00:00.000Z',100]);assert.doesNotMatch(q.sql,/FOR UPDATE|UPDATE |DELETE |INSERT /);
});

test('Postgres incident summary totals cover the entire scoped window, independent of page size',async()=>{
 const calls=[],storage=createPostgresStorage({sqlClient:{async query(sql,params){calls.push({sql,params});if(sql.includes('GROUP BY status'))return[{status:'queued',n:25},{status:'replied',n:2}];if(sql.includes('count(DISTINCT'))return[{total:27,contacts:4}];return[];}}});
 const r=await storage.reviewProjectWhatsAppInbound('owner-a','whatsapp_sharp-cuts-web_',{since:'2026-12-18T00:00:00.000Z',limit:20,offset:20});
 assert.equal(r.total,27);assert.equal(r.contacts,4);assert.deepEqual(r.byStatus,{queued:25,replied:2});assert.equal(calls.length,3);
 for(const q of calls){assert.match(q.sql,/^SELECT /);assert.match(q.sql,/owner_id=\$1 AND starts_with\(conversation_id,\$2\) AND created_at >= \$3/);assert.deepEqual(q.params.slice(0,3),['owner-a','whatsapp_sharp-cuts-web_','2026-12-18T00:00:00.000Z']);assert.doesNotMatch(q.sql,/FOR UPDATE|UPDATE |DELETE |INSERT /);}
 assert.deepEqual(calls.at(-1).params.slice(-2),[20,20]);
});
