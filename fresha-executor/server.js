import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {startFreshaBrowserSession} from '../src/booking/fresha-browser-session.js';
import {createFreshaConnectionWorker} from '../src/booking/fresha-connection-worker.js';
import {createLocalWorkerClient} from '../src/autonomy/local-worker-client.js';
import {errorAfterSuccessfulPoll} from '../src/booking/fresha-poll-health.js';

const baseUrl='https://nova-test-project-git-codex-combine-ede5f3-hamodehshanbour-6196.vercel.app';
const transport=createLocalWorkerClient({baseUrl,novaToken:process.env.NOVA_LOCAL_WORKER_TOKEN,vercelBypassToken:process.env.VERCEL_AUTOMATION_BYPASS_SECRET,requestTimeoutMs:45000});
const client={async request(path,body){try{return await transport.request(path,body);}catch(e){e.workerPhase=path.endsWith('/complete')?'receipt':path.endsWith('/next')?'claim':'other';throw e;}}};
const ownerLoginMode=process.env.FRESHA_OWNER_LOGIN_ENABLED==='true';
const session=await startFreshaBrowserSession({root:'/data/NovaBrain/FreshaExecutor',repositoryRoot:'/app',chromium,executablePath:'/usr/bin/chromium',headless:!ownerLoginMode,localOnly:false});
let workerPhase='starting';
const worker=createFreshaConnectionWorker({client,session,workerId:`fresha-cloud-${process.env.FLY_MACHINE_ID||'unbound'}`,ownerLoginMode:process.env.FRESHA_OWNER_LOGIN_ENABLED==='true',onProgress:phase=>{workerPhase=phase;}});
let busy=false,lastPoll=null,lastError=null,lastFailure=null,stopping=false,lastOperation=null,lastDurationMs=null,operationBegan=null,lastSample=null;
const status=()=>({bootAt,lastPoll,lastError,lastFailure,busy,operationAgeMs:operationBegan?Date.now()-operationBegan:0,workerPhase,pageCount:session.context.pages().length,lastOperation,lastDurationMs,capability:'bounded_fresha_executor',generalCustomerWritesEnabled:false,isolatedTestWrites:'exact_server_confirmation_required',remoteLoginEnabled:process.env.FRESHA_OWNER_LOGIN_ENABLED==='true',telemetry:session.telemetry.snapshot(),lastSample});
const bootAt=new Date().toISOString();
// Private Fly network only: no public service or IP is configured.
const health=createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.statusCode=operationBegan&&Date.now()-operationBegan>330000?503:200;res.end(JSON.stringify(status()));}).listen(8080,'0.0.0.0');
let sampling=false;const monitor=setInterval(async()=>{if(sampling)return;sampling=true;try{lastSample=await session.telemetry.sample(status());await client.request('/api/admin/worker/fresha-operations/health',{workerId:worker.workerId||`fresha-cloud-${process.env.FLY_MACHINE_ID||'unbound'}`,sample:lastSample});}catch{ /* Next sample retries monitoring only, never a calendar action. */ }finally{sampling=false;}if(operationBegan&&Date.now()-operationBegan>360000){await session.telemetry.sample({...status(),lastError:'executor_watchdog_restart'}).catch(()=>{});process.exit(1);}},60000);

let timer;async function poll(){if(busy||stopping)return;busy=true;let completedWork=false;const began=Date.now();operationBegan=began;try{const result=await worker.runOnce();completedWork=!!result?.operation;if(result?.operation){lastOperation=result.operation;lastDurationMs=Date.now()-began;}lastError=errorAfterSuccessfulPoll(lastError,result);lastPoll=new Date().toISOString();}catch(e){lastError='connection_check_failed';lastFailure={at:new Date().toISOString(),code:/^[a-z_]{1,80}$/.test(e.code||'')?e.code:e.name==='TimeoutError'?'timeout':'worker_failure',phase:e.workerPhase||workerPhase,browserOperation:/(?:browserContext|page|locator)\.[A-Za-z]+/.exec(e.message||'')?.[0]||null,status:Number.isInteger(e.statusCode)?e.statusCode:null};}finally{operationBegan=null;busy=false;if(!stopping)timer=setTimeout(poll,completedWork?250:15000);}}
timer=setTimeout(poll,1000);
async function stop(){stopping=true;clearTimeout(timer);clearInterval(monitor);health.close();const until=Date.now()+25000;while(busy&&Date.now()<until)await new Promise(r=>setTimeout(r,250));await session.close();process.exit(0);}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
