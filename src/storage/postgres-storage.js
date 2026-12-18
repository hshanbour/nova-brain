import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { SCHEMA_STATEMENTS } from "./schema.js";
import {assertSyntheticDatabase} from '../identity/synthetic-preview.js';
import { rankRelevantMemories,resolveMemoryProjectIds } from "../memory/relevance.js";
import {validateRejectedReviewEvidenceEnvelope} from "../autonomy/rejected-review-evidence.js";

const json = (value) => JSON.stringify(value ?? {});
function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableJson(value[key])]));
  return value;
}
const sameJson = (left, right) => JSON.stringify(stableJson(left)) === JSON.stringify(stableJson(right));
const date = (value) => (value instanceof Date ? value.toISOString() : value);
const ownerRow = (row) =>
  row && {
    id: row.id,
    fullName: row.full_name,
    preferredName: row.preferred_name,
    arabicName: row.arabic_name,
    facts: row.facts,
    preferences: row.preferences,
    goals: row.goals,
    context: row.contextual_info,
    provenance: row.provenance,
    privacy: row.privacy,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
  };
const conversationRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
  };
const messageRow = (row) =>
  row && {
    id: row.id,
    conversationId: row.conversation_id,
    ownerId: row.owner_id,
    role: row.role,
    content: row.content,
    sequence: Number(row.sequence),
    createdAt: date(row.created_at),
  };
const memoryRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category,
    content: row.content,
    provenance: row.provenance,
    privacy: row.privacy,
    sensitivity: row.sensitivity,
    scope: row.scope,
    projectId: row.project_id,
    confidence: row.confidence === null ? null : Number(row.confidence),
    evidence: row.evidence || {},
    status: row.status,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    deletedAt: date(row.deleted_at),
  };
const memoryCandidateRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    conversationId: row.conversation_id,
    sourceMessageId: row.source_message_id,
    sourceRunId: row.source_run_id,
    sourceTaskId: row.source_task_id,
    sourceKind: row.source_kind,
    candidateType: row.candidate_type,
    content: row.content,
    evidence: row.evidence,
    provenance: row.provenance,
    privacy: row.privacy,
    scope: row.scope,
    status: row.status,
    fingerprint: row.fingerprint,
    supersedesMemoryId: row.supersedes_memory_id,
    acceptedMemoryId: row.accepted_memory_id,
    decisionReason: row.decision_reason,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    decidedAt: date(row.decided_at),
  };
const projectSourceRow=(row)=>row&&({id:row.id,ownerId:row.owner_id,projectId:row.project_id,sourceType:row.source_type,label:row.label,locator:row.locator,contentHash:row.content_hash,accessMode:row.access_mode,status:row.status,permissions:row.permissions||{},extractionStatus:row.extraction_status||"not_required",extractedText:row.extracted_text||null,extractionMetadata:row.extraction_metadata||{},retrievedAt:date(row.retrieved_at),createdAt:date(row.created_at),updatedAt:date(row.updated_at),revokedAt:date(row.revoked_at)});
const speakerProfileRow = (row, includeRepresentation = false) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    displayName: row.display_name,
    relation: row.relation,
    scope: row.scope,
    enrollmentStatus: row.enrollment_status,
    status: row.status,
    representationVersion: row.representation_version,
    consentAt: date(row.consent_at),
    consentActor: row.consent_actor,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    revokedAt: date(row.revoked_at),
    ...(includeRepresentation ? { representation: row.representation } : {}),
  };
const anonymousSpeakerRow = (row, includeRepresentation = false) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    stableLabel: row.stable_label,
    status: row.status,
    representationVersion: row.representation_version,
    consentAt: date(row.consent_at),
    consentActor: row.consent_actor,
    selfReportedName: row.self_reported_name,
    firstSeenAt: date(row.first_seen_at),
    lastSeenAt: date(row.last_seen_at),
    encounterCount: Number(row.encounter_count),
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    deletedAt: date(row.deleted_at),
    ...(includeRepresentation ? { representation: row.representation } : {}),
  };
const voiceUtteranceRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    conversationId: row.conversation_id,
    speakerProfileId: row.speaker_profile_id,
    speakerLabel: row.speaker_label,
    confidence: row.confidence === null ? null : Number(row.confidence),
    text: row.text,
    startedAtMs: row.started_at_ms,
    endedAtMs: row.ended_at_ms,
    createdAt: date(row.created_at),
  };
const projectRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
  };
const runRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    conversationId: row.conversation_id,
    goal: row.goal,
    status: row.status,
    currentStep: Number(row.current_step),
    result: row.result,
    error: row.error,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    completedAt: date(row.completed_at),
  };
const autonomyTaskRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    title: row.title,
    objective: row.objective,
    taskType: row.task_type,
    status: row.status,
    priority: Number(row.priority),
    currentPhase: row.current_phase,
    currentStep: Number(row.current_step),
    maxSteps: Number(row.max_steps),
    maxRetries: Number(row.max_retries),
    maxRuntimeMinutes: Number(row.max_runtime_minutes),
    branch: row.branch,
    startingCommit: row.starting_commit,
    currentCommit: row.current_commit,
    checkpoint: row.checkpoint,
    approvalState: row.approval_state,
    blockedReason: row.blocked_reason,
    resultSummary: row.result_summary,
    errorCode: row.error_code,
    nextRunAt: date(row.next_run_at),
    metadata: row.metadata,
    leaseOwner: row.lease_owner,
    leaseToken: row.lease_token,
    leaseExpiresAt: date(row.lease_expires_at),
    retryCount: Number(row.retry_count),
    repairIteration: Number(row.repair_iteration),
    stateVersion: Number(row.state_version),
    createdAt: date(row.created_at),
    startedAt: date(row.started_at),
    updatedAt: date(row.updated_at),
    completedAt: date(row.completed_at),
  };
const autonomyStepRow = (row) =>
  row && {
    taskId: row.task_id,
    stepId: row.step_id,
    stepType: row.step_type,
    capability: row.capability,
    operationFingerprint: row.operation_fingerprint,
    status: row.status,
    attempt: Number(row.attempt),
    input: row.input,
    result: row.result,
    errorCode: row.error_code,
    startedAt: date(row.started_at),
    completedAt: date(row.completed_at),
    createdAt: date(row.created_at),
  };
const executionAttemptRow=(row)=>row&&({id:row.id,taskId:row.task_id,ownerId:row.owner_id,handoffId:row.handoff_id,workerId:row.worker_id,generation:Number(row.generation),fenceToken:row.fence_token,status:row.status,phase:row.phase,executorStarted:row.executor_started,claimedAt:date(row.claimed_at),lastHeartbeatAt:date(row.last_heartbeat_at),lastProgressAt:date(row.last_progress_at),leaseExpiresAt:date(row.lease_expires_at),endedAt:date(row.ended_at),terminalReason:row.terminal_reason,metadata:row.metadata});
const approvalRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    runId: row.run_id,
    tool: row.tool,
    reason: row.reason,
    riskLevel: row.risk_level,
    arguments: row.arguments,
    status: row.status,
    decision: row.decision,
    createdAt: date(row.created_at),
    decidedAt: date(row.decided_at),
    ...(row.conversation_id ? { conversationId: row.conversation_id } : {}),
    ...(row.assistant_message_id ? { assistantMessageId: row.assistant_message_id } : {}),
  };
const liveConversationStateRow = (row) => row && ({ conversationId: row.conversation_id, ownerId: row.owner_id, contextVersion: Number(row.context_version), rollingSummary: row.rolling_summary, unresolvedState: row.unresolved_state, createdAt: date(row.created_at), updatedAt: date(row.updated_at) });
const conversationEventRow = (row) => row && ({ id: row.id, conversationId: row.conversation_id, ownerId: row.owner_id, turnId: row.turn_id, messageId: row.message_id, eventType: row.event_type, status: row.status, metadata: row.metadata, sequence: Number(row.sequence), createdAt: date(row.created_at) });
const activityRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    runId: row.run_id,
    action: row.action,
    tool: row.tool,
    status: row.status,
    summary: row.summary,
    metadata: row.metadata,
    sequence: Number(row.sequence),
    createdAt: date(row.created_at),
  };
const benchmarkSessionRow = (row) =>
  row && {
    id: row.id,
    ownerId: row.owner_id,
    budgetUsd: Number(row.budget_usd),
    createdAt: date(row.created_at),
  };
const benchmarkResultRow = (row) =>
  row && {
    id: row.id,
    sessionId: row.session_id,
    ownerId: row.owner_id,
    kind: row.kind,
    providerId: row.provider_id,
    sampleId: row.sample_id,
    label: row.label,
    status: row.status,
    estimatedCostUsd: Number(row.estimated_cost_usd),
    latencyMs: row.latency_ms === null ? null : Number(row.latency_ms),
    transcript: row.transcript,
    metrics: row.metrics,
    ratings: row.ratings,
    model: row.model,
    voice: row.voice,
    metadata: row.metadata,
    revealed: row.revealed,
    error: row.error,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
  };
const taskReportRow = (row) => row && ({
  reportKey: row.report_key, taskId: row.task_id, ownerId: row.owner_id,
  conversationId: row.conversation_id, terminalStateVersion: Number(row.terminal_state_version),
  terminalStatus: row.terminal_status, messageId: row.message_id, content: row.content,
  createdAt: date(row.created_at), deliveredAt: date(row.delivered_at),
});
const modelCostReservationRow = (row) => row && ({
  id: row.id,
  ownerId: row.owner_id,
  budgetId: row.budget_id,
  taskId: row.task_id,
  runId: row.run_id,
  stage: row.stage,
  model: row.model,
  status: row.status,
  reservedNanoUsd: Number(row.reserved_nano_usd),
  actualNanoUsd: row.actual_nano_usd === null ? null : Number(row.actual_nano_usd),
  usage: row.usage,
  metadata: row.metadata,
  createdAt: date(row.created_at),
  settledAt: date(row.settled_at),
});
const gmailOAuthStateRow = (row) => row && ({ stateHash: row.state_hash, ownerId: row.owner_id, sessionHash: row.session_hash, encryptedCodeVerifier: row.encrypted_code_verifier, expiresAt: date(row.expires_at), consumedAt: date(row.consumed_at), createdAt: date(row.created_at) });
const gmailConnectionRow = (row) => row && ({ ownerId: row.owner_id, email: row.email, scopes: row.scopes, encryptedAccessToken: row.encrypted_access_token, accessTokenExpiresAt: date(row.access_token_expires_at), encryptedRefreshToken: row.encrypted_refresh_token, connectedAt: date(row.connected_at), updatedAt: date(row.updated_at) });
const instagramOAuthStateRow=row=>row&&({stateHash:row.state_hash,ownerId:row.owner_id,sessionHash:row.session_hash,expiresAt:date(row.expires_at),consumedAt:date(row.consumed_at),createdAt:date(row.created_at)});
const instagramConnectionRow=row=>row&&({ownerId:row.owner_id,accountId:row.account_id,username:row.username,scopes:row.scopes,encryptedAccessToken:row.encrypted_access_token,expiresAt:date(row.expires_at),connectedAt:date(row.connected_at),updatedAt:date(row.updated_at)});
const projectMetaOAuthStateRow=row=>row&&({stateHash:row.state_hash,ownerId:row.owner_id,projectId:row.project_id,provider:row.provider,sessionHash:row.session_hash,expiresAt:date(row.expires_at),consumedAt:date(row.consumed_at),createdAt:date(row.created_at)});
const projectMetaConnectionRow=row=>row&&({ownerId:row.owner_id,projectId:row.project_id,provider:row.provider,accountId:row.account_id,username:row.username,facebookPageId:row.facebook_page_id,facebookPageName:row.facebook_page_name,scopes:row.scopes,encryptedAccessToken:row.encrypted_access_token,encryptedSecondaryToken:row.encrypted_secondary_token,expiresAt:date(row.expires_at),lastSyncedAt:date(row.last_synced_at),connectedAt:date(row.connected_at),updatedAt:date(row.updated_at)});
const vercelAccountOAuthStateRow=row=>row&&({stateHash:row.state_hash,ownerId:row.owner_id,sessionHash:row.session_hash,expiresAt:date(row.expires_at),consumedAt:date(row.consumed_at),createdAt:date(row.created_at)});
const vercelAccountConnectionRow=row=>row&&({ownerId:row.owner_id,teamId:row.team_id,configurationId:row.configuration_id,scopes:row.scopes,encryptedAccessToken:row.encrypted_access_token,connectedAt:date(row.connected_at),updatedAt:date(row.updated_at)});
const gmailDraftRow = (row) => row && ({ id: row.id, ownerId: row.owner_id, to: row.to_recipients, cc: row.cc_recipients, bcc: row.bcc_recipients, subject: row.subject, body: row.body, threadId: row.thread_id, inReplyTo: row.in_reply_to, references: row.references_header, intentHash: row.intent_hash, createdAt: date(row.created_at) });
const gmailSendIntentRow = (row) => row && ({ id: row.id, ownerId: row.owner_id, draftId: row.draft_id, intentHash: row.intent_hash, messageId: row.message_id, status: row.status, providerMessageId: row.provider_message_id, providerThreadId: row.provider_thread_id, errorCode: row.error_code, createdAt: date(row.created_at), updatedAt: date(row.updated_at) });
const whatsappInboundRow = (row) => row && ({ messageSid: row.message_sid, ownerId: row.owner_id, conversationId: row.conversation_id, contactId: row.contact_id, contactCiphertext: row.contact_ciphertext, bodyHash: row.body_hash, status: row.status, attemptCount: Number(row.attempt_count), nextAttemptAt: date(row.next_attempt_at), leaseOwner: row.lease_owner, leaseToken: row.lease_token, leaseExpiresAt: date(row.lease_expires_at), runId: row.run_id, assistantMessageId: row.assistant_message_id, errorCode: row.error_code, createdAt: date(row.created_at), updatedAt: date(row.updated_at) });
const whatsappOutboundRow = (row) => row && ({ inboundSid: row.inbound_sid, ownerId: row.owner_id, bodyHash: row.body_hash, status: row.status, providerMessageSid: row.provider_message_sid, errorCode: row.error_code, createdAt: date(row.created_at), updatedAt: date(row.updated_at) });
const socialContentRow=row=>row&&({id:row.id,ownerId:row.owner_id,projectId:row.project_id,kind:row.kind,title:row.title,caption:row.caption,script:row.script,platforms:row.platforms||[],media:row.media||[],sourceRefs:row.source_refs||[],evidenceStatus:row.evidence_status,originalityStatus:row.originality_status,plan:row.plan||{},status:row.status,contentHash:row.content_hash,approvedHash:row.approved_hash,createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const socialMetricRow=row=>row&&({id:row.id,ownerId:row.owner_id,projectId:row.project_id,provider:row.provider,metrics:row.metrics||{},capturedAt:date(row.captured_at),createdAt:date(row.created_at)});
const socialPublicationRow=row=>row&&({id:row.id,ownerId:row.owner_id,projectId:row.project_id,contentId:row.content_id,contentHash:row.content_hash,platforms:row.platforms||[],publishAt:date(row.publish_at),intentHash:row.intent_hash,approvalId:row.approval_id,status:row.status,attemptCount:Number(row.attempt_count),leaseOwner:row.lease_owner,leaseToken:row.lease_token,leaseExpiresAt:date(row.lease_expires_at),providerResults:row.provider_results||{},errorCode:row.error_code,createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const socialMediaAssetRow=row=>row&&({id:row.id,ownerId:row.owner_id,projectId:row.project_id,contentId:row.content_id,type:row.type,storage:row.storage,state:row.state,sha256:row.sha256,bytes:Number(row.bytes),mimeType:row.mime_type,rightsStatus:row.rights_status,consentStatus:row.consent_status,localCapabilityId:row.local_capability_id,cloudKey:row.cloud_key,cloudUrl:row.cloud_url,cloudEtag:row.cloud_etag,metadata:row.metadata||{},createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const socialMediaJobRow=row=>row&&({id:row.id,ownerId:row.owner_id,projectId:row.project_id,contentId:row.content_id,type:row.type,status:row.status,inputAssetIds:row.input_asset_ids||[],outputAssetId:row.output_asset_id,recipe:row.recipe||{},approvalId:row.approval_id,intentHash:row.intent_hash,attemptCount:Number(row.attempt_count),leaseOwner:row.lease_owner,leaseToken:row.lease_token,leaseExpiresAt:date(row.lease_expires_at),errorCode:row.error_code,createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const socialCalendarRow=row=>row&&({ownerId:row.owner_id,projectId:row.project_id,eventKey:row.event_key,eventDate:date(row.event_date)?.slice(0,10),title:row.title,status:row.status,recommendation:row.recommendation||{},createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const r2UsageRow=row=>row&&({ownerId:row.owner_id,projectId:row.project_id,billingMonth:date(row.billing_month)?.slice(0,10),classAOperations:Number(row.class_a_operations),classBOperations:Number(row.class_b_operations),reservedStorageBytes:Number(row.reserved_storage_bytes),updatedAt:date(row.updated_at)});
const phoneCallRow = (row) => row && ({ id: row.id, ownerId: row.owner_id, conversationId: row.conversation_id, preparedRunId: row.prepared_run_id, callConversationId: row.call_conversation_id, envelope: row.envelope, envelopeHash: row.envelope_hash, status: row.status, approvalId: row.approval_id, attemptCount: Number(row.attempt_count), submissionKey: row.submission_key, providerCallSid: row.provider_call_sid, providerStreamSid: row.provider_stream_sid, providerStatus: row.provider_status, sessionTokenHash: row.session_token_hash, sessionTokenExpiresAt: date(row.session_token_expires_at), sessionTokenUsedAt: date(row.session_token_used_at), outcome: row.outcome, summary: row.summary, errorCode: row.error_code, expiresAt: date(row.expires_at), startedAt: date(row.started_at), endedAt: date(row.ended_at), createdAt: date(row.created_at), updatedAt: date(row.updated_at), ...(row.assistant_message_id ? { assistantMessageId: row.assistant_message_id } : {}) });
const ownerContactPolicyRow = (row) => row && ({ ownerId: row.owner_id, version: Number(row.version), enabled: row.enabled === true, allowedReasons: row.allowed_reasons, quietHours: row.quiet_hours, cooldownMinutes: Number(row.cooldown_minutes), dailyLimit: Number(row.daily_limit), maximumCalls: Number(row.maximum_calls), usedCalls: Number(row.used_calls), expiresAt: date(row.expires_at), pausedAt: date(row.paused_at), revokedAt: date(row.revoked_at), createdAt: date(row.created_at), updatedAt: date(row.updated_at) });
const ownerCallbackEligibilityRow = (row) => row && ({ ownerId: row.owner_id, taskId: row.task_id, terminalStateVersion: Number(row.terminal_state_version), conversationId: row.conversation_id, reason: row.reason, status: row.status, decisionCode: row.decision_code, policyVersion: row.policy_version === null ? null : Number(row.policy_version), createdAt: date(row.created_at) });
const speakerChannelCalibrationRow = (row) => row && ({ ownerId: row.owner_id, speakerProfileId: row.speaker_profile_id, channel: row.channel, status: row.status, representationVersion: row.representation_version, ownerMatchThreshold: row.owner_match_threshold === null ? null : Number(row.owner_match_threshold), ambiguityMargin: row.ambiguity_margin === null ? null : Number(row.ambiguity_margin), sampleCount: Number(row.sample_count), sessionCount: Number(row.session_count), conditions: row.conditions || [], consentAt: date(row.consent_at), createdAt: date(row.created_at), updatedAt: date(row.updated_at), revokedAt: date(row.revoked_at) });
const speakerEnrollmentConsentRow=(row)=>row&&({id:row.id,ownerId:row.owner_id,purpose:row.purpose,consentVersion:row.consent_version,consentActor:row.consent_actor,channel:row.channel,provenance:row.provenance,status:row.status,consentedAt:date(row.consented_at),revokedAt:date(row.revoked_at),createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const speakerEnrollmentSessionRow=(row)=>row&&({id:row.id,ownerId:row.owner_id,consentId:row.consent_id,conversationId:row.conversation_id,sessionNumber:Number(row.session_number),expectedSamples:Number(row.expected_samples),conditionLabel:row.condition_label,phrasePlan:row.phrase_plan,status:row.status,acceptedCount:Number(row.accepted_count),totalRequired:Number(row.total_required),callIntentId:row.call_intent_id,approvalId:row.approval_id,expiresAt:date(row.expires_at),completedAt:date(row.completed_at),createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const speakerEnrollmentSampleRow=(row,includeRepresentation=false)=>row&&({id:row.id,ownerId:row.owner_id,sessionId:row.session_id,ordinal:Number(row.ordinal),submissionKey:row.submission_key,promptId:row.prompt_id,language:row.language,conditionLabel:row.condition_label,status:row.status,quality:row.quality,representationVersion:row.representation_version,createdAt:date(row.created_at),...(includeRepresentation?{encryptedRepresentation:row.encrypted_representation}:{})});
const speakerControlSessionRow=(row)=>row&&({id:row.id,ownerId:row.owner_id,participantCode:row.participant_code,conversationId:row.conversation_id,plan:row.plan,consentVersion:row.consent_version,consentDisclosure:row.consent_disclosure,consentStatus:row.consent_status,status:row.status,acceptedCount:Number(row.accepted_count),costCapUsd:Number(row.cost_cap_usd),callIntentId:row.call_intent_id,approvalId:row.approval_id,expiresAt:date(row.expires_at),consentedAt:date(row.consented_at),refusedAt:date(row.refused_at),completedAt:date(row.completed_at),createdAt:date(row.created_at),updatedAt:date(row.updated_at)});
const speakerControlSampleRow=(row)=>row&&({id:row.id,ownerId:row.owner_id,sessionId:row.session_id,participantCode:row.participant_code,ordinal:Number(row.ordinal),submissionKey:row.submission_key,promptId:row.prompt_id,language:row.language,conditionLabel:row.condition_label,status:row.status,quality:row.quality,score:row.score===null?null:Number(row.score),representationVersion:row.representation_version,preprocessingVersion:row.preprocessing_version,createdAt:date(row.created_at)});
const phoneTurnRow = (row) => row && ({ id: row.id, ownerId: row.owner_id, callIntentId: row.call_intent_id, inputHash: row.input_hash, callerText: row.caller_text, novaText: row.nova_text, control: row.control, runId: row.run_id, status: row.status, errorCode: row.error_code, createdAt: date(row.created_at), updatedAt: date(row.updated_at) });
const phoneEventRow = (row) => row && ({ id: row.id, ownerId: row.owner_id, callIntentId: row.call_intent_id, eventKey: row.event_key, type: row.event_type, providerCallSid: row.provider_call_sid, providerStreamSid: row.provider_stream_sid, metadata: row.metadata, createdAt: date(row.created_at) });

export function createPostgresStorage({ connectionString, sqlClient } = {}) {
  if (!connectionString && !sqlClient)
    throw new Error("A Postgres connection string is required.");
  const sql = sqlClient || neon(connectionString);
  let initialization;
  const run = (statement, params = []) => sql.query(statement, params);

  const storage = {
    provider: "postgres",
    durable: true,
    async initialize({ owner, projects = [], memories = [], syntheticGuard = false, existingWorkspaceOnly = null } = {}) {
      if (!initialization)
        initialization = (async () => {
          if(existingWorkspaceOnly){
            const rows=await run("SELECT current_setting('neon.branch_id') AS branch, current_setting('neon.endpoint_id') AS endpoint, EXISTS(SELECT 1 FROM nova_owners WHERE id=$1) AS owner_exists",[owner?.id]);
            if(rows[0]?.branch!==existingWorkspaceOnly.branch||rows[0]?.endpoint!==existingWorkspaceOnly.endpoint||rows[0]?.owner_exists!==true)throw new Error('Existing Preview workspace binding verification failed.');
            return;
          }
          if(syntheticGuard)await assertSyntheticDatabase(run);
          for (const statement of SCHEMA_STATEMENTS) await run(statement);
          if (owner) {
            await run(
              `INSERT INTO nova_owners (id, full_name, preferred_name, arabic_name, facts, preferences, goals, contextual_info, provenance, privacy)
            VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10) ON CONFLICT (id) DO NOTHING`,
              [
                owner.id,
                owner.fullName,
                owner.preferredName,
                owner.arabicName,
                json(owner.facts),
                json(owner.preferences),
                JSON.stringify(owner.goals || []),
                json(owner.context),
                owner.provenance,
                owner.privacy,
              ],
            );
            for (const project of projects)
              await run(
                `INSERT INTO nova_projects (id, owner_id, name, description) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
                [project.id, owner.id, project.name, project.description],
              );
            for (const memory of memories)
              await run(
                `INSERT INTO nova_memories (id, owner_id, category, content, provenance, privacy, sensitivity, scope, project_id, confidence, status, evidence)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) ON CONFLICT (id) DO UPDATE SET content=CASE WHEN EXCLUDED.provenance='system-generated-project-release' THEN EXCLUDED.content ELSE nova_memories.content END,updated_at=CASE WHEN EXCLUDED.provenance='system-generated-project-release' AND nova_memories.content<>EXCLUDED.content THEN now() ELSE nova_memories.updated_at END`,
                [
                  memory.id,
                  owner.id,
                  memory.category,
                  memory.content,
                  memory.provenance,
                  memory.privacy,
                  memory.sensitivity,
                  memory.scope,
                  memory.projectId || null,
                  memory.confidence ?? null,
                  memory.status || "active",
                  json(memory.evidence),
                ],
              );
          }
        })().catch((error) => {
          initialization = undefined;
          throw error;
        });
      return initialization;
    },
    async health() {
      await run("SELECT 1 AS ok");
      return { provider: "postgres", durable: true, status: "ready" };
    },
    async getOwner(ownerId) {
      return ownerRow(
        (await run("SELECT * FROM nova_owners WHERE id=$1", [ownerId]))[0],
      );
    },
    async updateOwner(ownerId, patch) {
      const fields = {
        fullName: "full_name",
        preferredName: "preferred_name",
        arabicName: "arabic_name",
        facts: "facts",
        preferences: "preferences",
        goals: "goals",
        context: "contextual_info",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length) return this.getOwner(ownerId);
      const params = [ownerId];
      const sets = entries.map(([key, value], index) => {
        params.push(
          ["facts", "preferences", "goals", "context"].includes(key)
            ? JSON.stringify(value)
            : value,
        );
        return `${fields[key]}=$${index + 2}${["facts", "preferences", "goals", "context"].includes(key) ? "::jsonb" : ""}`;
      });
      return ownerRow(
        (
          await run(
            `UPDATE nova_owners SET ${sets.join(",")}, updated_at=now() WHERE id=$1 RETURNING *`,
            params,
          )
        )[0],
      );
    },
    async listProjects(ownerId) {
      return (
        await run(
          "SELECT * FROM nova_projects WHERE owner_id=$1 ORDER BY name ASC, id ASC",
          [ownerId],
        )
      ).map(projectRow);
    },
    async createProject(input) {
      const rows=await run("INSERT INTO nova_projects (id,owner_id,name,description) VALUES ($1,$2,$3,$4) RETURNING *",[input.id,input.ownerId,input.name,input.description||null]);
      return projectRow(rows[0]);
    },
    async createProjectSource(input){
      const rows=await run(`INSERT INTO nova_project_sources (id,owner_id,project_id,source_type,label,locator,content_hash,access_mode,status,permissions,extraction_status,extracted_text,extraction_metadata,retrieved_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb,$14)
        ON CONFLICT (owner_id,project_id,source_type,content_hash) DO UPDATE SET id=nova_project_sources.id RETURNING *`,[input.id||randomUUID(),input.ownerId,input.projectId,input.sourceType,input.label,input.locator||null,input.contentHash||null,input.accessMode||"reference_only",input.status||"active",json(input.permissions),input.extractionStatus||"not_required",input.extractedText||null,json(input.extractionMetadata),input.retrievedAt||null]);
      return projectSourceRow(rows[0]);
    },
    async getProjectSource(id,ownerId){return projectSourceRow((await run("SELECT * FROM nova_project_sources WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]);},
    async listProjectSources(ownerId,{projectId,status,limit=100}={}){return (await run(`SELECT * FROM nova_project_sources WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) AND ($3::text IS NULL OR status=$3) ORDER BY created_at DESC,id ASC LIMIT $4`,[ownerId,projectId||null,status||null,limit])).map(projectSourceRow);},
    async revokeProjectSource(id,ownerId){return projectSourceRow((await run("UPDATE nova_project_sources SET status='revoked',revoked_at=COALESCE(revoked_at,now()),updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *",[id,ownerId]))[0]);},
    async ensureConversation({ id = randomUUID(), ownerId, title = null }) {
      const rows = await run(
        `INSERT INTO nova_conversations (id,owner_id,title) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET id=EXCLUDED.id WHERE nova_conversations.owner_id=EXCLUDED.owner_id RETURNING *`,
        [id, ownerId, title],
      );
      return conversationRow(rows[0]);
    },
    async listConversations(ownerId, { limit = 20, offset = 0, query = '' } = {}) {
      return (
        await run(
          `SELECT c.* FROM nova_conversations c WHERE c.owner_id=$1
           AND ($4='' OR strpos(lower(COALESCE(c.title,'')),lower($4))>0
             OR EXISTS(SELECT 1 FROM nova_messages m WHERE m.conversation_id=c.id AND m.owner_id=$1 AND strpos(lower(m.content),lower($4))>0))
           ORDER BY c.updated_at DESC, c.id ASC LIMIT $2 OFFSET $3`,
          [ownerId, limit, offset, String(query).trim().slice(0,160)],
        )
      ).map(conversationRow);
    },
    async searchConversationMessages(ownerId,{terms=[],excludeConversationId=null,limit=12}={}) {
      if(!terms.length)return [];
      const rows=await run(`SELECT m.*, c.title FROM nova_messages m JOIN nova_conversations c ON c.id=m.conversation_id AND c.owner_id=m.owner_id
        WHERE m.owner_id=$1 AND ($2::text IS NULL OR m.conversation_id<>$2) AND m.role IN ('user','assistant')
        AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) term WHERE strpos(lower(m.content),lower(term))=0)
        ORDER BY m.created_at DESC,m.sequence DESC LIMIT $4`,[ownerId,excludeConversationId,terms.slice(0,12),Math.min(20,limit)]);
      return rows.map(row=>({...messageRow(row),content:row.content.slice(0,2400),title:row.title}));
    },
    async appendMessage({ id = randomUUID(), conversationId, ownerId, role, content }) {
      const rows = await run(
        `INSERT INTO nova_messages (id,conversation_id,owner_id,role,content) SELECT $1,$2,$3,$4,$5 WHERE EXISTS (SELECT 1 FROM nova_conversations WHERE id=$2 AND owner_id=$3) ON CONFLICT (id) DO NOTHING RETURNING *`,
        [id, conversationId, ownerId, role, content],
      );
      const row=rows[0]||(await run("SELECT * FROM nova_messages WHERE id=$1",[id]))[0];
      if (!row) throw new Error("Conversation not found.");
      if(row.conversation_id!==conversationId||row.owner_id!==ownerId||row.role!==role||row.content!==content)throw new Error("Message identity conflict.");
      await run(
        "UPDATE nova_conversations SET updated_at=now() WHERE id=$1 AND owner_id=$2",
        [conversationId, ownerId],
      );
      return messageRow(row);
    },
    async enqueueTaskReport(input) {
      const params=[input.reportKey,input.taskId,input.ownerId,input.conversationId,input.terminalStateVersion,input.terminalStatus,input.messageId,input.content];
      const inserted=await run(`INSERT INTO nova_task_report_outbox (report_key,task_id,owner_id,conversation_id,terminal_state_version,terminal_status,message_id,content)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE EXISTS (SELECT 1 FROM nova_autonomy_tasks WHERE id=$2 AND owner_id=$3) AND EXISTS (SELECT 1 FROM nova_conversations WHERE id=$4 AND owner_id=$3)
        ON CONFLICT (report_key) DO NOTHING RETURNING *`,params);
      const row=inserted[0]||(await run("SELECT * FROM nova_task_report_outbox WHERE report_key=$1 AND owner_id=$2",[input.reportKey,input.ownerId]))[0];
      if(!row)throw new Error("Invalid task report binding.");
      const record=taskReportRow(row);
      for(const key of ["taskId","ownerId","conversationId","terminalStateVersion","terminalStatus","messageId","content"])
        if(record[key]!==input[key])throw new Error("Task report identity conflict.");
      return record;
    },
    async listPendingTaskReports(ownerId,{limit=50}={}) {
      return (await run("SELECT * FROM nova_task_report_outbox WHERE owner_id=$1 AND delivered_at IS NULL ORDER BY created_at ASC,report_key ASC LIMIT $2",[ownerId,limit])).map(taskReportRow);
    },
    async listTerminalTaskReportCandidates(ownerId,{limit=100}={}) {
      return (await run(`SELECT t.* FROM nova_autonomy_tasks t WHERE t.owner_id=$1 AND t.status IN ('completed','failed','blocked','cancelled','expired')
        AND t.metadata->'terminalReporting'->>'version'='1'
        AND NOT EXISTS (SELECT 1 FROM nova_task_report_outbox o WHERE o.task_id=t.id AND o.terminal_state_version=t.state_version)
        ORDER BY t.updated_at DESC,t.id ASC LIMIT $2`,[ownerId,limit])).map(autonomyTaskRow);
    },
    async listConversationBoundTasks(ownerId,conversationId,{limit=50}={}) {
      return (await run(`SELECT * FROM nova_autonomy_tasks WHERE owner_id=$1 AND metadata->'terminalReporting'->>'conversationId'=$2 ORDER BY created_at DESC,updated_at DESC,id ASC LIMIT $3`,[ownerId,conversationId,limit])).map(autonomyTaskRow);
    },
    async deliverTaskReport(reportKey,ownerId) {
      const row=(await run("SELECT * FROM nova_task_report_outbox WHERE report_key=$1 AND owner_id=$2",[reportKey,ownerId]))[0];
      if(!row)return null;
      const record=taskReportRow(row);
      await this.appendMessage({id:record.messageId,conversationId:record.conversationId,ownerId,role:"assistant",content:record.content});
      return taskReportRow((await run("UPDATE nova_task_report_outbox SET delivered_at=COALESCE(delivered_at,now()) WHERE report_key=$1 AND owner_id=$2 RETURNING *",[reportKey,ownerId]))[0]);
    },
    async listMessages(
      conversationId,
      ownerId,
      { limit = 30, offset = 0 } = {},
    ) {
      const rows = await run(
        `SELECT * FROM (SELECT * FROM nova_messages WHERE conversation_id=$1 AND owner_id=$2 ORDER BY sequence DESC LIMIT $3 OFFSET $4) recent ORDER BY sequence ASC`,
        [conversationId, ownerId, limit, offset],
      );
      return rows.map(messageRow);
    },
    async ensureLiveConversationState({ conversationId, ownerId, rollingSummary = "", unresolvedState = {} }) {
      const rows = await run(`INSERT INTO nova_conversation_live_state (conversation_id,owner_id,rolling_summary,unresolved_state)
        SELECT $1,$2,$3,$4::jsonb WHERE EXISTS (SELECT 1 FROM nova_conversations WHERE id=$1 AND owner_id=$2)
        ON CONFLICT (conversation_id) DO UPDATE SET conversation_id=EXCLUDED.conversation_id WHERE nova_conversation_live_state.owner_id=EXCLUDED.owner_id RETURNING *`, [conversationId, ownerId, String(rollingSummary).slice(0,16384), json(unresolvedState)]);
      if (!rows[0]) throw new Error("Conversation not found.");
      return liveConversationStateRow(rows[0]);
    },
    async getLiveConversationState(conversationId, ownerId) {
      return liveConversationStateRow((await run("SELECT * FROM nova_conversation_live_state WHERE conversation_id=$1 AND owner_id=$2", [conversationId, ownerId]))[0]);
    },
    async updateLiveConversationState(conversationId, ownerId, { expectedContextVersion, rollingSummary, unresolvedState }) {
      const rows = await run(`UPDATE nova_conversation_live_state SET context_version=context_version+1,
        rolling_summary=COALESCE($4,rolling_summary), unresolved_state=COALESCE($5::jsonb,unresolved_state), updated_at=now()
        WHERE conversation_id=$1 AND owner_id=$2 AND context_version=$3 RETURNING *`, [conversationId, ownerId, expectedContextVersion, rollingSummary === undefined ? null : String(rollingSummary).slice(0,16384), unresolvedState === undefined ? null : json(unresolvedState)]);
      if (!rows[0]) throw Object.assign(new Error("Live context version conflict."), { code: "live_context_version_conflict" });
      return liveConversationStateRow(rows[0]);
    },
    async appendConversationEvent(input) {
      const params=[input.id,input.conversationId,input.ownerId,input.turnId||null,input.messageId||null,input.eventType,input.status,json(input.metadata)];
      const rows=await run(`INSERT INTO nova_conversation_events (id,conversation_id,owner_id,turn_id,message_id,event_type,status,metadata)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8::jsonb WHERE EXISTS (SELECT 1 FROM nova_conversations WHERE id=$2 AND owner_id=$3)
        ON CONFLICT (id) DO NOTHING RETURNING *`,params);
      const row=rows[0]||(await run("SELECT * FROM nova_conversation_events WHERE id=$1",[input.id]))[0];
      if(!row)throw new Error("Conversation not found.");
      const record=conversationEventRow(row);
      if(record.conversationId!==input.conversationId||record.ownerId!==input.ownerId||record.turnId!==(input.turnId||null)||record.messageId!==(input.messageId||null)||record.eventType!==input.eventType||record.status!==input.status||!sameJson(record.metadata,input.metadata??{}))throw new Error("Conversation event identity conflict.");
      return record;
    },
    async listConversationEvents(conversationId, ownerId, { limit = 128 } = {}) {
      return (await run(`SELECT * FROM (SELECT * FROM nova_conversation_events WHERE conversation_id=$1 AND owner_id=$2 ORDER BY sequence DESC LIMIT $3) recent ORDER BY sequence ASC`,[conversationId,ownerId,limit])).map(conversationEventRow);
    },
    async createMemory(input) {
      const rows = await run(
        `INSERT INTO nova_memories (id,owner_id,category,content,provenance,privacy,sensitivity,scope,project_id,confidence,status,evidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) RETURNING *`,
        [
          input.id || randomUUID(),
          input.ownerId,
          input.category,
          input.content,
          input.provenance,
          input.privacy,
          input.sensitivity,
          input.scope,
          input.projectId || null,
          input.confidence ?? null,
          input.status || "active",
          json(input.evidence),
        ],
      );
      return memoryRow(rows[0]);
    },
    async getMemory(id, ownerId) {
      return memoryRow(
        (
          await run(
            "SELECT * FROM nova_memories WHERE id=$1 AND owner_id=$2 AND status<>'deleted'",
            [id, ownerId],
          )
        )[0],
      );
    },
    async listMemories(
      ownerId,
      { category, scope, projectId, limit = 100 } = {},
    ) {
      return (
        await run(
          `SELECT * FROM nova_memories WHERE owner_id=$1 AND status<>'deleted' AND ($2::text IS NULL OR category=$2) AND ($3::text IS NULL OR scope=$3) AND ($4::text IS NULL OR project_id=$4) ORDER BY updated_at DESC LIMIT $5`,
          [ownerId, category || null, scope || null, projectId || null, limit],
        )
      ).map(memoryRow);
    },
    async updateMemory(id, ownerId, patch) {
      const fields = {
        category: "category",
        content: "content",
        provenance: "provenance",
        privacy: "privacy",
        sensitivity: "sensitivity",
        scope: "scope",
        projectId: "project_id",
        confidence: "confidence",
        status: "status",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length) return this.getMemory(id, ownerId);
      const params = [id, ownerId];
      const sets = entries.map(([key, value], index) => {
        params.push(value);
        return `${fields[key]}=$${index + 3}`;
      });
      return memoryRow(
        (
          await run(
            `UPDATE nova_memories SET ${sets.join(",")},updated_at=now() WHERE id=$1 AND owner_id=$2 AND status<>'deleted' RETURNING *`,
            params,
          )
        )[0],
      );
    },
    async deleteMemory(id, ownerId) {
      return (
        (
          await run(
            "UPDATE nova_memories SET status='deleted',deleted_at=now(),updated_at=now() WHERE id=$1 AND owner_id=$2 AND status<>'deleted' RETURNING id",
            [id, ownerId],
          )
        ).length > 0
      );
    },
    async supersedeMemory(id, ownerId, replacement) {
      const replacementId=replacement.id||randomUUID(),rows=await run(`WITH prior AS (
        UPDATE nova_memories SET status='superseded',updated_at=now()
        WHERE id=$1 AND owner_id=$2 AND status='active' RETURNING *
      ), inserted AS (
        INSERT INTO nova_memories (id,owner_id,category,content,provenance,privacy,sensitivity,scope,project_id,confidence,status,evidence)
        SELECT $3,$2,$4,$5,$6,$7,$8,$9,$10,$11,'active',$12::jsonb FROM prior RETURNING *
      ) SELECT (SELECT row_to_json(inserted) FROM inserted) memory,(SELECT row_to_json(prior) FROM prior) superseded_memory`,[
        id,ownerId,replacementId,replacement.category,replacement.content,replacement.provenance,replacement.privacy,replacement.sensitivity,replacement.scope,replacement.projectId||null,replacement.confidence??null,json(replacement.evidence),
      ]),result=rows[0]||{};
      if(!result.memory)return null;
      return{memory:memoryRow(result.memory),supersededMemory:memoryRow(result.superseded_memory)};
    },
    async createMemoryCandidate(input) {
      const rows=await run(`INSERT INTO nova_memory_candidates
        (id,owner_id,project_id,conversation_id,source_message_id,source_run_id,source_task_id,source_kind,candidate_type,content,evidence,provenance,privacy,scope,status,fingerprint,supersedes_memory_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,'pending',$15,$16)
        ON CONFLICT (owner_id,fingerprint) DO UPDATE SET id=nova_memory_candidates.id RETURNING *`,[
          input.id||randomUUID(),input.ownerId,input.projectId||null,input.conversationId||null,input.sourceMessageId||null,input.sourceRunId||null,input.sourceTaskId||null,input.sourceKind,input.candidateType,input.content,json(input.evidence),input.provenance,input.privacy||"private",input.scope||"global",input.fingerprint,input.supersedesMemoryId||null,
        ]);
      return memoryCandidateRow(rows[0]);
    },
    async getMemoryCandidate(id,ownerId){
      return memoryCandidateRow((await run("SELECT * FROM nova_memory_candidates WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]);
    },
    async listMemoryCandidates(ownerId,{status,projectId,sourceTaskId,limit=100}={}){
      return (await run(`SELECT * FROM nova_memory_candidates WHERE owner_id=$1
        AND ($2::text IS NULL OR status=$2) AND ($3::text IS NULL OR project_id=$3) AND ($4::text IS NULL OR source_task_id=$4)
        ORDER BY created_at DESC,id ASC LIMIT $5`,[ownerId,status||null,projectId||null,sourceTaskId||null,limit])).map(memoryCandidateRow);
    },
    async decideMemoryCandidate(id,ownerId,{decision,supersedesMemoryId=null,decisionReason=null}={}){
      const memoryId=`memory-candidate-${id}`;
      const rows=await run(`WITH candidate AS (
          SELECT * FROM nova_memory_candidates WHERE id=$1 AND owner_id=$2 AND status='pending'
          AND NOT ($4='accepted' AND source_kind='completed_task' AND COALESCE((evidence->>'version')::integer,0)>=3 AND COALESCE(evidence->>'verificationStatus','') NOT IN ('passed','not_required'))
          AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM nova_memories WHERE id=$5 AND owner_id=$2 AND status='active'))
        ), target AS (
          SELECT * FROM nova_memories WHERE id=$5 AND owner_id=$2 AND status='active'
        ), superseded AS (
          UPDATE nova_memories SET status='superseded',updated_at=now()
          WHERE id=$5 AND owner_id=$2 AND status='active' AND EXISTS (SELECT 1 FROM candidate) AND $4='accepted'
          RETURNING id
        ), inserted AS (
          INSERT INTO nova_memories (id,owner_id,category,content,provenance,privacy,sensitivity,scope,project_id,confidence,status,evidence)
          SELECT $3,candidate.owner_id,CASE WHEN candidate_type='correction' THEN target.category ELSE CASE candidate_type WHEN 'preference' THEN 'preference' WHEN 'project_decision' THEN 'decision'
            WHEN 'owner_claim' THEN 'identity' WHEN 'verified_fact' THEN 'identity' WHEN 'hypothesis' THEN 'project_context'
            WHEN 'unresolved_question' THEN 'project_context' ELSE 'reusable_instruction' END END,
            candidate.content,'memory-candidate:'||candidate.source_kind||':'||candidate.id,candidate.privacy,'normal',CASE WHEN candidate_type='correction' THEN target.scope ELSE candidate.scope END,CASE WHEN candidate_type='correction' THEN target.project_id ELSE candidate.project_id END,
            CASE WHEN candidate_type='verified_fact' THEN 0.95 WHEN candidate_type IN ('owner_claim','preference','project_decision','correction') THEN 0.9 ELSE 0.8 END,'active',candidate.evidence
          FROM candidate LEFT JOIN target ON true WHERE $4='accepted' AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM superseded))
          ON CONFLICT (id) DO UPDATE SET id=EXCLUDED.id RETURNING *
        ), updated AS (
          UPDATE nova_memory_candidates SET status=$4,accepted_memory_id=CASE WHEN $4='accepted' THEN $3 ELSE NULL END,
            supersedes_memory_id=COALESCE($5,supersedes_memory_id),decision_reason=$6,decided_at=now(),updated_at=now()
          WHERE id=$1 AND owner_id=$2 AND status='pending'
            AND (($4='accepted' AND EXISTS (SELECT 1 FROM inserted)) OR $4='rejected')
          RETURNING *
        ) SELECT (SELECT row_to_json(updated) FROM updated) candidate,(SELECT row_to_json(inserted) FROM inserted) memory`,[id,ownerId,memoryId,decision,supersedesMemoryId,decisionReason]);
      const result=rows[0]||{},candidate=memoryCandidateRow(result.candidate),memory=memoryRow(result.memory);
      if(candidate)return{candidate,memory,idempotent:false};
      const current=await this.getMemoryCandidate(id,ownerId);
      if(current&&current.status===decision)return{candidate:current,memory:current.acceptedMemoryId?await this.getMemory(current.acceptedMemoryId,ownerId):null,idempotent:true};
      return null;
    },
    async retrieveMemories(
      ownerId,
      queryText,
      { projectId, scopeQuery=queryText, limit = 6 } = {},
    ) {
      const projectIds=await resolveMemoryProjectIds(this,ownerId,scopeQuery,projectId);
      const candidates = (
        await run(
          "SELECT * FROM nova_memories WHERE owner_id=$1 AND status='active' AND (project_id IS NULL OR scope IN ('global','system') OR project_id=ANY($2::text[])) ORDER BY updated_at DESC, id ASC",
          [ownerId, projectIds],
        )
      ).map(memoryRow);
      return rankRelevantMemories(candidates, queryText, { projectId, projectIds, limit });
    },
    async createSpeakerProfile(input) {
      return speakerProfileRow(
        (
          await run(
            `INSERT INTO nova_speaker_profiles (id,owner_id,display_name,relation,scope,enrollment_status,status,representation,representation_version,consent_at,consent_actor,enrollment_attempt_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12) ON CONFLICT (owner_id,enrollment_attempt_id) WHERE enrollment_attempt_id IS NOT NULL DO UPDATE SET updated_at=nova_speaker_profiles.updated_at RETURNING *`,
            [
              input.id || randomUUID(),
              input.ownerId,
              input.displayName,
              input.relation,
              input.scope,
              input.enrollmentStatus,
              input.status,
              JSON.stringify(input.representation),
              input.representationVersion,
              input.consentAt,
              input.consentActor,
              input.enrollmentAttemptId || null,
            ],
          )
        )[0],
        true,
      );
    },
    async getSpeakerProfileByEnrollmentAttempt(ownerId, enrollmentAttemptId) {
      return speakerProfileRow(
        (
          await run(
            "SELECT * FROM nova_speaker_profiles WHERE owner_id=$1 AND enrollment_attempt_id=$2",
            [ownerId, enrollmentAttemptId],
          )
        )[0],
        true,
      );
    },
    async listSpeakerProfiles(ownerId, { includeRepresentation = false } = {}) {
      return (
        await run(
          "SELECT * FROM nova_speaker_profiles WHERE owner_id=$1 ORDER BY created_at ASC,id ASC",
          [ownerId],
        )
      ).map((row) => speakerProfileRow(row, includeRepresentation));
    },
    async updateSpeakerProfile(id, ownerId, patch) {
      const fields = {
        displayName: "display_name",
        relation: "relation",
        enrollmentStatus: "enrollment_status",
        status: "status",
        representation: "representation",
        revokedAt: "revoked_at",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length)
        return speakerProfileRow(
          (
            await run(
              "SELECT * FROM nova_speaker_profiles WHERE id=$1 AND owner_id=$2",
              [id, ownerId],
            )
          )[0],
          true,
        );
      const params = [id, ownerId];
      const sets = entries.map(([key, value], index) => {
        params.push(key === "representation" ? JSON.stringify(value) : value);
        return `${fields[key]}=$${index + 3}${key === "representation" ? "::jsonb" : ""}`;
      });
      return speakerProfileRow(
        (
          await run(
            `UPDATE nova_speaker_profiles SET ${sets.join(",")},updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,
            params,
          )
        )[0],
        true,
      );
    },
    async deleteSpeakerProfile(id, ownerId) {
      return (
        (
          await run(
            "DELETE FROM nova_speaker_profiles WHERE id=$1 AND owner_id=$2 RETURNING id",
            [id, ownerId],
          )
        ).length > 0
      );
    },
    async createAnonymousSpeakerProfile(input) {
      return anonymousSpeakerRow(
        (
          await run(
            `INSERT INTO nova_anonymous_speaker_profiles (id,owner_id,stable_label,representation,representation_version,status,consent_at,consent_actor,self_reported_name,first_seen_at,last_seen_at,encounter_count) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
            [
              input.id || randomUUID(),
              input.ownerId,
              input.stableLabel,
              JSON.stringify(input.representation),
              input.representationVersion,
              input.status || "active",
              input.consentAt,
              input.consentActor,
              input.selfReportedName || null,
              input.firstSeenAt,
              input.lastSeenAt,
              input.encounterCount || 1,
            ],
          )
        )[0],
        true,
      );
    },
    async listAnonymousSpeakerProfiles(
      ownerId,
      { includeRepresentation = false } = {},
    ) {
      return (
        await run(
          "SELECT * FROM nova_anonymous_speaker_profiles WHERE owner_id=$1 AND status<>'deleted' ORDER BY first_seen_at ASC,id ASC",
          [ownerId],
        )
      ).map((row) => anonymousSpeakerRow(row, includeRepresentation));
    },
    async updateAnonymousSpeakerProfile(id, ownerId, patch) {
      const fields = {
        representation: "representation",
        lastSeenAt: "last_seen_at",
        encounterCount: "encounter_count",
        selfReportedName: "self_reported_name",
        status: "status",
        deletedAt: "deleted_at",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length)
        return anonymousSpeakerRow(
          (
            await run(
              "SELECT * FROM nova_anonymous_speaker_profiles WHERE id=$1 AND owner_id=$2 AND status<>'deleted'",
              [id, ownerId],
            )
          )[0],
          true,
        );
      const params = [id, ownerId];
      const sets = entries.map(([key, value], index) => {
        params.push(key === "representation" ? JSON.stringify(value) : value);
        return `${fields[key]}=$${index + 3}${key === "representation" ? "::jsonb" : ""}`;
      });
      return anonymousSpeakerRow(
        (
          await run(
            `UPDATE nova_anonymous_speaker_profiles SET ${sets.join(",")},updated_at=now() WHERE id=$1 AND owner_id=$2 AND status<>'deleted' RETURNING *`,
            params,
          )
        )[0],
        true,
      );
    },
    async deleteAnonymousSpeakerProfile(id, ownerId) {
      return (
        (
          await run(
            "UPDATE nova_anonymous_speaker_profiles SET status='deleted',representation=NULL,deleted_at=now(),updated_at=now() WHERE id=$1 AND owner_id=$2 AND status<>'deleted' RETURNING id",
            [id, ownerId],
          )
        ).length > 0
      );
    },
    async purgeInvalidOwnerSpeakerEnrollment(ownerId) {
      const rows = await run(
        `WITH target AS (SELECT id FROM nova_speaker_profiles WHERE owner_id=$1 AND relation='owner'), scrub AS (UPDATE nova_voice_utterances SET speaker_profile_id=NULL,speaker_label='unknown',confidence=NULL WHERE owner_id=$1 AND (speaker_profile_id IN (SELECT id FROM target) OR speaker_label='owner') RETURNING id), audits AS (DELETE FROM nova_activity_events WHERE owner_id=$1 AND (action LIKE 'speaker_%' OR metadata ? 'speakerProfileId') RETURNING id), profiles AS (DELETE FROM nova_speaker_profiles WHERE id IN (SELECT id FROM target) RETURNING id,representation) SELECT (SELECT count(*) FROM profiles)::int AS profiles_deleted,(SELECT count(*) FROM profiles WHERE representation IS NOT NULL)::int AS voiceprints_deleted,(SELECT count(*) FROM scrub)::int AS utterances_scrubbed,(SELECT count(*) FROM audits)::int AS audit_references_deleted`,
        [ownerId],
      );
      const row = rows[0] || {};
      return {
        profilesDeleted: row.profiles_deleted || 0,
        voiceprintsDeleted: row.voiceprints_deleted || 0,
        utterancesScrubbed: row.utterances_scrubbed || 0,
        auditReferencesDeleted: row.audit_references_deleted || 0,
      };
    },
    async speakerPrivacyStatus(ownerId) {
      const row =
        (
          await run(
            `SELECT (SELECT count(*) FROM nova_speaker_profiles WHERE owner_id=$1 AND relation='owner')::int AS owner_profiles,(SELECT count(*) FROM nova_speaker_profiles WHERE owner_id=$1 AND relation='owner' AND representation IS NOT NULL)::int AS encrypted_voiceprints,(SELECT count(*) FROM nova_voice_utterances WHERE owner_id=$1 AND (speaker_label='owner' OR speaker_profile_id IN (SELECT id FROM nova_speaker_profiles WHERE owner_id=$1 AND relation='owner')))::int AS linked_utterances,(SELECT count(*) FROM nova_activity_events WHERE owner_id=$1 AND (action LIKE 'speaker_%' OR metadata ? 'speakerProfileId'))::int AS identifying_audit_references`,
            [ownerId],
          )
        )[0] || {};
      return {
        ownerProfiles: row.owner_profiles || 0,
        encryptedVoiceprints: row.encrypted_voiceprints || 0,
        linkedUtterances: row.linked_utterances || 0,
        identifyingAuditReferences: row.identifying_audit_references || 0,
        rawAudioObjects: 0,
      };
    },
    async createVoiceUtterance(input) {
      return voiceUtteranceRow(
        (
          await run(
            `INSERT INTO nova_voice_utterances (id,owner_id,conversation_id,speaker_profile_id,speaker_label,confidence,text,started_at_ms,ended_at_ms) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
            [
              input.id || randomUUID(),
              input.ownerId,
              input.conversationId,
              input.speakerProfileId || null,
              input.speakerLabel,
              input.confidence,
              input.text,
              input.startedAtMs,
              input.endedAtMs,
            ],
          )
        )[0],
      );
    },
    async listVoiceUtterances(conversationId, ownerId, { limit = 100 } = {}) {
      return (
        await run(
          "SELECT * FROM nova_voice_utterances WHERE conversation_id=$1 AND owner_id=$2 ORDER BY created_at ASC,id ASC LIMIT $3",
          [conversationId, ownerId, limit],
        )
      ).map(voiceUtteranceRow);
    },
    async createRun({
      id = randomUUID(),
      ownerId,
      projectId = null,
      conversationId = null,
      goal,
      status = "planning",
    }) {
      return runRow(
        (
          await run(
            "INSERT INTO nova_execution_runs (id,owner_id,project_id,conversation_id,goal,status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
            [id, ownerId, projectId, conversationId, goal, status],
          )
        )[0],
      );
    },
    async updateRun(id, ownerId, patch) {
      const fields = {
        status: "status",
        currentStep: "current_step",
        result: "result",
        error: "error",
        completedAt: "completed_at",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length) return null;
      const params = [id, ownerId];
      const sets = entries.map(([key, value], index) => {
        params.push(key === "result" ? JSON.stringify(value) : value);
        return `${fields[key]}=$${index + 3}${key === "result" ? "::jsonb" : ""}`;
      });
      return runRow(
        (
          await run(
            `UPDATE nova_execution_runs SET ${sets.join(",")},updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,
            params,
          )
        )[0],
      );
    },
    async getRun(id, ownerId) {
      return runRow(
        (
          await run(
            "SELECT * FROM nova_execution_runs WHERE id=$1 AND owner_id=$2",
            [id, ownerId],
          )
        )[0],
      );
    },
    async listRuns(ownerId, { projectId, limit = 50 } = {}) {
      return (
        await run(
          "SELECT * FROM nova_execution_runs WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) ORDER BY updated_at DESC,id ASC LIMIT $3",
          [ownerId, projectId || null, limit],
        )
      ).map(runRow);
    },
    async createAutonomyTask(input) {
      return autonomyTaskRow(
        (
          await run(
            `INSERT INTO nova_autonomy_tasks (id,owner_id,project_id,title,objective,task_type,status,priority,current_phase,current_step,max_steps,max_retries,max_runtime_minutes,branch,starting_commit,current_commit,checkpoint,next_run_at,metadata,retry_count,repair_iteration) VALUES ($1,$2,$3,$4,$5,$6,'queued',$7,'queued',0,$8,$9,$10,$11,$12,$12,$13::jsonb,COALESCE($14::timestamptz,now()),$15::jsonb,0,0) RETURNING *`,
            [
              input.id || randomUUID(),
              input.ownerId,
              input.projectId || null,
              input.title,
              input.objective,
              input.taskType || "developer",
              input.priority || 0,
              input.maxSteps || 30,
              input.maxRetries ?? 3,
              input.maxRuntimeMinutes || 30,
              input.branch || null,
              input.startingCommit || null,
              JSON.stringify({
                completedSteps: [],
                pendingStep: null,
                findings: [],
              }),
              input.nextRunAt || null,
              JSON.stringify(input.metadata || {}),
            ],
          )
        )[0],
      );
    },
    async getAutonomyTask(id, ownerId) {
      return autonomyTaskRow(
        (
          await run(
            "SELECT * FROM nova_autonomy_tasks WHERE id=$1 AND owner_id=$2",
            [id, ownerId],
          )
        )[0],
      );
    },
    async createRejectedReviewEvidence({ownerId,taskId,envelope}) {
      if(!validateRejectedReviewEvidenceEnvelope(envelope)||envelope.taskId!==taskId)throw new Error("Invalid private rejection evidence binding.");
      const params=[randomUUID(),ownerId,taskId,envelope.executionId,envelope.attempt,envelope.continuationGenerationId,json(envelope)];
      const inserted=await run(`INSERT INTO nova_rejected_review_evidence (id,owner_id,task_id,execution_id,attempt,continuation_generation_id,envelope)
        SELECT $1,$2,$3,$4,$5,$6,$7::jsonb WHERE EXISTS (SELECT 1 FROM nova_autonomy_tasks WHERE id=$3 AND owner_id=$2)
        ON CONFLICT (owner_id,task_id,execution_id,attempt,continuation_generation_id) DO NOTHING RETURNING *`,params);
      const row=inserted[0]||(await run(`SELECT e.* FROM nova_rejected_review_evidence e JOIN nova_autonomy_tasks t ON t.id=e.task_id AND t.owner_id=e.owner_id
        WHERE e.owner_id=$1 AND e.task_id=$2 AND e.execution_id=$3 AND e.attempt=$4 AND e.continuation_generation_id=$5`,params.slice(1,6)))[0];
      if(!row)throw new Error("Invalid private rejection evidence owner/task.");
      return{id:row.id,ownerId:row.owner_id,taskId:row.task_id,createdAt:date(row.created_at),envelope:row.envelope};
    },
    async getRejectedReviewEvidence(id,ownerId,taskId) {
      const row=(await run(`SELECT e.* FROM nova_rejected_review_evidence e JOIN nova_autonomy_tasks t ON t.id=e.task_id AND t.owner_id=e.owner_id
        WHERE e.id=$1 AND e.owner_id=$2 AND e.task_id=$3`,[id,ownerId,taskId]))[0];
      return row?{id:row.id,ownerId:row.owner_id,taskId:row.task_id,createdAt:date(row.created_at),envelope:row.envelope}:null;
    },
    async listAutonomyTasks(ownerId, { status, limit = 50, executionScope = null } = {}) {
      return (
        await run(
          "SELECT * FROM nova_autonomy_tasks WHERE owner_id=$1 AND ($2::text IS NULL OR status=$2) AND ($4::text IS NULL OR metadata->>'connectedExecution'=$4) ORDER BY priority DESC,created_at ASC LIMIT $3",
          [ownerId, status || null, limit, executionScope],
        )
      ).map(autonomyTaskRow);
    },
    async updateAutonomyTask(id, ownerId, patch, expectedVersion) {
      if (
        patch.maxSteps !== undefined &&
        (!Number.isInteger(patch.maxSteps) ||
          patch.maxSteps < 1 ||
          patch.maxSteps > 100)
      )
        throw Object.assign(new Error("A bounded integer maxSteps is required."), {
          code: "invalid_max_steps",
        });
      const fields = {
        status: "status",
        currentPhase: "current_phase",
        currentStep: "current_step",
        currentCommit: "current_commit",
        checkpoint: "checkpoint",
        approvalState: "approval_state",
        blockedReason: "blocked_reason",
        resultSummary: "result_summary",
        errorCode: "error_code",
        nextRunAt: "next_run_at",
        metadata: "metadata",
        leaseOwner: "lease_owner",
        leaseToken: "lease_token",
        leaseExpiresAt: "lease_expires_at",
        retryCount: "retry_count",
        repairIteration: "repair_iteration",
        startedAt: "started_at",
        completedAt: "completed_at",
        maxSteps: "max_steps",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length) return this.getAutonomyTask(id, ownerId);
      const params = [id, ownerId];
      const sets = entries.map(([key, value], i) => {
        params.push(
          ["checkpoint", "approvalState", "metadata"].includes(key)
            ? JSON.stringify(value)
            : value,
        );
        if (key === "maxSteps")
          return `${fields[key]}=GREATEST(${fields[key]},$${i + 3}::int)`;
        return `${fields[key]}=$${i + 3}${["checkpoint", "approvalState", "metadata"].includes(key) ? "::jsonb" : ""}`;
      });
      params.push(expectedVersion??null);
      const versionParameter=params.length;
      return autonomyTaskRow(
        (
          await run(
            `UPDATE nova_autonomy_tasks SET ${sets.join(",")},state_version=state_version+1,updated_at=now() WHERE id=$1 AND owner_id=$2 AND status<>'cancelled' AND ($${versionParameter}::bigint IS NULL OR state_version=$${versionParameter}) RETURNING *`,
            params,
          )
        )[0],
      );
    },
    async migrateAutonomyTask(input) {
      const metadata = JSON.stringify({
          steps: input.plan,
          migrationPlanVersion: input.planVersion,
          requiredCapability: input.requiredCapability,
        }),
        audit = JSON.stringify({
          taskId: input.taskId,
          migrationType: "repair_worker_runtime_v1_continuation",
          oldCommit: input.expectedCommit,
          newCommit: input.targetCommit,
          oldRuntimeMinutes: input.oldRuntimeMinutes,
          newRuntimeMinutes: input.runtimeMinutes,
          oldPlanVersion: input.oldPlanVersion,
          newPlanVersion: input.planVersion,
          actorType: input.actorType,
          expectedVersion: input.expectedVersion,
          newVersion: input.expectedVersion + 1,
          result: "completed",
        });
      const rows = await run(
        `WITH updated AS (UPDATE nova_autonomy_tasks SET status='queued',starting_commit=$6,current_commit=$6,max_steps=GREATEST(max_steps,$7),max_runtime_minutes=$8,started_at=now(),completed_at=NULL,next_run_at=now(),blocked_reason=NULL,error_code=NULL,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,metadata=metadata||$9::jsonb,state_version=state_version+1,updated_at=now() WHERE id=$1 AND owner_id=$2 AND branch=$3 AND current_commit=$4 AND state_version=$5::bigint AND (lease_token IS NULL OR lease_expires_at<=now()) RETURNING *), audited AS (INSERT INTO nova_activity_events (id,owner_id,project_id,run_id,action,status,summary,metadata) SELECT gen_random_uuid(),owner_id,project_id,id,'autonomy_task_migrated','completed','Repaired an allowlisted Worker task continuation.',$10::jsonb FROM updated RETURNING id) SELECT * FROM updated`,
        [
          input.taskId,
          input.ownerId,
          input.expectedBranch,
          input.expectedCommit,
          input.expectedVersion,
          input.targetCommit,
          input.plan.length + 2,
          input.runtimeMinutes,
          metadata,
          audit,
        ],
      );
      return autonomyTaskRow(rows[0]);
    },
    async recoverExpiredAutonomyTask(input) {
      const recoveryKey=input.recoveryMetadataKey||"postAttestationRecovery",metadata=JSON.stringify({steps:input.plan,requiredCapability:input.requiredCapability||"vercel_preview",[recoveryKey]:{previousStatus:"expired",previousErrorCode:"max_runtime_reached",previousStartedAt:input.previousStartedAt,previousCompletedAt:input.previousCompletedAt,recoveredAt:new Date().toISOString()}}),audit=JSON.stringify({taskId:input.taskId,previousStatus:"expired",previousErrorCode:"max_runtime_reached",newRuntimeMinutes:input.runtimeMinutes,actorType:input.actorType,expectedVersion:input.expectedVersion,newVersion:input.expectedVersion+1,result:"completed"});
      const rows=await run(`WITH updated AS (UPDATE nova_autonomy_tasks SET status='queued',current_step=$10,current_phase='post_attestation_recovery',max_steps=GREATEST(max_steps,$6),max_runtime_minutes=$7,started_at=now(),completed_at=NULL,next_run_at=now(),blocked_reason=NULL,error_code=NULL,metadata=metadata||$8::jsonb,state_version=state_version+1,updated_at=now() WHERE id=$1 AND owner_id=$2 AND branch=$3 AND current_commit=$4 AND state_version=$5::bigint AND status='expired' AND error_code='max_runtime_reached' AND lease_owner IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL RETURNING *), audited AS (INSERT INTO nova_activity_events (id,owner_id,project_id,run_id,action,status,summary,metadata) SELECT gen_random_uuid(),owner_id,project_id,id,$11,'completed',$12,$9::jsonb FROM updated RETURNING id) SELECT * FROM updated`,[input.taskId,input.ownerId,input.expectedBranch,input.expectedCommit,input.expectedVersion,input.plan.length+1,input.runtimeMinutes,metadata,audit,input.resumeStep??9,input.activityAction||"autonomy_post_attestation_expiry_recovered",input.activitySummary||"Recovered the exact expired post-attestation verification continuation."]);return autonomyTaskRow(rows[0]);
    },
    async claimAutonomyTask({
      ownerId,
      workerId,
      capabilities,
      leaseMs = 30000,
      idempotencyKey,
      taskId,
      expectedBranch,
      expectedCommit,
      expectedVersion,
      claimMetadata,
    }) {
      const row = (
        await run(
          `WITH expired AS (UPDATE nova_autonomy_tasks SET status='queued',lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,state_version=state_version+1,updated_at=now() WHERE owner_id=$1 AND ($7::text IS NULL OR id=$7) AND lease_expires_at<=now() AND status IN ('running','planning','retrying')), candidate AS (SELECT id FROM nova_autonomy_tasks WHERE owner_id=$1 AND ($7::text IS NULL OR id=$7) AND ($8::text IS NULL OR branch=$8) AND ($9::text IS NULL OR current_commit=$9) AND ($10::bigint IS NULL OR state_version=$10) AND ((status IN ('queued','retrying','waiting_for_worker') AND COALESCE(next_run_at,now())<=now()) OR (status='waiting' AND next_run_at IS NOT NULL AND next_run_at<=now())) AND (metadata->>'requiredCapability' IS NULL OR metadata->>'requiredCapability'=ANY($2::text[])) ORDER BY priority DESC,created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE nova_autonomy_tasks t SET status=CASE WHEN started_at IS NULL THEN 'planning' ELSE 'running' END,started_at=COALESCE(started_at,now()),lease_owner=$3,lease_token=$4,lease_expires_at=now()+($5::int*interval '1 millisecond'),metadata=metadata||$11::jsonb||jsonb_build_object('claimKey',$6::text),state_version=t.state_version+1,updated_at=now() FROM candidate WHERE t.id=candidate.id RETURNING t.*`,
          [
            ownerId,
            capabilities,
            workerId,
            randomUUID(),
            leaseMs,
            idempotencyKey,
            taskId || null,
            expectedBranch || null,
            expectedCommit || null,
            expectedVersion ?? null,
            JSON.stringify(claimMetadata || {}),
          ],
        )
      )[0];
      return autonomyTaskRow(row);
    },
    async releaseAutonomyLease(id, ownerId, leaseToken) {
      return (
        (
          await run(
            "UPDATE nova_autonomy_tasks SET lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,state_version=state_version+1,updated_at=now() WHERE id=$1 AND owner_id=$2 AND lease_token=$3 RETURNING id",
            [id, ownerId, leaseToken],
          )
        ).length > 0
      );
    },
    async prepareAutonomyTaskBundle({ task, run: taskRun, step, activity }) {
      if (
        !task?.id ||
        taskRun?.id !== task.id ||
        step?.taskId !== task.id ||
        activity?.runId !== task.id
      )
        throw Object.assign(
          new Error("The autonomy task preparation binding is invalid."),
          { code: "autonomy_task_preparation_invalid" },
        );
      const taskId = task.id;
      const [runRows, taskRows, stepRows, activityRows] = await sql.transaction(
        (transaction) => [
          transaction.query(
            "INSERT INTO nova_execution_runs (id,owner_id,project_id,conversation_id,goal,status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
            [
              taskRun.id,
              taskRun.ownerId,
              taskRun.projectId || null,
              taskRun.conversationId || null,
              taskRun.goal,
              taskRun.status || "queued",
            ],
          ),
          transaction.query(
            `INSERT INTO nova_autonomy_tasks (id,owner_id,project_id,title,objective,task_type,status,priority,current_phase,current_step,max_steps,max_retries,max_runtime_minutes,branch,starting_commit,current_commit,checkpoint,next_run_at,metadata,retry_count,repair_iteration) VALUES ($1,$2,$3,$4,$5,$6,'queued',$7,'queued',0,$8,$9,$10,$11,$12,$12,$13::jsonb,COALESCE($14::timestamptz,now()),$15::jsonb,0,0) RETURNING *`,
            [
              taskId,
              task.ownerId,
              task.projectId || null,
              task.title,
              task.objective,
              task.taskType || "developer",
              task.priority || 0,
              task.maxSteps || 30,
              task.maxRetries ?? 3,
              task.maxRuntimeMinutes || 30,
              task.branch || null,
              task.startingCommit || null,
              JSON.stringify({
                completedSteps: [],
                pendingStep: null,
                findings: [],
              }),
              task.nextRunAt || null,
              JSON.stringify(task.metadata || {}),
            ],
          ),
          transaction.query(
            `INSERT INTO nova_autonomy_steps (task_id,step_id,step_type,capability,operation_fingerprint,status,attempt,input,started_at,completed_at,result,error_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,COALESCE($9::timestamptz,now()),$10,$11::jsonb,$12) RETURNING *`,
            [
              step.taskId,
              step.stepId,
              step.stepType,
              step.capability,
              step.operationFingerprint,
              step.status || "running",
              step.attempt || 1,
              JSON.stringify(step.input || {}),
              step.startedAt || null,
              step.completedAt || null,
              step.result === undefined ? null : JSON.stringify(step.result),
              step.errorCode || null,
            ],
          ),
          transaction.query(
            "INSERT INTO nova_activity_events (id,owner_id,project_id,run_id,action,tool,status,summary,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING *",
            [
              activity.id || randomUUID(),
              activity.ownerId,
              activity.projectId || null,
              activity.runId,
              activity.action,
              activity.tool || null,
              activity.status,
              activity.summary,
              JSON.stringify(activity.metadata || {}),
            ],
          ),
        ],
      );
      return {
        run: runRow(runRows[0]),
        task: autonomyTaskRow(taskRows[0]),
        step: autonomyStepRow(stepRows[0]),
        activity: activityRow(activityRows[0]),
      };
    },
    async createExecutionAttempt(input){const rows=await run(`WITH task AS (SELECT id FROM nova_autonomy_tasks WHERE id=$2 AND owner_id=$3), generation AS (SELECT COALESCE(MAX(generation),0)+1 AS value FROM nova_execution_attempts WHERE task_id=$2), inserted AS (INSERT INTO nova_execution_attempts (id,task_id,owner_id,handoff_id,worker_id,generation,fence_token,status,phase,executor_started,claimed_at,last_heartbeat_at,lease_expires_at,metadata) SELECT $1,$2,$3,$4,$5,generation.value,$6,'preparing','preparing',false,now(),now(),now()+($7::int*interval '1 millisecond'),$8::jsonb FROM task,generation WHERE NOT EXISTS (SELECT 1 FROM nova_execution_attempts WHERE task_id=$2 AND status IN ('preparing','executing')) ON CONFLICT DO NOTHING RETURNING *) SELECT * FROM inserted`,[input.id,input.taskId,input.ownerId,input.handoffId,input.workerId,input.fenceToken,input.leaseMs,json(input.metadata)]);if(rows[0])return executionAttemptRow(rows[0]);return executionAttemptRow((await run(`SELECT * FROM nova_execution_attempts WHERE task_id=$1 AND owner_id=$2 AND handoff_id=$3 AND worker_id=$4 AND status IN ('preparing','executing') ORDER BY generation DESC LIMIT 1`,[input.taskId,input.ownerId,input.handoffId,input.workerId]))[0]);},
    async getActiveExecutionAttempt(taskId,ownerId){return executionAttemptRow((await run(`SELECT * FROM nova_execution_attempts WHERE task_id=$1 AND owner_id=$2 AND status IN ('preparing','executing') ORDER BY generation DESC LIMIT 1`,[taskId,ownerId]))[0]);},
    async getLatestExecutionAttempt(taskId,ownerId){return executionAttemptRow((await run(`SELECT * FROM nova_execution_attempts WHERE task_id=$1 AND owner_id=$2 ORDER BY generation DESC LIMIT 1`,[taskId,ownerId]))[0]);},
    async listActiveExecutionAttempts(ownerId){return(await run(`SELECT * FROM nova_execution_attempts WHERE owner_id=$1 AND status IN ('preparing','executing') ORDER BY claimed_at`,[ownerId])).map(executionAttemptRow);},
    async heartbeatExecutionAttempt(input){return executionAttemptRow((await run(`UPDATE nova_execution_attempts SET status=CASE WHEN executor_started OR $8::boolean THEN 'executing' ELSE 'preparing' END,phase=COALESCE($7,phase),executor_started=executor_started OR $8::boolean,last_heartbeat_at=now(),last_progress_at=CASE WHEN $9::boolean THEN now() ELSE last_progress_at END,lease_expires_at=now()+($10::int*interval '1 millisecond') WHERE id=$1 AND task_id=$2 AND owner_id=$3 AND handoff_id=$4 AND worker_id=$5 AND generation=$6 AND fence_token=$11 AND status IN ('preparing','executing') AND lease_expires_at>now() RETURNING *`,[input.id,input.taskId,input.ownerId,input.handoffId,input.workerId,input.generation,input.phase||null,input.executorStarted===true,input.progress===true,input.leaseMs,input.fenceToken]))[0]);},
    async finishExecutionAttempt(input){return executionAttemptRow((await run(`UPDATE nova_execution_attempts SET status=$7,terminal_reason=$8,ended_at=now(),lease_expires_at=now() WHERE id=$1 AND task_id=$2 AND owner_id=$3 AND handoff_id=$4 AND worker_id=$5 AND generation=$6 AND fence_token=$9 AND status IN ('preparing','executing') RETURNING *`,[input.id,input.taskId,input.ownerId,input.handoffId,input.workerId,input.generation,input.status,input.reason||null,input.fenceToken]))[0]);},
    async recordAutonomyStep(input) {
      return autonomyStepRow(
        (
          await run(
            `INSERT INTO nova_autonomy_steps (task_id,step_id,step_type,capability,operation_fingerprint,status,attempt,input,started_at,completed_at,result,error_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,COALESCE($9::timestamptz,now()),$10,$11::jsonb,$12) ON CONFLICT (task_id,operation_fingerprint) DO UPDATE SET task_id=nova_autonomy_steps.task_id RETURNING *`,
            [
              input.taskId,
              input.stepId,
              input.stepType,
              input.capability,
              input.operationFingerprint,
              input.status || "running",
              input.attempt || 1,
              JSON.stringify(input.input || {}),
              input.startedAt || null,
              input.completedAt || null,
              input.result === undefined ? null : JSON.stringify(input.result),
              input.errorCode || null,
            ],
          )
        )[0],
      );
    },
    async updateAutonomyStep(taskId, stepId, patch) {
      const fields = {
        status: "status",
        attempt: "attempt",
        result: "result",
        errorCode: "error_code",
        startedAt: "started_at",
        completedAt: "completed_at",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      const params = [taskId, stepId];
      const sets = entries.map(([key, value], i) => {
        params.push(key === "result" ? JSON.stringify(value) : value);
        return `${fields[key]}=$${i + 3}${key === "result" ? "::jsonb" : ""}`;
      });
      return autonomyStepRow(
        (
          await run(
            `UPDATE nova_autonomy_steps SET ${sets.join(",")} WHERE task_id=$1 AND step_id=$2 RETURNING *`,
            params,
          )
        )[0],
      );
    },
    async listAutonomySteps(taskId) {
      return (
        await run(
          "SELECT * FROM nova_autonomy_steps WHERE task_id=$1 ORDER BY created_at,step_id",
          [taskId],
        )
      ).map(autonomyStepRow);
    },
    async acquireAutonomyLock({ lockKey, taskId, leaseToken, expiresAt }) {
      return (
        (
          await run(
            `INSERT INTO nova_autonomy_locks (lock_key,task_id,lease_token,expires_at) VALUES ($1,$2,$3,$4) ON CONFLICT (lock_key) DO UPDATE SET task_id=EXCLUDED.task_id,lease_token=EXCLUDED.lease_token,expires_at=EXCLUDED.expires_at WHERE nova_autonomy_locks.expires_at<=now() OR nova_autonomy_locks.task_id=EXCLUDED.task_id RETURNING lock_key`,
            [lockKey, taskId, leaseToken, expiresAt],
          )
        ).length > 0
      );
    },
    async releaseAutonomyLocks(taskId, leaseToken) {
      return (
        await run(
          "DELETE FROM nova_autonomy_locks WHERE task_id=$1 AND ($2::text IS NULL OR lease_token=$2) RETURNING lock_key",
          [taskId, leaseToken || null],
        )
      ).length;
    },
    async saveGmailOAuthState(input) {
      return gmailOAuthStateRow((await run(
        `WITH pruned AS (DELETE FROM nova_gmail_oauth_states WHERE consumed_at IS NOT NULL OR expires_at<=now())
         INSERT INTO nova_gmail_oauth_states (state_hash,owner_id,session_hash,encrypted_code_verifier,expires_at) VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING *`,
        [input.stateHash, input.ownerId, input.sessionHash, json(input.encryptedCodeVerifier), input.expiresAt],
      ))[0]);
    },
    async consumeGmailOAuthState({ stateHash, ownerId, sessionHash, consumedAt }) {
      return gmailOAuthStateRow((await run(
        "UPDATE nova_gmail_oauth_states SET consumed_at=$4 WHERE state_hash=$1 AND owner_id=$2 AND session_hash=$3 AND consumed_at IS NULL AND expires_at>$4 RETURNING *",
        [stateHash, ownerId, sessionHash, consumedAt],
      ))[0]);
    },
    async saveGmailConnection(input) {
      return gmailConnectionRow((await run(
        `INSERT INTO nova_gmail_connections (owner_id,email,scopes,encrypted_access_token,access_token_expires_at,encrypted_refresh_token)
         VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6::jsonb)
         ON CONFLICT (owner_id) DO UPDATE SET email=EXCLUDED.email,scopes=EXCLUDED.scopes,encrypted_access_token=EXCLUDED.encrypted_access_token,access_token_expires_at=EXCLUDED.access_token_expires_at,encrypted_refresh_token=EXCLUDED.encrypted_refresh_token,updated_at=now()
         RETURNING *`,
        [input.ownerId, input.email, json(input.scopes), input.encryptedAccessToken ? json(input.encryptedAccessToken) : null, input.accessTokenExpiresAt || null, json(input.encryptedRefreshToken)],
      ))[0]);
    },
    async getGmailConnection(ownerId) {
      return gmailConnectionRow((await run("SELECT * FROM nova_gmail_connections WHERE owner_id=$1", [ownerId]))[0]);
    },
    async getProjectGmailConnection(ownerId,projectId) {
      return gmailConnectionRow((await run('SELECT * FROM nova_project_gmail_connections WHERE owner_id=$1 AND project_id=$2',[ownerId,projectId]))[0]);
    },
    async saveProjectGmailConnection(input) {
      const rows=await run(`INSERT INTO nova_project_gmail_connections (owner_id,project_id,email,scopes,encrypted_access_token,access_token_expires_at,encrypted_refresh_token)
        SELECT $1,$2,$3,$4::jsonb,$5::jsonb,$6,$7::jsonb WHERE EXISTS(SELECT 1 FROM nova_projects WHERE id=$2 AND owner_id=$1)
        ON CONFLICT(owner_id,project_id) DO UPDATE SET email=EXCLUDED.email,scopes=EXCLUDED.scopes,encrypted_access_token=EXCLUDED.encrypted_access_token,access_token_expires_at=EXCLUDED.access_token_expires_at,encrypted_refresh_token=EXCLUDED.encrypted_refresh_token,updated_at=now() RETURNING *`,
        [input.ownerId,input.projectId,input.email,json(input.scopes),input.encryptedAccessToken?json(input.encryptedAccessToken):null,input.accessTokenExpiresAt||null,json(input.encryptedRefreshToken)]);
      if(!rows[0])throw Error('gmail_project_access_denied');return gmailConnectionRow(rows[0]);
    },
    async deleteProjectGmailConnection(ownerId,projectId) {
      return gmailConnectionRow((await run('DELETE FROM nova_project_gmail_connections WHERE owner_id=$1 AND project_id=$2 RETURNING *',[ownerId,projectId]))[0]);
    },
    async deleteGmailConnection(ownerId) {
      return gmailConnectionRow((await run("DELETE FROM nova_gmail_connections WHERE owner_id=$1 RETURNING *", [ownerId]))[0]);
    },
    async saveInstagramOAuthState(input) { return instagramOAuthStateRow((await run(`WITH pruned AS (DELETE FROM nova_instagram_oauth_states WHERE consumed_at IS NOT NULL OR expires_at<=now()) INSERT INTO nova_instagram_oauth_states (state_hash,owner_id,session_hash,expires_at) VALUES ($1,$2,$3,$4) RETURNING *`,[input.stateHash,input.ownerId,input.sessionHash,input.expiresAt]))[0]); },
    async consumeInstagramOAuthState({stateHash,ownerId,sessionHash,consumedAt}) { return instagramOAuthStateRow((await run("UPDATE nova_instagram_oauth_states SET consumed_at=$4 WHERE state_hash=$1 AND owner_id=$2 AND session_hash=$3 AND consumed_at IS NULL AND expires_at>$4 RETURNING *",[stateHash,ownerId,sessionHash,consumedAt]))[0]); },
    async saveInstagramConnection(input) { return instagramConnectionRow((await run(`INSERT INTO nova_instagram_connections (owner_id,account_id,username,scopes,encrypted_access_token,expires_at) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6) ON CONFLICT(owner_id) DO UPDATE SET account_id=EXCLUDED.account_id,username=EXCLUDED.username,scopes=EXCLUDED.scopes,encrypted_access_token=EXCLUDED.encrypted_access_token,expires_at=EXCLUDED.expires_at,updated_at=now() RETURNING *`,[input.ownerId,input.accountId,input.username,json(input.scopes),json(input.encryptedAccessToken),input.expiresAt]))[0]); },
    async getInstagramConnection(ownerId) { return instagramConnectionRow((await run("SELECT * FROM nova_instagram_connections WHERE owner_id=$1",[ownerId]))[0]); },
    async deleteInstagramConnection(ownerId) { return instagramConnectionRow((await run("DELETE FROM nova_instagram_connections WHERE owner_id=$1 RETURNING *",[ownerId]))[0]); },
    async saveProjectMetaOAuthState(input){return projectMetaOAuthStateRow((await run(`WITH pruned AS (DELETE FROM nova_project_meta_oauth_states WHERE consumed_at IS NOT NULL OR expires_at<=now()) INSERT INTO nova_project_meta_oauth_states (state_hash,owner_id,project_id,provider,session_hash,expires_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,[input.stateHash,input.ownerId,input.projectId,input.provider,input.sessionHash,input.expiresAt]))[0]);},
    async consumeProjectMetaOAuthState({stateHash,ownerId,sessionHash,consumedAt}){return projectMetaOAuthStateRow((await run("UPDATE nova_project_meta_oauth_states SET consumed_at=$4 WHERE state_hash=$1 AND owner_id=$2 AND session_hash=$3 AND consumed_at IS NULL AND expires_at>$4 RETURNING *",[stateHash,ownerId,sessionHash,consumedAt]))[0]);},
    async saveProjectMetaConnection(input){return projectMetaConnectionRow((await run(`INSERT INTO nova_project_meta_connections (owner_id,project_id,provider,account_id,username,facebook_page_id,facebook_page_name,scopes,encrypted_access_token,encrypted_secondary_token,expires_at,last_synced_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12) ON CONFLICT(owner_id,project_id,provider) DO UPDATE SET account_id=EXCLUDED.account_id,username=EXCLUDED.username,facebook_page_id=EXCLUDED.facebook_page_id,facebook_page_name=EXCLUDED.facebook_page_name,scopes=EXCLUDED.scopes,encrypted_access_token=EXCLUDED.encrypted_access_token,encrypted_secondary_token=EXCLUDED.encrypted_secondary_token,expires_at=EXCLUDED.expires_at,last_synced_at=EXCLUDED.last_synced_at,updated_at=now() RETURNING *`,[input.ownerId,input.projectId,input.provider,input.accountId,input.username,input.facebookPageId||null,input.facebookPageName||null,json(input.scopes),json(input.encryptedAccessToken),input.encryptedSecondaryToken?json(input.encryptedSecondaryToken):null,input.expiresAt,input.lastSyncedAt||null]))[0]);},
    async getProjectMetaConnection(ownerId,projectId,provider){return projectMetaConnectionRow((await run("SELECT * FROM nova_project_meta_connections WHERE owner_id=$1 AND project_id=$2 AND provider=$3",[ownerId,projectId,provider]))[0]);},
    async listProjectMetaConnections(ownerId,projectId){return(await run(`SELECT * FROM nova_project_meta_connections WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) ORDER BY project_id,provider`,[ownerId,projectId||null])).map(projectMetaConnectionRow);},
    async deleteProjectMetaConnection(ownerId,projectId,provider){return projectMetaConnectionRow((await run("DELETE FROM nova_project_meta_connections WHERE owner_id=$1 AND project_id=$2 AND provider=$3 RETURNING *",[ownerId,projectId,provider]))[0]);},
    async saveVercelAccountOAuthState(input){return vercelAccountOAuthStateRow((await run(`WITH pruned AS (DELETE FROM nova_vercel_account_oauth_states WHERE consumed_at IS NOT NULL OR expires_at<=now()) INSERT INTO nova_vercel_account_oauth_states (state_hash,owner_id,session_hash,expires_at) VALUES ($1,$2,$3,$4) RETURNING *`,[input.stateHash,input.ownerId,input.sessionHash,input.expiresAt]))[0]);},
    async consumeVercelAccountOAuthState({stateHash,ownerId,sessionHash,consumedAt}){return vercelAccountOAuthStateRow((await run("UPDATE nova_vercel_account_oauth_states SET consumed_at=$4 WHERE state_hash=$1 AND owner_id=$2 AND session_hash=$3 AND consumed_at IS NULL AND expires_at>$4 RETURNING *",[stateHash,ownerId,sessionHash,consumedAt]))[0]);},
    async saveVercelAccountConnection(input){return vercelAccountConnectionRow((await run(`INSERT INTO nova_vercel_account_connections (owner_id,team_id,configuration_id,scopes,encrypted_access_token) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb) ON CONFLICT(owner_id) DO UPDATE SET team_id=EXCLUDED.team_id,configuration_id=EXCLUDED.configuration_id,scopes=EXCLUDED.scopes,encrypted_access_token=EXCLUDED.encrypted_access_token,updated_at=now() RETURNING *`,[input.ownerId,input.teamId,input.configurationId,json(input.scopes),json(input.encryptedAccessToken)]))[0]);},
    async getVercelAccountConnection(ownerId){return vercelAccountConnectionRow((await run("SELECT * FROM nova_vercel_account_connections WHERE owner_id=$1",[ownerId]))[0]);},
    async deleteVercelAccountConnection(ownerId){return vercelAccountConnectionRow((await run("DELETE FROM nova_vercel_account_connections WHERE owner_id=$1 RETURNING *",[ownerId]))[0]);},
    async createGmailDraft(input) {
      return gmailDraftRow((await run(
        `INSERT INTO nova_gmail_drafts (id,owner_id,to_recipients,cc_recipients,bcc_recipients,subject,body,thread_id,in_reply_to,references_header,intent_hash)
         VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [input.id, input.ownerId, json(input.to), json(input.cc), json(input.bcc), input.subject, input.body, input.threadId || null, input.inReplyTo || null, input.references || null, input.intentHash],
      ))[0]);
    },
    async getGmailDraft(id, ownerId) {
      return gmailDraftRow((await run("SELECT * FROM nova_gmail_drafts WHERE id=$1 AND owner_id=$2", [id, ownerId]))[0]);
    },
    async getSpeakerChannelCalibration(ownerId, channel) {
      return speakerChannelCalibrationRow((await run("SELECT * FROM nova_speaker_channel_calibrations WHERE owner_id=$1 AND channel=$2 AND status<>'revoked' ORDER BY updated_at DESC LIMIT 1", [ownerId, channel]))[0]);
    },
    async saveSpeakerChannelCalibration(input) {
      return speakerChannelCalibrationRow((await run(`INSERT INTO nova_speaker_channel_calibrations (owner_id,speaker_profile_id,channel,status,representation_version,owner_match_threshold,ambiguity_margin,sample_count,session_count,conditions,consent_at,revoked_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) ON CONFLICT (owner_id,speaker_profile_id,channel) DO UPDATE SET status=EXCLUDED.status,representation_version=EXCLUDED.representation_version,owner_match_threshold=EXCLUDED.owner_match_threshold,ambiguity_margin=EXCLUDED.ambiguity_margin,sample_count=EXCLUDED.sample_count,session_count=EXCLUDED.session_count,conditions=EXCLUDED.conditions,consent_at=EXCLUDED.consent_at,revoked_at=EXCLUDED.revoked_at,updated_at=now() RETURNING *`, [input.ownerId,input.speakerProfileId,input.channel,input.status,input.representationVersion,input.ownerMatchThreshold??null,input.ambiguityMargin??null,input.sampleCount||0,input.sessionCount||0,json(input.conditions||[]),input.consentAt||null,input.revokedAt||null]))[0]);
    },
    async saveSpeakerEnrollmentConsent(input) {
      const rows=await run(`WITH inserted AS (INSERT INTO nova_speaker_enrollment_consents (id,owner_id,purpose,consent_version,consent_actor,channel,provenance,status,consented_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8) ON CONFLICT DO NOTHING RETURNING *) SELECT * FROM inserted UNION ALL SELECT existing.* FROM nova_speaker_enrollment_consents existing WHERE existing.owner_id=$2 AND existing.purpose=$3 AND existing.channel=$6 AND existing.status='active' AND NOT EXISTS(SELECT 1 FROM inserted) LIMIT 1`,[input.id,input.ownerId,input.purpose,input.consentVersion,input.consentActor,input.channel,input.provenance,input.consentedAt]);return speakerEnrollmentConsentRow(rows[0]);
    },
    async getActiveSpeakerEnrollmentConsent(ownerId,{purpose,channel}) { return speakerEnrollmentConsentRow((await run("SELECT * FROM nova_speaker_enrollment_consents WHERE owner_id=$1 AND purpose=$2 AND channel=$3 AND status='active' ORDER BY consented_at DESC LIMIT 1",[ownerId,purpose,channel]))[0]); },
    async revokeSpeakerEnrollmentConsent(id,ownerId,revokedAt) { const consent=speakerEnrollmentConsentRow((await run("UPDATE nova_speaker_enrollment_consents SET status='revoked',revoked_at=$3,updated_at=now() WHERE id=$1 AND owner_id=$2 AND status='active' RETURNING *",[id,ownerId,revokedAt]))[0]);if(consent){await run("UPDATE nova_speaker_enrollment_sessions SET status='revoked',updated_at=now() WHERE owner_id=$1 AND consent_id=$2 AND status<>'revoked'",[ownerId,id]);await run("UPDATE nova_speaker_enrollment_samples sample SET encrypted_representation=NULL FROM nova_speaker_enrollment_sessions session WHERE sample.owner_id=$1 AND sample.session_id=session.id AND session.consent_id=$2",[ownerId,id]);}return consent; },
    async createSpeakerEnrollmentSession(input) { return speakerEnrollmentSessionRow((await run(`INSERT INTO nova_speaker_enrollment_sessions (id,owner_id,consent_id,conversation_id,session_number,expected_samples,condition_label,phrase_plan,status,expires_at) VALUES ($1,$2,$3,$4,$5,3,$6,$7::jsonb,$8,$9) RETURNING *`,[input.id,input.ownerId,input.consentId,input.conversationId,input.sessionNumber,input.conditionLabel,json(input.phrasePlan),input.status||'prepared',input.expiresAt]))[0]); },
    async getSpeakerEnrollmentSession(id,ownerId) { return speakerEnrollmentSessionRow((await run("SELECT * FROM nova_speaker_enrollment_sessions WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]); },
    async listSpeakerEnrollmentSessions(ownerId,{limit=20}={}) { return (await run("SELECT * FROM nova_speaker_enrollment_sessions WHERE owner_id=$1 ORDER BY created_at DESC,id ASC LIMIT $2",[ownerId,limit])).map(speakerEnrollmentSessionRow); },
    async updateSpeakerEnrollmentSession(id,ownerId,patch) { return speakerEnrollmentSessionRow((await run(`UPDATE nova_speaker_enrollment_sessions SET status=COALESCE($3,status),accepted_count=COALESCE($4,accepted_count),call_intent_id=COALESCE($5,call_intent_id),approval_id=COALESCE($6,approval_id),completed_at=COALESCE($7,completed_at),updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,[id,ownerId,patch.status||null,Number.isInteger(patch.acceptedCount)?patch.acceptedCount:null,patch.callIntentId||null,patch.approvalId||null,patch.completedAt||null]))[0]); },
    async recordSpeakerEnrollmentSample(input) { const rows=await run(`WITH inserted AS (INSERT INTO nova_speaker_enrollment_samples (id,owner_id,session_id,ordinal,submission_key,prompt_id,language,condition_label,status,quality,encrypted_representation,representation_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12) ON CONFLICT DO NOTHING RETURNING *,true AS inserted) SELECT * FROM inserted UNION ALL SELECT existing.*,false AS inserted FROM nova_speaker_enrollment_samples existing WHERE existing.owner_id=$2 AND existing.session_id=$3 AND existing.submission_key=$5 AND NOT EXISTS(SELECT 1 FROM inserted) LIMIT 1`,[input.id,input.ownerId,input.sessionId,input.ordinal,input.submissionKey,input.promptId,input.language,input.conditionLabel,input.status,json(input.quality||{}),input.encryptedRepresentation?json(input.encryptedRepresentation):null,input.representationVersion||null]);if(rows[0]?.inserted===true&&input.status==='accepted')await run("UPDATE nova_speaker_enrollment_sessions SET accepted_count=LEAST(3,accepted_count+1),updated_at=now() WHERE id=$1 AND owner_id=$2",[input.sessionId,input.ownerId]);return rows[0]?{inserted:rows[0].inserted===true,sample:speakerEnrollmentSampleRow(rows[0],false)}:null; },
    async listSpeakerEnrollmentSamples(ownerId,sessionId,{includeRepresentation=false}={}) { return (await run("SELECT * FROM nova_speaker_enrollment_samples WHERE owner_id=$1 AND session_id=$2 ORDER BY created_at,id",[ownerId,sessionId])).map(row=>speakerEnrollmentSampleRow(row,includeRepresentation)); },
    async purgeSpeakerEnrollmentSampleRepresentations(ownerId,sessionIds) { if(!Array.isArray(sessionIds)||!sessionIds.length)return 0;return (await run("UPDATE nova_speaker_enrollment_samples SET encrypted_representation=NULL WHERE owner_id=$1 AND session_id=ANY($2::text[]) AND encrypted_representation IS NOT NULL RETURNING id",[ownerId,sessionIds])).length; },
    async createSpeakerControlSession(input) { return speakerControlSessionRow((await run(`INSERT INTO nova_speaker_control_sessions (id,owner_id,participant_code,conversation_id,plan,consent_version,consent_disclosure,status,cost_cap_usd,expires_at) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10) RETURNING *`,[input.id,input.ownerId,input.participantCode,input.conversationId,json(input.plan),input.consentVersion,input.consentDisclosure,input.status||'prepared',input.costCapUsd,input.expiresAt]))[0]); },
    async getSpeakerControlSession(id,ownerId) { return speakerControlSessionRow((await run("SELECT * FROM nova_speaker_control_sessions WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]); },
    async listSpeakerControlSessions(ownerId,{limit=20}={}) { return (await run("SELECT * FROM nova_speaker_control_sessions WHERE owner_id=$1 ORDER BY created_at DESC,id ASC LIMIT $2",[ownerId,limit])).map(speakerControlSessionRow); },
    async updateSpeakerControlSession(id,ownerId,patch) { return speakerControlSessionRow((await run(`UPDATE nova_speaker_control_sessions SET status=COALESCE($3,status),consent_status=COALESCE($4,consent_status),accepted_count=COALESCE($5,accepted_count),call_intent_id=COALESCE($6,call_intent_id),approval_id=COALESCE($7,approval_id),consented_at=COALESCE($8,consented_at),refused_at=COALESCE($9,refused_at),completed_at=COALESCE($10,completed_at),updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,[id,ownerId,patch.status||null,patch.consentStatus||null,Number.isInteger(patch.acceptedCount)?patch.acceptedCount:null,patch.callIntentId||null,patch.approvalId||null,patch.consentedAt||null,patch.refusedAt||null,patch.completedAt||null]))[0]); },
    async recordSpeakerControlSample(input) { const rows=await run(`WITH inserted AS (INSERT INTO nova_speaker_control_samples (id,owner_id,session_id,participant_code,ordinal,submission_key,prompt_id,language,condition_label,status,quality,score,representation_version,preprocessing_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14) ON CONFLICT DO NOTHING RETURNING *,true AS inserted) SELECT * FROM inserted UNION ALL SELECT existing.*,false AS inserted FROM nova_speaker_control_samples existing WHERE existing.owner_id=$2 AND existing.session_id=$3 AND (existing.submission_key=$6 OR ($10='accepted' AND existing.status='accepted' AND existing.ordinal=$5)) AND NOT EXISTS(SELECT 1 FROM inserted) ORDER BY inserted DESC LIMIT 1`,[input.id,input.ownerId,input.sessionId,input.participantCode,input.ordinal,input.submissionKey,input.promptId,input.language,input.conditionLabel,input.status,json(input.quality||{}),input.score,input.representationVersion||null,input.preprocessingVersion||null]);if(rows[0]?.inserted===true&&input.status==='accepted')await run("UPDATE nova_speaker_control_sessions SET accepted_count=LEAST(4,accepted_count+1),updated_at=now() WHERE id=$1 AND owner_id=$2",[input.sessionId,input.ownerId]);return rows[0]?{inserted:rows[0].inserted===true,sample:speakerControlSampleRow(rows[0])}:null; },
    async listSpeakerControlSamples(ownerId,sessionId) { return (await run("SELECT * FROM nova_speaker_control_samples WHERE owner_id=$1 AND session_id=$2 ORDER BY created_at,id",[ownerId,sessionId])).map(speakerControlSampleRow); },
    async listConversationGmailDrafts(ownerId, conversationId, { limit = 2 } = {}) {
      return (await run(
        `SELECT draft.* FROM nova_activity_events event
         JOIN nova_execution_runs execution ON execution.id=event.run_id AND execution.owner_id=event.owner_id
         JOIN nova_gmail_drafts draft ON draft.id=event.metadata->>'draftId' AND draft.owner_id=event.owner_id
         WHERE event.owner_id=$1 AND execution.conversation_id=$2
           AND event.action='gmail_draft_prepared' AND event.tool IN ('gmail_draft_prepare','gmail_reply_draft_prepare') AND event.status='completed'
         GROUP BY draft.id ORDER BY MAX(event.sequence) DESC,draft.id ASC LIMIT $3`,
        [ownerId, conversationId, limit],
      )).map(gmailDraftRow);
    },
    async claimWhatsAppInbound(input) {
      const rows = await run(
        `WITH inserted AS (
           INSERT INTO nova_whatsapp_inbound_messages (message_sid,owner_id,conversation_id,contact_id,contact_ciphertext,body_hash,status)
           VALUES ($1,$2,$3,$4,$5,$6,'queued') ON CONFLICT DO NOTHING RETURNING *,true AS claimed
         ) SELECT * FROM inserted UNION ALL
         SELECT existing.*,false AS claimed FROM nova_whatsapp_inbound_messages existing
         WHERE existing.message_sid=$1 AND existing.owner_id=$2 AND NOT EXISTS(SELECT 1 FROM inserted) LIMIT 1`,
        [input.messageSid,input.ownerId,input.conversationId,input.contactId,input.contactCiphertext,input.bodyHash],
      );
      return rows[0] ? { claimed: rows[0].claimed === true, message: whatsappInboundRow(rows[0]) } : null;
    },
    async updateWhatsAppInbound(messageSid, ownerId, patch) {
      return whatsappInboundRow((await run(
        `UPDATE nova_whatsapp_inbound_messages SET status=COALESCE($3,status),run_id=COALESCE($4,run_id),assistant_message_id=COALESCE($5,assistant_message_id),error_code=$6,updated_at=now() WHERE message_sid=$1 AND owner_id=$2 RETURNING *`,
        [messageSid,ownerId,patch.status||null,patch.runId||null,patch.assistantMessageId||null,patch.errorCode??null],
      ))[0]);
    },
    async getWhatsAppMessage({ownerId, conversationId, messageId}) {
      return messageRow((await run(
        "SELECT * FROM nova_messages WHERE id=$1 AND owner_id=$2 AND conversation_id=$3",
        [messageId, ownerId, conversationId],
      ))[0]);
    },
    async supportsSharpCutsWhatsAppReview(){
      const rows=await run(`SELECT conrelid::regclass::text AS relation, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint WHERE (conrelid='nova_whatsapp_inbound_messages'::regclass
        AND conname='nova_whatsapp_inbound_messages_status_check') OR (conrelid='nova_whatsapp_outbound_messages'::regclass
        AND conname='nova_whatsapp_outbound_messages_status_check')`);
      const inbound=rows.find(row=>row.relation==='nova_whatsapp_inbound_messages')?.definition||'';
      const outbound=rows.find(row=>row.relation==='nova_whatsapp_outbound_messages')?.definition||'';
      return inbound.includes("'awaiting_owner_review'")&&inbound.includes("'opt_out_received'")&&outbound.includes("'blocked'");
    },
    async claimNextWhatsAppInbound({ ownerId, workerId, leaseMs, conversationPrefix = null, messageSid = null }) {
      const token=randomUUID();
      // Unscoped polling belongs to Twilio's historical hashed contact IDs.
      // A targeted test must never reclaim an unrelated expired lease either.
      const scope = `(CASE WHEN $5::text IS NULL THEN conversation_id ~ '^whatsapp_[a-f0-9]{32}$'
                     ELSE starts_with(conversation_id,$5) END) AND ($6::text IS NULL OR message_sid=$6)`;
      return whatsappInboundRow((await run(
        `WITH expired AS (
           UPDATE nova_whatsapp_inbound_messages SET status='queued',lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now()
           WHERE owner_id=$1 AND ${scope} AND status='processing' AND lease_expires_at<=now()
         ), candidate AS (
           SELECT message_sid FROM nova_whatsapp_inbound_messages
           WHERE owner_id=$1 AND status='queued' AND ${scope} AND COALESCE(next_attempt_at,now())<=now()
           ORDER BY created_at,message_sid FOR UPDATE SKIP LOCKED LIMIT 1
         ) UPDATE nova_whatsapp_inbound_messages message SET status='processing',attempt_count=attempt_count+1,lease_owner=$2,lease_token=$3,lease_expires_at=now()+($4::int*interval '1 millisecond'),updated_at=now()
         FROM candidate WHERE message.message_sid=candidate.message_sid RETURNING message.*`,
        [ownerId,workerId,token,leaseMs,conversationPrefix,messageSid],
      ))[0]);
    },
    async renewWhatsAppInboundLease(input) {
      return whatsappInboundRow((await run(
        `UPDATE nova_whatsapp_inbound_messages SET lease_expires_at=now()+($5::int*interval '1 millisecond'),updated_at=now()
         WHERE message_sid=$1 AND owner_id=$2 AND lease_owner=$3 AND lease_token=$4 AND status='processing' AND lease_expires_at>now() RETURNING *`,
        [input.messageSid,input.ownerId,input.workerId,input.leaseToken,input.leaseMs],
      ))[0]);
    },
    async checkpointWhatsAppInbound(input) {
      return whatsappInboundRow((await run(
        `UPDATE nova_whatsapp_inbound_messages SET run_id=$5,assistant_message_id=$6,updated_at=now()
         WHERE message_sid=$1 AND owner_id=$2 AND lease_owner=$3 AND lease_token=$4 AND status='processing' AND lease_expires_at>now() RETURNING *`,
        [input.messageSid,input.ownerId,input.workerId,input.leaseToken,input.runId||null,input.assistantMessageId],
      ))[0]);
    },
    async finishWhatsAppInbound(input) {
      return whatsappInboundRow((await run(
        `UPDATE nova_whatsapp_inbound_messages SET status=$5,run_id=COALESCE($6,run_id),assistant_message_id=COALESCE($7,assistant_message_id),error_code=$8,next_attempt_at=$9,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now()
         WHERE message_sid=$1 AND owner_id=$2 AND lease_owner=$3 AND lease_token=$4 AND status='processing' AND lease_expires_at>now() RETURNING *`,
        [input.messageSid,input.ownerId,input.workerId,input.leaseToken,input.status,input.runId||null,input.assistantMessageId||null,input.errorCode??null,input.nextAttemptAt||null],
      ))[0]);
    },
    async claimWhatsAppOutbound(input) {
      const rows = await run(
        `WITH inserted AS (
           INSERT INTO nova_whatsapp_outbound_messages (inbound_sid,owner_id,body_hash,status)
           VALUES ($1,$2,$3,'sending') ON CONFLICT DO NOTHING RETURNING *,true AS claimed
         ) SELECT * FROM inserted UNION ALL
         SELECT existing.*,false AS claimed FROM nova_whatsapp_outbound_messages existing
         WHERE existing.inbound_sid=$1 AND existing.owner_id=$2 AND NOT EXISTS(SELECT 1 FROM inserted) LIMIT 1`,
        [input.inboundSid,input.ownerId,input.bodyHash],
      );
      return rows[0] ? { claimed: rows[0].claimed === true, message: whatsappOutboundRow(rows[0]) } : null;
    },
    async updateWhatsAppOutbound(inboundSid, ownerId, patch) {
      return whatsappOutboundRow((await run(
        `UPDATE nova_whatsapp_outbound_messages SET status=COALESCE($3,status),provider_message_sid=COALESCE($4,provider_message_sid),error_code=$5,updated_at=now() WHERE inbound_sid=$1 AND owner_id=$2 RETURNING *`,
        [inboundSid,ownerId,patch.status||null,patch.providerMessageSid||null,patch.errorCode??null],
      ))[0]);
    },
    async updateWhatsAppOutboundByProviderSid(providerMessageSid, ownerId, patch) {
      return whatsappOutboundRow((await run(
        `WITH updated AS (
           UPDATE nova_whatsapp_outbound_messages SET status=$3,error_code=$4,updated_at=now()
           WHERE provider_message_sid=$1 AND owner_id=$2 AND (
             ($3 IN ('failed','undelivered') AND status NOT IN ('delivered','read','failed','undelivered')) OR $3='read' OR
             ($3='delivered' AND status <> 'read') OR
             ($3='sent' AND status IN ('submitted','queued','sent')) OR
             ($3='queued' AND status IN ('submitted','queued'))
           ) RETURNING *
         ) SELECT * FROM updated UNION ALL SELECT existing.* FROM nova_whatsapp_outbound_messages existing
         WHERE existing.provider_message_sid=$1 AND existing.owner_id=$2 AND NOT EXISTS(SELECT 1 FROM updated) LIMIT 1`,
        [providerMessageSid,ownerId,patch.status,patch.errorCode??null],
      ))[0]);
    },
    async listProjectWhatsAppOutbound(ownerId,conversationPrefix){
      return (await run(`SELECT o.* FROM nova_whatsapp_outbound_messages o JOIN nova_whatsapp_inbound_messages i ON i.message_sid=o.inbound_sid AND i.owner_id=o.owner_id WHERE o.owner_id=$1 AND starts_with(i.conversation_id,$2) ORDER BY o.created_at DESC LIMIT 20`,[ownerId,conversationPrefix])).map(whatsappOutboundRow);
    },
    async reviewProjectWhatsAppInbound(ownerId,conversationPrefix,{since,limit=100,offset=0}={}) {
      const where="owner_id=$1 AND starts_with(conversation_id,$2) AND created_at >= $3::timestamptz",params=[ownerId,conversationPrefix,since];
      const groups=await run("SELECT status,count(*)::int AS n FROM nova_whatsapp_inbound_messages WHERE "+where+" GROUP BY status",params);
      const counts=await run("SELECT count(*)::int AS total,count(DISTINCT contact_id)::int AS contacts FROM nova_whatsapp_inbound_messages WHERE "+where,params);
      const records=await run("SELECT * FROM nova_whatsapp_inbound_messages WHERE "+where+" ORDER BY created_at DESC,message_sid ASC LIMIT $4 OFFSET $5",[...params,limit,offset]);
      return {...counts[0],byStatus:Object.fromEntries(groups.map(r=>[r.status,Number(r.n)])),records:records.map(whatsappInboundRow)};
    },
    async listHeldWhatsAppInbound(ownerId, conversationPrefix, {contactId=null,since=null,limit=20}={}) { return (await run("SELECT * FROM nova_whatsapp_inbound_messages WHERE owner_id=$1 AND starts_with(conversation_id,$2) AND status='queued' AND lease_token IS NULL AND ($3::text IS NULL OR contact_id=$3) AND ($4::timestamptz IS NULL OR created_at >= $4) ORDER BY created_at ASC,message_sid ASC LIMIT $5",[ownerId,conversationPrefix,contactId,since,Math.min(200,Math.max(1,Number(limit)||20))])).map(whatsappInboundRow); },
    async getWhatsAppInbound(messageSid, ownerId) { return whatsappInboundRow((await run("SELECT * FROM nova_whatsapp_inbound_messages WHERE message_sid=$1 AND owner_id=$2",[messageSid,ownerId]))[0]); },
    async getWhatsAppOutbound(inboundSid, ownerId) { return whatsappOutboundRow((await run("SELECT * FROM nova_whatsapp_outbound_messages WHERE inbound_sid=$1 AND owner_id=$2",[inboundSid,ownerId]))[0]); },
    async createSocialContent(input){return socialContentRow((await run(`INSERT INTO nova_social_content (id,owner_id,project_id,kind,title,caption,script,platforms,media,source_refs,evidence_status,originality_status,plan,status,content_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13::jsonb,$14,$15) RETURNING *`,[input.id,input.ownerId,input.projectId,input.kind,input.title,input.caption,input.script||"",json(input.platforms),json(input.media||[]),json(input.sourceRefs||[]),input.evidenceStatus,input.originalityStatus,json(input.plan||{}),input.status,input.contentHash]))[0]);},
    async getSocialContent(id,ownerId){return socialContentRow((await run("SELECT * FROM nova_social_content WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]);},
    async listSocialContent(ownerId,{projectId,status,limit=100}={}){return(await run("SELECT * FROM nova_social_content WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) AND ($3::text IS NULL OR status=$3) ORDER BY created_at DESC,id ASC LIMIT $4",[ownerId,projectId||null,status||null,limit])).map(socialContentRow);},
    async updateSocialContent(id,ownerId,patch){const hasApprovedHash=Object.prototype.hasOwnProperty.call(patch,"approvedHash");return socialContentRow((await run(`UPDATE nova_social_content SET status=COALESCE($3,status),approved_hash=CASE WHEN $5 THEN $4 ELSE approved_hash END,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,[id,ownerId,patch.status||null,patch.approvedHash??null,hasApprovedHash]))[0]);},
    async reviseSocialContent(id,ownerId,input){return socialContentRow((await run(`UPDATE nova_social_content SET title=$3,caption=$4,script=$5,platforms=$6::jsonb,media=$7::jsonb,source_refs=$8::jsonb,evidence_status=$9,originality_status=$10,plan=$11::jsonb,status=$12,content_hash=$13,approved_hash=NULL,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,[id,ownerId,input.title,input.caption,input.script,json(input.platforms),json(input.media),json(input.sourceRefs),input.evidenceStatus,input.originalityStatus,json(input.plan),input.status,input.contentHash]))[0]);},
    async createSocialPublication(input){return socialPublicationRow((await run(`INSERT INTO nova_social_publications (id,owner_id,project_id,content_id,content_hash,platforms,publish_at,intent_hash,approval_id,status) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10) ON CONFLICT (owner_id,intent_hash) DO UPDATE SET intent_hash=EXCLUDED.intent_hash RETURNING *`,[input.id,input.ownerId,input.projectId,input.contentId,input.contentHash,json(input.platforms),input.publishAt,input.intentHash,input.approvalId||null,input.status]))[0]);},
    async listSocialPublications(ownerId,{projectId,status,limit=100}={}){return(await run("SELECT * FROM nova_social_publications WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) AND ($3::text IS NULL OR status=$3) ORDER BY created_at DESC,id ASC LIMIT $4",[ownerId,projectId||null,status||null,limit])).map(socialPublicationRow);},
    async claimNextSocialPublication({ownerId,workerId,leaseMs}){const token=randomUUID();return socialPublicationRow((await run(`WITH expired AS (UPDATE nova_social_publications SET status='uncertain',error_code='lease_expired_after_claim',lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE owner_id=$1 AND status='publishing' AND lease_expires_at<=now()),candidate AS (SELECT id FROM nova_social_publications WHERE owner_id=$1 AND status='scheduled' AND publish_at<=now() ORDER BY publish_at,id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE nova_social_publications publication SET status='publishing',attempt_count=attempt_count+1,lease_owner=$2,lease_token=$3,lease_expires_at=now()+($4::int*interval '1 millisecond'),updated_at=now() FROM candidate WHERE publication.id=candidate.id RETURNING publication.*`,[ownerId,workerId,token,leaseMs]))[0]);},
    async checkpointSocialPublication(input){return socialPublicationRow((await run(`UPDATE nova_social_publications SET provider_results=$5::jsonb,updated_at=now() WHERE id=$1 AND owner_id=$2 AND lease_owner=$3 AND lease_token=$4 AND status='publishing' AND lease_expires_at>now() RETURNING *`,[input.id,input.ownerId,input.leaseOwner,input.leaseToken,json(input.providerResults||{})]))[0]);},
    async finishSocialPublication(input){return socialPublicationRow((await run(`UPDATE nova_social_publications SET status=$5,provider_results=$6::jsonb,error_code=$7,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE id=$1 AND owner_id=$2 AND lease_owner=$3 AND lease_token=$4 AND status='publishing' AND lease_expires_at>now() RETURNING *`,[input.id,input.ownerId,input.leaseOwner,input.leaseToken,input.status,json(input.providerResults||{}),input.errorCode||null]))[0]);},
    async cancelSocialPublication(id,ownerId){return socialPublicationRow((await run(`UPDATE nova_social_publications SET status='cancelled',updated_at=now() WHERE id=$1 AND owner_id=$2 AND status='scheduled' AND attempt_count=0 AND lease_owner IS NULL RETURNING *`,[id,ownerId]))[0]);},
    async createSocialMetricSnapshot(input){return socialMetricRow((await run(`INSERT INTO nova_social_metric_snapshots (id,owner_id,project_id,provider,metrics,captured_at) VALUES ($1,$2,$3,$4,$5::jsonb,$6) RETURNING *`,[input.id,input.ownerId,input.projectId,input.provider,json(input.metrics||{}),input.capturedAt]))[0]);},
    async listSocialMetricSnapshots(ownerId,{projectId,limit=30}={}){return(await run("SELECT * FROM nova_social_metric_snapshots WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) ORDER BY captured_at DESC,id ASC LIMIT $3",[ownerId,projectId||null,limit])).map(socialMetricRow);},
    async createSocialMediaAsset(input){return socialMediaAssetRow((await run(`INSERT INTO nova_social_media_assets (id,owner_id,project_id,content_id,type,storage,state,sha256,bytes,mime_type,rights_status,consent_status,local_capability_id,cloud_key,cloud_url,cloud_etag,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb) RETURNING *`,[input.id,input.ownerId,input.projectId,input.contentId||null,input.type,input.storage,input.state,input.sha256,input.bytes,input.mimeType,input.rightsStatus,input.consentStatus,input.localCapabilityId||null,input.cloudKey||null,input.cloudUrl||null,input.cloudEtag||null,json(input.metadata||{})]))[0]);},
    async getSocialMediaAsset(id,ownerId){return socialMediaAssetRow((await run("SELECT * FROM nova_social_media_assets WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]);},
    async updateSocialMediaAsset(id,ownerId,patch){return socialMediaAssetRow((await run(`UPDATE nova_social_media_assets SET storage=COALESCE($3,storage),state=COALESCE($4,state),cloud_key=COALESCE($5,cloud_key),cloud_url=COALESCE($6,cloud_url),cloud_etag=COALESCE($7,cloud_etag),updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,[id,ownerId,patch.storage||null,patch.state||null,patch.cloudKey||null,patch.cloudUrl||null,patch.cloudEtag||null]))[0]);},
    async listSocialMediaAssets(ownerId,{projectId,limit=100}={}){return(await run("SELECT * FROM nova_social_media_assets WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) ORDER BY created_at DESC,id ASC LIMIT $3",[ownerId,projectId||null,limit])).map(socialMediaAssetRow);},
    async createSocialMediaJob(input){return socialMediaJobRow((await run(`INSERT INTO nova_social_media_jobs (id,owner_id,project_id,content_id,type,status,input_asset_ids,output_asset_id,recipe,approval_id,intent_hash) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10,$11) ON CONFLICT (owner_id,intent_hash) DO UPDATE SET intent_hash=EXCLUDED.intent_hash RETURNING *`,[input.id,input.ownerId,input.projectId,input.contentId||null,input.type,input.status,json(input.inputAssetIds||[]),input.outputAssetId||null,json(input.recipe||{}),input.approvalId||null,input.intentHash]))[0]);},
    async getSocialMediaJob(id,ownerId){return socialMediaJobRow((await run("SELECT * FROM nova_social_media_jobs WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]);},
    async listSocialMediaJobs(ownerId,{projectId,limit=100}={}){return(await run("SELECT * FROM nova_social_media_jobs WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) ORDER BY created_at DESC,id ASC LIMIT $3",[ownerId,projectId||null,limit])).map(socialMediaJobRow);},
    async claimNextSocialMediaJob({ownerId,workerId,type,leaseMs}){const token=randomUUID();return socialMediaJobRow((await run(`WITH expired AS (UPDATE nova_social_media_jobs SET status='failed',error_code='lease_expired',lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE owner_id=$1 AND status='processing' AND lease_expires_at<=now()),candidate AS (SELECT id FROM nova_social_media_jobs WHERE owner_id=$1 AND type=$2 AND status='queued' ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE nova_social_media_jobs job SET status='processing',attempt_count=attempt_count+1,lease_owner=$3,lease_token=$4,lease_expires_at=now()+($5::int*interval '1 millisecond'),updated_at=now() FROM candidate WHERE job.id=candidate.id RETURNING job.*`,[ownerId,type,workerId,token,leaseMs]))[0]);},
    async finishSocialMediaJob(input){return socialMediaJobRow((await run(`UPDATE nova_social_media_jobs SET status=$4,output_asset_id=COALESCE($5,output_asset_id),error_code=$6,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE id=$1 AND owner_id=$2 AND lease_token=$3 AND status='processing' AND lease_expires_at>now() RETURNING *`,[input.id,input.ownerId,input.leaseToken,input.status,input.outputAssetId||null,input.errorCode||null]))[0]);},
    async upsertSocialCalendarEntries(inputs){const results=[];for(const input of inputs)results.push(socialCalendarRow((await run(`INSERT INTO nova_social_calendar_entries (owner_id,project_id,event_key,event_date,title,status,recommendation) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT (owner_id,project_id,event_key) DO UPDATE SET event_date=EXCLUDED.event_date,title=EXCLUDED.title,status=EXCLUDED.status,recommendation=EXCLUDED.recommendation,updated_at=now() RETURNING *`,[input.ownerId,input.projectId,input.eventKey,input.eventDate,input.title,input.status,json(input.recommendation||{})]))[0]));return results;},
    async listSocialCalendarEntries(ownerId,{projectId,limit=100}={}){return(await run("SELECT * FROM nova_social_calendar_entries WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) ORDER BY event_date,event_key LIMIT $3",[ownerId,projectId||null,limit])).map(socialCalendarRow);},
    async getR2UsageMonth(ownerId,projectId,billingMonth){return r2UsageRow((await run("SELECT * FROM nova_r2_usage_months WHERE owner_id=$1 AND project_id=$2 AND billing_month=$3",[ownerId,projectId,billingMonth]))[0]);},
    async reserveR2Usage(input){return r2UsageRow((await run(`INSERT INTO nova_r2_usage_months (owner_id,project_id,billing_month,class_a_operations,class_b_operations,reserved_storage_bytes) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (owner_id,project_id,billing_month) DO UPDATE SET class_a_operations=nova_r2_usage_months.class_a_operations+EXCLUDED.class_a_operations,class_b_operations=nova_r2_usage_months.class_b_operations+EXCLUDED.class_b_operations,reserved_storage_bytes=nova_r2_usage_months.reserved_storage_bytes+EXCLUDED.reserved_storage_bytes,updated_at=now() WHERE nova_r2_usage_months.class_a_operations+EXCLUDED.class_a_operations<=$7 AND nova_r2_usage_months.class_b_operations+EXCLUDED.class_b_operations<=$8 AND nova_r2_usage_months.reserved_storage_bytes+EXCLUDED.reserved_storage_bytes<=$9 RETURNING *`,[input.ownerId,input.projectId,input.billingMonth,input.classAOperations,input.classBOperations,input.reservedStorageBytes,input.classALimit,input.classBLimit,input.storageLimitBytes]))[0]);},
    async claimGmailSendIntent(input) {
      const rows = await run(
        `WITH inserted AS (
           INSERT INTO nova_gmail_send_intents (id,owner_id,draft_id,intent_hash,message_id,status)
           VALUES ($1,$2,$3,$4,$5,'sending') ON CONFLICT DO NOTHING RETURNING *,true AS inserted
         )
         SELECT * FROM inserted UNION ALL
         SELECT existing.*,false AS inserted FROM nova_gmail_send_intents existing
         WHERE existing.owner_id=$2 AND (existing.id=$1 OR existing.draft_id=$3) AND NOT EXISTS (SELECT 1 FROM inserted) LIMIT 1`,
        [input.id, input.ownerId, input.draftId, input.intentHash, input.messageId],
      );
      return rows[0] ? { inserted: rows[0].inserted === true, intent: gmailSendIntentRow(rows[0]) } : null;
    },
    async updateGmailSendIntent(id, ownerId, patch) {
      return gmailSendIntentRow((await run(
        `UPDATE nova_gmail_send_intents SET status=$3,provider_message_id=$4,provider_thread_id=$5,error_code=$6,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,
        [id, ownerId, patch.status, patch.providerMessageId || null, patch.providerThreadId || null, patch.errorCode || null],
      ))[0]);
    },
    async createPhoneCallIntent(input) {
      return phoneCallRow((await run(
        `INSERT INTO nova_phone_call_intents (id,owner_id,conversation_id,prepared_run_id,call_conversation_id,envelope,envelope_hash,status,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,'prepared',$8) RETURNING *`,
        [input.id,input.ownerId,input.conversationId,input.preparedRunId||null,input.callConversationId,json(input.envelope),input.envelopeHash,input.expiresAt],
      ))[0]);
    },
    async getPhoneCallIntent(id, ownerId) { return phoneCallRow((await run("SELECT * FROM nova_phone_call_intents WHERE id=$1 AND owner_id=$2",[id,ownerId]))[0]); },
    async listConversationPhoneCalls(ownerId, conversationId, { limit = 20 } = {}) {
      return (await run(
        `SELECT call.*,execution.result->>'assistantMessageId' AS assistant_message_id FROM nova_phone_call_intents call
         LEFT JOIN nova_execution_runs execution ON execution.id=call.prepared_run_id AND execution.owner_id=call.owner_id
         WHERE call.owner_id=$1 AND (call.conversation_id=$2 OR call.call_conversation_id=$2) ORDER BY call.created_at DESC,call.id ASC LIMIT $3`,
        [ownerId,conversationId,limit],
      )).map(phoneCallRow);
    },
    async listPhoneCalls(ownerId, { limit = 50 } = {}) {
      return (await run("SELECT * FROM nova_phone_call_intents WHERE owner_id=$1 ORDER BY created_at DESC,id ASC LIMIT $2", [ownerId, limit])).map(phoneCallRow);
    },
    async getOwnerContactPolicy(ownerId) { return ownerContactPolicyRow((await run("SELECT * FROM nova_owner_contact_policies WHERE owner_id=$1", [ownerId]))[0]); },
    async saveOwnerContactPolicy(input) {
      return ownerContactPolicyRow((await run(
        `INSERT INTO nova_owner_contact_policies (owner_id,version,enabled,allowed_reasons,quiet_hours,cooldown_minutes,daily_limit,maximum_calls,used_calls,expires_at,paused_at,revoked_at)
         VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (owner_id) DO UPDATE SET version=EXCLUDED.version,enabled=EXCLUDED.enabled,allowed_reasons=EXCLUDED.allowed_reasons,quiet_hours=EXCLUDED.quiet_hours,cooldown_minutes=EXCLUDED.cooldown_minutes,daily_limit=EXCLUDED.daily_limit,maximum_calls=EXCLUDED.maximum_calls,used_calls=EXCLUDED.used_calls,expires_at=EXCLUDED.expires_at,paused_at=EXCLUDED.paused_at,revoked_at=EXCLUDED.revoked_at,updated_at=now() RETURNING *`,
        [input.ownerId,input.version,input.enabled,json(input.allowedReasons),json(input.quietHours),input.cooldownMinutes,input.dailyLimit,input.maximumCalls,input.usedCalls,input.expiresAt,input.pausedAt||null,input.revokedAt||null],
      ))[0]);
    },
    async consumeOwnerContactPolicy(ownerId, version, consumedAt) {
      return ownerContactPolicyRow((await run(
        `UPDATE nova_owner_contact_policies SET used_calls=used_calls+1,updated_at=now() WHERE owner_id=$1 AND version=$2 AND enabled=true AND paused_at IS NULL AND revoked_at IS NULL AND expires_at>$3 AND used_calls<maximum_calls AND used_calls<daily_limit RETURNING *`,
        [ownerId,version,consumedAt],
      ))[0]);
    },
    async recordOwnerCallbackEligibility(input) {
      const rows = await run(
        `WITH inserted AS (
           INSERT INTO nova_owner_callback_eligibilities (owner_id,task_id,terminal_state_version,conversation_id,reason,status,decision_code,policy_version)
           SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE EXISTS (SELECT 1 FROM nova_autonomy_tasks WHERE id=$2 AND owner_id=$1)
           ON CONFLICT DO NOTHING RETURNING *,true AS inserted
         ) SELECT * FROM inserted UNION ALL
         SELECT existing.*,false AS inserted FROM nova_owner_callback_eligibilities existing
           WHERE existing.owner_id=$1 AND existing.task_id=$2 AND existing.terminal_state_version=$3 AND NOT EXISTS (SELECT 1 FROM inserted) LIMIT 1`,
        [input.ownerId,input.taskId,input.terminalStateVersion,input.conversationId||null,input.reason,input.status,input.decisionCode,input.policyVersion||null],
      );
      return rows[0] ? { inserted: rows[0].inserted === true, eligibility: ownerCallbackEligibilityRow(rows[0]) } : null;
    },
    async listOwnerCallbackEligibilityCandidates(ownerId, { limit = 100 } = {}) {
      return (await run(
        `SELECT task.* FROM nova_autonomy_tasks task WHERE task.owner_id=$1 AND task.status IN ('completed','blocked')
           AND task.metadata->'terminalReporting'->>'version'='1'
           AND NOT EXISTS (SELECT 1 FROM nova_owner_callback_eligibilities eligibility WHERE eligibility.owner_id=$1 AND eligibility.task_id=task.id AND eligibility.terminal_state_version=task.state_version)
         ORDER BY task.updated_at DESC,task.id ASC LIMIT $2`,
        [ownerId,limit],
      )).map(autonomyTaskRow);
    },
    async listOwnerCallbackEligibilities(ownerId, { limit = 100 } = {}) {
      return (await run("SELECT * FROM nova_owner_callback_eligibilities WHERE owner_id=$1 ORDER BY created_at DESC,task_id ASC LIMIT $2", [ownerId,limit])).map(ownerCallbackEligibilityRow);
    },
    async bindPhoneCallApproval(id, ownerId, { approvalId, status }) {
      return phoneCallRow((await run(
        `UPDATE nova_phone_call_intents SET approval_id=$3,status=$4,updated_at=now()
         WHERE id=$1 AND owner_id=$2 AND status IN ('prepared','waiting_for_approval') AND (approval_id IS NULL OR approval_id=$3) RETURNING *`,
        [id,ownerId,approvalId,status],
      ))[0]);
    },
    async approvePhoneCallIntent(id, ownerId, { approvalId }) {
      return phoneCallRow((await run(
        `UPDATE nova_phone_call_intents SET status=CASE WHEN status='waiting_for_approval' THEN 'approved' ELSE status END,updated_at=now()
         WHERE id=$1 AND owner_id=$2 AND approval_id=$3 AND status IN ('waiting_for_approval','approved','dialing','in_progress','completed','failed','uncertain') RETURNING *`,
        [id,ownerId,approvalId],
      ))[0]);
    },
    async authorizePhoneCallByPolicy(id, ownerId, { policyVersion }) {
      return phoneCallRow((await run(
        `UPDATE nova_phone_call_intents SET status='approved',updated_at=now() WHERE id=$1 AND owner_id=$2 AND status='prepared' AND (envelope->>'ownerContactPolicyVersion')::integer=$3 RETURNING *`,
        [id,ownerId,policyVersion],
      ))[0]);
    },
    async updatePhoneCallIntent(id, ownerId, patch) {
      return phoneCallRow((await run(
        `UPDATE nova_phone_call_intents SET status=COALESCE($3,status),provider_call_sid=COALESCE($4,provider_call_sid),provider_stream_sid=COALESCE($5,provider_stream_sid),provider_status=COALESCE($6,provider_status),outcome=COALESCE($7,outcome),summary=COALESCE($8,summary),error_code=COALESCE($9,error_code),started_at=COALESCE($10,started_at),ended_at=COALESCE($11,ended_at),updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,
        [id,ownerId,patch.status||null,patch.providerCallSid||null,patch.providerStreamSid||null,patch.providerStatus||null,patch.outcome||null,patch.summary||null,patch.errorCode||null,patch.startedAt||null,patch.endedAt||null],
      ))[0]);
    },
    async bindPhoneProviderCallSid(id, ownerId, { callSid, providerStatus }) {
      return phoneCallRow((await run("UPDATE nova_phone_call_intents SET provider_call_sid=$3,provider_status=$4,updated_at=now() WHERE id=$1 AND owner_id=$2 AND (provider_call_sid IS NULL OR provider_call_sid=$3) RETURNING *",[id,ownerId,callSid,providerStatus]))[0]);
    },
    async savePhoneSessionToken(id, ownerId, { tokenHash, expiresAt }) {
      return phoneCallRow((await run("UPDATE nova_phone_call_intents SET session_token_hash=$3,session_token_expires_at=$4,updated_at=now() WHERE id=$1 AND owner_id=$2 AND session_token_used_at IS NULL RETURNING *",[id,ownerId,tokenHash,expiresAt]))[0]);
    },
    async claimPhoneCallDial({ id, ownerId, approvalId, policyVersion, submissionKey, tokenHash, tokenExpiresAt }) {
      const rows=await run(
        `WITH claimed AS (
           UPDATE nova_phone_call_intents SET status='dialing',attempt_count=attempt_count+1,submission_key=$4,session_token_hash=$5,session_token_expires_at=$6,session_token_used_at=NULL,updated_at=now()
           WHERE id=$1 AND owner_id=$2 AND ((approval_id IS NOT NULL AND approval_id=$3) OR (approval_id IS NULL AND $7::integer IS NOT NULL AND (envelope->>'ownerContactPolicyVersion')::integer=$7)) AND status='approved' AND attempt_count<1
             AND NOT EXISTS (SELECT 1 FROM nova_phone_call_intents active WHERE active.owner_id=$2 AND active.id<>$1 AND active.status IN ('dialing','in_progress'))
           RETURNING *,true AS claimed,NULL::text AS claim_reason
         ) SELECT * FROM claimed UNION ALL SELECT existing.*,false AS claimed,
             CASE WHEN EXISTS (SELECT 1 FROM nova_phone_call_intents active WHERE active.owner_id=$2 AND active.id<>$1 AND active.status IN ('dialing','in_progress')) THEN 'active_call' ELSE 'not_eligible' END AS claim_reason
           FROM nova_phone_call_intents existing WHERE existing.id=$1 AND existing.owner_id=$2 AND NOT EXISTS(SELECT 1 FROM claimed) LIMIT 1`,
        [id,ownerId,approvalId,submissionKey,tokenHash,tokenExpiresAt,policyVersion||null],
      );
      return rows[0]?{claimed:rows[0].claimed===true,call:phoneCallRow(rows[0]),reason:rows[0].claim_reason||null}:null;
    },
    async consumePhoneSessionToken(id, ownerId, { tokenHash, callSid, streamSid, consumedAt }) {
      return phoneCallRow((await run(
        `UPDATE nova_phone_call_intents SET provider_call_sid=COALESCE(provider_call_sid,$4),provider_stream_sid=COALESCE(provider_stream_sid,$5),session_token_used_at=$6,status='in_progress',started_at=COALESCE(started_at,$6),updated_at=now()
         WHERE id=$1 AND owner_id=$2 AND status IN ('dialing','in_progress') AND session_token_hash=$3 AND session_token_used_at IS NULL AND session_token_expires_at>$6 AND (provider_call_sid IS NULL OR provider_call_sid=$4) AND (provider_stream_sid IS NULL OR provider_stream_sid=$5) RETURNING *`,
        [id,ownerId,tokenHash,callSid,streamSid,consumedAt],
      ))[0]);
    },
    async appendPhoneCallEvent(input) {
      const rows=await run(
        `WITH inserted AS (INSERT INTO nova_phone_call_events (id,owner_id,call_intent_id,event_key,event_type,provider_call_sid,provider_stream_sid,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT DO NOTHING RETURNING *,true AS inserted)
         SELECT * FROM inserted UNION ALL SELECT existing.*,false AS inserted FROM nova_phone_call_events existing WHERE existing.owner_id=$2 AND existing.call_intent_id=$3 AND existing.event_key=$4 AND NOT EXISTS(SELECT 1 FROM inserted) LIMIT 1`,
        [input.id,input.ownerId,input.callIntentId,input.eventKey,input.type,input.providerCallSid||null,input.providerStreamSid||null,json(input.metadata)],
      );
      return rows[0]?{inserted:rows[0].inserted===true,event:phoneEventRow(rows[0])}:null;
    },
    async claimPhoneCallTurn(input) {
      const rows=await run(
        `WITH inserted AS (INSERT INTO nova_phone_call_turns (id,owner_id,call_intent_id,input_hash,caller_text,status) VALUES ($1,$2,$3,$4,$5,'processing') ON CONFLICT DO NOTHING RETURNING *,true AS claimed)
         SELECT * FROM inserted UNION ALL SELECT existing.*,false AS claimed FROM nova_phone_call_turns existing WHERE existing.id=$1 AND existing.owner_id=$2 AND NOT EXISTS(SELECT 1 FROM inserted) LIMIT 1`,
        [input.id,input.ownerId,input.callIntentId,input.inputHash,input.callerText],
      );
      return rows[0]?{claimed:rows[0].claimed===true,turn:phoneTurnRow(rows[0])}:null;
    },
    async completePhoneCallTurn(id, ownerId, patch) {
      return phoneTurnRow((await run(
        `UPDATE nova_phone_call_turns SET status=$3,nova_text=COALESCE($4,nova_text),control=COALESCE($5,control),run_id=COALESCE($6,run_id),error_code=COALESCE($7,error_code),updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,
        [id,ownerId,patch.status,patch.novaText||null,patch.control||null,patch.runId||null,patch.errorCode||null],
      ))[0]);
    },
    async listPhoneCallTurns(ownerId, callIntentId) { return (await run("SELECT * FROM nova_phone_call_turns WHERE owner_id=$1 AND call_intent_id=$2 ORDER BY created_at,id",[ownerId,callIntentId])).map(phoneTurnRow); },
    async createApproval(input) {
      return approvalRow(
        (
          await run(
            "INSERT INTO nova_approvals (id,owner_id,project_id,run_id,tool,reason,risk_level,arguments) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING *",
            [
              input.id || randomUUID(),
              input.ownerId,
              input.projectId || null,
              input.runId || null,
              input.tool,
              input.reason,
              input.riskLevel,
              JSON.stringify(input.arguments || {}),
            ],
          )
        )[0],
      );
    },
    async getApproval(id, ownerId) {
      return approvalRow(
        (
          await run(
            "SELECT * FROM nova_approvals WHERE id=$1 AND owner_id=$2",
            [id, ownerId],
          )
        )[0],
      );
    },
    async getApprovalIntentState(ownerId, { conversationId, tool, arguments: approvalArguments }) {
      const [state] = await run(
        `WITH matching AS (
           SELECT approval.*
           FROM nova_approvals approval
           JOIN nova_execution_runs execution_run
             ON execution_run.id=approval.run_id AND execution_run.owner_id=approval.owner_id
           WHERE approval.owner_id=$1 AND execution_run.conversation_id=$2
             AND approval.tool=$3 AND approval.arguments=$4::jsonb
         )
         SELECT
           (SELECT row_to_json(pending) FROM matching pending WHERE pending.status='pending' ORDER BY pending.created_at ASC,pending.id ASC LIMIT 1) AS pending,
           (SELECT count(*)::int FROM matching) AS equivalent_count`,
        [ownerId, conversationId, tool, JSON.stringify(approvalArguments || {})],
      );
      return {
        pending: approvalRow(state?.pending),
        equivalentCount: Number(state?.equivalent_count || 0),
      };
    },
    async decideApproval(id, ownerId, decision) {
      return approvalRow(
        (
          await run(
            "UPDATE nova_approvals SET status=$3,decision=$3,decided_at=now() WHERE id=$1 AND owner_id=$2 AND status='pending' RETURNING *",
            [id, ownerId, decision],
          )
        )[0],
      );
    },
    async listApprovals(ownerId, { status, conversationId, limit = 50 } = {}) {
      return (
        await run(
          `SELECT approval.*,execution_run.conversation_id,
                  execution_run.result->>'assistantMessageId' AS assistant_message_id
           FROM nova_approvals approval
           LEFT JOIN nova_execution_runs execution_run
             ON execution_run.id=approval.run_id AND execution_run.owner_id=approval.owner_id
           WHERE approval.owner_id=$1 AND ($2::text IS NULL OR approval.status=$2)
             AND ($3::text IS NULL OR execution_run.conversation_id=$3)
           ORDER BY approval.created_at DESC,approval.id ASC LIMIT $4`,
          [ownerId, status || null, conversationId || null, limit],
        )
      ).map(approvalRow);
    },
    async listRunsForApproval(ownerId, approvalId) {
      return (await run(
        "SELECT * FROM nova_execution_runs WHERE owner_id=$1 AND result->>'approvalId'=$2 ORDER BY created_at ASC,id ASC",
        [ownerId, approvalId],
      )).map(runRow);
    },
    // One mutable, non-biometric marker per connected Preview workspace. A new
    // device/session replaces the former private voice session; no schema change.
    async voiceTurnFence({ownerId,sessionId,seq,turnId,op}) {
      const id='connected-preview:voice-turn:'+ownerId;
      if(op==='open')return (await run("INSERT INTO nova_activity_events (id,owner_id,action,status,summary,metadata) VALUES ($1,$2,'private_voice_session','active','Current private Voice session',jsonb_build_object('sessionId',$3::text,'seq',0)) ON CONFLICT(id) DO UPDATE SET metadata=excluded.metadata WHERE nova_activity_events.owner_id=$2 RETURNING id",[id,ownerId,sessionId])).length===1;
      const predicate="id=$1 AND owner_id=$2 AND metadata->>'sessionId'=$3";
      const params=[id,ownerId,sessionId,seq,turnId];
      if(op==='begin')return (await run("UPDATE nova_activity_events SET metadata=jsonb_build_object('sessionId',$3::text,'seq',$4::int,'turnId',$5::text,'used',false) WHERE "+predicate+" AND (metadata->>'seq')::int<$4 RETURNING id",params)).length===1;
      const current=predicate+" AND (metadata->>'seq')::int=$4 AND metadata->>'turnId'=$5 AND metadata->>'used'='false'";
      if(op==='check')return (await run("SELECT id FROM nova_activity_events WHERE "+current,params)).length===1;
      if(op==='consume')return (await run("UPDATE nova_activity_events SET metadata=jsonb_set(metadata,'{used}','true') WHERE "+current+" RETURNING id",params)).length===1;
      if(op==='close')return (await run("UPDATE nova_activity_events SET metadata='{}'::jsonb WHERE "+predicate+" RETURNING id",params.slice(0,3))).length===1;
      return false;
    },
    async getActivity(id, ownerId) {
      return activityRow((await run('SELECT * FROM nova_activity_events WHERE id=$1 AND owner_id=$2',[id,ownerId]))[0]);
    },
    async appendActivity(input) {
      return activityRow(
        (
          await run(
            "INSERT INTO nova_activity_events (id,owner_id,project_id,run_id,action,tool,status,summary,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING *",
            [
              input.id || randomUUID(),
              input.ownerId,
              input.projectId || null,
              input.runId || null,
              input.action,
              input.tool || null,
              input.status,
              input.summary,
              JSON.stringify(input.metadata || {}),
            ],
          )
        )[0],
      );
    },
    async listActivity(ownerId, { projectId, runId, actions, limit = 100 } = {}) {
      if (actions !== undefined && (!Array.isArray(actions) || !actions.length || actions.some(action => typeof action !== 'string' || !action))) throw new TypeError('Activity actions must be a non-empty string list.');
      return (
        await run(
          "SELECT * FROM nova_activity_events WHERE owner_id=$1 AND ($2::text IS NULL OR project_id=$2) AND ($3::text IS NULL OR run_id=$3) AND ($5::text[] IS NULL OR action=ANY($5::text[])) ORDER BY sequence DESC LIMIT $4",
          [ownerId, projectId || null, runId || null, limit, actions ?? null],
        )
      ).map(activityRow);
    },
    async saveDeveloperSession(record, ownerId) {
      const rows = await run(
        `INSERT INTO nova_developer_sessions (id,owner_id,record) VALUES ($1,$2,$3::jsonb)
         ON CONFLICT (id) DO UPDATE SET record=EXCLUDED.record,updated_at=now()
         WHERE nova_developer_sessions.owner_id=EXCLUDED.owner_id
         RETURNING record`,
        [record.id, ownerId, JSON.stringify(record)],
      );
      return rows[0]?.record || null;
    },
    async getDeveloperSession(id, ownerId) {
      const rows = await run(
        "SELECT record FROM nova_developer_sessions WHERE id=$1 AND owner_id=$2",
        [id, ownerId],
      );
      return rows[0]?.record || null;
    },
    async createVoiceBenchmarkSession(input) {
      return benchmarkSessionRow(
        (
          await run(
            "INSERT INTO nova_voice_benchmark_sessions (id,owner_id,budget_usd,created_at) VALUES ($1,$2,$3,$4) RETURNING *",
            [
              input.id || randomUUID(),
              input.ownerId,
              input.budgetUsd,
              input.createdAt || new Date().toISOString(),
            ],
          )
        )[0],
      );
    },
    async getVoiceBenchmarkSession(id, ownerId) {
      return benchmarkSessionRow(
        (
          await run(
            "SELECT * FROM nova_voice_benchmark_sessions WHERE id=$1 AND owner_id=$2",
            [id, ownerId],
          )
        )[0],
      );
    },
    async createVoiceBenchmarkResult(input) {
      return benchmarkResultRow(
        (
          await run(
            `INSERT INTO nova_voice_benchmark_results (id,session_id,owner_id,kind,provider_id,sample_id,label,status,estimated_cost_usd,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) RETURNING *`,
            [
              input.id || randomUUID(),
              input.sessionId,
              input.ownerId,
              input.kind,
              input.providerId,
              input.sampleId,
              input.label,
              input.status,
              input.estimatedCostUsd || 0,
              JSON.stringify(input.metadata || {}),
            ],
          )
        )[0],
      );
    },
    async reserveVoiceBenchmarkResult(input, budgetUsd) {
      const estimate = Number(input.estimatedCostUsd || 0);
      const reserved = (
        await run(
          `INSERT INTO nova_voice_benchmark_budgets (owner_id,reserved_usd,cap_usd) VALUES ($1,$2,$3) ON CONFLICT (owner_id) DO UPDATE SET reserved_usd=nova_voice_benchmark_budgets.reserved_usd+EXCLUDED.reserved_usd,cap_usd=LEAST(nova_voice_benchmark_budgets.cap_usd,EXCLUDED.cap_usd),updated_at=now() WHERE nova_voice_benchmark_budgets.reserved_usd+EXCLUDED.reserved_usd<=LEAST(nova_voice_benchmark_budgets.cap_usd,EXCLUDED.cap_usd) RETURNING reserved_usd`,
          [input.ownerId, estimate, budgetUsd],
        )
      )[0];
      if (!reserved) return null;
      return benchmarkResultRow(
        (
          await run(
            `INSERT INTO nova_voice_benchmark_results (id,session_id,owner_id,kind,provider_id,sample_id,label,status,estimated_cost_usd,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) RETURNING *`,
            [
              input.id || randomUUID(),
              input.sessionId,
              input.ownerId,
              input.kind,
              input.providerId,
              input.sampleId,
              input.label,
              input.status,
              estimate,
              JSON.stringify(input.metadata || {}),
            ],
          )
        )[0],
      );
    },
    async updateVoiceBenchmarkResult(id, ownerId, patch) {
      const fields = {
        status: "status",
        latencyMs: "latency_ms",
        transcript: "transcript",
        metrics: "metrics",
        ratings: "ratings",
        model: "model",
        voice: "voice",
        revealed: "revealed",
        error: "error",
      };
      const entries = Object.entries(patch).filter(([key]) => fields[key]);
      if (!entries.length)
        return benchmarkResultRow(
          (
            await run(
              "SELECT * FROM nova_voice_benchmark_results WHERE id=$1 AND owner_id=$2",
              [id, ownerId],
            )
          )[0],
        );
      const params = [id, ownerId];
      const sets = entries.map(([key, value], index) => {
        params.push(
          ["metrics", "ratings"].includes(key) ? JSON.stringify(value) : value,
        );
        return `${fields[key]}=$${index + 3}${["metrics", "ratings"].includes(key) ? "::jsonb" : ""}`;
      });
      return benchmarkResultRow(
        (
          await run(
            `UPDATE nova_voice_benchmark_results SET ${sets.join(",")},updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`,
            params,
          )
        )[0],
      );
    },
    async listVoiceBenchmarkResults(sessionId, ownerId) {
      return (
        await run(
          "SELECT * FROM nova_voice_benchmark_results WHERE session_id=$1 AND owner_id=$2 ORDER BY created_at ASC,id ASC",
          [sessionId, ownerId],
        )
      ).map(benchmarkResultRow);
    },
    async sumVoiceBenchmarkCost(ownerId) {
      return Number(
        (
          await run(
            "SELECT COALESCE((SELECT reserved_usd FROM nova_voice_benchmark_budgets WHERE owner_id=$1),(SELECT COALESCE(SUM(estimated_cost_usd),0) FROM nova_voice_benchmark_results WHERE owner_id=$1),0) AS total",
            [ownerId],
          )
        )[0]?.total || 0,
      );
    },
    async getModelCostBudget(ownerId, budgetId) {
      const row = (await run("SELECT * FROM nova_model_cost_budgets WHERE owner_id=$1 AND budget_id=$2", [ownerId, budgetId]))[0];
      if (!row) return null;
      return {
        ownerId: row.owner_id,
        budgetId: row.budget_id,
        spentNanoUsd: Number(row.spent_nano_usd),
        reservedNanoUsd: Number(row.reserved_nano_usd),
        tasks: row.task_totals || {},
        updatedAt: date(row.updated_at),
      };
    },
    async reserveModelCost(input) {
      await run(
        "INSERT INTO nova_model_cost_budgets (owner_id,budget_id) VALUES ($1,$2) ON CONFLICT (owner_id,budget_id) DO NOTHING",
        [input.ownerId, input.budgetId],
      );
      const rows = await run(
        `WITH updated AS (
          UPDATE nova_model_cost_budgets
          SET reserved_nano_usd=reserved_nano_usd+$3,
              task_totals=CASE WHEN $4::text IS NULL THEN task_totals ELSE
                jsonb_set(task_totals,ARRAY[$4],COALESCE(task_totals->$4,'{}'::jsonb)||jsonb_build_object(
                  'spentNanoUsd',COALESCE((task_totals->$4->>'spentNanoUsd')::bigint,0),
                  'reservedNanoUsd',COALESCE((task_totals->$4->>'reservedNanoUsd')::bigint,0)+$3
                ),true) END,
              updated_at=now()
          WHERE owner_id=$1 AND budget_id=$2
            AND spent_nano_usd+reserved_nano_usd+$3<=$5
            AND ($4::text IS NULL OR COALESCE((task_totals->$4->>'spentNanoUsd')::bigint,0)+COALESCE((task_totals->$4->>'reservedNanoUsd')::bigint,0)+$3<=$6)
          RETURNING owner_id,budget_id
        )
        INSERT INTO nova_model_cost_reservations (id,owner_id,budget_id,task_id,run_id,stage,model,status,reserved_nano_usd,metadata)
        SELECT $7,owner_id,budget_id,$4,$8,$9,$10,'reserved',$3,$11::jsonb FROM updated RETURNING *`,
        [input.ownerId, input.budgetId, input.reservedNanoUsd, input.taskId || null, input.globalCapNanoUsd, input.taskCapNanoUsd, input.id, input.runId || null, input.stage, input.model, JSON.stringify(input.metadata || {})],
      );
      return modelCostReservationRow(rows[0]);
    },
    async settleModelCost(id, ownerId, patch) {
      const rows = await run(
        `WITH claimed AS (
          UPDATE nova_model_cost_reservations SET status=$3,actual_nano_usd=$4,usage=$5::jsonb,settled_at=now()
          WHERE id=$1 AND owner_id=$2 AND status='reserved' RETURNING *
        ), ledger AS (
          UPDATE nova_model_cost_budgets AS budget
          SET reserved_nano_usd=budget.reserved_nano_usd-claimed.reserved_nano_usd,
              spent_nano_usd=budget.spent_nano_usd+claimed.actual_nano_usd,
              task_totals=CASE WHEN claimed.task_id IS NULL THEN budget.task_totals ELSE
                jsonb_set(budget.task_totals,ARRAY[claimed.task_id],COALESCE(budget.task_totals->claimed.task_id,'{}'::jsonb)||jsonb_build_object(
                  'spentNanoUsd',COALESCE((budget.task_totals->claimed.task_id->>'spentNanoUsd')::bigint,0)+claimed.actual_nano_usd,
                  'reservedNanoUsd',COALESCE((budget.task_totals->claimed.task_id->>'reservedNanoUsd')::bigint,0)-claimed.reserved_nano_usd
                ),true) END,
              updated_at=now()
          FROM claimed WHERE budget.owner_id=claimed.owner_id AND budget.budget_id=claimed.budget_id RETURNING budget.owner_id
        ) SELECT claimed.* FROM claimed,ledger`,
        [id, ownerId, patch.status, patch.actualNanoUsd, patch.usage ? JSON.stringify(patch.usage) : null],
      );
      return modelCostReservationRow(rows[0]);
    },
  };
  return Object.freeze(storage);
}
