import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {assertEmailOnlyNotifications} from './fresha-notification-safety.js';
// The separate setup job performs the live read-back. Commits read only its
// durable, scoped receipt, never navigate away to edit the client's settings.
export async function readNotificationProof(root,customer,clock=Date.now){
 if(customer.notificationPolicy!=='email_only_no_sms'||!/^\d{4,20}$/.test(customer.id))throw Error('no_sms_policy_required');
 let saved;try{saved=JSON.parse(await readFile(join(root,'notification-recovery',customer.id+'.json'),'utf8'));}catch{throw Error('notification_setup_required');}
 if(!saved.pending||saved.testRunId!==(customer.testRunId||'legacy')||!Number.isFinite(Date.parse(saved.verifiedAt))||Date.parse(saved.verifiedAt)>clock()||!Number.isFinite(Date.parse(saved.expiresAt))||Date.parse(saved.expiresAt)<=clock()||clock()-Date.parse(saved.verifiedAt)>24*3600000)throw Error('notification_setup_required');
 return {...assertEmailOnlyNotifications({...saved,...saved.observed},customer),verifiedAt:saved.verifiedAt,testRunId:saved.testRunId};
}
