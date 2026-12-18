import {createHash,randomBytes} from 'node:crypto';
import {normalizeSingleMailbox} from './mime.js';
import {reminderEmail} from './sharp-cuts-reminder.js';
const H=x=>createHash('sha256').update(x).digest('hex'),MAILBOX='novadigitalservicesuk@gmail.com';
export function createCustomerEmailReplies({storage,ownerId,binding,workflow,reminders,gmail,sender,clock=Date.now}){
 const idFor=g=>'owner_customer_mail_'+g.testRunId;
 async function patch(row,m){const next=await storage.updateAutonomyTask(row.id,ownerId,{metadata:{...row.metadata,...m}},row.stateVersion);if(!next)throw Error('customer_mail_state_conflict');return next;}
 return{
 async status({verify=false}={}){const g=await binding.review(),account=await gmail.status(),row=g.testRunId?await storage.getAutonomyTask(idFor(g),ownerId):null;const connected=account.connected&&account.email?.toLowerCase()===MAILBOX;let reachable=null,probeError=null;if(verify&&connected)try{await gmail.search({query:'subject:novacustomerpreflight'+randomBytes(12).toString('hex'),maxResults:1},{projectId:'sharp-cuts-web'});reachable=true;}catch(e){reachable=false;probeError=e.code||'gmail_read_failed';}return{mailbox:account.email,connected,reachable,probeError,reason:!account.connected?'gmail_not_connected':account.email?.toLowerCase()!==MAILBOX?'customer_reply_mailbox_not_connected':null,prepared:!!row,processed:row?.metadata.processed?.length||0,lastPoll:row?.metadata.lastPoll||null,lastResult:row?.metadata.lastResult||null,calendarChangesByEmail:false,confirmation:'Customer reviews exact changes using the private appointment link.'};},
 async prepare(proposalId){const g=await binding.review(),account=await this.status();if(!account.connected||!g.testRunId||g.whatsappClosedAt)throw Error(account.reason||'fresh_customer_test_required');const p=await workflow.review(proposalId);if(p.receipt?.appointmentId!==g.appointmentId||p.receipt?.customerRef!==g.customer.id)throw Error('customer_email_appointment_binding_required');let row=await storage.getAutonomyTask(idFor(g),ownerId);if(!row)row=await storage.createAutonomyTask({id:idFor(g),ownerId,projectId:'sharp-cuts-web',title:'Owner-only appointment email replies',objective:'Verified test mailbox only. No calendar writes from email content.',taskType:'customer_email_test',maxSteps:1,maxRetries:0,metadata:{testRunId:g.testRunId,appointmentId:g.appointmentId,proposalId,reference:randomBytes(16).toString('hex'),startedAt:new Date(clock()).toISOString(),processed:[],active:false}});return{replyTo:MAILBOX,reference:row.metadata.reference};},
 async activate(){const g=await binding.review(),row=await storage.getAutonomyTask(idFor(g),ownerId);if(row)await patch(row,{active:true});},
 async tick(){const g=await binding.review().catch(()=>({configured:false}));if(!g.configured||!g.testRunId||g.whatsappClosedAt||!g.notificationsApproved||!Number.isFinite(Date.parse(g.expiresAt))||Date.parse(g.expiresAt)<=clock())return{worked:false};let row=await storage.getAutonomyTask(idFor(g),ownerId);if(!row?.metadata.active||(row.metadata.processed||[]).length>=10||clock()-Date.parse(row.metadata.lastPoll||0)<60000)return{worked:false};row=await patch(row,{lastPoll:new Date(clock()).toISOString()});
  try{const account=await gmail.status();if(account.email?.toLowerCase()!==MAILBOX||!account.connected)throw Error('customer_reply_mailbox_not_connected');
   const query=`from:${g.customer.email} subject:${row.metadata.reference} after:${Math.floor(Date.parse(row.metadata.startedAt)/1000)}`;
   const found=await gmail.search({query,maxResults:10},{projectId:'sharp-cuts-web'});
   for(const candidate of found.messages.reverse()){
    if(row.metadata.processed.includes(candidate.id))continue;const m=await gmail.readCustomerReply({messageId:candidate.id});
    let from;try{from=normalizeSingleMailbox(m.from);}catch{continue;}
    const a=m.authentication,domain=g.customer.email.split('@')[1];
    if(m.automated||from.toLowerCase()!==g.customer.email.toLowerCase()||!m.subject?.includes(row.metadata.reference)||!Number.isFinite(Date.parse(m.receivedAt))||Date.parse(m.receivedAt)<Date.parse(row.metadata.startedAt)||!a?.google||!a.dmarcPass||!a.dkimPass||a.fromDomain?.toLowerCase()!==domain.toLowerCase())continue;
    const id='owner_customer_reply_'+H(g.testRunId+':'+m.id),prior=await storage.getAutonomyTask(id,ownerId);if(prior){row=await patch(row,{processed:[...row.metadata.processed,m.id],lastResult:prior.metadata.receipt||{state:'outcome_unconfirmed',duplicatePrevented:true}});continue;}
    // Body is untrusted. No URLs/attachments are opened and no private tools exist.
    const body=m.body.split(/\n(?:On .+wrote:|>)/)[0].trim().slice(0,1000);if(!body)continue;
    const grant=await reminders.issue({proposalId:row.metadata.proposalId});
    const answer=await reminders.chat(grant.token,body),p=await workflow.review(g.currentProposalId||row.metadata.proposalId);
    const copy=reminderEmail({appointment:p.receipt,link:grant.link,liveTest:true,kind:'reply',replyText:answer.message,replyReference:row.metadata.reference});
    const claim=await storage.createAutonomyTask({id,ownerId,projectId:'sharp-cuts-web',title:'Owner customer email reply',objective:'One allowlisted natural reply; never a booking mutation.',taskType:'customer_email_reply',maxSteps:1,maxRetries:0,metadata:{messageId:m.id,appointmentId:g.appointmentId,state:'claimed',receivedAt:m.receivedAt,readAt:new Date(clock()).toISOString()}});
    let receipt;try{receipt=await sender.sendCustomerReply({recipient:g.customer.email,...copy},{authority:{operation:'owner_customer_reply',projectId:'sharp-cuts-web',customerId:g.customer.id,appointmentId:g.appointmentId,recipient:g.customer.email,contentHash:H(copy.html),idempotencyKey:id}});}catch(e){receipt={accepted:false,status:'outcome_unconfirmed',code:e.code||'provider_error',upstreamStatus:e.upstreamStatus||null};}
    receipt={...receipt,appointmentId:g.appointmentId,inboundMessageId:m.id,receivedAt:m.receivedAt,submittedAt:new Date(clock()).toISOString(),calendarChanged:false};await storage.updateAutonomyTask(id,ownerId,{metadata:{...claim.metadata,receipt}},claim.stateVersion);row=await patch(row,{processed:[...row.metadata.processed,m.id],lastResult:receipt});return{worked:true,...receipt};
   }return{worked:false};
  }catch(e){await patch(row,{lastResult:{state:'blocked',code:e.code||e.message||'customer_email_failed',at:new Date(clock()).toISOString()}});return{worked:false,blocked:true};}
 }
 };
}
