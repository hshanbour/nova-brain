import {randomUUID} from 'node:crypto';
import {bookingError as fail, bookingHash as hash, bookingPrincipal, exactBookingDetails} from './fresha-booking-policy.js';

const PROJECT='sharp-cuts-web', SCOPE='sharp_cuts_booking_proposals_v1';
const samePrincipal=(a,b)=>a===bookingPrincipal(b);
// Durable proposals are separate from model output. Only this service can put
// a write into the executor queue; a conversational "yes" alone is not a grant.
export function createFreshaBookingWorkflow({storage,ownerId,operations,ownerCustomerTest,clock=Date.now}) {
  const get=id=>storage.getAutonomyTask(id,ownerId);
  const scoped=t=>t?.ownerId===ownerId&&t.projectId===PROJECT&&t.metadata?.connectedExecution===SCOPE;
  async function owned(id,principal){const t=await get(id);if(!scoped(t)||!samePrincipal(t.metadata.principal,principal))throw fail('booking_access_denied');return t;}
  async function store(id,metadata){try{return await storage.createAutonomyTask({id,ownerId,projectId:PROJECT,title:'Sharp Cuts exact booking proposal',objective:'Customer confirmation and provider read-back required; no messages.',taskType:'fresha_proposal',maxSteps:1,maxRetries:0,metadata:{connectedExecution:SCOPE,...metadata}});}catch(e){const prior=await get(id);if(!scoped(prior)||hash(prior.metadata)!==hash({connectedExecution:SCOPE,...metadata}))throw e;return prior;}}
  async function patch(t,metadata){const r=await storage.updateAutonomyTask(t.id,ownerId,{status:'completed',metadata:{...t.metadata,...metadata}},t.stateVersion);if(!r)throw fail('booking_proposal_changed');return r;}
  const view=t=>({id:t.id,action:t.metadata.action,details:t.metadata.details,original:t.metadata.original||null,state:t.metadata.state,expiresAt:t.metadata.expiresAt,jobId:t.metadata.jobId||null,testOnly:t.metadata.testOnly===true,confirmationRequired:true});
  async function authority(m,expiresAt=m.expiresAt){return{kind:'isolated_owner_test',expiresAt,confirmation:m.confirmation};}
  async function recordCustomerReceipt(t){
    const receipt=t.metadata.receipt;if(!receipt?.customer||!ownerCustomerTest)return t;
    await ownerCustomerTest.recordReceipt(t.id,receipt);
    // Every channel uses this verified receipt boundary, including public
    // reminder buttons. Restore only after cancellation is read back, never
    // after a submitted/uncertain write. The queue key survives process loss.
    if(receipt.cancelled&&ownerCustomerTest.notificationScope&&operations.notifications&&!t.metadata.restorationJobId){
      const job=await operations.notifications(await ownerCustomerTest.notificationScope('restore'),{requestId:t.id+':cancel-restore'});
      t=await patch(t,{restorationJobId:job.id});
    }
    if(receipt.cancelled&&t.metadata.restorationJobId&&(t.metadata.restorationRecoveryCount||0)<2){
      const previous=await operations.result(t.metadata.restorationJobId);
      if(previous.status==='blocked'&&clock()-Date.parse(previous.completedAt||previous.createdAt)>=30000){
        const job=await operations.notifications(await ownerCustomerTest.notificationScope('restore'),{requestId:t.id+':cancel-restore:after:'+previous.id});
        t=await patch(t,{restorationJobId:job.id,restorationRecoveryCount:(t.metadata.restorationRecoveryCount||0)+1});
      }
    }
    return t;
  }
  async function restoreFailedCreate(t,job){
    const m=t.metadata;if(m.action!=='create'||!m.details?.customer||m.receipt||!ownerCustomerTest?.notificationScope)return t;
    const grant=await ownerCustomerTest.review({allowExpired:true});
    if((grant.testRunId||null)!==(m.details.customer.testRunId||null))return t;
    const expired=Date.parse(m.expiresAt)<=clock()||!!grant.whatsappClosedAt;
    const noSave=job.result?.submissionRecorded===false;
    const terminal=m.state==='failed_before_submission'||m.state==='expired_unsubmitted'||
      (!m.confirmedAt&&expired&&!['queued','running'].includes(job.status))||
      (job.status==='blocked'&&((job.operation==='booking_prepare'&&noSave)||(job.operation==='owner_notifications'&&!m.confirmedAt)||((job.operation==='booking_reconcile'||job.operation==='booking_commit'&&expired)&&noSave&&(expired||(m.recoveryAttempt||0)>=1))));
    if(!terminal)return t;
    if(grant.rootProposalId&&grant.rootProposalId!==t.id)return t;
    if(!grant.rootProposalId){const newer=await storage.listAutonomyTasks(ownerId,{executionScope:SCOPE,limit:100});if(newer.some(x=>x.id!==t.id&&x.metadata.details?.customer?.id===m.details.customer.id&&(x.metadata.details.customer.testRunId||null)===(grant.testRunId||null)&&Date.parse(x.createdAt)>Date.parse(t.createdAt)&&['preparing','awaiting_confirmation','submitted','verified'].includes(x.metadata.state)))return t;}
    if(!['failed_before_submission','expired_unsubmitted'].includes(m.state)||(noSave&&job.operation==='booking_reconcile'&&m.noSubmissionJobId!==job.id))t=await patch(t,{state:m.confirmedAt?'failed_before_submission':'expired_unsubmitted',noSubmissionJobId:noSave?job.id:null});
    const previous=t.metadata.restorationJobId?await operations.result(t.metadata.restorationJobId):null;
    if(!previous||previous.status==='blocked'&&(t.metadata.restorationRecoveryCount||0)<2&&clock()-Date.parse(previous.completedAt||previous.createdAt)>=30000){
      const restored=await operations.notifications(await ownerCustomerTest.notificationScope('restore'),{requestId:t.id+':failed-restore'+(previous?':'+previous.id:'')});
      t=await patch(t,{restorationJobId:restored.id,restorationRecoveryCount:previous?(t.metadata.restorationRecoveryCount||0)+1:0});
    }
    return t;
  }
  async function current(t,p){
    if(!t.metadata.jobId)return t;let job=await operations.result(t.metadata.jobId,p),m=t.metadata;
    if(m.state==='preparing'&&job.operation==='owner_notifications'&&job.result?.state==='notifications_verified'){
      const grant=await ownerCustomerTest.review({allowExpired:true});if(grant.whatsappClosedAt||Date.parse(grant.expiresAt)<=clock()||Date.parse(m.expiresAt)<=clock())return restoreFailedCreate(t,job);
      if(job.result.emailEnabled!==true||job.result.textEnabled!==false||job.result.whatsappEnabled!==false||!job.result.restorePending)throw fail('notification_setup_not_verified');
      const next=await operations.enqueueBooking({operation:'booking_prepare',request:{proposalId:t.id,action:m.action,details:m.details,original:m.original,testOnly:true},requestId:t.id+':prepare'},p);
      t=await patch(t,{notificationSetupJobId:job.id,jobId:next.id});job=next;
    }
    if(job.result?.state==='booking_prepared'&&t.metadata.state==='preparing')t=await patch(t,{state:'awaiting_confirmation',providerEvidence:job.result,expiresAt:new Date(clock()+10*60000).toISOString()});
    if(job.result?.state==='booking_verified'&&(t.metadata.state!=='verified'||t.metadata.receipt?.observedAt!==job.result.observedAt))t=await patch(t,{state:'verified',receipt:job.result});
    t=await restoreFailedCreate(t,job);return recordCustomerReceipt(t);
  }
  return {
    async maintenance(){
      if(!ownerCustomerTest?.review)return;
      const grant=await ownerCustomerTest.review({allowExpired:true}).catch(()=>null);if(!grant?.configured)return;
      const tasks=await storage.listAutonomyTasks(ownerId,{executionScope:SCOPE,limit:100});
      for(const t of tasks){if(!scoped(t)||!t.metadata.details?.customer||(t.metadata.details.customer.testRunId||null)!==(grant.testRunId||null))continue;
        try{await current(t,{kind:'owner_preview'});}catch(e){if(e.code!=='booking_proposal_changed')throw e;}
      }
    },
    async prepare(input,principal={kind:'owner_preview'}) {
      const who=bookingPrincipal(principal),status=await operations.status();
      if(status.paused)throw fail('booking_paused');
      if(!status.workerFresh||status.worker?.localOnly!==false||status.worker.state!=='business_visible')throw fail('authenticated_cloud_worker_required');
      if(!/^[a-zA-Z0-9:_-]{10,160}$/.test(input.requestId||''))throw fail('request_id_required');
      const action=input.bookingAction||'create';if(!['create','reschedule','cancel'].includes(action))throw fail('booking_action_invalid');
      // The first live proof deliberately has no client, notifications or payment.
      // Real customer writes need a verified channel-to-Fresha client binding;
      // never fabricate that binding from a typed name, phone, or appointment ID.
      if(who!=='owner_preview'||input.testOnly!==true)throw fail('verified_fresha_customer_binding_required');
      let original=null,rootId=null;
      if(action!=='create'){
        const root=await current(await owned(input.previousProposalId,principal),principal);
        if(root.metadata.state!=='verified'||root.metadata.receipt?.cancelled)throw fail('verified_active_booking_required');
        original=root.metadata.receipt;rootId=root.metadata.rootId||root.id;
        if(input.barber&&input.barber!==original.barber&&input.agreesAlternativeBarber!==true)throw fail('barber_agreement_required');
        if(input.service&&input.service!==original.service)throw fail('reschedule_preserves_service');
      }
      const details=action==='cancel'?Object.fromEntries(['date','time','service','barber','durationMinutes','start','end','locationId'].map(k=>[k,original[k]])):exactBookingDetails({...input,service:original?.service||input.service,barber:input.barber||original?.barber},status.catalogue,clock);
      if(original?.customer)details.customer=original.customer;
      else if(action==='create'&&input.ownerCustomerTest===true){if(!ownerCustomerTest)throw fail('owner_customer_test_not_configured');details.customer=await ownerCustomerTest.customer();}
      const id='fresha_proposal_'+hash([who,input.requestId]).slice(0,40),old=await get(id);
      if(old){if(!scoped(old)||old.metadata.principal!==who||hash(old.metadata.details)!==hash(details)||old.metadata.action!==action)throw fail('duplicate_request_conflict');return view(await current(old,principal));}
      const t=await store(id,{principal:who,action,details,original,rootId,testOnly:true,state:'preparing',expiresAt:new Date(clock()+10*60000).toISOString()});
      const job=details.customer?await operations.notifications(await ownerCustomerTest.notificationScope('suppress'),{requestId:id+':notification-setup'}):await operations.enqueueBooking({operation:'booking_prepare',request:{proposalId:id,action,details,original,testOnly:true},requestId:id+':prepare'},principal);
      return view(await patch(t,{jobId:job.id}));
    },
    async latestCustomerReceipt(appointmentId){if(!ownerCustomerTest)return null;const g=await ownerCustomerTest.review();if(!g.configured||g.appointmentId!==appointmentId||!g.currentProposalId)return null;const t=await owned(g.currentProposalId,{kind:"owner_preview"});return t.metadata.receipt||null;},
    async review(id,principal={kind:'owner_preview'}){const t=await current(await owned(id,principal),principal);const job=t.metadata.jobId?await operations.result(t.metadata.jobId,principal):null;return{...view(t),receipt:t.metadata.receipt||null,job};},
    async restoreNotifications(id,principal={kind:'owner_preview'}){
      const t=await current(await owned(id,principal),principal),m=t.metadata;
      if(!m.receipt?.customer||m.state!=='verified'||m.receipt.cancelled!==true||m.action!=='cancel')throw fail('verified_customer_cancellation_required');
      const old=m.restorationJobId?await operations.result(m.restorationJobId,principal):null;
      if(old&&(['queued','running'].includes(old.status)||old.result?.state==='notifications_verified'&&old.result.restorePending===false))return old;
      // Explicit recovery of idempotent settings restoration only. Keep the
      // failed receipt, and bind the fresh-test gate to the recovered receipt.
      const job=await operations.notifications(await ownerCustomerTest.notificationScope('restore'),{requestId:t.id+':cancel-restore:after:'+(old?.id||'none')});
      await patch(t,{restorationJobId:job.id});return job;
    },
    async confirm({proposalId,confirmation,approval},principal={kind:'owner_preview'}) {
      let t=await current(await owned(proposalId,principal),principal),m=t.metadata;
      if(m.details.customer&&ownerCustomerTest?.assertActive)await ownerCustomerTest.assertActive(m.details.customer);
      if(m.details.customer&&ownerCustomerTest?.assertAllowed)await ownerCustomerTest.assertAllowed(m.details,m.action);
      if(m.state==='verified')return this.review(proposalId,principal);
      if(m.state==='submitted'){
        // Repair the enqueue/receipt crash window without a new write identity.
        const job=await operations.enqueueBooking({operation:'booking_commit',request:{proposalId:t.id,action:m.action,details:m.details,original:m.original,testOnly:true,authority:await authority(m)},requestId:t.id+':commit'},principal);
        if(m.jobId!==job.id)t=await patch(t,{jobId:job.id});return this.review(proposalId,principal);
      }
      if(m.state!=='awaiting_confirmation'||Date.parse(m.expiresAt)<=clock())throw fail('fresh_provider_proposal_required');
      if(confirmation!==hash({id:t.id,action:m.action,details:m.details}))throw fail('exact_details_confirmation_required');
      if(approval!==(m.details.customer?'ONE_OWNER_CUSTOMER_TEST':'ONE_ISOLATED_WALK_IN_NO_MESSAGES'))throw fail('new_live_calendar_test_approval_required');
      if(m.details.customer&&m.action==='create')await ownerCustomerTest.claim(t.id);
      if((await operations.status()).paused)throw fail('booking_paused');
      // CAS fences concurrent confirmations. Deterministic job ID allows recovery
      // after a server crash between persisting consent and enqueueing the job.
      t=await patch(t,{state:'submitted',confirmation,confirmedAt:new Date(clock()).toISOString()});
      const job=await operations.enqueueBooking({operation:'booking_commit',request:{proposalId:t.id,action:m.action,details:m.details,original:m.original,testOnly:true,authority:await authority({...m,confirmation})},requestId:t.id+':commit'},principal);
      t=await patch(t,{jobId:job.id});return view(t);
    },
    async reconcile(id,principal={kind:'owner_preview'}) {
      const t=await owned(id,principal);if(!['submitted','verified','failed_before_submission'].includes(t.metadata.state))throw fail('no_submitted_booking_to_reconcile');
      const job=await operations.enqueueBooking({operation:'booking_reconcile',request:{proposalId:t.id,action:t.metadata.action,details:t.metadata.details,original:t.metadata.original,testOnly:true},requestId:t.id+':reconcile:'+randomUUID()},principal);
      return view(await patch(t,{jobId:job.id}));
    },
    async advanceConfirmed(id,principal={kind:'owner_preview'}){
      let t=await current(await owned(id,principal),principal),m=t.metadata;
      if(m.state!=='submitted'||!m.confirmedAt||!m.jobId)return this.review(id,principal);
      const job=await operations.result(m.jobId,principal);
      if(['queued','running'].includes(job.status))return this.review(id,principal);
      // One bounded recovery under the same recent exact consent. Any uncertain
      // Save/Apply is read back first; only proven no-submission allows a retry.
      if(job.operation==='booking_commit'&&job.status==='blocked'){
        const read=await operations.enqueueBooking({operation:'booking_reconcile',request:{proposalId:t.id,action:m.action,details:m.details,original:m.original,testOnly:true},requestId:t.id+':auto-reconcile:'+job.id},principal);
        await patch(t,{jobId:read.id});return this.review(id,principal);
      }
      if(Date.parse(m.expiresAt)<=clock())return this.review(id,principal);
      if(job.operation==='booking_reconcile'&&job.result?.reason==='no_provider_submission_recorded'&&job.result.submissionRecorded===false&&(m.recoveryAttempt||0)<1){await this.recoverBeforeSubmission(id,principal);return this.review(id,principal);}
      if(job.operation==='booking_prepare'&&job.id===m.recoveryPrepareJobId&&job.result?.state==='booking_prepared'){await this.recoverBeforeSubmission(id,principal);return this.review(id,principal);}
      return this.review(id,principal);
    },
    async recoverBeforeSubmission(id,principal={kind:'owner_preview'}) {
      let t=await current(await owned(id,principal),principal),m=t.metadata;
      if(bookingPrincipal(principal)!=='owner_preview'||m.state!=='submitted'||!m.confirmedAt||m.confirmation!==hash({id:t.id,action:m.action,details:m.details}))throw fail('confirmed_booking_recovery_required');
      if(m.details.customer){await ownerCustomerTest.assertActive(m.details.customer);await ownerCustomerTest.assertAllowed(m.details,m.action);}
      if(Date.parse(m.expiresAt)<=clock())throw fail('fresh_provider_proposal_required');
      if(m.recoveryCommitJobId&&m.jobId===m.recoveryCommitJobId)return this.review(id,principal);
      const job=await operations.result(m.jobId,principal);
      if(!m.recoveryPrepareJobId||job.operation==='booking_reconcile'){
        // Only a fresh, authenticated worker reconciliation can establish that
        // Save/Apply was never attempted. An uncertain write never gets here.
        if(job.operation!=='booking_reconcile'||job.result?.reason!=='no_provider_submission_recorded'||job.result.submissionRecorded!==false)throw fail('no_submission_reconciliation_required');
        // One further, explicitly requested recovery for the retained-form
        // repair. This is not an automatic retry and cannot bypass reconciliation.
        const attempt=m.recoveryPrepareJobId?(m.recoveryAttempt||1)+1:1;if(attempt>4)throw fail('booking_recovery_limit_reached');
        const read=await operations.enqueueBooking({operation:'booking_prepare',request:{proposalId:t.id,action:m.action,details:m.details,original:m.original,testOnly:true},requestId:t.id+':confirmed-recovery:'+attempt+':prepare'},principal);
        return view(await patch(t,{recoveryAttempt:attempt,recoveryHistory:m.recoveryCommitJobId?[...(m.recoveryHistory||[]),{commitJobId:m.recoveryCommitJobId,reconcileJobId:job.id}]:m.recoveryHistory||[],recoveryReconcileJobId:job.id,recoveryPrepareJobId:read.id,recoveryCommitJobId:null,recoveryExpiresAt:null,jobId:read.id}));
      }
      if(job.id!==m.recoveryPrepareJobId||job.result?.state!=='booking_prepared'||Date.parse(job.completedAt)+600000<=clock())throw fail('fresh_recovery_preparation_required');
      // Persist the renewed execution lease once; keep the customer's original
      // confirmation and exact proposal. Deterministic job + disk journal fence
      // duplicate calls and crashes. Availability is checked again before Save.
      if(!m.recoveryExpiresAt){t=await patch(t,{recoveryExpiresAt:m.expiresAt});m=t.metadata;}
      const commit=await operations.enqueueBooking({operation:'booking_commit',request:{proposalId:t.id,action:m.action,details:m.details,original:m.original,testOnly:true,authority:await authority(m,m.recoveryExpiresAt)},requestId:t.id+':confirmed-recovery:'+(m.recoveryAttempt||1)+':commit'},principal);
      return view(await patch(t,{jobId:commit.id,recoveryCommitJobId:commit.id}));
    },
    async confirmation(id,principal={kind:'owner_preview'}){const t=await current(await owned(id,principal),principal);return{...view(t),confirmation:hash({id:t.id,action:t.metadata.action,details:t.metadata.details})};},
  };
}
