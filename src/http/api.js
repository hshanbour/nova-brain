import { readFormBody, readJsonBody, readMultipartUpload } from "./body.js";
import {transcribeDictation} from '../voice/dictation-service.js';
import {CUSTOMER_PUBLIC_HOST,publicCustomerRouteAllowed} from './customer-public-surface.js';
import {createSpeakerDiagnostic} from '../voice/speaker-diagnostic.js';
import {usesServiceAuthentication} from "../identity/console-access.js";
import {connectedTaskAllowed,isFreshCodingParent,connectedExecutionDenied} from '../identity/connected-execution.js';
import {isWelcomeTestApproval} from '../automation/sharp-cuts-welcome-test.js';
import {continuityRouteAllowed} from '../identity/continuity-preview.js';
import {savedReplyLanguage} from '../identity/communication-policy.js';
import {requirePrivateVoiceSpeaker,verifiedOwnerVoiceEvidence} from '../voice/private-context-access.js';
import {createAccountVoiceAccess,accountVoiceEvidence,ACCOUNT_VOICE_CONSENT} from '../voice/account-voice-access.js';
import {syntheticRouteAllowed} from '../identity/synthetic-preview.js';
import { readRealtimeContext } from "../voice/realtime-context.js";
import {PROJECT_DOCUMENT_LIMITS,ProjectSourceError} from "../projects/document-extractor.js";
import {ProjectDiscoveryError} from "../projects/project-discovery.js";
import {ProjectAutomationControlError} from "../automation/project-automation-controls.js";
import {VERCEL_ACCOUNT_COOKIE,VercelAccountIntegrationError} from "../projects/vercel-account-integration.js";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  AgentStepLimitError,
  AgentToolCallLimitError,
  AgentDeadlineError,
} from "../agent/agent.js";
import {
  ValidationError,
  validateAgentRequest,
  validateMissedCallRequest,
  validateOwnerProfilePatch,
  validateMemoryCreate,
  validateMemoryPatch,
  validateMemoryCandidateDecision,
  validateListLimit,
  validateListOffset,
  validateApprovalDecision,
} from "./validation.js";
import {
  BenchmarkBudgetError,
  BenchmarkLockedError,
  BenchmarkUnavailableError,
  BenchmarkValidationError,
} from "../benchmark/service.js";
import {
  VoiceProviderError,
  VoiceTimeoutError,
  VoiceUnavailableError,
  VoiceValidationError,
} from "../voice/voice-service.js";
import {
  createSpeakerEngineCoordinator,
  createSpeakerEngineResult,
  speakerFromAuthoritativeResult,
} from "../voice/speaker-engine.js";
import {
  createEcapaSpeakerEngine,
  evidenceFor,
} from "../voice/ecapa-speaker-engine.js";
import { classifyConversationalRelevance } from "../voice/conversational-relevance.js";
import { classifyVoiceControlIntent } from "../voice/voice-control-intent.js";
import {
  authorizeWorkerAdmin,
  TaskMigrationError,
} from "../autonomy/task-migration.js";
import {
  authorizeLocalWorker,
  verifyLocalWorkerWorkspaceProof,
  HandoffError,
} from "../autonomy/local-worker-handoff.js";
import { WorkerError } from "../autonomy/worker-runtime.js";
import { SelfDevelopmentError } from "../autonomy/self-development.js";
import { DeveloperSessionError } from "../autonomy/developer-session-adapter.js";
import { DeveloperSessionSmokeError } from "../autonomy/developer-session-smoke.js";
import { DeveloperWorkspaceHandoffError } from "../autonomy/developer-workspace-handoff.js";
import { OpenAIProviderError } from "../providers/openai-model-provider.js";
import { ModelCostBudgetError } from "../providers/model-cost-budget.js";
import { GmailError, GMAIL_OAUTH_COOKIE } from "../email/gmail-service.js";
import { SHOP_OAUTH_PREFIX } from '../email/shop-gmail.js';
import { InstagramOAuthError, INSTAGRAM_OAUTH_COOKIE } from "../social/instagram-oauth.js";
import {isMetaOAuthCallbackUrl,metaOAuthCookiePath} from "../social/meta-oauth-callback.js";
import { PhoneError } from "../phone/phone-service.js";
import { OwnerContactPolicyError } from "../phone/owner-contact-policy.js";
import { assertTwilioSignature } from "../phone/twilio-signature.js";
import { WhatsAppError } from "../whatsapp/whatsapp-service.js";
import {SharpCutsWhatsAppError} from "../whatsapp/sharp-cuts-coexistence.js";
import {SocialError} from "../social/social-service.js";
import {authorizeSocialScheduler} from "../social/cloud-scheduler.js";
import {SharpCutsAutomationError} from "../automation/sharp-cuts-automation.js";

class StorageUnavailableError extends Error {}

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.end(JSON.stringify(payload));
}

function sameOriginRequest(request) {
  const origin = String(request.headers?.origin || "").trim();
  if (!origin) return true;
  const host = String(request.headers?.["x-forwarded-host"] || request.headers?.host || "").split(",")[0].trim();
  if (!host) return false;
  try { return new URL(origin).host === host; }
  catch { return false; }
}

function sendArtifact(response, artifact) {
  response.statusCode = 200;
  response.setHeader("Content-Type", "application/octet-stream");
  response.setHeader("Content-Length", String(artifact.content.length));
  response.setHeader("Content-Disposition", `attachment; filename="${artifact.path.split("/").pop().replace(/[^A-Za-z0-9._-]/g, "_")}"`);
  response.setHeader("X-Nova-Artifact-SHA256", artifact.sha256);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.end(artifact.content);
}

function setSpeechHeaders(response, model) {
  response.statusCode = 200;
  response.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Nova-Voice-Model", model);
  response.setHeader("X-Nova-Voice-Protocol", "semantic-audio-stream-v1");
}

async function writeChunk(response, value) {
  if (response.write(value) !== false) return;
  await once(response, "drain");
}

function speechEvent(chunk) {
  return (
    JSON.stringify({
      type: "audio",
      index: chunk.index,
      chunkCount: chunk.chunkCount,
      spokenText: chunk.spokenText,
      seed: chunk.seed,
      mimeType: chunk.mimeType,
      audioBase64: chunk.audio.toString("base64"),
    }) + "\n"
  );
}

async function sendSpeechStream(response, stream, { logger, requestId }) {
  const iterator = stream[Symbol.asyncIterator]();
  const first = await iterator.next();
  if (first.done)
    throw new VoiceProviderError(
      "elevenlabs",
      "ElevenLabs returned empty audio.",
      undefined,
      "unknown",
    );
  setSpeechHeaders(response, first.value.model);
  response.flushHeaders?.();
  try {
    await writeChunk(response, speechEvent(first.value));
    while (true) {
      const item = await iterator.next();
      if (item.done) break;
      await writeChunk(response, speechEvent(item.value));
    }
    await writeChunk(response, JSON.stringify({ type: "end" }) + "\n");
    response.end();
  } catch (error) {
    const log =
      error?.category === "client_cancelled"
        ? logger.info.bind(logger)
        : logger.error.bind(logger);
    log("Nova voice stream failed", {
      requestId,
      service: error?.service,
      upstreamStatus: error?.upstreamStatus,
      category: error?.category || "unknown",
      providerCode: error?.providerCode,
      detail: error?.safeDetail,
    });
    if (!response.writableEnded && !response.destroyed) {
      await writeChunk(
        response,
        JSON.stringify({
          type: "error",
          code: error?.code || "VOICE_PROVIDER_ERROR",
          category: error?.category || "unknown",
        }) + "\n",
      ).catch(() => {});
      response.end();
    }
  }
}

function setCorsHeaders(request, response, allowedOrigins) {
  const origin = request.headers?.origin;

  if (origin && allowedOrigins.includes(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  }
}

function cookieValue(request, name) {
  const cookies = String(request.headers?.cookie || "").split(";");
  for (const cookie of cookies) {
    const [key, ...parts] = cookie.trim().split("=");
    if (key === name) return decodeURIComponent(parts.join("="));
  }
  return null;
}

function gmailOAuthCookie(value, { secure, clear = false } = {}) {
  return `${GMAIL_OAUTH_COOKIE}=${clear ? "" : encodeURIComponent(value)}; Path=/api/integrations/gmail/oauth/callback; HttpOnly; SameSite=Lax; ${secure ? "Secure; " : ""}Max-Age=${clear ? 0 : 600}`;
}

function instagramOAuthCookie(value,{secure,clear=false,path="/api/integrations/instagram/oauth/callback"}={}){return `${INSTAGRAM_OAUTH_COOKIE}=${clear?"":encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=Lax; ${secure?"Secure; ":""}Max-Age=${clear?0:600}`;}
function vercelAccountCookie(value,{secure,clear=false}={}){return `${VERCEL_ACCOUNT_COOKIE}=${clear?"":encodeURIComponent(value)}; Path=/api/integrations/vercel/oauth/callback; HttpOnly; SameSite=Lax; ${secure?"Secure; ":""}Max-Age=${clear?0:600}`;}

export function createApi({
  agent,
  config,
  storage,
  initialize,
  ownerId,
  toolRegistry = agent?.tools,
  workerRuntime,
  taskMigration,
  localWorkerHandoff,
  autoDispatch,
  githubWriteAttestation,
  postAttestationRecovery,
  selfDevelopment,
  selfDevelopmentExpiryRecovery,
  voiceBenchmark,
  voiceService,
  realtimeVoiceService,
  realtimeAccountContext = false,
  continuityPreview = false,
  connectedPreview = false,
  speakerIdentity,
  speakerExtractor,
  speakerEngines,
  speakerAssertions,
  familiarityConsent,
  developerSessionSmoke,
  developerWorkspaceHandoff,
  modelCostController,
  codingExecutor,
  executionTruth,
  browserTaskService,
  durableResearchTaskService,
  learningService,
  projectService,
  projectOnboarding,
  projectDiscovery,
  vercelAccountIntegration,
  gmailService,
  shopGmail,
  shopEmailOperations,
  cloudShopInbox,
  ownerPlacementChecks,
  scheduledReminders,
  phoneService,
  whatsappService,
  sharpCutsWhatsAppService,
  controlledOwnerTest,
  socialService,
  mediaAutomation,
  footageAnalysis,
  instagramOAuth,
  sharpCutsAutomation,
  freshaExecutorJobs,
  freshaOperations,
  bookingConversation,
  bookingWorkflow,
  customerReminders,
  ownerCustomerTest,
  reminderNotifications,
  customerEmailReplies,
  ownerCustomerWhatsApp,
  projectAutomationControls,
  ownerContactPolicy,
  pstnSpeakerEnrollment,
  pstnSpeakerControls,
  gptLiveRound2,
  gptLiveRound2Authorization = () => false,
  authorizeConsole = null,
  syntheticPreview = false,
  previewAuth = null,
  logger = console,
}) {
  const speakerDiagnostic = connectedPreview && authorizeConsole && speakerExtractor && speakerIdentity
    ? createSpeakerDiagnostic({ownerId,key:config.speakerRecognition?.assertionKey,extractor:speakerExtractor,identity:speakerIdentity,calibration:config.speakerRecognition}) : null;
  const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  const accountVoiceAccess=createAccountVoiceAccess({key:config.speakerRecognition?.assertionKey,ownerId});
  async function privateVoiceProof(speaker,turnId){
    if(connectedPreview&&authorizeConsole&&speaker?.accountGrant){
      if(!accountVoiceAccess.verify(speaker)||speaker.turn_id!==turnId)throw Object.assign(new Error('Private account Voice permission expired or is invalid.'),{statusCode:403,code:'voice_account_permission_required'});
      return {session_id:speaker.session_id,turn_id:speaker.turn_id,turn_seq:speaker.turn_seq,access_source:'signed_in_account_session'};
    }
    return requirePrivateVoiceSpeaker({assertion:speaker?.assertion,speakerAssertions,speakerIdentity,turnId});
  }
  const staleVoice=()=>Object.assign(new Error('This private voice turn is no longer current.'),{statusCode:409,code:'voice_turn_superseded'});
  async function currentVoiceTurn(evidence,op='check'){
    if(!connectedPreview)return;
    if(!uuid(evidence?.session_id)||!uuid(evidence?.turn_id)||!Number.isSafeInteger(evidence?.turn_seq)||evidence.turn_seq<1||evidence.turn_seq>2147483647)throw staleVoice();
    if(!await storage.voiceTurnFence({ownerId,sessionId:evidence.session_id,seq:evidence.turn_seq,turnId:evidence.turn_id,op}))throw staleVoice();
  }
  const recognitionEngines =
    speakerEngines ||
    (speakerExtractor && speakerIdentity
      ? createSpeakerEngineCoordinator({
          authoritativeEngine: createEcapaSpeakerEngine({
            extractor: speakerExtractor,
            identity: speakerIdentity,
          }),
          logger,
        })
      : null);
  return Object.freeze({
    async handle(request, response) {
      const requestId = randomUUID();
      response.setHeader("X-Request-Id", requestId);
      setCorsHeaders(request, response, config.allowedOrigins);

      if (request.method === "OPTIONS") {
        response.statusCode = 204;
        response.setHeader(
          "Access-Control-Allow-Methods",
          "GET, POST, PATCH, DELETE, OPTIONS",
        );
        response.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization",
        );
        response.end();
        return;
      }

      const url = new URL(request.url || "/", "http://localhost");
      const pathname = url.pathname;
      const forwardedHost=String(request.headers?.["x-forwarded-host"]||request.headers?.host||"").split(",")[0].trim().toLowerCase().split(":")[0];
      if(forwardedHost===CUSTOMER_PUBLIC_HOST&&!publicCustomerRouteAllowed(pathname,request.method)){
        sendJson(response,404,{error:"Not found."});
        return;
      }

      const ready = async () => {
        try {
          await initialize();
        } catch {
          throw new StorageUnavailableError("Storage is unavailable.");
        }
      };

      try {
        if(previewAuth&&await previewAuth.handle(request,response))return;
        // Strict app cookies are absent on Google's cross-site navigation.
        // No exchange or private data here: the same-origin POST below still
        // requires account verification and the existing PKCE + state cookie.
        if(connectedPreview&&request.method==='GET'&&pathname==='/api/integrations/gmail/oauth/callback'){
          const script=`const p=new URLSearchParams(location.search);const input={code:p.get('code'),state:p.get('state'),error:p.get('error')};history.replaceState(null,'',location.pathname);fetch(location.pathname,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error||'Reconnect failed');location.replace('/?gmail=connected#tools');}).catch(e=>{document.getElementById('status').textContent=e.message;});`;
          response.setHeader('Cache-Control','no-store');response.setHeader('Referrer-Policy','no-referrer');response.setHeader('Content-Type','text/html; charset=utf-8');response.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`);
          response.statusCode=200;response.end(`<!doctype html><title>Reconnect Nova Gmail</title><p id="status">Completing your authorised Gmail reconnection…</p><script>${script}</script>`);return;
        }
        if(pathname==='/api/customer/sharp-cuts/email-inbound'){
          response.setHeader('Cache-Control','no-store');
          if(!connectedPreview||!cloudShopInbox||request.method!=='POST'){sendJson(response,403,{error:'Signed shop email required.'});return;}
          const chunks=[];let size=0;for await(const chunk of request){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>16384){sendJson(response,413,{error:'Email too large.'});return;}chunks.push(bytes);}const raw=Buffer.concat(chunks).toString('utf8');
          try{await ready();sendJson(response,202,await cloudShopInbox.receive(raw,request.headers));}catch(e){sendJson(response,e.statusCode||503,{error:e.statusCode?e.code:'email_intake_unavailable'});}return;
        }
        if(pathname==='/api/customer/sharp-cuts/reminder'){
          response.setHeader('Cache-Control','no-store');response.setHeader('Referrer-Policy','no-referrer');
          if(!connectedPreview||!customerReminders||request.method!=='POST'||!sameOriginRequest(request)||!request.headers.origin){sendJson(response,403,{error:'Customer review request required.'});return;}
          const input=await readJsonBody(request,4096);await ready();
          const result=input.action==='view'?await customerReminders.review(input.token):input.action==='prepared'?await customerReminders.prepared(input.token):input.action==='availabilityResult'?await customerReminders.availability(input.token):input.action==='chat'?await customerReminders.chat(input.token,input.message):input.action==='recover'?await customerReminders.recover(input.token):await customerReminders.action(input.token,input);
          sendJson(response,200,result);return;
        }
        if(continuityPreview&&!continuityRouteAllowed(pathname,request.method,{connected:connectedPreview})){sendJson(response,403,{error:'Outbound actions, phone and worker execution are held in this Preview.',code:'preview_action_disabled'});return;}
        if(syntheticPreview&&!syntheticRouteAllowed(pathname,request.method)){
          sendJson(response,403,{error:'This isolated sign-in Preview permits synthetic workspace and memory tests only. External actions, Voice, phone, workers and messaging are disabled.',code:'synthetic_actions_disabled'});return;
        }
        // Resolve the server-verified actor BEFORE initialize() or any private
        // profile, conversation, project, memory, tool or approval lookup.
        if(authorizeConsole&&pathname.startsWith("/api/")) {
          const service=usesServiceAuthentication(pathname,request.method);
          if(service==="worker")authorizeLocalWorker(request,config.localWorkerToken);
          else if(service==="scheduler")authorizeSocialScheduler(request,config.socialSchedulerToken);
          else if(!service) {
            try {
              const actor=await authorizeConsole(request,response);
              if(actor?.role!=="owner"||actor.ownerId!==ownerId||actor.workspaceId!==ownerId)throw Object.assign(new Error("Workspace access denied."),{statusCode:403,code:"console_workspace_forbidden"});
            } catch(error) {
              sendJson(response,error.statusCode||401,{error:"Verified Nova workspace sign-in is required.",code:error.code||"console_identity_required"});return;
            }
          }
        }
        if(pathname==='/api/business-automation/sharp-cuts/email-operations'){
          if(!connectedPreview||!authorizeConsole||!shopEmailOperations){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();response.setHeader('Cache-Control','no-store');
          if(request.method==='GET'){sendJson(response,200,{...await shopEmailOperations.status(),schedules:await scheduledReminders?.status(),placements:await ownerPlacementChecks?.status(),worker:await freshaOperations.status()});return;}
          if(request.method==='POST'&&request.headers.origin&&sameOriginRequest(request)){const input=await readJsonBody(request,4096);if(input.action==='preparePlacementTest'&&ownerPlacementChecks){sendJson(response,200,await ownerPlacementChecks.prepare(input));return;}if(input.action==='sendPlacementTest'&&ownerPlacementChecks){sendJson(response,200,await ownerPlacementChecks.send(input));return;}if(!['activate','pause','check','prepareSchedule','activateSchedule'].includes(input.action)){sendJson(response,400,{error:'Unknown email operation.'});return;}sendJson(response,200,input.action==='prepareSchedule'?await scheduledReminders.prepare():input.action==='activateSchedule'?await scheduledReminders.activate(input):input.action==='check'?await shopEmailOperations.tick():await shopEmailOperations[input.action]());return;}
          sendJson(response,403,{error:'Same-origin owner request required.'});return;
        }
        if(pathname==='/api/business-automation/sharp-cuts/booking-operations'){
          if(!connectedPreview||!authorizeConsole||!freshaOperations){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();response.setHeader('Cache-Control','no-store');
          if(request.method==='GET'){sendJson(response,200,await freshaOperations.status());return;}
          if(request.method==='POST'&&request.headers.origin&&sameOriginRequest(request)){const input=await readJsonBody(request,4096);if(input.action==='prepareEmailCustomerTest'){const status=await freshaOperations.status(),n=status.jobs.find(j=>j.operation==='owner_notifications'&&j.status==='completed');if(!n?.result||n.result.customerId!=='107005986'||!n.result.emailEnabled||!n.result.textEnabled||!n.result.whatsappEnabled||n.result.restorePending||Date.now()-Date.parse(n.result.observedAt)>300000){sendJson(response,409,{error:'Read and verify the restored owner notification settings first.'});return;}sendJson(response,200,await ownerCustomerTest.fresh({confirmation:'FRESH_OWNER_CUSTOMER_TEST',notificationsRestored:true,notificationJobId:n.id}));return;}sendJson(response,200,input.action==='restrictOwnerCustomerTest'?await ownerCustomerTest.restrict(input):input.action==='ownerNotifications'?await freshaOperations.notifications(await ownerCustomerTest.notificationScope(input.notificationAction)):input.action==='customerEmailStatus'?await customerEmailReplies.status({verify:true}):input.action==='freshOwnerCustomerTest'?await ownerCustomerTest.fresh(input):input.action==='closeOwnerWhatsApp'?await ownerCustomerTest.closeWhatsApp():input.action==='activateOwnerWhatsApp'?await ownerCustomerTest.activateWhatsApp():input.action==='ownerWhatsAppStatus'?await ownerCustomerWhatsApp.status():input.action==='sendOwnerReminder'?await reminderNotifications.send(input):input.action==='reminderReceipt'?await reminderNotifications.review(input.proposalId):input.action==='configureOwnerCustomerTest'?await ownerCustomerTest.configure(input):input.action==='ownerCustomerTest'?await ownerCustomerTest.review():input.action==='issueReminder'?await customerReminders.issue(input):input.action==='prepareBooking'?await bookingWorkflow.prepare(input):input.action==='reviewBooking'?await bookingWorkflow.review(input.proposalId):input.action==='bookingConfirmation'?await bookingWorkflow.confirmation(input.proposalId):input.action==='confirmBooking'?await bookingWorkflow.confirm(input):input.action==='restoreBookingNotifications'?await bookingWorkflow.restoreNotifications(input.proposalId):input.action==='reconcileBooking'?await bookingWorkflow.reconcile(input.proposalId):input.action==='recoverConfirmedBooking'?await bookingWorkflow.recoverBeforeSubmission(input.proposalId):input.action==='chat'?await bookingConversation.turn(input):input.action==='pause'?await freshaOperations.pause(input.paused):input.action==='result'?await bookingConversation.result(input.id):await freshaOperations.request(input));return;}
          sendJson(response,403,{error:'Same-origin owner request required.'});return;
        }
        if(['/api/admin/worker/fresha-operations/next','/api/admin/worker/fresha-operations/complete','/api/admin/worker/fresha-operations/health'].includes(pathname)&&request.method==='POST'){
          if(!connectedPreview||!freshaOperations){sendJson(response,403,{error:'Original Preview executor only.'});return;}
          authorizeLocalWorker(request,config.localWorkerToken);await ready();const input=await readJsonBody(request,32768);if(pathname.endsWith('/next')&&input.connection?.localOnly===false&&input.connection?.state==='business_visible')await ownerCustomerWhatsApp?.tick().catch(e=>ownerCustomerWhatsApp.reportFailure(e));const result=await freshaOperations[pathname.endsWith('/next')?'next':pathname.endsWith('/health')?'health':'complete'](input);if(pathname.endsWith('/next')&&!result.worked&&input.connection?.localOnly===false){await reminderNotifications?.tick();await customerEmailReplies?.tick();await shopEmailOperations?.tick();await scheduledReminders?.tick();}sendJson(response,200,result);return;
        }
        if(pathname==='/api/business-automation/sharp-cuts/fresha-connection'){
          if(!connectedPreview||!authorizeConsole||!freshaExecutorJobs){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();response.setHeader('Cache-Control','no-store');
          if(request.method==='GET'){sendJson(response,200,await freshaExecutorJobs.status());return;}
          if(request.method==='POST'&&request.headers.origin&&sameOriginRequest(request)){const input=await readJsonBody(request,4096);sendJson(response,200,await freshaExecutorJobs.request(input));return;}
          sendJson(response,403,{error:'Same-origin owner request required.'});return;
        }
        if(['/api/admin/worker/fresha/next','/api/admin/worker/fresha/complete'].includes(pathname)&&request.method==='POST'){
          if(!connectedPreview||!freshaExecutorJobs){sendJson(response,403,{error:'Original Preview executor only.'});return;}
          authorizeLocalWorker(request,config.localWorkerToken);await ready();
          const input=await readJsonBody(request,4096);
          sendJson(response,200,await freshaExecutorJobs[pathname.endsWith('/next')?'next':'complete'](input));return;
        }
        if(connectedPreview&&request.method==='POST'&&pathname==='/api/admin/worker/sharp-cuts/whatsapp/tick'){
          sendJson(response,200,{dispatched:false,channels:[],worked:false,held:true,reason:'connected_preview_recovery_hold'});return;
        }
        if (request.method === "POST" && pathname.startsWith("/api/internal/phone/gpt-live-round2/")) {
          if (!gptLiveRound2 || !gptLiveRound2Authorization(request)) {
            sendJson(response, 404, { error: "Not found." });
            return;
          }
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          const action = pathname.slice("/api/internal/phone/gpt-live-round2/".length);
          const operations = { start: "start", greeting: "prepareGreeting", classify: "classifyTurn", speaker: "recognizeSpeaker", turn: "handleTurn", playback: "recordPlaybackEvent", delivery: "recordDelivery", restore: "restore", extract: "extractMemoryCandidates" };
          const operation = operations[action];
          if (!operation) { sendJson(response, 404, { error: "Not found." }); return; }
          sendJson(response, 200, await gptLiveRound2[operation](input));
          return;
        }
        if (request.method === "GET" && pathname === "/api/phone/calls") {
          await ready();
          const conversationId = url.searchParams.get("conversationId");
          const limit = validateListLimit(url.searchParams.get("limit"), 50);
          sendJson(response, 200, { calls: conversationId ? await phoneService.listConversation(conversationId) : await phoneService.listCalls({ limit }) });
          return;
        }
        if (request.method === "GET" && pathname === "/api/phone/owner-contact-policy") {
          await ready(); sendJson(response, 200, { policy: await ownerContactPolicy.status() }); return;
        }
        if (request.method === "GET" && pathname === "/api/phone/speaker-calibration/status") {
          await ready();
          const calibration = await storage.getSpeakerChannelCalibration?.(ownerId, "pstn_8khz_v1");
          sendJson(response, 200, { calibration: calibration ? { channel: "pstn_8khz_v1", status: calibration.status, ready: calibration.status === "ready", consentAt: calibration.consentAt || null, sampleCount: calibration.sampleCount || 0, sessionCount: calibration.sessionCount || 0, representationVersion: calibration.representationVersion } : { channel: "pstn_8khz_v1", status: "consent_required", ready: false, consentAt: null, sampleCount: 0, sessionCount: 0, representationVersion: null } });
          return;
        }
        if (request.method === "POST" && pathname === "/api/phone/speaker-calibration/readiness") {
          await ready();
          sendJson(response, 200, { readiness: await pstnSpeakerEnrollment.evaluateCalibrationReadiness({ persist: true }) });
          return;
        }
        if(request.method==="GET"&&pathname==="/api/phone/speaker-enrollment/status"){
          await ready();sendJson(response,200,await pstnSpeakerEnrollment.status());return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-enrollment/consent"){
          await ready();sendJson(response,201,{consent:await pstnSpeakerEnrollment.recordConsent(await readJsonBody(request,config.maxBodyBytes))});return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-enrollment/sessions"){
          await ready();sendJson(response,201,await pstnSpeakerEnrollment.prepareSession(await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-enrollment/sessions/replace"){
          await ready();sendJson(response,201,await pstnSpeakerEnrollment.replacePendingSession(await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-enrollment/sample"){
          await ready();const input=await readJsonBody(request,config.voiceV2.maxBodyBytes),bridgeSessionToken=String(request.headers?.authorization||"").replace(/^Bearer\s+/i,"");
          await phoneService.authorizeEnrollmentSample({...input,bridgeSessionToken});sendJson(response,200,await pstnSpeakerEnrollment.submitSample(input));return;
        }
        if(request.method==="GET"&&pathname==="/api/phone/speaker-controls/status"){
          await ready();sendJson(response,200,await pstnSpeakerControls.status());return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-controls/sessions"){
          await ready();sendJson(response,201,await pstnSpeakerControls.prepareSession(await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-controls/consent"){
          await ready();const input=await readJsonBody(request,config.maxBodyBytes),bridgeSessionToken=String(request.headers?.authorization||"").replace(/^Bearer\s+/i,"");
          await phoneService.authorizeControlAction({...input,bridgeSessionToken});sendJson(response,200,await pstnSpeakerControls.participantDecision(input));return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-controls/sample"){
          await ready();const input=await readJsonBody(request,config.voiceV2.maxBodyBytes),bridgeSessionToken=String(request.headers?.authorization||"").replace(/^Bearer\s+/i,"");
          await phoneService.authorizeControlAction({...input,bridgeSessionToken});sendJson(response,200,await pstnSpeakerControls.submitSample(input));return;
        }
        if(request.method==="POST"&&pathname==="/api/phone/speaker-controls/diagnostics"){
          await ready();sendJson(response,200,{diagnostics:await pstnSpeakerControls.diagnostics()});return;
        }
        if (request.method === "POST" && pathname === "/api/phone/owner-contact-policy") {
          await ready(); sendJson(response, 200, { policy: await ownerContactPolicy.configure(await readJsonBody(request, config.maxBodyBytes)) }); return;
        }
        if (request.method === "POST" && pathname === "/api/phone/owner-contact-policy/disable") {
          await ready(); sendJson(response, 200, { policy: await ownerContactPolicy.disable(await readJsonBody(request, config.maxBodyBytes)) }); return;
        }
        const phoneCallMatch = pathname.match(/^\/api\/phone\/calls\/([^/]+)$/);
        if (request.method === "GET" && phoneCallMatch) {
          await ready();
          sendJson(response, 200, await phoneService.callDetail(decodeURIComponent(phoneCallMatch[1])));
          return;
        }
        const phoneReconcileMatch = pathname.match(/^\/api\/phone\/calls\/([^/]+)\/reconcile$/);
        if (request.method === "POST" && phoneReconcileMatch) {
          await ready();
          sendJson(response, 200, { call: await phoneService.reconcile(decodeURIComponent(phoneReconcileMatch[1])) });
          return;
        }
        if (request.method === "POST" && pathname === "/api/phone/bridge/session/start") {
          await ready();
          sendJson(response, 200, await phoneService.startBridgeSession(await readJsonBody(request, config.maxBodyBytes)));
          return;
        }
        if (request.method === "POST" && pathname === "/api/phone/bridge/turn") {
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendJson(response, 200, await phoneService.processBridgeTurn({ ...input, bridgeSessionToken: String(request.headers?.authorization || "").replace(/^Bearer\s+/i, "") }));
          return;
        }
        if (request.method === "POST" && pathname === "/api/phone/bridge/event") {
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendJson(response, 200, await phoneService.recordBridgeEvent({ ...input, bridgeSessionToken: String(request.headers?.authorization || "").replace(/^Bearer\s+/i, "") }));
          return;
        }
        const phoneStatusMatch = pathname.match(/^\/api\/phone\/twilio\/status\/([^/]+)$/);
        if (request.method === "POST" && phoneStatusMatch) {
          await ready();
          const form = await readFormBody(request, config.maxBodyBytes);
          assertTwilioSignature({ authToken: config.phone.authToken, url: `${config.phone.publicBaseUrl}${pathname}`, parameters: form, signature: request.headers?.["x-twilio-signature"] });
          await phoneService.providerStatus(decodeURIComponent(phoneStatusMatch[1]), { callSid: form.CallSid, callStatus: form.CallStatus });
          sendJson(response, 200, { accepted: true });
          return;
        }
        if (request.method === "GET" && pathname === "/api/integrations/gmail/status") {
          await ready();
          sendJson(response, 200, await (url.searchParams.get('mailbox')==='sharp-cuts'?shopGmail:gmailService).status());
          return;
        }
        if (request.method === "POST" && pathname === "/api/integrations/gmail/oauth/start") {
          if(!sameOriginRequest(request)){sendJson(response,403,{error:'Gmail reconnect requires a same-origin request.'});return;}
          if(connectedPreview&&new URL(config.gmail.redirectUri).host!==request.headers.host){sendJson(response,409,{error:'Gmail callback is bound to a different hostname. Preview reconnect needs a Google-authorised callback on this Preview hostname; no connection was changed.',code:'gmail_preview_callback_mismatch'});return;}
          await ready();
          const selection=url.searchParams.get('mailbox');
          if(selection&&!['sharp-cuts','nova'].includes(selection)){sendJson(response,400,{error:'Unknown mailbox.'});return;}
          const selected=selection==='sharp-cuts'?shopGmail:gmailService;
          const started = await selected.startOAuth();
          const secure = new URL(config.gmail.redirectUri).protocol === "https:";
          response.setHeader("Set-Cookie", gmailOAuthCookie(started.session, { secure }));
          sendJson(response, 200, { authorizationUrl: started.authorizationUrl, expiresAt: started.expiresAt });
          return;
        }
        if (["GET","POST"].includes(request.method) && pathname === "/api/integrations/gmail/oauth/callback") {
          if(request.method==='POST'&&!sameOriginRequest(request)){sendJson(response,403,{error:'Same-origin callback required.'});return;}
          const callback=request.method==='POST'?await readJsonBody(request,config.maxBodyBytes):Object.fromEntries(url.searchParams);
          await ready();
          if (callback.error)
            throw new GmailError("Google authorization was not completed.", { code: "gmail_oauth_denied", statusCode: 400, category: "authorization" });
          const selected=String(callback.state||'').startsWith(SHOP_OAUTH_PREFIX)?shopGmail:gmailService;
          if(!selected)throw new GmailError('Mailbox connection is unavailable.',{code:'gmail_not_configured',statusCode:503});
          await selected.completeOAuth({
            code: callback.code,
            state: callback.state,
            session: cookieValue(request, GMAIL_OAUTH_COOKIE),
          });
          const secure = new URL(config.gmail.redirectUri).protocol === "https:";
          if(request.method==='POST'){response.setHeader('Set-Cookie',gmailOAuthCookie('',{secure,clear:true}));sendJson(response,200,{connected:true});return;}
          response.statusCode = 302;
          response.setHeader("Location", "/?gmail=connected");
          response.setHeader("Set-Cookie", gmailOAuthCookie("", { secure, clear: true }));
          response.setHeader("Cache-Control", "no-store");
          response.setHeader("Referrer-Policy", "no-referrer");
          response.setHeader("X-Content-Type-Options", "nosniff");
          response.end();
          return;
        }
        if (request.method === "POST" && pathname === "/api/integrations/gmail/disconnect") {
          await ready();
          sendJson(response, 200, await gmailService.disconnect());
          return;
        }
        if (request.method === "GET" && pathname === "/api/health") {
          let storageHealth;
          try {
            await ready();
            storageHealth = await storage.health();
          } catch {
            storageHealth = {
              provider: storage.provider,
              durable: storage.durable,
              status: "degraded",
            };
          }
          sendJson(response, 200, {
            name: "Nova Brain",
            status: "online",
            provider: config.modelProvider,
            storage: storageHealth,
          });
          return;
        }

        if (request.method === "GET" && pathname === "/api/model-budget") {
          await ready();
          if (!modelCostController) {
            sendJson(response, 200, { enabled: false });
            return;
          }
          const taskId = url.searchParams.get("taskId");
          if (taskId && !/^selfdev_[a-f0-9]{32}$/.test(taskId)) {
            sendJson(response, 400, { error: "A valid durable task ID is required." });
            return;
          }
          sendJson(response, 200, { enabled: true, budget: await modelCostController.status(taskId) });
          return;
        }

        if (request.method === "POST" && pathname === "/api/auth/probe") {
          logger.info("Nova authenticated POST probe", { requestId });
          sendJson(response, 200, { success: true, requestId });
          return;
        }

        if (
          developerSessionSmoke &&
          request.method === "POST" &&
          pathname === "/api/admin/developer-sessions/smoke/start"
        ) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          sendJson(response, 201, {
            session: await developerSessionSmoke.start(
              await readJsonBody(request, config.maxBodyBytes),
            ),
          });
          return;
        }
        if (
          developerWorkspaceHandoff &&
          request.method === "POST" &&
          pathname === "/api/admin/developer-sessions/real/microphone/verify-workspace"
        ) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          sendJson(response, 201, {
            session: await developerWorkspaceHandoff.verify(
              await readJsonBody(request, config.developerWorkspaceHandoffMaxBodyBytes || 3 * 1024 * 1024),
            ),
          });
          return;
        }
        if (
          developerWorkspaceHandoff &&
          request.method === "POST" &&
          pathname === "/api/admin/developer-sessions/real/microphone/original-console-recovery/start"
        ) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          sendJson(response, 201, {
            session: await developerWorkspaceHandoff.startOriginalConsoleRecovery(
              await readJsonBody(request, config.developerWorkspaceHandoffMaxBodyBytes || 3 * 1024 * 1024),
            ),
          });
          return;
        }
        if (
          developerWorkspaceHandoff &&
          request.method === "POST" &&
          pathname === "/api/admin/developer-sessions/real/microphone/recovery/start"
        ) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          sendJson(response, 201, {
            session: await developerWorkspaceHandoff.startRecovery(
              await readJsonBody(request, config.developerWorkspaceHandoffMaxBodyBytes || 3 * 1024 * 1024),
            ),
          });
          return;
        }
        if (
          developerWorkspaceHandoff &&
          request.method === "POST" &&
          pathname === "/api/admin/developer-sessions/real/microphone/start"
        ) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          sendJson(response, 201, {
            session: await developerWorkspaceHandoff.start(
              await readJsonBody(request, config.developerWorkspaceHandoffMaxBodyBytes || 3 * 1024 * 1024),
            ),
          });
          return;
        }
        const realDeveloperArtifactMatch = pathname.match(
          /^\/api\/admin\/developer-sessions\/real\/([^/]+)\/artifacts\/([^/]+)\/verify$/,
        );
        if (developerWorkspaceHandoff && request.method === "POST" && realDeveloperArtifactMatch) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendJson(response, 200, {
            artifact: await developerWorkspaceHandoff.verifyArtifact(
              decodeURIComponent(realDeveloperArtifactMatch[1]),
              decodeURIComponent(realDeveloperArtifactMatch[2]),
              input?.sha256,
            ),
          });
          return;
        }
        const realDeveloperArtifactDownloadMatch = pathname.match(
          /^\/api\/admin\/developer-sessions\/real\/([^/]+)\/artifacts\/([^/]+)\/download$/,
        );
        if (developerWorkspaceHandoff && request.method === "POST" && realDeveloperArtifactDownloadMatch) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendArtifact(response, await developerWorkspaceHandoff.downloadArtifact(
            decodeURIComponent(realDeveloperArtifactDownloadMatch[1]),
            decodeURIComponent(realDeveloperArtifactDownloadMatch[2]),
            input?.sha256,
          ));
          return;
        }
        const realDeveloperSessionMatch = pathname.match(
          /^\/api\/admin\/developer-sessions\/real\/([^/]+)(?:\/(resume|cancel|reconcile|materialize-dependencies|lifecycle))?$/,
        );
        if (developerWorkspaceHandoff && realDeveloperSessionMatch) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          const sessionId = decodeURIComponent(realDeveloperSessionMatch[1]);
          const action = realDeveloperSessionMatch[2] || null;
          if (request.method === "GET" && !action) {
            sendJson(response, 200, { session: await developerWorkspaceHandoff.get(sessionId) });
            return;
          }
          if (request.method === "GET" && action === "lifecycle") {
            sendJson(response, 200, { lifecycle: await developerWorkspaceHandoff.inspectLifecycle(sessionId) });
            return;
          }
          if (request.method === "POST" && action === "resume") {
            sendJson(response, 200, { session: await developerWorkspaceHandoff.resume(sessionId, await readJsonBody(request, config.maxBodyBytes)) });
            return;
          }
          if (request.method === "POST" && action === "cancel") {
            await readJsonBody(request, config.maxBodyBytes);
            sendJson(response, 200, { session: await developerWorkspaceHandoff.cancel(sessionId) });
            return;
          }
          if (request.method === "POST" && action === "reconcile") {
            await readJsonBody(request, config.maxBodyBytes);
            sendJson(response, 200, { session: await developerWorkspaceHandoff.reconcile(sessionId) });
            return;
          }
          if (request.method === "POST" && action === "materialize-dependencies") {
            sendJson(response, 200, { session: await developerWorkspaceHandoff.materializeDependencies(
              sessionId,
              await readJsonBody(request, config.developerWorkspaceHandoffMaxBodyBytes || 3 * 1024 * 1024),
            ) });
            return;
          }
        }
        const developerSessionMatch = pathname.match(
          /^\/api\/admin\/developer-sessions\/([^/]+)(?:\/(resume|cancel))?$/,
        );
        if (developerSessionSmoke && developerSessionMatch) {
          await ready();
          authorizeWorkerAdmin(request, config.workerAdminToken);
          const sessionId = decodeURIComponent(developerSessionMatch[1]);
          const action = developerSessionMatch[2] || null;
          if (request.method === "GET" && !action) {
            sendJson(response, 200, {
              session: await developerSessionSmoke.get(sessionId),
            });
            return;
          }
          if (request.method === "POST" && action === "resume") {
            sendJson(response, 200, {
              session: await developerSessionSmoke.resume(
                sessionId,
                await readJsonBody(request, config.maxBodyBytes),
              ),
            });
            return;
          }
          if (request.method === "POST" && action === "cancel") {
            sendJson(response, 200, {
              session: await developerSessionSmoke.cancel(
                sessionId,
                await readJsonBody(request, config.maxBodyBytes),
              ),
            });
            return;
          }
        }

        if (request.method === "POST" && pathname === "/api/agent") {
          await ready();
          const input = validateAgentRequest(
            await readJsonBody(request, Math.max(config.maxBodyBytes, 256_000)),
          );
          const requestController = new AbortController();
          let verifiedAccountVoice=false;
          if(connectedPreview&&input.context?.voice===true){
            const proof=await privateVoiceProof(input.context.speaker,input.context.speaker?.turn_id);
            await currentVoiceTurn(proof,'consume');
            verifiedAccountVoice=proof.access_source==='signed_in_account_session';
          }
          const abortRequest = () => requestController.abort(new DOMException("The client closed the synchronous request.", "AbortError"));
          request.once?.("aborted", abortRequest);
          let result;
          try {
            result = await agent.run({ ...input, verifiedAccountVoice, requestId, signal: requestController.signal });
          } finally {
            request.removeListener?.("aborted", abortRequest);
          }
          logger.info("Nova agent timing", {
            requestId,
            conversationId: result.conversationId,
            runId: result.runId,
            contextRetrievalMs: result.timing?.contextRetrievalMs,
            preModelMs: result.timing?.preModelMs,
            agentFirstResponseMs: result.timing?.agentFirstResponseMs,
            agentCompleteMs: result.timing?.agentCompleteMs,
            totalMs: result.timing?.totalMs,
          });
          sendJson(response, 200, result);
          return;
        }

        if (request.method === "GET" && pathname === "/api/voice/readiness") {
          const speakerReadiness =
            recognitionEngines?.readiness?.() ||
            speakerExtractor?.readiness?.() ||
            Promise.resolve({ status: "Missing", available: false });
          const [readiness, speaker] = await Promise.all([
            voiceService.readiness(),
            withinBudget(
              speakerReadiness,
              config.speakerRecognition.readinessBudgetMs,
              () => ({
                status: "Warming",
                available: false,
                model: config.speakerRecognition.modelVersion,
                reason: "readiness_budget_exceeded",
                rawAudioPolicy: "ephemeral-request-only",
              }),
            ),
          ]);
          logger.info("Nova voice readiness", {
            available: readiness.available,
            sttStatus: readiness.stt?.status,
            ttsStatus: readiness.tts?.status,
            model: readiness.tts?.model,
            fallbackUsed: readiness.tts?.fallbackUsed,
            errorCategory: readiness.tts?.errorCategory,
          });
          sendJson(response, 200, {
            ...readiness,
            realtime: {
              available: realtimeVoiceService?.configured === true,
              transport: "webrtc",
              model: realtimeVoiceService?.model || null,
              voice: realtimeVoiceService?.voice || null,
              authority: "nova_brain_delegated",
              requiresVerifiedSpeaker: realtimeAccountContext,
            },
            speakerRecognition: speaker,
          });
          return;
        }
        if (request.method === 'POST' && ['/api/voice/speaker/diagnostic/prepare','/api/voice/speaker/diagnostic/compare'].includes(pathname)) {
          if (!speakerDiagnostic) { sendJson(response,404,{error:'Diagnostic is unavailable outside the connected Preview.'}); return; }
          if (!sameOriginRequest(request)) { sendJson(response,403,{error:'Same-origin owner diagnostic required.'}); return; }
          // The normal owner/workspace check above runs before any profile query.
          // No raw request, audio, grant, vector or exception is logged here.
          try {
            const input = await readJsonBody(request,config.voiceV2.maxBodyBytes);
            if (input.consent !== true) { sendJson(response,400,{error:'Temporary diagnostic consent required.'}); return; }
            await ready();
            const result = pathname.endsWith('/prepare') ? await speakerDiagnostic.prepare() : await speakerDiagnostic.compare(input,{requestId});
            sendJson(response,200,result);
          } catch (error) { sendJson(response,error instanceof ValidationError?400:error.statusCode||503,{error:'Diagnostic could not complete safely.',code:typeof error.code==='string'&&error.code.startsWith('diagnostic_')?error.code:'diagnostic_unavailable'}); }
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/speaker/readiness") {
          if (!sameOriginRequest(request)) {
            sendJson(response, 403, { error: "Speaker warm-up requires a same-origin request." });
            return;
          }
          const speaker = await (recognitionEngines?.readiness?.() || speakerExtractor?.readiness?.() || Promise.resolve({ status: "Missing", available: false }));
          logger.info("Nova speaker worker warm-up completed", { requestId, status: speaker.status, available: speaker.available, latencyMs: speaker.latencyMs, errorCode: speaker.errorCode, enrollment: speaker.enrollment,
            // Keep bounded scalar diagnostics visible when the log sink truncates nested objects.
            profileReadability: speaker.enrollment?.profiles?.map(p=>`${p.id}: ${p.readability}; dimensions=${p.dimensions}; enrolled=${p.enrolledAt}; version=${p.version}`) });
          sendJson(response, 200, { speakerRecognition: speaker });
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/realtime/session") {
          if (!sameOriginRequest(request)) {
            sendJson(response, 403, { error: "Realtime Voice requires a same-origin request." });
            return;
          }
          const safetyIdentifier = createHash("sha256").update(`nova-realtime:${ownerId}`).digest("hex");
          const sessionInput=await readJsonBody(request,config.maxBodyBytes);
          if(sessionInput.checkOnly===true&&(!connectedPreview||sessionInput.mode!=='owner')){sendJson(response,403,{error:'Private connected Preview required.'});return;}
          if(connectedPreview&&sessionInput.mode==='guest'&&sessionInput.guestApproval&&!previewAuth?.verifyGuestGrant(sessionInput.guestApproval)){
            sendJson(response,403,{error:'The requested guest permission is invalid or expired.',code:'guest_owner_approval_required'});return;
          }
          if(continuityPreview&&sessionInput.mode!=='guest'&&(!speakerAssertions?.configured||!config.speakerRecognition?.embeddingKey||!config.speakerRecognition?.token||!config.speakerRecognition?.endpoint)){
            sendJson(response,503,{code:'private_voice_configuration_required',error:'Private Voice is paused: the existing speaker-verification credentials must be securely bound to this Preview. No voice session was started.'});return;
          }
          let accountContext;
          if (realtimeAccountContext && sessionInput.mode!=='guest') {
            await ready();
            const input=sessionInput;
            // Account sign-in supplies language only, not private context before a voice match.
            const profile=await storage.getOwner(ownerId);
            accountContext={replyLanguage:savedReplyLanguage(profile?.preferences||{}),projects:[],purpose:[],memories:[],conversation:[]};
          }
          let guestProjectBrief=null;
          const grant=sessionInput.mode==='guest'?previewAuth?.readGuestGrant?.(sessionInput.guestApproval):null;
          if(grant?.purpose==='project-brief-only'){
            await ready();const project=(await storage.listProjects(ownerId)).find(p=>p.id===grant.projectId);
            if(!project)throw Object.assign(new Error('The approved guest project is unavailable.'),{statusCode:403});
            guestProjectBrief={id:project.id,name:String(project.name).slice(0,200),description:String(project.description||'').slice(0,2000),status:project.status||'not_recorded'};
            await storage.appendActivity({ownerId,projectId:project.id,action:'voice_guest_project_brief_shared',status:'completed',summary:'Owner reauthentication approved one read-only project brief. No history, memories or tools shared.',metadata:{scope:'project_brief_only'}});
          }
          const session = await realtimeVoiceService.createClientSecret({ safetyIdentifier, accountContext, guestProjectBrief, isolatedTurns: connectedPreview, privacyGate: realtimeAccountContext, guest: sessionInput.mode === "guest" });
          if(connectedPreview&&sessionInput.checkOnly===true&&sessionInput.mode==='owner'){
            // Validate the actual provider configuration without requesting a mic,
            // opening a peer connection, returning a bearer or replacing a turn.
            response.setHeader('Cache-Control','no-store');
            sendJson(response,200,{providerAccepted:true,privateGate:session.privacyGate===true,isolatedTurns:session.isolatedTurns===true});return;
          }
          logger.info("Nova realtime voice session prepared", {
            requestId,
            model: session.model,
            voice: session.voice,
            transport: "webrtc",
            contextAuthority: accountContext?.authority || "delegated_only",
            purposeMemoryIds: accountContext?.purpose?.map(m => m.id) || [],
            projectIds: accountContext?.projects?.map(p => p.id) || [],
            replyLanguage: accountContext?.replyLanguage || null,
          });
          if(connectedPreview&&session.isolatedTurns){
            const sessionId=randomUUID();
            if(!await storage.voiceTurnFence({op:'open',ownerId,sessionId}))throw staleVoice();
            const accountGrant=sessionInput.mode==='owner'&&sessionInput.accountConsent===ACCOUNT_VOICE_CONSENT&&authorizeConsole?accountVoiceAccess.issue(sessionId):null;
            sendJson(response,201,{...session,sessionId,...(accountGrant?{accountGrant,accessMode:'account_permission',accountPermissionMinutes:30}:{})});
          }else sendJson(response, 201, session);
          return;
        }
        if(connectedPreview&&request.method==='POST'&&pathname==='/api/voice/realtime/turn-state'){
          if(!sameOriginRequest(request)){sendJson(response,403,{error:'Same-origin request required.'});return;}
          const input=await readJsonBody(request,config.maxBodyBytes);
          if(input.op==='begin')await currentVoiceTurn(input,'begin');
          else if(input.op==='close'&&uuid(input.session_id))await storage.voiceTurnFence({op:'close',ownerId,sessionId:input.session_id});
          else throw staleVoice();
          sendJson(response,200,{ok:true});return;
        }
        if (request.method === 'POST' && pathname === '/api/voice/realtime/authorize-turn') {
          if(!sameOriginRequest(request)){sendJson(response,403,{error:'Same-origin voice request required.'});return;}
          await ready();const input=await readJsonBody(request,config.maxBodyBytes);
          const verified=await privateVoiceProof(input.speaker,input.turnId);
          await currentVoiceTurn(verified);
          logger.info('Nova private voice turn authorized',{requestId,turnId:verified.turn_id||null,accessSource:verified.access_source||'enrolled_voice',recognizedProfileId:verified.speaker_profile_id||null,matchStatus:verified.match_status||'not_checked'});
          const ownerProfile=await storage.getOwner(ownerId);
          sendJson(response,200,{authorized:true,speakerIdentity:verified.access_source==='signed_in_account_session'?accountVoiceEvidence(ownerProfile):verifiedOwnerVoiceEvidence(ownerProfile)});return;
        }
        if (request.method === "POST" && pathname === "/api/voice/realtime/context") {
          if (!realtimeAccountContext) { sendJson(response, 404, { error: "Not found." }); return; }
          if (!sameOriginRequest(request)) { sendJson(response, 403, { error: "Voice context requires a same-origin owner console request." }); return; }
          await ready();
          const input = validateAgentRequest(await readJsonBody(request, config.maxBodyBytes));
          const verified=await privateVoiceProof(input.context?.speaker,input.context?.speaker?.turn_id);
          await currentVoiceTurn(verified,'consume');
          const evidence = await readRealtimeContext({ storage, projectService, ownerId, message: input.message, conversationId: input.conversationId, lookupProjectId: typeof input.context?.lookupProjectId === "string" ? input.context.lookupProjectId : null });
          evidence.speakerIdentity=verified.access_source==='signed_in_account_session'?accountVoiceEvidence(evidence.ownerIdentity):verifiedOwnerVoiceEvidence(evidence.ownerIdentity);
          logger.info("Nova realtime context retrieved", { requestId, authority: evidence.authority, recognizedProfileId:verified.speaker_profile_id,matchStatus:verified.match_status, projectIds: evidence.projects.map(p => p.id), memoryIds: evidence.memories.map(m => m.id) });
          sendJson(response, 200, evidence);
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/realtime/transcript") {
          if (!sameOriginRequest(request)) {
            sendJson(response, 403, { error: "Realtime transcript persistence requires a same-origin request." });
            return;
          }
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          const userText = typeof input?.userText === "string" ? input.userText.trim().slice(0, 12000) : "";
          const assistantText = typeof input?.assistantText === "string" ? input.assistantText.trim().slice(0, 12000) : "";
          const turnId = typeof input?.turnId === "string" && /^[A-Za-z0-9_.:-]{1,160}$/.test(input.turnId) ? input.turnId : null;
          const conversationId = typeof input?.conversationId === "string" && input.conversationId ? input.conversationId : randomUUID();
          if (!turnId || !userText || !assistantText) {
            sendJson(response, 400, { error: "A complete Realtime voice turn is required." });
            return;
          }
          if(connectedPreview)await currentVoiceTurn(await privateVoiceProof(input.speaker,input.speaker?.turn_id),'consume');
          const conversation = await storage.ensureConversation({ id: conversationId, ownerId, title: userText.slice(0, 120) });
          if (!conversation) {
            sendJson(response, 404, { error: "Conversation is unavailable." });
            return;
          }
          const messageId = (role) => `voice_${createHash("sha256").update(`${ownerId}:${conversationId}:${turnId}:${role}`).digest("hex").slice(0, 48)}`;
          const user = await storage.appendMessage({ id: messageId("user"), conversationId, ownerId, role: "user", content: userText });
          const assistant = await storage.appendMessage({ id: messageId("assistant"), conversationId, ownerId, role: "assistant", content: assistantText });
          let learning=null;
          try { await privateVoiceProof(input.speaker,input.speaker?.turn_id);
            learning=await learningService?.observeVoiceTurn({verifiedOwner:true,message:userText,conversationId,userMessageId:user.id,assistantMessageId:assistant.id});
          } catch(error) { if(error?.code!=='voice_owner_verification_required')logger.error('Voice learning unavailable',{requestId,code:'voice_learning_failed'}); }
          sendJson(response, 201, { conversationId, user, assistant, learning:learning?{candidateId:learning.candidate.id,status:'pending_review'}:null });
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/speaker/recognize") {
          await ready();
          const input = await readJsonBody(request, config.voiceV2.maxBodyBytes);
          const controller = new AbortController();
          if(connectedPreview)await currentVoiceTurn({session_id:input.sessionId,turn_id:input.turnId,turn_seq:input.turnSeq});
          const report = await withinBudget(
            recognitionEngines?.recognize?.(input, {
              requestId,
              transcriptPromise: Promise.resolve({ transcript: "realtime speech" }),
              readyPromise: Promise.resolve(),
              signal: controller.signal,
              speakerCalibration: config.speakerRecognition,
            }) || Promise.reject(new Error("Speaker recognition is not configured.")),
            config.speakerRecognition.protectedTurnBudgetMs ?? 10_000,
            () => {
              controller.abort();
              return { authoritative: createSpeakerEngineResult({ engineId: recognitionEngines?.authoritativeEngineId || "ecapa", engineVersion: config.speakerRecognition.modelVersion, qualityState: "deadline_exceeded", status: "failure", error: { code: "recognition_deadline_exceeded", stage: "speaker_embedding" } }) };
            },
          );
          let speaker = speakerFromAuthoritativeResult(report.authoritative, config.speakerRecognition.modelVersion);
          if(typeof input.turnId==='string'&&/^[0-9a-f-]{36}$/i.test(input.turnId))speaker.turn_id=input.turnId;
          if(connectedPreview){speaker.session_id=input.sessionId;speaker.turn_seq=input.turnSeq;await currentVoiceTurn(speaker);}
          speaker.assertion = speakerAssertions?.issue?.(speaker) || null;
          if (speaker.match_status === "confirmed" && !speaker.assertion) speaker = { speaker_profile_id: null, speaker_label: "unknown", confidence: 0, extractor_version: speaker.extractor_version, match_status: "unknown", authenticated_identity: "none", assertion: null };
          const verificationStatus=report.authoritative.status==='failure'?'unavailable':report.authoritative.status;
          logger.info("Nova realtime speaker recognition completed", { requestId, turnId:speaker.turn_id||null, matchStatus: speaker.match_status, speakerCategory: speaker.speaker_label, assertionIssued: Boolean(speaker.assertion), verificationStatus, errorCode:report.authoritative.error?.code||null, qualityGateReason:report.authoritative.diagnostics?.qualityGateReason||null });
          // Recognition precedes conversation creation and private-turn authorization.
          // Do not write an unscoped/optional transcript here: a new Voice session
          // has no conversation ID yet. Completed turns use the normal transcript
          // and Brain persistence paths; recognition retains only its safe audit above.
          sendJson(response, 200, { speaker, verificationStatus });
          return;
        }
        if (request.method === 'POST' && pathname === '/api/composer/dictation') {
          if (!authorizeConsole || !sameOriginRequest(request) || !request.headers.origin) {sendJson(response,403,{error:'Signed-in same-origin dictation required.'});return;}
          const input = await readJsonBody(request, 2_700_000);
          const started = Date.now();
          let result;
          try { result = await transcribeDictation(input, {config}); }
          catch(error) {
            logger.error('Composer dictation section failed', {requestId, index:Number.isInteger(input.index)?input.index:null, code:error.code || error.name, upstreamStatus:error.upstreamStatus || null});
            const known = error instanceof VoiceValidationError || error instanceof VoiceUnavailableError || error instanceof VoiceProviderError || error instanceof VoiceTimeoutError;
            sendJson(response,error instanceof VoiceValidationError?400:error instanceof VoiceUnavailableError?503:502,{error:known?error.message:'Dictation could not reach its transcription service. Your audio is retained; retry this section.',code:'COMPOSER_DICTATION_FAILED'});return;
          }
          logger.info('Composer dictation section completed', {requestId, recordingId: /^[0-9a-f-]{36}$/i.test(input.recordingId || '') ? input.recordingId : null, index: Number.isInteger(input.index) ? input.index : null, durationSeconds: result.durationSeconds, elapsedMs: Date.now()-started, characters: result.transcript.length, providerRequestId: result.providerRequestId || null});
          sendJson(response, 200, result); return;
        }
        if (request.method === "POST" && pathname === "/api/voice/transcribe") {
          const input = await readJsonBody(
            request,
            config.voiceV2.maxBodyBytes,
          );
          const startedAt = Date.now();
          let sttMs;
          const transcriptionPromise = voiceService
            .transcribe(input)
            .then((value) => {
              sttMs = Date.now() - startedAt;
              return value;
            });
          const readyPromise = ready();
          const speakerController = new AbortController();
          const speakerRecognition = recognitionEngines?.recognize?.(input, {
            requestId,
            transcriptPromise: transcriptionPromise,
            readyPromise,
            signal: speakerController.signal,
            speakerCalibration: config.speakerRecognition,
          }) || Promise.reject(new Error("not configured"));
          const boundedRecognition = withinBudget(
            speakerRecognition,
            config.speakerRecognition.liveTurnBudgetMs,
            () => {
              speakerController.abort();
              return {
                authoritative: createSpeakerEngineResult({
                  engineId: recognitionEngines?.authoritativeEngineId || "ecapa",
                  engineVersion: config.speakerRecognition.modelVersion,
                  qualityState: "deadline_exceeded",
                  status: "failure",
                  error: {
                    code: "recognition_deadline_exceeded",
                    stage: "speaker_embedding",
                  },
                }),
                shadow: [],
                comparison: [],
              };
            },
          );
          logger.info?.("Nova speaker recognition started", {
            requestId,
            durationSeconds: Number(input?.durationSeconds) || 0,
            authoritativeEngine:
              recognitionEngines?.authoritativeEngineId || "unavailable",
            extractorConfigured: Boolean(recognitionEngines?.configured),
          });
          const [transcription, recognition, storageReady] =
            await Promise.allSettled([
              transcriptionPromise,
              boundedRecognition,
              readyPromise,
            ]);
          if (transcription.status === "rejected") throw transcription.reason;
          if (storageReady.status === "rejected") throw storageReady.reason;
          logger.info?.("Nova voice transcription completed", {
            requestId,
            model: transcription.value?.model || null,
            transcriptPresent: Boolean(
              String(transcription.value?.transcript || "").trim(),
            ),
            transcriptionAttempts:
              transcription.value?.transcriptionAttempts || 1,
            emptyTranscriptRecovered: Boolean(
              transcription.value?.emptyTranscriptRecovered,
            ),
            durationMs: sttMs ?? null,
          });
          const authoritative =
            recognition.status === "fulfilled"
              ? recognition.value.authoritative
              : null;
          let speaker = speakerFromAuthoritativeResult(
            authoritative,
            config.speakerRecognition.modelVersion,
          );
          const evidence = evidenceFor(authoritative);
          if (authoritative?.status === "failure")
            logger.error?.("Nova speaker recognition failed", {
              requestId,
              engineId: authoritative.engineId,
              stage: authoritative.error?.stage,
              code: authoritative.error?.code,
            });
          if (
            authoritative?.status !== "confirmed" &&
            evidence?.sufficient &&
            String(transcription.value?.transcript || "").trim()
          ) {
            const grant = familiarityConsent?.verify?.(
              input?.familiarityConsent,
            );
            if (grant) {
              const familiarity = await speakerIdentity.rememberAnonymous({
                representation: evidence.representation,
                representationVersion: evidence.extractorVersion,
                consent: true,
                consentActor: grant.consent_actor,
                selfReportedName: grant.self_reported_name,
              });
              speaker = {
                ...speaker,
                speaker_familiarity: familiarity.state,
                anonymous_speaker_id: familiarity.anonymousSpeakerId || null,
              };
              logger.info?.("Nova anonymous speaker familiarity completed", {
                requestId,
                state: familiarity.state,
                anonymousSpeakerId: familiarity.anonymousSpeakerId || null,
                candidateCount: familiarity.candidateCount,
                confidence: familiarity.confidence,
                threshold: familiarity.threshold,
                scoreMargin: familiarity.scoreMargin,
              });
            }
          }
          speaker.assertion = speakerAssertions?.issue?.(speaker) || null;
          if (speaker.match_status === "confirmed" && !speaker.assertion)
            speaker = {
              speaker_profile_id: null,
              speaker_label: "unknown",
              confidence: 0,
              extractor_version: speaker.extractor_version,
              match_status: "unknown",
              authenticated_identity: "none",
              speaker_familiarity: "none",
              anonymous_speaker_id: null,
              assertion: null,
            };
          const relevance = classifyConversationalRelevance({
            transcript: transcription.value?.transcript,
            speaker,
            context: safeRelevanceContext(input?.relevanceContext),
          });
          logger.info?.("Nova voice relevance completed", {
            requestId,
            speakerCategory: speaker.speaker_label,
            relevanceCategory: relevance.category,
            acceptedAsTurn: relevance.accepted_as_turn,
            reason: relevance.reason,
            confidence: relevance.confidence,
          });
          logger.info?.("Nova speaker recognition completed", {
            requestId,
            authoritativeEngine: authoritative?.engineId || null,
            extractorDurationMs: authoritative?.latencyMs ?? null,
            ...authoritative?.diagnostics,
            qualityGateResult: authoritative?.qualityState || "failure",
            candidateCount: authoritative?.candidateCount || 0,
            matchStatus: speaker.match_status,
            confidence: speaker.confidence,
            threshold: authoritative?.threshold ?? null,
            ambiguityMargin: authoritative?.ambiguityMargin ?? null,
            scoreMargin: authoritative?.scoreMargin ?? null,
            bestCandidateCategory: authoritative?.category || null,
            matchVariant: authoritative?.representationId || null,
            recognizedProfileId: speaker.speaker_profile_id,
            speakerCategory: speaker.speaker_label,
            assertionIssued: Boolean(speaker.assertion),
          });
          sendJson(response, 200, {
            ...transcription.value,
            speaker,
            relevance,
            timing: {
              sttAndSpeakerMs: Date.now() - startedAt,
              ...(Number.isFinite(sttMs) ? { sttMs } : {}),
              ...(Number.isFinite(authoritative?.latencyMs)
                ? { speakerRecognitionMs: authoritative.latencyMs }
                : {}),
            },
          });
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/speech") {
          const controller = new AbortController();
          const abort = () => controller.abort();
          request.once?.("aborted", abort);
          response.once?.("close", () => {
            if (!response.writableEnded) abort();
          });
          const events = (event) =>
            logger.info("Nova voice speech timing", { requestId, ...event });
          const stream = voiceService.streamSpeech(
            await readJsonBody(request, config.maxBodyBytes),
            { signal: controller.signal, onEvent: events },
          );
          await sendSpeechStream(response, stream, { logger, requestId });
          return;
        }

        if (request.method === "GET" && pathname === "/api/speakers") {
          await ready();
          sendJson(response, 200, { speakers: await speakerIdentity.list() });
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/control") {
          const input = await readJsonBody(
            request,
            config.voiceV2.maxBodyBytes,
          );
          const startedAt = Date.now();
          const lifecycleState = [
            "paused_waiting_for_user",
            "resumable",
          ].includes(input?.lifecycleState)
            ? input.lifecycleState
            : "speaking";
          const transcription = await voiceService.transcribe({
            ...input,
            relevanceContext: {
              interruption: true,
              playback_control_expected: true,
              playback_paused: lifecycleState === "paused_waiting_for_user",
              voice_session_engaged: true,
            },
          });
          const control = classifyVoiceControlIntent({
            transcript: transcription.transcript,
            state: lifecycleState,
          });
          logger.info?.("Nova voice control classified", {
            requestId,
            lifecycleState,
            intent: control.intent,
            confidence: control.confidence,
            method: control.method,
            transcriptPresent: Boolean(transcription.transcript),
            durationMs: Date.now() - startedAt,
          });
          sendJson(response, 200, {
            transcript: transcription.transcript,
            control,
            timing: { controlMs: Date.now() - startedAt },
          });
          return;
        }
        if (request.method === "POST" && pathname === "/api/voice/telemetry") {
          const input = await readJsonBody(request, config.maxBodyBytes);
          const measurements = {};
          for (const [name, value] of Object.entries(input?.measurements || {}))
            if (
              /^[A-Za-z][A-Za-z0-9]{0,48}$/.test(name) &&
              Number.isFinite(value) &&
              value >= 0 &&
              value <= 300_000
            )
              measurements[name] = /rms/i.test(name)
                ? Math.round(value * 100_000) / 100_000
                : Math.round(value * 10) / 10;
          logger.info("Nova browser voice timing", {
            requestId,
            turnId: Number.isInteger(input?.turnId) ? input.turnId : null,
            stage:
              typeof input?.stage === "string"
                ? input.stage.slice(0, 40)
                : "unknown",
            measurements,
          });
          sendJson(response, 200, { success: true, requestId });
          return;
        }
        if (
          request.method === "GET" &&
          pathname === "/api/speakers/privacy-status"
        ) {
          await ready();
          sendJson(response, 200, {
            status: await speakerIdentity.privacyStatus(),
          });
          return;
        }
        if (
          request.method === "POST" &&
          pathname === "/api/speakers/familiarity/consent"
        ) {
          const input = await readJsonBody(request, config.maxBodyBytes);
          const token = familiarityConsent?.issue?.(input);
          if (!token)
            throw new Error(
              "Explicit anonymous voice-familiarity consent is required.",
            );
          logger.info("Nova anonymous speaker familiarity consent issued", {
            requestId,
            hasSelfReportedName: Boolean(input?.selfReportedName),
          });
          sendJson(response, 201, {
            consentToken: token,
            expiresInSeconds: 14400,
            rawAudioPolicy: "ephemeral-request-only",
            authenticationEffect: "none",
          });
          return;
        }
        if (
          request.method === "GET" &&
          pathname === "/api/speakers/familiarity"
        ) {
          await ready();
          sendJson(response, 200, {
            speakers: await speakerIdentity.listAnonymous(),
          });
          return;
        }
        const anonymousSpeakerMatch = pathname.match(
          /^\/api\/speakers\/familiarity\/([^/]+)$/,
        );
        if (anonymousSpeakerMatch && request.method === "DELETE") {
          await ready();
          const deleted = await speakerIdentity.deleteAnonymous(
            decodeURIComponent(anonymousSpeakerMatch[1]),
          );
          sendJson(
            response,
            deleted ? 200 : 404,
            deleted
              ? { success: true, rawAudioObjects: 0 }
              : { error: "Anonymous speaker profile not found" },
          );
          return;
        }
        if (request.method === "HEAD" && pathname === "/api/speakers/enroll") {
          logger.info("Nova speaker enrollment route probe", { requestId });
          response.statusCode = 204;
          response.setHeader("Cache-Control", "no-store");
          response.end();
          return;
        }
        if (
          request.method === "DELETE" &&
          pathname === "/api/speakers/invalid-owner-enrollment"
        ) {
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          if (input?.confirm !== "PURGE_INVALID_OWNER_ENROLLMENT")
            throw new Error(
              "Explicit invalid-enrollment purge confirmation is required.",
            );
          sendJson(response, 200, {
            success: true,
            purged: await speakerIdentity.purgeInvalidOwnerEnrollment(),
            status: await speakerIdentity.privacyStatus(),
          });
          return;
        }
        if (request.method === "POST" && pathname === "/api/speakers/enroll") {
          const controller = new AbortController();
          const abort = () => controller.abort();
          request.once?.("aborted", abort);
          response.once?.("close", () => {
            if (!response.writableEnded) abort();
          });
          await ready();
          const input = await readJsonBody(
            request,
            config.voiceV2.maxBodyBytes,
          );
          const enrollmentAttemptId =
            typeof input?.enrollmentAttemptId === "string" &&
            /^[0-9a-f-]{36}$/i.test(input.enrollmentAttemptId)
              ? input.enrollmentAttemptId
              : null;
          if (!enrollmentAttemptId)
            throw new Error("A valid enrollment attempt id is required.");
          logger.info("Nova speaker enrollment started", {
            requestId,
            enrollmentAttemptId,
            sampleCount: Array.isArray(input.samples)
              ? input.samples.length
              : 0,
          });
          if (input?.consent !== true)
            throw new Error("Explicit speaker consent is required.");
          if (!Array.isArray(input.samples) || input.samples.length !== 3)
            throw new Error(
              "Exactly three consented voice samples are required.",
            );
          const existing =
            await speakerIdentity.getByEnrollmentAttempt(enrollmentAttemptId);
          if (existing) {
            logger.info("Nova speaker enrollment idempotent replay", {
              requestId,
              enrollmentAttemptId,
              speakerProfileId: existing.id,
            });
            sendJson(response, 200, { speaker: existing, idempotent: true });
            return;
          }
          let extracted;
          try {
            extracted = await Promise.all(
              input.samples.map((sample) =>
                speakerExtractor.extract(sample, {
                  signal: controller.signal,
                  requestId,
                  enrollmentAttemptId,
                }),
              ),
            );
          } catch (error) {
            logger.error("Nova speaker enrollment failed", {
              requestId,
              enrollmentAttemptId,
              stage: "speaker_embedding",
              code: error?.code || "unknown",
            });
            throw error;
          }
          if (controller.signal.aborted) return;
          if (
            extracted.some(
              (item) => !item.sufficient || item.quality !== "accepted",
            )
          )
            throw new Error(
              "Each enrollment sample must contain at least one second of clear speech and pass the quality check.",
            );
          const versions = new Set(
            extracted.map((item) => item.extractorVersion),
          );
          if (versions.size !== 1)
            throw new Error(
              "Enrollment samples must use one extractor version.",
            );
          if (controller.signal.aborted) return;
          const speaker = await speakerIdentity.enroll({
            ...input,
            samples: undefined,
            sampleRepresentations: extracted.map((item) => item.representation),
            representationVersion: extracted[0].extractorVersion,
            enrollmentAttemptId,
          });
          const personalContext = typeof input.personalContext === "string" ? input.personalContext.trim().slice(0, 800) : "";
          if (personalContext) {
            await storage.createMemory({ ownerId, category: "relationship_context", content: personalContext, provenance: "speaker-explicit-consent", privacy: "restricted", sensitivity: "normal", scope: "global", projectId: null, confidence: 1, evidence: { speakerProfileId: speaker.id, consentAt: new Date().toISOString() }, status: "active" });
          }
          logger.info("Nova speaker enrollment completed", {
            requestId,
            enrollmentAttemptId,
            speakerProfileId: speaker.id,
          });
          sendJson(response, 201, { speaker, idempotent: false });
          return;
        }
        const speakerMatch = pathname.match(/^\/api\/speakers\/([^/]+)$/);
        if (speakerMatch && request.method === "PATCH") {
          await ready();
          const speaker = await speakerIdentity.update(
            decodeURIComponent(speakerMatch[1]),
            await readJsonBody(request, config.maxBodyBytes),
          );
          sendJson(
            response,
            speaker ? 200 : 404,
            speaker ? { speaker } : { error: "Speaker profile not found" },
          );
          return;
        }
        if (speakerMatch && request.method === "DELETE") {
          await ready();
          const deleted = await speakerIdentity.delete(
            decodeURIComponent(speakerMatch[1]),
          );
          sendJson(
            response,
            deleted ? 200 : 404,
            deleted
              ? { success: true }
              : { error: "Speaker profile not found" },
          );
          return;
        }
        const speakerRevokeMatch = pathname.match(
          /^\/api\/speakers\/([^/]+)\/revoke$/,
        );
        if (speakerRevokeMatch && request.method === "POST") {
          await ready();
          const speaker = await speakerIdentity.revoke(
            decodeURIComponent(speakerRevokeMatch[1]),
          );
          sendJson(
            response,
            speaker ? 200 : 404,
            speaker ? { speaker } : { error: "Speaker profile not found" },
          );
          return;
        }

        if (request.method === "GET" && pathname === "/api/owner/profile") {
          await ready();
          sendJson(response, 200, { owner: await storage.getOwner(ownerId) });
          return;
        }

        if (
          request.method === "GET" &&
          pathname === "/api/voice-benchmark/readiness"
        ) {
          await ready();
          sendJson(response, 200, await voiceBenchmark.readiness());
          return;
        }
        if (
          request.method === "POST" &&
          pathname === "/api/voice-benchmark/sessions"
        ) {
          await ready();
          sendJson(response, 201, {
            session: await voiceBenchmark.createSession(),
          });
          return;
        }
        const benchmarkSessionMatch = pathname.match(
          /^\/api\/voice-benchmark\/sessions\/([^/]+)$/,
        );
        if (benchmarkSessionMatch && request.method === "GET") {
          await ready();
          const session = await voiceBenchmark.getSession(
            decodeURIComponent(benchmarkSessionMatch[1]),
          );
          sendJson(
            response,
            session ? 200 : 404,
            session ? { session } : { error: "Benchmark session not found" },
          );
          return;
        }
        if (
          request.method === "POST" &&
          pathname === "/api/voice-benchmark/stt"
        ) {
          await ready();
          const result = await voiceBenchmark.runStt(
            await readJsonBody(request, config.voiceBenchmark.maxBodyBytes),
          );
          sendJson(response, 200, { result });
          return;
        }
        if (
          request.method === "POST" &&
          pathname === "/api/voice-benchmark/tts"
        ) {
          await ready();
          const result = await voiceBenchmark.runTts(
            await readJsonBody(request, config.maxBodyBytes),
          );
          sendJson(response, 200, { result });
          return;
        }
        const benchmarkRatingMatch = pathname.match(
          /^\/api\/voice-benchmark\/results\/([^/]+)\/ratings$/,
        );
        if (benchmarkRatingMatch && request.method === "PATCH") {
          await ready();
          const result = await voiceBenchmark.rate(
            decodeURIComponent(benchmarkRatingMatch[1]),
            await readJsonBody(request, config.maxBodyBytes),
          );
          sendJson(response, 200, { result });
          return;
        }

        if (request.method === "PATCH" && pathname === "/api/owner/profile") {
          await ready();
          const patch = validateOwnerProfilePatch(
            await readJsonBody(request, config.maxBodyBytes),
          );
          sendJson(response, 200, {
            owner: await storage.updateOwner(ownerId, patch),
          });
          return;
        }

        if (request.method === "GET" && pathname === "/api/memories") {
          await ready();
          const limit = validateListLimit(
            url.searchParams.get("limit"),
            100,
            200,
          );
          const memories = await storage.listMemories(ownerId, {
            category: url.searchParams.get("category") || undefined,
            scope: url.searchParams.get("scope") || undefined,
            projectId: url.searchParams.get("projectId") || undefined,
            limit,
          });
          sendJson(response, 200, { memories });
          return;
        }

        if (request.method === "POST" && pathname === "/api/memories") {
          await ready();
          const input = validateMemoryCreate(
            await readJsonBody(request, config.maxBodyBytes),
          );
          sendJson(response, 201, {
            memory: await storage.createMemory({ ...input, ownerId }),
          });
          return;
        }

        const memoryMatch = pathname.match(/^\/api\/memories\/([^/]+)$/);
        if (memoryMatch && request.method === "PATCH") {
          await ready();
          const patch = validateMemoryPatch(
            await readJsonBody(request, config.maxBodyBytes),
          );
          const memory = await storage.updateMemory(
            decodeURIComponent(memoryMatch[1]),
            ownerId,
            patch,
          );
          sendJson(
            response,
            memory ? 200 : 404,
            memory ? { memory } : { error: "Memory not found" },
          );
          return;
        }
        if (memoryMatch && request.method === "DELETE") {
          await ready();
          const deleted = await storage.deleteMemory(
            decodeURIComponent(memoryMatch[1]),
            ownerId,
          );
          sendJson(
            response,
            deleted ? 200 : 404,
            deleted ? { success: true } : { error: "Memory not found" },
          );
          return;
        }

        if (request.method === "GET" && pathname === "/api/conversations") {
          await ready();
          const limit = validateListLimit(
            url.searchParams.get("limit"),
            20,
            100,
          );
          sendJson(response, 200, {
            ...await (async()=>{
              const offset=validateListOffset(url.searchParams.get('offset'));
              const query=String(url.searchParams.get('q')||'').trim().slice(0,160);
              const records=await storage.listConversations(ownerId,{limit:limit+1,offset,query});
              return {conversations:records.slice(0,limit),nextOffset:records.length>limit?offset+limit:null};
            })(),
          });
          return;
        }

        if (request.method === "GET" && pathname === "/api/tools") {
          await ready();
          sendJson(response, 200, { tools: toolRegistry.list() });
          return;
        }
        if (
          selfDevelopment &&
          request.method === "POST" &&
          pathname === "/api/self-development/tasks"
        ) {
          await ready();
          sendJson(
            response,
            201,
            await selfDevelopment.create(
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentMatch = pathname.match(
          /^\/api\/self-development\/tasks\/([^/]+)(?:\/(repair))?$/,
        );
        const selfDevelopmentEscalatedRepairRequest=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/request-escalated-repair$/);
        const selfDevelopmentEscalatedRepairRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-escalated-repair$/);
        const selfDevelopmentFullTestHandoffRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-full-test-handoff$/);
        const approvedDeliveryMaxStepsRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-approved-delivery-max-steps$/);
        const approvedDeliveryRuntimeRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-approved-delivery-runtime$/);
        const approvedDeliveryHandoffRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-approved-delivery-handoff$/);
        const approvedDeliveryHandoffRuntimeRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-approved-delivery-handoff-runtime$/);
        const divergedApprovedDeliveryIntegrationRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-diverged-approved-delivery-integration$/);
        const approvalContractDeliveryRuntimeRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-approval-contract-delivery-runtime$/);
        if(selfDevelopment&&selfDevelopmentEscalatedRepairRequest&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.requestEscalatedRepair(decodeURIComponent(selfDevelopmentEscalatedRepairRequest[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(selfDevelopment&&selfDevelopmentEscalatedRepairRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverEscalatedRepair(decodeURIComponent(selfDevelopmentEscalatedRepairRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(selfDevelopment&&selfDevelopmentFullTestHandoffRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverFullTestHandoffOverflow(decodeURIComponent(selfDevelopmentFullTestHandoffRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(workerRuntime&&approvedDeliveryMaxStepsRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await workerRuntime.recoverApprovedDeliveryMaxSteps(decodeURIComponent(approvedDeliveryMaxStepsRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(workerRuntime&&approvedDeliveryRuntimeRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await workerRuntime.recoverApprovedDeliveryRuntime(decodeURIComponent(approvedDeliveryRuntimeRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(workerRuntime&&approvedDeliveryHandoffRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await workerRuntime.recoverApprovedDeliveryHandoff(decodeURIComponent(approvedDeliveryHandoffRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(workerRuntime&&approvedDeliveryHandoffRuntimeRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await workerRuntime.recoverApprovedDeliveryHandoffRuntime(decodeURIComponent(approvedDeliveryHandoffRuntimeRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(selfDevelopment&&divergedApprovedDeliveryIntegrationRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverDivergedApprovedDeliveryIntegration(decodeURIComponent(divergedApprovedDeliveryIntegrationRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(selfDevelopment&&approvalContractDeliveryRuntimeRecovery&&request.method==="POST"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverApprovedContractDeliveryRuntime(decodeURIComponent(approvalContractDeliveryRuntimeRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if (
          selfDevelopment &&
          selfDevelopmentMatch &&
          request.method === "GET" &&
          !selfDevelopmentMatch[2]
        ) {
          await ready();
          sendJson(
            response,
            200,
            await selfDevelopment.get(
              decodeURIComponent(selfDevelopmentMatch[1]),
            ),
          );
          return;
        }
        if (
          selfDevelopment &&
          selfDevelopmentMatch &&
          request.method === "POST" &&
          selfDevelopmentMatch[2]
        ) {
          await ready();
          sendJson(
            response,
            200,
            await selfDevelopment.repair(
              decodeURIComponent(selfDevelopmentMatch[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentReviewRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-review$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentReviewRecovery &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.recoverReview(
              decodeURIComponent(selfDevelopmentReviewRecovery[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentDiscoveryReplan = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/replan-discovery-only$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentDiscoveryReplan &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.replanDiscoveryOnly(
              decodeURIComponent(selfDevelopmentDiscoveryReplan[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentPlanRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-implementation-plan$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentPlanRecovery &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.recoverImplementationPlan(
              decodeURIComponent(selfDevelopmentPlanRecovery[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentFocusedTestRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-focused-test-evidence$/,
        );
        const selfDevelopmentSchemaRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-implementation-schema$/,
        );
        const selfDevelopmentFocusedTestSchemaRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-focused-test-schema$/);
        const selfDevelopmentStaleBaseRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-stale-base-patch-conflict$/,
        );
        const selfDevelopmentHandsContextRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-hands-commit-mismatch$/);
        const selfDevelopmentHandsDirtyRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-hands-working-tree-dirty$/);
        const selfDevelopmentWorkspaceAttestation = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/attest-workspace$/);
        const failedLocalReadRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-failed-local-read$/);
        const planningScopeRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-planning-scope-recovery|recover-planning-scope)$/);
        const executionScopeRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-execution-scope-recovery|recover-execution-scope)$/);
        const fullTestScopeRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-full-test-scope-recovery|recover-full-test-scope)$/);
        const failedFullTestRetry=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-failed-full-test-retry|recover-failed-full-test-retry)$/);
        const reviewRemediation=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-review-remediation|recover-review-remediation)$/);
        const rejectedReviewPlanContinuation=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-rejected-review-plan-continuation|recover-rejected-review-plan-continuation)$/);
        const sourceBoundReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-source-bound-review-replan|recover-source-bound-review-replan)$/);
        const evidenceBoundReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-evidence-bound-review-replan|recover-evidence-bound-review-replan)$/);
        const implementationContentReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-implementation-content-review-replan|recover-implementation-content-review-replan)$/);
        const sourceLiteralReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-source-literal-review-replan|recover-source-literal-review-replan)$/);
        const observableLinkageReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-observable-linkage-review-replan|recover-observable-linkage-review-replan)$/);
        const semanticEvidenceReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-semantic-evidence-review-replan|recover-semantic-evidence-review-replan)$/);
        const failedSemanticReadRecovery=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-failed-semantic-read-recovery|recover-failed-semantic-read-recovery)$/);
        const testIdentityInventoryReviewReplan=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/(request-test-identity-inventory-review-replan|recover-test-identity-inventory-review-replan)$/);
        if(selfDevelopment&&testIdentityInventoryReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=testIdentityInventoryReviewReplan[2]==="request-test-identity-inventory-review-replan"?"requestTestIdentityInventoryReviewReplanApproval":"recoverTestIdentityInventoryReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(testIdentityInventoryReviewReplan[1]),input,actor));return;
        }
        if(selfDevelopment&&failedSemanticReadRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=failedSemanticReadRecovery[2]==="request-failed-semantic-read-recovery"?"requestFailedSemanticReadRecoveryApproval":"recoverFailedSemanticReadRecovery";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(failedSemanticReadRecovery[1]),input,actor));return;
        }
        if(selfDevelopment&&semanticEvidenceReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=semanticEvidenceReviewReplan[2]==="request-semantic-evidence-review-replan"?"requestSemanticEvidenceReviewReplanApproval":"recoverSemanticEvidenceReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(semanticEvidenceReviewReplan[1]),input,actor));return;
        }
        if(selfDevelopment&&observableLinkageReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=observableLinkageReviewReplan[2]==="request-observable-linkage-review-replan"?"requestObservableLinkageReviewReplanApproval":"recoverObservableLinkageReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(observableLinkageReviewReplan[1]),input,actor));return;
        }
        if(selfDevelopment&&sourceLiteralReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=sourceLiteralReviewReplan[2]==="request-source-literal-review-replan"?"requestSourceLiteralReviewReplanApproval":"recoverSourceLiteralReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(sourceLiteralReviewReplan[1]),input,actor));return;
        }
        if(selfDevelopment&&implementationContentReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=implementationContentReviewReplan[2]==="request-implementation-content-review-replan"?"requestImplementationContentReviewReplanApproval":"recoverImplementationContentReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(implementationContentReviewReplan[1]),input,actor));return;
        }
        if(selfDevelopment&&evidenceBoundReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=evidenceBoundReviewReplan[2]==="request-evidence-bound-review-replan"?"requestEvidenceBoundReviewReplanApproval":"recoverEvidenceBoundReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(evidenceBoundReviewReplan[1]),input,actor));return;
        }
        const rejectedReviewEvidence=pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/rejected-plan-evidence\/([a-f0-9-]{36})$/);
        if(rejectedReviewEvidence&&request.method==="GET"){
          // This private diagnostic is unavailable to ordinary task readers and
          // local workers. The configured administrator acts for this owner only.
          authorizeWorkerAdmin(request,config.workerAdminToken);await ready();
          const taskId=decodeURIComponent(rejectedReviewEvidence[1]);
          const task=await storage.getAutonomyTask(taskId,ownerId);
          const evidence=task&&await storage.getRejectedReviewEvidence(rejectedReviewEvidence[2],ownerId,taskId);
          if(!evidence){sendJson(response,404,{code:"rejected_review_evidence_not_found"});return;}
          response.statusCode=200;
          response.setHeader("Content-Type","application/json; charset=utf-8");
          response.setHeader("X-Content-Type-Options","nosniff");
          response.setHeader("Cache-Control","no-store");
          response.setHeader("Referrer-Policy","no-referrer");
          // JSON only; escape HTML-sensitive characters even if embedded by a
          // diagnostic client. Clients must render strings as text, never HTML.
          response.end(JSON.stringify({evidence}).replace(/[<>&\u2028\u2029]/g,char=>`\\u${char.charCodeAt(0).toString(16).padStart(4,"0")}`));return;
        }
        if(selfDevelopment&&sourceBoundReviewReplan&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=sourceBoundReviewReplan[2]==="request-source-bound-review-replan"?"requestSourceBoundReviewReplanApproval":"recoverSourceBoundReviewReplan";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(sourceBoundReviewReplan[1]),input,actor));return;
        }
        if(selfDevelopment&&rejectedReviewPlanContinuation&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=rejectedReviewPlanContinuation[2]==="request-rejected-review-plan-continuation"?"requestRejectedReviewPlanContinuationApproval":"recoverRejectedReviewPlanContinuation";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(rejectedReviewPlanContinuation[1]),input,actor));return;
        }
        if(selfDevelopment&&reviewRemediation&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=reviewRemediation[2]==="request-review-remediation"?"requestReviewRemediationApproval":"recoverReviewRemediation";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(reviewRemediation[1]),input,actor));return;
        }
        if(selfDevelopment&&failedFullTestRetry&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=failedFullTestRetry[2]==="request-failed-full-test-retry"?"requestFailedFullTestRetry":"recoverFailedFullTestRetry";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(failedFullTestRetry[1]),input,actor));return;
        }
        if(selfDevelopment&&fullTestScopeRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=fullTestScopeRecovery[2]==="request-full-test-scope-recovery"?"requestFullTestScopeRecovery":"recoverFullTestScope";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(fullTestScopeRecovery[1]),input,actor));return;
        }
        if(selfDevelopment&&executionScopeRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=executionScopeRecovery[2]==="request-execution-scope-recovery"?"requestExecutionScopeRecovery":"recoverValidatedExecutionScope";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(executionScopeRecovery[1]),input,actor));return;
        }
        if(selfDevelopment&&planningScopeRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          const method=planningScopeRecovery[2]==="request-planning-scope-recovery"?"requestPlanningScopeRecovery":"recoverPlanningScopeFailure";
          sendJson(response,200,await selfDevelopment[method](decodeURIComponent(planningScopeRecovery[1]),input,actor));return;
        }
        if(selfDevelopment&&failedLocalReadRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);
          sendJson(response,200,await selfDevelopment.recoverFailedTaskOwnedLocalRead(decodeURIComponent(failedLocalReadRecovery[1]),input,actor));return;
        }
        const selfDevelopmentRepositoryContextRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-repository-context$/);
        const selfDevelopmentPlanLifecycleRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-plan-lifecycle$/);
        const selfDevelopmentFullTestRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-full-test-failure$/);
        const selfDevelopmentTestRunnerRecovery = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-test-runner-infrastructure$/);
        const selfDevelopmentContinuationRuntimeResume = pathname.match(/^\/api\/admin\/self-development\/tasks\/([^/]+)\/resume-continuation-runtime$/);
        if(selfDevelopment&&selfDevelopmentContinuationRuntimeResume&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.resumeFullTestContinuationRuntime(decodeURIComponent(selfDevelopmentContinuationRuntimeResume[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentFullTestRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverFullTestFailure(decodeURIComponent(selfDevelopmentFullTestRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentTestRunnerRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverTestRunnerInfrastructure(decodeURIComponent(selfDevelopmentTestRunnerRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentPlanLifecycleRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverPlanLifecycle(decodeURIComponent(selfDevelopmentPlanLifecycleRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentRepositoryContextRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverRepositoryContextFailure(decodeURIComponent(selfDevelopmentRepositoryContextRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentHandsContextRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverHandsCommitMismatch(decodeURIComponent(selfDevelopmentHandsContextRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentHandsDirtyRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverHandsWorkingTreeDirty(decodeURIComponent(selfDevelopmentHandsDirtyRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(selfDevelopment&&selfDevelopmentWorkspaceAttestation&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes),actor=verifyLocalWorkerWorkspaceProof(input.workspaceProof,input.workspaceProofSignature,config.localWorkerToken);sendJson(response,200,await selfDevelopment.attestHandsWorkspace(decodeURIComponent(selfDevelopmentWorkspaceAttestation[1]),input,actor));return;
        }
        if (selfDevelopment && selfDevelopmentStaleBaseRecovery && request.method === "POST") {
          await ready();authorizeLocalWorker(request,config.localWorkerToken);
          sendJson(response,200,await selfDevelopment.recoverStaleBasePatchConflict(decodeURIComponent(selfDevelopmentStaleBaseRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));
          return;
        }
        if (selfDevelopment && selfDevelopmentSchemaRecovery && request.method === "POST") {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(response, 200, await selfDevelopment.recoverImplementationSchema(decodeURIComponent(selfDevelopmentSchemaRecovery[1]), await readJsonBody(request, config.maxBodyBytes)));
          return;
        }
        if(selfDevelopment&&selfDevelopmentFocusedTestSchemaRecovery&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await selfDevelopment.recoverFocusedTestSchema(decodeURIComponent(selfDevelopmentFocusedTestSchemaRecovery[1]),await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if (
          selfDevelopment &&
          selfDevelopmentFocusedTestRecovery &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.recoverFocusedTestEvidence(
              decodeURIComponent(selfDevelopmentFocusedTestRecovery[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentCreateConflictRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-create-conflict$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentCreateConflictRecovery &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.recoverCreateConflict(
              decodeURIComponent(selfDevelopmentCreateConflictRecovery[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentCreateConflictBudgetRecovery = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-create-conflict-budget$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentCreateConflictBudgetRecovery &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.recoverCreateConflictBudget(
              decodeURIComponent(
                selfDevelopmentCreateConflictBudgetRecovery[1],
              ),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentCommitSupersession = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/supersede-commit$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentCommitSupersession &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.supersedeCommit(
              decodeURIComponent(selfDevelopmentCommitSupersession[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentDeliveryAttestation = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/attest-delivery$/,
        );
        if (
          selfDevelopment &&
          selfDevelopmentDeliveryAttestation &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await selfDevelopment.attestDelivery(
              decodeURIComponent(selfDevelopmentDeliveryAttestation[1]),
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        const selfDevelopmentExpiryMatch = pathname.match(
          /^\/api\/admin\/self-development\/tasks\/([^/]+)\/recover-post-attestation-expiry$/,
        );
        if (
          selfDevelopmentExpiryRecovery &&
          selfDevelopmentExpiryMatch &&
          request.method === "POST"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendJson(
            response,
            200,
            await selfDevelopmentExpiryRecovery.recover({
              ...input,
              taskId: decodeURIComponent(selfDevelopmentExpiryMatch[1]),
            }),
          );
          return;
        }
        if (
          workerRuntime &&
          request.method === "GET" &&
          pathname === "/api/autonomy/tasks"
        ) {
          await ready();
          sendJson(response, 200, {
            tasks: await workerRuntime.list({
              status: url.searchParams.get("status") || undefined,
              limit: validateListLimit(url.searchParams.get("limit"), 50, 100),
            }),
          });
          return;
        }
        if (
          workerRuntime &&
          request.method === "POST" &&
          pathname === "/api/autonomy/tasks"
        ) {
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendJson(response, 201, { task: await workerRuntime.create(input) });
          return;
        }
        const autonomyMatch = pathname.match(
          /^\/api\/autonomy\/tasks\/([^/]+)(?:\/(pause|resume|cancel))?$/,
        );
        if (
          workerRuntime &&
          autonomyMatch &&
          request.method === "GET" &&
          !autonomyMatch[2]
        ) {
          await ready();
          const task = await workerRuntime.get(
            decodeURIComponent(autonomyMatch[1]),
          );
          if (!task) {
            sendJson(response, 404, { error: "Task not found" });
            return;
          }
          sendJson(response, 200, {
            task,
            steps: await workerRuntime.steps(task.id),
          });
          return;
        }
        if (
          workerRuntime &&
          autonomyMatch &&
          request.method === "POST" &&
          autonomyMatch[2]
        ) {
          await ready();
          sendJson(response, 200, {
            task: await workerRuntime.control(
              decodeURIComponent(autonomyMatch[1]),
              autonomyMatch[2],
            ),
          });
          return;
        }
        if (
          workerRuntime &&
          request.method === "POST" &&
          pathname === "/api/autonomy/worker/tick"
        ) {
          await ready();
          const input = await readJsonBody(request, config.maxBodyBytes);
          sendJson(response, 200, await workerRuntime.tick(input));
          return;
        }
        const taskTickMatch = pathname.match(
          /^\/api\/autonomy\/worker\/tasks\/([^/]+)\/tick$/,
        );
        if (workerRuntime && request.method === "POST" && taskTickMatch) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          const input = await readJsonBody(request, config.maxBodyBytes);
          if(connectedPreview&&!await connectedTaskAllowed(storage,ownerId,await storage.getAutonomyTask(decodeURIComponent(taskTickMatch[1]),ownerId)))throw connectedExecutionDenied();
          sendJson(
            response,
            200,
            await workerRuntime.tickTask(
              decodeURIComponent(taskTickMatch[1]),
              input,
            ),
          );
          return;
        }
        const migrationMatch = pathname.match(
          /^\/api\/admin\/worker-tasks\/([^/]+)\/migration$/,
        );
        if (
          taskMigration &&
          migrationMatch &&
          ["GET", "POST"].includes(request.method)
        ) {
          await ready();
          const actor = authorizeWorkerAdmin(request, config.workerAdminToken);
          const taskId = decodeURIComponent(migrationMatch[1]);
          if (request.method === "GET") {
            sendJson(response, 200, {
              task: await taskMigration.inspect(taskId),
            });
            return;
          }
          const input = await readJsonBody(request, config.maxBodyBytes);
          if (input.taskId !== taskId) {
            sendJson(response, 409, {
              error: "Task ID does not match route.",
              code: "task_state_mismatch",
            });
            return;
          }
          sendJson(response, 200, await taskMigration.migrate(input, actor));
          return;
        }
        const handoffClaim = pathname === "/api/admin/worker/handoff/claim";
        const executionHeartbeat=pathname.match(/^\/api\/admin\/worker\/execution-attempts\/([^/]+)\/heartbeat$/);
        if(executionTruth&&executionHeartbeat&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes);if(connectedPreview&&!await connectedTaskAllowed(storage,ownerId,await storage.getAutonomyTask(input.taskId,ownerId)))throw connectedExecutionDenied();if(input.id&&input.id!==decodeURIComponent(executionHeartbeat[1])){sendJson(response,409,{error:"Execution attempt ID does not match route.",code:"execution_attempt_stale"});return;}try{sendJson(response,200,{attempt:await executionTruth.heartbeat({...input,id:decodeURIComponent(executionHeartbeat[1])},{phase:input.phase||null,executorStarted:input.executorStarted===true,progress:input.progress===true})});}catch(error){if(error?.code==="execution_attempt_stale"){sendJson(response,409,{error:error.message,code:error.code});return;}throw error;}return;
        }
        const codingProgress = pathname.match(/^\/api\/admin\/coding-jobs\/([^/]+)\/progress$/);
        if (codingExecutor && codingProgress && request.method === "POST") {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          if(connectedPreview&&!await connectedTaskAllowed(storage,ownerId,await storage.getAutonomyTask(decodeURIComponent(codingProgress[1]),ownerId)))throw connectedExecutionDenied();
          sendJson(response, 200, await codingExecutor.progress(decodeURIComponent(codingProgress[1]), await readJsonBody(request, config.maxBodyBytes)));
          return;
        }
        const browserExecution=pathname.match(/^\/api\/admin\/web-browser\/tasks\/([^/]+)\/execute$/);
        if(browserTaskService&&browserExecution&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes),taskId=decodeURIComponent(browserExecution[1]);
          if(!/^web_[a-f0-9]{32}$/.test(taskId)||typeof input.workerId!=="string"||!input.workerId.trim()||!Number.isInteger(input.expectedVersion)){sendJson(response,400,{error:"The browser execution binding is invalid.",code:"browser_task_invalid"});return;}
          const result=await browserTaskService.executeTask(taskId,{coordinatorId:input.workerId,expectedVersion:input.expectedVersion});sendJson(response,200,{task:result.task,result:result.result,idempotent:result.idempotent===true});return;
        }
        const researchExecution=pathname.match(/^\/api\/admin\/web-research\/tasks\/([^/]+)\/execute$/);
        if(durableResearchTaskService&&researchExecution&&request.method==="POST"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes),taskId=decodeURIComponent(researchExecution[1]);
          if(!/^web_[a-f0-9]{32}$/.test(taskId)||typeof input.workerId!=="string"||!input.workerId.trim()||!Number.isInteger(input.expectedVersion)){sendJson(response,400,{error:"The durable research execution binding is invalid.",code:"web_research_task_invalid"});return;}
          const result=await durableResearchTaskService.executeTask(taskId,{coordinatorId:input.workerId,expectedVersion:input.expectedVersion});sendJson(response,200,{task:result.task,result:result.result,idempotent:result.idempotent===true});return;
        }
        if (
          autoDispatch &&
          request.method === "POST" &&
          pathname === "/api/admin/worker/auto-dispatch/next"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          const dispatch=await autoDispatch.next(await readJsonBody(request,config.maxBodyBytes));
          sendJson(response,200,{...dispatch,channelPolling:connectedPreview?[]:["whatsapp","social","social_media",...(config.sharpCutsWhatsApp.configured?["sharp_cuts_whatsapp"]:[])]});
          return;
        }
        const handoffMatch = pathname.match(
          /^\/api\/admin\/worker\/handoff\/([^/]+)(?:\/(complete|fail))?$/,
        );
        if (
          localWorkerHandoff &&
          request.method === "POST" &&
          (handoffClaim || handoffMatch)
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          const input = await readJsonBody(request, config.maxBodyBytes);
          const result = handoffClaim
            ? await localWorkerHandoff.claim(input)
            : handoffMatch[2] === "complete"
              ? await localWorkerHandoff.complete(
                  decodeURIComponent(handoffMatch[1]),
                  input,
                )
              : handoffMatch[2] === "fail"
                ? await localWorkerHandoff.fail(
                    decodeURIComponent(handoffMatch[1]),
                    input,
                  )
                : null;
          if (!result) {
            sendJson(response, 404, { error: "Handoff route not found." });
            return;
          }
          sendJson(response, 200, result);
          return;
        }
        if (
          localWorkerHandoff &&
          request.method === "GET" &&
          handoffMatch &&
          !handoffMatch[2]
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await localWorkerHandoff.inspect(
              decodeURIComponent(handoffMatch[1]),
              url.searchParams.get("taskId"),
            ),
          );
          return;
        }
        if (
          githubWriteAttestation &&
          request.method === "POST" &&
          pathname === "/api/admin/worker/github-write-attestation"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await githubWriteAttestation.attest(
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        if (
          postAttestationRecovery &&
          request.method === "POST" &&
          pathname === "/api/admin/worker/post-attestation-expiry-recovery"
        ) {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          sendJson(
            response,
            200,
            await postAttestationRecovery.recover(
              await readJsonBody(request, config.maxBodyBytes),
            ),
          );
          return;
        }
        if (request.method === "GET" && pathname === "/api/projects") {
          await ready();
          const projects = await storage.listProjects(ownerId);
          sendJson(response, 200, {
            projects: await Promise.all(
              projects.map(async (project) => ({
                ...project,
                memories: await storage.listMemories(ownerId, {
                  projectId: project.id,
                  limit: 20,
                }),
                runs: await storage.listRuns(ownerId, {
                  projectId: project.id,
                  limit: 10,
                }),
                activity: await storage.listActivity(ownerId, {
                  projectId: project.id,
                  limit: 10,
                }),
              })),
            ),
          });
          return;
        }
        if (request.method === "GET" && pathname === "/api/runs") {
          await ready();
          sendJson(response, 200, {
            runs: await storage.listRuns(ownerId, {
              projectId: url.searchParams.get("projectId") || undefined,
              limit: validateListLimit(url.searchParams.get("limit"), 50, 100),
            }),
          });
          return;
        }
        if (request.method === "GET" && pathname === "/api/activity") {
          await ready();
          sendJson(response, 200, {
            activity: await storage.listActivity(ownerId, {
              projectId: url.searchParams.get("projectId") || undefined,
              runId: url.searchParams.get("runId") || undefined,
              limit: validateListLimit(url.searchParams.get("limit"), 100, 200),
            }),
          });
          return;
        }
        if (request.method === "GET" && pathname === "/api/approvals") {
          await ready();
          sendJson(response, 200, {
            approvals: await storage.listApprovals(ownerId, {
              status: url.searchParams.get("status") || undefined,
              conversationId: url.searchParams.get("conversationId") || undefined,
              limit: validateListLimit(url.searchParams.get("limit"), 50, 100),
            }),
          });
          return;
        }
        const approvalMatch = pathname.match(
          /^\/api\/approvals\/([^/]+)\/decision$/,
        );
        if (approvalMatch && request.method === "POST") {
          await ready();
          const decision = validateApprovalDecision(
            await readJsonBody(request, config.maxBodyBytes),
          );
          if(connectedPreview){
            const pending=await storage.getApproval(decodeURIComponent(approvalMatch[1]),ownerId);
            const parent=pending?.tool==='coding_job_create'?await storage.getAutonomyTask(pending.arguments?.parentTaskId,ownerId):null;
            if(!isFreshCodingParent(parent)&&!isWelcomeTestApproval(pending,ownerId))throw connectedExecutionDenied();
          }
          const approval = await storage.decideApproval(
            decodeURIComponent(approvalMatch[1]),
            ownerId,
            decision,
          );
          if (!approval) {
            sendJson(response, 404, { error: "Pending approval not found" });
            return;
          }
          const linkedApprovalRuns = typeof storage.listRunsForApproval === "function"
            ? await storage.listRunsForApproval(ownerId, approval.id)
            : [];
          if (approval.runId && !linkedApprovalRuns.some((run) => run.id === approval.runId)) {
            const primaryRun = await storage.getRun(approval.runId, ownerId);
            if (primaryRun) linkedApprovalRuns.push(primaryRun);
          }
          const reconcileApprovalRuns = async (patch, primaryResult) => {
            for (const run of linkedApprovalRuns) {
              await storage.updateRun(run.id, ownerId, {
                ...patch,
                ...(run.id === approval.runId && primaryResult !== undefined
                  ? { result: primaryResult }
                  : { result: { ...(run.result || {}), approvalId: approval.id, approvalDecision: decision } }),
              });
            }
          };
          await storage.appendActivity({
            ownerId,
            projectId: approval.projectId,
            runId: approval.runId,
            action: `approval_${decision}`,
            tool: approval.tool,
            status: decision,
            summary: `Owner ${decision} ${approval.tool}.`,
          });
          if (typeof toolRegistry.handleApprovalDecision === "function") await toolRegistry.handleApprovalDecision(approval.tool, approval, decision);
          let execution;
          const codingParent = approval.tool === "coding_job_create" && typeof approval.arguments?.parentTaskId === "string"
            ? await storage.getAutonomyTask(approval.arguments.parentTaskId, ownerId)
            : null;
          const autonomyTask =
            workerRuntime && approval.runId && approval.tool !== "coding_job_create"
              ? await workerRuntime.get(approval.runId)
              : null;
          if(["self_development_escalated_repair","self_development_planning_scope_recovery","self_development_execution_scope_recovery","self_development_full_test_scope_recovery","self_development_failed_full_test_retry","self_development_review_remediation","self_development_rejected_review_plan_continuation","self_development_source_bound_review_replan","self_development_evidence_bound_review_replan","self_development_implementation_content_review_replan","self_development_source_literal_review_replan","self_development_observable_linkage_review_replan","self_development_semantic_evidence_review_replan","self_development_failed_semantic_read_recovery","self_development_test_identity_inventory_review_replan"].includes(approval.tool)){
            execution={authorized:decision==="approved",approvalId:approval.id};
          } else if (autonomyTask) {
            execution =
              decision === "approved"
                ? await workerRuntime.resumeApproval(autonomyTask.id, approval)
                : await workerRuntime.control(autonomyTask.id, "cancel");
          } else if (decision === "approved") {
            try {
              execution = await toolRegistry.execute(
                approval.tool,
                approval.arguments,
                {
                  approvalId: approval.id,
                  runId: approval.runId,
                  projectId: approval.projectId,
                },
              );
              await storage.appendActivity({
                ownerId,
                projectId: approval.projectId,
                runId: approval.runId,
                action: "approved_action_completed",
                tool: approval.tool,
                status: "completed",
                summary: `Approved ${approval.tool} action completed.`,
              });
              await reconcileApprovalRuns({ status: "completed", completedAt: new Date().toISOString() }, execution);
              if(codingParent&&execution?.task?.id){const delegated=await storage.updateAutonomyTask(codingParent.id,ownerId,{status:"completed",currentPhase:"delegated_coding",completedAt:new Date().toISOString(),blockedReason:null,errorCode:null,approvalState:codingParent.approvalState?{...codingParent.approvalState,approved:true}:null,metadata:{...codingParent.metadata,delegatedTaskId:execution.task.id}},codingParent.stateVersion);if(!delegated)throw Object.assign(new Error("Coding parent changed before delegated child binding completed."),{code:"coding_parent_transition_conflict"});}
            } catch (error) {
              if (codingParent) {
                const failureCode = /^[a-z0-9_:-]{1,80}$/.test(String(error?.code || "")) ? String(error.code) : "approved_action_failed";
                await storage.updateAutonomyTask(codingParent.id, ownerId, {
                  status: "failed",
                  currentPhase: "approval",
                  errorCode: failureCode,
                  blockedReason: "Approved coding action failed safely.",
                  completedAt: new Date().toISOString(),
                  approvalState: { ...codingParent.approvalState, approved: true, failureCode },
                }, codingParent.stateVersion);
              }
              await storage.appendActivity({
                ownerId,
                projectId: approval.projectId,
                runId: approval.runId,
                action: "approved_action_failed",
                tool: approval.tool,
                status: "failed",
                summary: `Approved ${approval.tool} action failed safely.`,
              });
              await reconcileApprovalRuns({ status: "failed", error: "Approved action failed.", completedAt: new Date().toISOString() });
              throw error;
            }
          } else {
            if(codingParent&&!codingParent.leaseOwner&&!codingParent.leaseToken)await workerRuntime.control(codingParent.id,"cancel");
            await reconcileApprovalRuns({ status: "cancelled", error: "Owner rejected the requested action.", completedAt: new Date().toISOString() });
          }
          sendJson(response, 200, {
            approval,
            ...(execution !== undefined ? { execution } : {}),
          });
          return;
        }

        const conversationMatch = pathname.match(
          /^\/api\/conversations\/([^/]+)\/messages$/,
        );
        if (conversationMatch && request.method === "GET") {
          await ready();
          const limit = validateListLimit(
            url.searchParams.get("limit"),
            100,
            100,
          );
          const offset = validateListOffset(url.searchParams.get("offset"));
          const messages = await storage.listMessages(
            decodeURIComponent(conversationMatch[1]),
            ownerId,
            { limit, offset },
          );
          const conversationId = decodeURIComponent(conversationMatch[1]);
          const deliveryEvents = await storage.listConversationEvents(conversationId, ownerId, { limit: 256 });
          const deliveryByMessage = new Map(deliveryEvents.filter((item) => item.eventType === "assistant_output_delivery" && item.messageId).map((item) => [item.messageId, item]));
          sendJson(response, 200, {
            messages: messages.map((message) => { const delivery = deliveryByMessage.get(message.id); return delivery ? { ...message, delivery: { status: delivery.status, outputKind: delivery.metadata?.outputKind || "final", heardCompletely: delivery.metadata?.heardCompletely === true } } : message; }),
            ...(messages.length === limit
              ? { nextOffset: offset + limit }
              : {}),
          });
          return;
        }

        if(request.method==="GET"&&pathname==="/api/memory-candidates"){
          await ready();
          const status=url.searchParams.get("status")||"pending";
          if(!["pending","accepted","rejected","superseded"].includes(status))throw new ValidationError("status is invalid.");
          sendJson(response,200,{candidates:await storage.listMemoryCandidates(ownerId,{status,projectId:url.searchParams.get("projectId")||undefined,sourceTaskId:url.searchParams.get("sourceTaskId")||undefined,limit:validateListLimit(url.searchParams.get("limit"),100,200)})});
          return;
        }
        if(request.method==="POST"&&pathname==="/api/projects"){
          await ready();if(!projectService)throw new ValidationError("Project creation is unavailable.");
          const input=await readJsonBody(request,config.maxBodyBytes);
          if(typeof input.name!=="string"||!input.name.trim()||input.name.length>120||input.id!==undefined&&(typeof input.id!=="string"||input.id.length>80)||input.description!==undefined&&(typeof input.description!=="string"||input.description.length>1000))throw new ValidationError("Project input is invalid.");
          sendJson(response,201,await projectService.create(input));return;
        }
        if(request.method==="GET"&&pathname==="/api/project-discovery/catalog"){
          await ready();if(!projectDiscovery)throw new ValidationError("Project discovery is unavailable.");sendJson(response,200,await projectDiscovery.catalog());return;
        }
        if(request.method==="POST"&&pathname==="/api/integrations/vercel/oauth/start"){
          await ready();const started=await vercelAccountIntegration.start(),secure=new URL(config.projectDiscovery.vercelIntegration.redirectUri).protocol==="https:";response.setHeader("Set-Cookie",vercelAccountCookie(started.session,{secure}));sendJson(response,200,{authorizationUrl:started.authorizationUrl,expiresAt:started.expiresAt});return;
        }
        if(request.method==="GET"&&pathname==="/api/integrations/vercel/oauth/callback"){
          await ready();if(url.searchParams.get("error"))throw new VercelAccountIntegrationError("Vercel account authorization was not completed.",{code:"vercel_oauth_denied",statusCode:400,category:"authorization"});await vercelAccountIntegration.complete({code:url.searchParams.get("code"),state:url.searchParams.get("state"),session:cookieValue(request,VERCEL_ACCOUNT_COOKIE),teamId:url.searchParams.get("teamId"),configurationId:url.searchParams.get("configurationId")});const secure=new URL(config.projectDiscovery.vercelIntegration.redirectUri).protocol==="https:";response.statusCode=302;response.setHeader("Location","/#projects");response.setHeader("Set-Cookie",vercelAccountCookie("",{secure,clear:true}));response.setHeader("Cache-Control","no-store");response.setHeader("Referrer-Policy","no-referrer");response.end();return;
        }
        if(request.method==="DELETE"&&pathname==="/api/integrations/vercel"){
          await ready();sendJson(response,200,await vercelAccountIntegration.disconnect());return;
        }
        if(request.method==="POST"&&pathname==="/api/project-discovery/inspect"){
          await ready();if(!projectDiscovery)throw new ValidationError("Project discovery is unavailable.");sendJson(response,200,await projectDiscovery.inspect(await readJsonBody(request,config.maxBodyBytes)));return;
        }
        if(request.method==="POST"&&pathname==="/api/project-discovery/import"){
          await ready();if(!projectDiscovery)throw new ValidationError("Project discovery is unavailable.");sendJson(response,201,await projectDiscovery.importProject(await readJsonBody(request,config.maxBodyBytes)));return;
        }
        const projectOnboardingMatch=pathname.match(/^\/api\/projects\/([^/]+)\/onboarding$/);
        if(projectOnboardingMatch&&request.method==="GET"){
          await ready();const result=await projectOnboarding?.summary(decodeURIComponent(projectOnboardingMatch[1]));sendJson(response,result?200:404,result||{error:"Project not found"});return;
        }
        const projectKnowledgeMatch=pathname.match(/^\/api\/projects\/([^/]+)\/knowledge-candidates$/);
        if(projectKnowledgeMatch&&request.method==="POST"){
          await ready();const input=await readJsonBody(request,config.maxBodyBytes),result=await projectOnboarding?.proposeKnowledge({...input,projectId:decodeURIComponent(projectKnowledgeMatch[1])});sendJson(response,result?201:404,result||{error:"Project onboarding is unavailable"});return;
        }
        const projectDocumentMatch=pathname.match(/^\/api\/projects\/([^/]+)\/documents$/);
        if(projectDocumentMatch&&request.method==="POST"){
          await ready();const upload=await readMultipartUpload(request,{maxFileBytes:PROJECT_DOCUMENT_LIMITS.maxFileBytes});const result=await projectOnboarding?.ingestDocument({projectId:decodeURIComponent(projectDocumentMatch[1]),file:upload.file});sendJson(response,result?201:404,result||{error:"Project onboarding is unavailable"});return;
        }
        const projectUrlMatch=pathname.match(/^\/api\/projects\/([^/]+)\/url-ingestions$/);
        if(projectUrlMatch&&request.method==="POST"){
          await ready();const input=await readJsonBody(request,config.maxBodyBytes),result=await projectOnboarding?.ingestUrl({projectId:decodeURIComponent(projectUrlMatch[1]),url:input.url,label:input.label});sendJson(response,result?201:404,result||{error:"Project onboarding is unavailable"});return;
        }
        const projectSourcesMatch=pathname.match(/^\/api\/projects\/([^/]+)\/sources$/);
        if(projectSourcesMatch&&request.method==="POST"){
          await ready();const input=await readJsonBody(request,config.maxBodyBytes),result=await projectOnboarding?.registerSource({...input,projectId:decodeURIComponent(projectSourcesMatch[1])});sendJson(response,result?201:404,result||{error:"Project onboarding is unavailable"});return;
        }
        const projectSourceRevokeMatch=pathname.match(/^\/api\/project-sources\/([^/]+)\/revoke$/);
        if(projectSourceRevokeMatch&&request.method==="POST"){
          await ready();const source=await projectOnboarding?.revokeSource(decodeURIComponent(projectSourceRevokeMatch[1]));sendJson(response,source?200:404,source?{source}:{error:"Project source not found"});return;
        }
        const projectAutomationMatch=pathname.match(/^\/api\/projects\/([^/]+)\/automation-controls$/);
        if(projectAutomationMatch&&request.method==="GET"){await ready();sendJson(response,200,await projectAutomationControls.current(decodeURIComponent(projectAutomationMatch[1])));return;}
        if(projectAutomationMatch&&request.method==="PATCH"){await ready();sendJson(response,200,await projectAutomationControls.update(decodeURIComponent(projectAutomationMatch[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if (request.method === "GET" && pathname === "/api/integrations/whatsapp/status") {
          await ready();
          sendJson(response, 200, await whatsappService.status());
          return;
        }
        if(pathname==='/api/business-automation/sharp-cuts/welcome-review'){
          if(!connectedPreview||!authorizeConsole){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          if(!['GET','POST'].includes(request.method)){sendJson(response,405,{error:'Method not allowed.'});return;}
          if(request.method==='POST'&&(!request.headers.origin||!sameOriginRequest(request))){sendJson(response,403,{error:'Same-origin owner review required.'});return;}
          await ready();response.setHeader('Cache-Control','no-store');
          const input=request.method==='POST'?await readJsonBody(request,16384):{};
          sendJson(response,200,await toolRegistry.execute(request.method==='POST'?'sharp_cuts_welcome_review_save':'sharp_cuts_welcome_review',input,{ownerId,projectId:'sharp-cuts-web'}));return;
        }
        if(pathname==='/api/business-automation/sharp-cuts/whatsapp/controlled-test'){
          if(!connectedPreview||!authorizeConsole||!controlledOwnerTest){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();
          if(request.method==='GET'){sendJson(response,200,await controlledOwnerTest.review());return;}
          if(request.method==='POST'){
            if(!request.headers.origin||!sameOriginRequest(request)){sendJson(response,403,{error:'Same-origin owner confirmation required.'});return;}
            sendJson(response,200,await controlledOwnerTest.submit(await readJsonBody(request,4096)));return;
          }
          sendJson(response,405,{error:'Method not allowed.'});return;
        }
        if(request.method==='GET'&&pathname==='/api/business-automation/sharp-cuts/whatsapp/controlled-test-review'){
          if(!connectedPreview||!authorizeConsole||!controlledOwnerTest){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();await controlledOwnerTest.review();
          const script=`const url='/api/business-automation/sharp-cuts/whatsapp/controlled-test';let review;const status=document.querySelector('pre'),button=document.querySelector('button');fetch(url).then(r=>r.json()).then(r=>{review=r;status.textContent=JSON.stringify(r,null,2);button.disabled=!r.canSubmit;});button.onclick=async()=>{button.disabled=true;try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recordRef:review.recordRef,replyHash:review.replyHash,confirmation:'send-one-approved-reply'})});status.textContent=JSON.stringify(await r.json(),null,2);}catch{status.textContent='Outcome unknown. Do not retry; inspect the stored provider receipt.';}};`;
          response.setHeader('Cache-Control','no-store');response.setHeader('Referrer-Policy','no-referrer');response.setHeader('Content-Type','text/html; charset=utf-8');response.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`);
          response.end(`<!doctype html><title>Sharp Cuts controlled reply</title><h1>One approved WhatsApp test reply</h1><p>This sends only the displayed reply to the approved test recipient. Historical work and automatic replies remain held. Submitted does not mean delivered.</p><pre>Loading persisted draft…</pre><button disabled>Send this one approved reply</button><script>${script}</script>`);return;
        }
        if(pathname==='/api/business-automation/sharp-cuts/whatsapp/customer-lookup'){
          if(!connectedPreview||!authorizeConsole||!sharpCutsWhatsAppService||!freshaOperations){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          if(request.method!=='POST'||!request.headers.origin||!sameOriginRequest(request)){sendJson(response,403,{error:'Same-origin owner request required.'});return;}
          await ready();const input=await readJsonBody(request,1024);response.setHeader('Cache-Control','no-store');
          const source=await sharpCutsWhatsAppService.customerLookupSource(input.recordRef);
          const job=await freshaOperations.customerLookup(source);sendJson(response,200,{id:job.id,status:job.status,result:job.result,readOnly:true,bookingAccessGranted:false});return;
        }
        if(pathname==='/api/business-automation/sharp-cuts/whatsapp/intake-review'){
          if(!connectedPreview||!authorizeConsole||!sharpCutsWhatsAppService){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          if(request.method!=='GET'){sendJson(response,405,{error:'This incident review is read-only.'});return;}
          await ready();response.setHeader('Cache-Control','no-store');response.setHeader('Referrer-Policy','no-referrer');
          const options={offset:Number(url.searchParams.get('offset')||0),limit:Number(url.searchParams.get('limit')||100)};if(url.searchParams.has('since'))options.since=url.searchParams.get('since');
          const [review,configuration]=await Promise.all([sharpCutsWhatsAppService.intakeReview(options),sharpCutsWhatsAppService.status()]);
          sendJson(response,200,{...review,configuration,dispatchHold:'connected_preview_recovery_hold'});return;
        }
        if(request.method==='GET'&&pathname==='/api/business-automation/sharp-cuts/whatsapp/delivery-review'){
          if(!connectedPreview||!authorizeConsole){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();response.setHeader('Cache-Control','no-store');
          sendJson(response,200,await sharpCutsWhatsAppService.deliveryReview());return;
        }
        if(request.method==='GET'&&pathname==='/api/business-automation/sharp-cuts/whatsapp/delivery-review-page'){
          if(!connectedPreview||!authorizeConsole){sendJson(response,403,{error:'Authenticated original Preview required.'});return;}
          await ready();
          const script=`const out=document.querySelector('main');async function load(){const r=await fetch('/api/business-automation/sharp-cuts/whatsapp/delivery-review');if(!r.ok){out.textContent='Sign in to the authorised workspace to view delivery evidence.';return;}const data=await r.json();out.replaceChildren();for(const row of data.records){const card=document.createElement('article');const title=document.createElement('h2');title.textContent='Provider status: '+row.providerStatus;const owner=document.createElement('p');owner.textContent='Owner-confirmed receipt: '+(row.ownerConfirmedReceipt?'Yes — separate human confirmation':'Not recorded');const evidence=document.createElement('pre');evidence.textContent=JSON.stringify({recordRef:row.recordRef,providerMessageId:row.providerMessageId,providerEvidence:row.providerEvidence,reconciliation:row.reconciliation,updatedAt:row.updatedAt},null,2);card.append(title,owner,evidence);out.append(card);}if(!data.records.length)out.textContent='No outbound records in this authorised project.';}document.querySelector('button').onclick=load;load();`;
          response.setHeader('Cache-Control','no-store');response.setHeader('Referrer-Policy','no-referrer');response.setHeader('Content-Type','text/html; charset=utf-8');response.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`);
          response.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sharp Cuts delivery evidence</title><h1>Sharp Cuts WhatsApp delivery evidence</h1><p>Provider receipts and human confirmation are separate. This page cannot send messages or release the queue.</p><button>Refresh evidence</button><main>Loading…</main><script>${script}</script>`);return;
        }
        if(request.method==="GET"&&pathname==="/api/business-automation/sharp-cuts/whatsapp/status"){
          await ready();
          const status=await sharpCutsWhatsAppService.status();
          if(url.searchParams.get("verifyProvider")==="1"){
            if(!connectedPreview||!authorizeConsole){sendJson(response,403,{error:"Connected private Preview required."});return;}
            response.setHeader("Cache-Control","no-store");
            sendJson(response,200,{...status,providerAppBinding:await sharpCutsWhatsAppService.verifyProviderBinding()});return;
          }
          sendJson(response,200,status);return;
        }
        if(request.method==="GET"&&(pathname==="/api/integrations/sharp-cuts/whatsapp/webhook"||pathname==="/wa")){
          sendJson(response,200,{ok:true,service:"sharp-cuts-whatsapp-webhook"});
          return;
        }
        if(request.method==="POST"&&(pathname==="/api/integrations/sharp-cuts/whatsapp/webhook"||pathname==="/wa")){
          await ready();
          const payload=await readJsonBody(request,config.maxBodyBytes);
          const result=await sharpCutsWhatsAppService.receive(payload,{authorization:request.headers?.authorization,sourceIp:request.headers?.["x-vercel-forwarded-for"]||request.headers?.["x-forwarded-for"]});
          if(result.acknowledgedOnly){response.statusCode=200;response.setHeader("Cache-Control","no-store");response.end();return;}
          sendJson(response,200,result);
          return;
        }
        if(request.method==="GET"&&pathname==="/api/social/status"){await ready();sendJson(response,200,await socialService.status());return;}
        if(request.method==="GET"&&pathname==="/api/integrations/instagram/status"){await ready();sendJson(response,200,await instagramOAuth.status(url.searchParams.get("projectId")));return;}
        if(request.method==="POST"&&pathname==="/api/integrations/instagram/oauth/start"){await ready();const input=await readJsonBody(request,config.maxBodyBytes),started=await instagramOAuth.start(input.projectId,input.provider),policy=input.projectId==="sharp-cuts-web"?config.social.sharpCutsOAuth:config.social.oauth,secure=new URL(policy.redirectUri).protocol==="https:",path=metaOAuthCookiePath(policy.redirectUri);response.setHeader("Set-Cookie",instagramOAuthCookie(started.session,{secure,path}));sendJson(response,200,{authorizationUrl:started.authorizationUrl,expiresAt:started.expiresAt,projectId:started.projectId,provider:started.provider});return;}
        if(request.method==="GET"&&isMetaOAuthCallbackUrl(url)){await ready();if(url.searchParams.get("error"))throw new InstagramOAuthError("Meta authorization was not completed.",{code:"instagram_oauth_denied",statusCode:400,category:"authorization"});const connected=await instagramOAuth.complete({code:url.searchParams.get("code"),state:url.searchParams.get("state"),session:cookieValue(request,INSTAGRAM_OAUTH_COOKIE)}),connectionStatus=await instagramOAuth.status(connected.projectId);if(connectionStatus.connected)try{await socialService.refreshMetrics(connected.projectId);}catch(error){logger.error("Project-scoped Meta connection succeeded but the initial metrics refresh failed",{requestId,projectId:connected.projectId,code:error?.code||"social_metrics_refresh_failed"});}const policy=connected.projectId==="sharp-cuts-web"?config.social.sharpCutsOAuth:config.social.oauth,secure=new URL(policy.redirectUri).protocol==="https:",path=metaOAuthCookiePath(policy.redirectUri);response.statusCode=302;response.setHeader("Location",`/?socialProject=${encodeURIComponent(connected.projectId)}#social`);response.setHeader("Set-Cookie",instagramOAuthCookie("",{secure,clear:true,path}));response.setHeader("Cache-Control","no-store");response.setHeader("Referrer-Policy","no-referrer");response.end();return;}
        if(request.method==="POST"&&pathname==="/api/integrations/instagram/disconnect"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,await instagramOAuth.disconnect(input.projectId));return;}
        if(request.method==="GET"&&pathname==="/api/social/dashboard"){await ready();sendJson(response,200,await socialService.dashboard(url.searchParams.get("projectId")||undefined));return;}
        if(request.method==="GET"&&pathname==="/api/social/content"){await ready();sendJson(response,200,await socialService.list({projectId:url.searchParams.get("projectId")||undefined,status:url.searchParams.get("status")||undefined,limit:validateListLimit(url.searchParams.get("limit"),100,200)}));return;}
        if(request.method==="POST"&&pathname==="/api/social/content"){await ready();sendJson(response,201,await socialService.createDraft(await readJsonBody(request,config.maxBodyBytes)));return;}
        const socialContentMatch=pathname.match(/^\/api\/social\/content\/([^/]+)$/),socialReviewMatch=pathname.match(/^\/api\/social\/content\/([^/]+)\/(submit-review|request-revision)$/),socialApprovalMatch=pathname.match(/^\/api\/social\/content\/([^/]+)\/request-publication-approval$/),socialPublicationCancelMatch=pathname.match(/^\/api\/social\/publications\/([^/]+)\/cancel$/);
        if(socialContentMatch&&request.method==="GET"){await ready();sendJson(response,200,await socialService.current(decodeURIComponent(socialContentMatch[1])));return;}
        if(socialContentMatch&&request.method==="PATCH"){await ready();sendJson(response,200,await socialService.revise(decodeURIComponent(socialContentMatch[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(socialReviewMatch&&request.method==="POST"){await ready();const id=decodeURIComponent(socialReviewMatch[1]),input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,socialReviewMatch[2]==="submit-review"?await socialService.submitReview(id):await socialService.requestRevision(id,input));return;}
        if(socialApprovalMatch&&request.method==="POST"){await ready();sendJson(response,201,await socialService.requestScheduleApproval(decodeURIComponent(socialApprovalMatch[1]),await readJsonBody(request,config.maxBodyBytes)));return;}
        if(socialPublicationCancelMatch&&request.method==="POST"){await ready();sendJson(response,200,await socialService.cancelPublication(decodeURIComponent(socialPublicationCancelMatch[1])));return;}
        if(request.method==="POST"&&pathname==="/api/social/launch-batch"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);if(typeof input.projectId!=="string"||!input.projectId.trim())throw new ValidationError("projectId is required.");sendJson(response,201,await socialService.createLaunchBatch(input.projectId.trim()));return;}
        if(request.method==="POST"&&pathname==="/api/social/metrics/refresh"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);if(typeof input.projectId!=="string"||!input.projectId.trim())throw new ValidationError("projectId is required.");sendJson(response,200,await socialService.refreshMetrics(input.projectId.trim()));return;}
        if(request.method==="GET"&&pathname==="/api/social/media/dashboard"){await ready();sendJson(response,200,await mediaAutomation.dashboard(url.searchParams.get("projectId")||"sharp-cuts-web"));return;}
        if(request.method==="POST"&&pathname==="/api/social/media/request-approval"){await ready();sendJson(response,201,await mediaAutomation.requestPromotionApproval(await readJsonBody(request,config.maxBodyBytes)));return;}
        if(request.method==="POST"&&pathname==="/api/social/calendar/refresh"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,await mediaAutomation.refreshCalendar(input.projectId||"sharp-cuts-web"));return;}
        if(request.method==="POST"&&pathname==="/api/social/calendar/prepare-next"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,await mediaAutomation.prepareNextCalendarAction(input.projectId||"sharp-cuts-web"));return;}
        if(request.method==="POST"&&pathname==="/api/social/calendar/decision"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,await mediaAutomation.decideCalendarEntry(input.projectId||"sharp-cuts-web",input));return;}
        if(request.method==="POST"&&pathname==="/api/social/calendar/approve-plan"){await ready();const input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,await mediaAutomation.approveCalendarPlan(input.projectId||"sharp-cuts-web",input));return;}
        if(request.method==="GET"&&pathname==="/api/business-automation/sharp-cuts/dashboard"){await ready();sendJson(response,200,await sharpCutsAutomation.dashboard());return;}
        if(request.method==="POST"&&pathname==="/api/business-automation/sharp-cuts/retention-demo"){await ready();sendJson(response,200,await sharpCutsAutomation.runSyntheticRetentionDemo());return;}
        if(request.method==="POST"&&pathname==="/api/business-automation/sharp-cuts/campaign-dry-run"){await ready();sendJson(response,200,await sharpCutsAutomation.runSyntheticCampaignDryRun());return;}
        if(request.method==="POST"&&pathname==="/api/business-automation/sharp-cuts/operational-rehearsal"){await ready();sendJson(response,200,await sharpCutsAutomation.runOperationalRehearsal());return;}
        if(request.method==="POST"&&pathname==="/api/business-automation/sharp-cuts/email/owner-test"){await ready();sendJson(response,200,await sharpCutsAutomation.sendOwnerEmailTest());return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social/tick"){await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes);if(typeof input.workerId!=="string"||!input.workerId.trim()||input.workerId.length>200)throw new ValidationError("workerId is invalid.");sendJson(response,200,await socialService.processNext({workerId:input.workerId.trim()}));return;}
        if(request.method==="POST"&&pathname==="/api/admin/scheduler/social/tick"){await ready();authorizeSocialScheduler(request,config.socialSchedulerToken);sendJson(response,200,await socialService.processNext({workerId:"cloud-social-scheduler"}));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/assets"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,201,await mediaAutomation.registerLocalAsset(await readJsonBody(request,config.maxBodyBytes)));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/render-jobs"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,201,await mediaAutomation.createRenderJob(await readJsonBody(request,config.maxBodyBytes)));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/claim"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await mediaAutomation.claimJob(await readJsonBody(request,config.maxBodyBytes)));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/render-complete"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await mediaAutomation.completeLocalRender(await readJsonBody(request,config.maxBodyBytes)));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/promote-complete"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await mediaAutomation.completeCloudPromotion(await readJsonBody(request,config.maxBodyBytes)));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/analyse"){await ready();authorizeLocalWorker(request,config.localWorkerToken);sendJson(response,200,await footageAnalysis.analyse(await readJsonBody(request,2*1024*1024)));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/dashboard"){await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes);sendJson(response,200,await mediaAutomation.dashboard(input.projectId||"sharp-cuts-web",{includeLocalCapabilities:true}));return;}
        if(request.method==="POST"&&pathname==="/api/admin/worker/social-media/content"){await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes);const result=await socialService.dashboard(input.projectId||"sharp-cuts-web");sendJson(response,200,{content:result.content.map(item=>({id:item.id,projectId:item.projectId,title:item.title,kind:item.kind,status:item.status,plan:item.plan}))});return;}
        if (request.method === "POST" && pathname === "/api/admin/worker/whatsapp/tick") {
          await ready();
          authorizeLocalWorker(request, config.localWorkerToken);
          const input=await readJsonBody(request,config.maxBodyBytes);
          if(typeof input.workerId!=="string"||!input.workerId.trim()||input.workerId.length>200)throw new ValidationError("workerId is invalid.");
          sendJson(response,200,await whatsappService.processNext({workerId:input.workerId.trim()}));
          return;
        }
        if(request.method==="POST"&&pathname==="/api/admin/worker/sharp-cuts/whatsapp/tick"){
          await ready();authorizeLocalWorker(request,config.localWorkerToken);const input=await readJsonBody(request,config.maxBodyBytes);
          if(typeof input.workerId!=="string"||!input.workerId.trim()||input.workerId.length>200)throw new ValidationError("workerId is invalid.");
          sendJson(response,200,await sharpCutsWhatsAppService.processNext({
            workerId:input.workerId.trim(),recordRef:input.recordRef,approvedReplyHash:input.approvedReplyHash,
          }));return;
        }
        if (request.method === "POST" && pathname === "/api/integrations/whatsapp/webhook") {
          await ready();
          const form = await readFormBody(request, config.maxBodyBytes);
          assertTwilioSignature({ authToken: config.whatsapp.authToken, url: `${config.whatsapp.publicBaseUrl}api/integrations/whatsapp/webhook`, parameters: form, signature: request.headers?.["x-twilio-signature"] });
          sendJson(response, 200, await whatsappService.receive(form));
          return;
        }
        if (request.method === "POST" && pathname === "/api/integrations/whatsapp/status-callback") {
          await ready();
          const form = await readFormBody(request, config.maxBodyBytes);
          assertTwilioSignature({ authToken: config.whatsapp.authToken, url: `${config.whatsapp.publicBaseUrl}api/integrations/whatsapp/status-callback`, parameters: form, signature: request.headers?.["x-twilio-signature"] });
          sendJson(response, 200, await whatsappService.delivery(form));
          return;
        }
        const memoryCandidateDecisionMatch=pathname.match(/^\/api\/memory-candidates\/([^/]+)\/decision$/);
        if(memoryCandidateDecisionMatch&&request.method==="POST"){
          await ready();
          const input=validateMemoryCandidateDecision(await readJsonBody(request,config.maxBodyBytes));
          const result=await learningService?.reviewCandidate(decodeURIComponent(memoryCandidateDecisionMatch[1]),input);
          sendJson(response,result?200:404,result||{error:"Pending memory candidate not found"});
          return;
        }

        if (request.method === "POST" && pathname === "/api/missed-call") {
          const lead = validateMissedCallRequest(
            await readJsonBody(request, config.maxBodyBytes),
          );
          sendJson(response, 202, {
            success: true,
            message: "Missed call received",
            lead,
          });
          return;
        }

        sendJson(response, 404, { error: "Not found" });
      } catch (error) {
        if (error instanceof GmailError || error?.code?.startsWith?.("gmail_")) {
          logger.error("Nova Gmail request failed", { requestId, code: error.code, category: error.category || "validation" });
          sendJson(response, error.statusCode || 400, { error: error.message, code: error.code || "gmail_error" });
          return;
        }

        if (error instanceof WhatsAppError || error instanceof SharpCutsWhatsAppError || error?.code?.startsWith?.("whatsapp_") || error?.code?.startsWith?.("sharp_cuts_whatsapp_")) {
          logger.error("Nova WhatsApp request failed", { requestId, code: error.code, category: error.category || "validation" });
          sendJson(response, error.statusCode || 400, { error: error.message, code: error.code || "whatsapp_error", requestId });
          return;
        }
        if(['voice_owner_verification_required','voice_account_permission_required'].includes(error?.code)){sendJson(response,403,{error:error.message,code:error.code});return;}
        if(error?.code==='voice_turn_superseded'){sendJson(response,409,{error:error.message,code:error.code});return;}
        if(error instanceof InstagramOAuthError||error?.code?.startsWith?.("instagram_")){logger.error("Nova Instagram OAuth request failed",{requestId,code:error.code,category:error.category||"validation"});sendJson(response,error.statusCode||400,{error:error.message,code:error.code||"instagram_oauth_error",requestId});return;}
        if(error instanceof VercelAccountIntegrationError||error?.code?.startsWith?.("vercel_")){logger.error("Nova Vercel account connection request failed",{requestId,code:error.code,category:error.category||"validation"});sendJson(response,error.statusCode||400,{error:error.message,code:error.code||"vercel_account_integration_error",requestId});return;}
        if(error instanceof SocialError||error?.code?.startsWith?.("social_")){logger.error("Nova Social request failed",{requestId,code:error.code,category:error.category||"validation"});sendJson(response,error.statusCode||400,{error:error.message,code:error.code||"social_error",requestId});return;}
        if(error?.code?.startsWith?.("sender_")){logger.error("Sharp Cuts Sender request failed",{requestId,code:error.code,upstreamStatus:Number.isInteger(error.upstreamStatus)?error.upstreamStatus:null});sendJson(response,error.statusCode||502,{error:error.message,code:error.code,requestId});return;}
        if(error instanceof SharpCutsAutomationError||error?.code?.startsWith?.("sharp_cuts_")){logger.error("Sharp Cuts automation request failed",{requestId,code:error.code});sendJson(response,error.statusCode||400,{error:error.message,code:error.code||"sharp_cuts_automation_error",requestId});return;}
        if (error instanceof PhoneError || error instanceof OwnerContactPolicyError || error?.code?.startsWith?.("phone_") || error?.code?.startsWith?.("owner_contact_")) {
          sendJson(response, error.statusCode || 400, { error: error.message, code: error.code || "phone_error", requestId });
          return;
        }
        if (error instanceof ValidationError) {
          sendJson(response, 400, { error: error.message });
          return;
        }

        if (error instanceof StorageUnavailableError) {
          sendJson(response, 503, {
            error: "Nova's private storage is temporarily unavailable.",
          });
          return;
        }

        if (error instanceof BenchmarkValidationError) {
          sendJson(response, 400, { error: error.message });
          return;
        }
        if (error instanceof BenchmarkLockedError) {
          sendJson(response, 403, {
            error: error.message,
            code: "BENCHMARK_PAID_CALLS_LOCKED",
          });
          return;
        }
        if (error instanceof BenchmarkUnavailableError) {
          sendJson(response, 503, {
            error: error.message,
            code: "BENCHMARK_PROVIDER_UNAVAILABLE",
          });
          return;
        }
        if (error instanceof BenchmarkBudgetError) {
          sendJson(response, 402, {
            error: error.message,
            code: "BENCHMARK_BUDGET_CAP",
          });
          return;
        }
        if (error instanceof VoiceValidationError) {
          sendJson(response, 400, {
            error: error.message,
            code: "VOICE_VALIDATION",
          });
          return;
        }
        if (error instanceof VoiceUnavailableError) {
          sendJson(response, 503, {
            error: error.message,
            code: "VOICE_UNAVAILABLE",
          });
          return;
        }
        if (error instanceof VoiceTimeoutError) {
          logger.error("Nova voice provider timed out", {
            requestId,
            service: error.service,
            category: "provider_timeout_first_byte",
          });
          sendJson(response, 504, {
            error: "Voice provider timed out. Please try again.",
            code: error.code,
            category: "provider_timeout_first_byte",
          });
          return;
        }
        if (error instanceof VoiceProviderError) {
          if (error.category === "client_cancelled") {
            logger.info("Nova voice stream cancelled", {
              requestId,
              service: error.service,
              category: error.category,
              detail: error.safeDetail,
            });
            if (!response.writableEnded && !response.destroyed)
              sendJson(response, 499, {
                error: "Voice request cancelled.",
                code: error.code,
                category: error.category,
              });
            return;
          }
          logger.error("Nova voice provider failed", {
            requestId,
            service: error.service,
            upstreamStatus: error.upstreamStatus,
            category: error.category,
            providerCode: error.providerCode,
            detail: error.safeDetail,
          });
          const status = [
            "provider_timeout_first_byte",
            "provider_stream_stalled",
          ].includes(error.category)
            ? 504
            : 502;
          sendJson(response, status, {
            error:
              "Voice provider request failed. Your written conversation is safe.",
            code: error.code,
            category: error.category || "unknown",
          });
          return;
        }

        if (error instanceof TaskMigrationError) {
          sendJson(response, error.statusCode, {
            error: error.message,
            code: error.code,
          });
          return;
        }
        if (error instanceof HandoffError) {
          sendJson(response, error.statusCode, {
            error: error.message,
            code: error.code,
          });
          return;
        }
        if (error instanceof WorkerError) {
          sendJson(response, error.statusCode, {
            error: error.message,
            code: error.code,
          });
          return;
        }
        if (error instanceof SelfDevelopmentError) {
          sendJson(response, error.statusCode, {
            error: error.message,
            code: error.code,
            requestId,
            ...(error.runId ? { runId: error.runId } : {}),
            ...(error.userMessageId ? { userMessageId: error.userMessageId } : {}),
            ...(error.conversationId ? { conversationId: error.conversationId } : {}),
            ...(error.safeDiagnostics
              ? { diagnostics: error.safeDiagnostics }
              : {}),
          });
          return;
        }
        if (error instanceof DeveloperSessionSmokeError) {
          sendJson(response, error.statusCode, {
            error: error.message,
            code: error.code,
          });
          return;
        }
        if (error instanceof DeveloperWorkspaceHandoffError) {
          sendJson(response, error.statusCode, {
            error: error.message,
            code: error.code,
          });
          return;
        }
        if (error instanceof DeveloperSessionError) {
          const status = error.code === "developer_session_not_found" ? 404 : 409;
          sendJson(response, status, {
            error: error.message,
            code: error.code,
          });
          return;
        }
        if (
          error instanceof AgentStepLimitError ||
          error instanceof AgentToolCallLimitError
        ) {
          sendJson(response, 502, { error: error.message,requestId,...(error.runId?{runId:error.runId}:{}),...(error.userMessageId?{userMessageId:error.userMessageId}:{}),...(error.conversationId?{conversationId:error.conversationId}:{}) });
          return;
        }

        if(error instanceof ProjectSourceError||error instanceof ProjectDiscoveryError||error instanceof ProjectAutomationControlError){sendJson(response,error.statusCode||400,{error:error.message,code:error.code,diagnostics:error.safeDiagnostics});return;}
        if (error instanceof AgentDeadlineError) {
          sendJson(response, 504, { error: error.message,requestId,...(error.runId?{runId:error.runId}:{}),...(error.userMessageId?{userMessageId:error.userMessageId}:{}),...(error.conversationId?{conversationId:error.conversationId}:{}) });
          return;
        }
        if (error instanceof ModelCostBudgetError) {
          sendJson(response, 402, { error: error.message, code: error.code, budget: error.status,requestId,...(error.runId?{runId:error.runId}:{}),...(error.userMessageId?{userMessageId:error.userMessageId}:{}),...(error.conversationId?{conversationId:error.conversationId}:{}) });
          return;
        }
        if (error instanceof OpenAIProviderError) {
          const upstreamCode=error.safeDiagnostics?.upstreamErrorCode;
          const message=upstreamCode==="credit_balance_exhausted"||upstreamCode==="insufficient_quota"
            ? "Nova's model provider has no available API credit. Please try again after credit is restored."
            : upstreamCode==="rate_limit_exceeded"
              ? "Nova's model provider is temporarily rate limited. Please try again shortly."
              : "Nova's model provider is temporarily unavailable. Please try again.";
          logger.error("Nova model provider unavailable",{requestId,runId:error.runId,upstreamStatus:error.upstreamStatus,diagnostics:error.safeDiagnostics});
          sendJson(response, 503, { error: message, code: "MODEL_PROVIDER_UNAVAILABLE", requestId,...(error.runId?{runId:error.runId}:{}),...(error.userMessageId?{userMessageId:error.userMessageId}:{}),...(error.conversationId?{conversationId:error.conversationId}:{}) });
          return;
        }
        if (error?.name === "AbortError") {
          sendJson(response, 499, { error: "Synchronous request stopped." });
          return;
        }

        if(pathname==='/api/customer/sharp-cuts/reminder'&&typeof error?.code==='string'&&error.statusCode){sendJson(response,error.statusCode,{error:error.message,code:error.code});return;}
        if((pathname==='/api/business-automation/sharp-cuts/email-operations'||pathname==='/api/business-automation/sharp-cuts/booking-operations')&&/^[a-z_]{1,100}$/.test(error?.code||'')&&error.statusCode===409){sendJson(response,409,{error:error.code==='owner_customer_test_not_configured'?'The owner test permission is missing or expired. Review existing receipts before preparing a fresh confirmed test.':error.code,code:error.code});return;}
        if(error?.code==="connected_preview_task_held"){sendJson(response,403,{error:"This action remains held in the connected Preview.",code:error.code});return;}
        logger.error("Nova Brain request failed", {
          name: error?.name || "Error",
          code: error?.code || "INTERNAL_ERROR",
          service: error?.service,
          upstreamStatus: error?.upstreamStatus,
          requestId,
          runId: error?.runId,
          detail: error?.safeDetail,
          diagnostics: error?.safeDiagnostics,
        });
        sendJson(response, 500, { error: "Internal server error", requestId,...(error?.runId?{runId:error.runId}:{}),...(error?.userMessageId?{userMessageId:error.userMessageId}:{}),...(error?.conversationId?{conversationId:error.conversationId}:{}) });
      }
    },
  });
}

function safeRelevanceContext(value) {
  return {
    interruption: value?.interruption === true,
    awaiting_nova_reply: value?.awaiting_nova_reply === true,
    voice_session_engaged: value?.voice_session_engaged === true,
  };
}

function withinBudget(promise, milliseconds, onTimeout) {
  const budget = Number(milliseconds);
  if (!Number.isFinite(budget) || budget <= 0) return Promise.resolve(promise);
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(onTimeout()), budget);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}
