import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {startFreshaBrowserSession} from '../src/booking/fresha-browser-session.js';
import {createFreshaConnectionWorker} from '../src/booking/fresha-connection-worker.js';
import {createLocalWorkerClient} from '../src/autonomy/local-worker-client.js';

const baseUrl='https://nova-test-project-git-codex-combine-ede5f3-hamodehshanbour-6196.vercel.app';
const transport=createLocalWorkerClient({baseUrl,novaToken:process.env.NOVA_LOCAL_WORKER_TOKEN,vercelBypassToken:process.env.VERCEL_AUTOMATION_BYPASS_SECRET,requestTimeoutMs:45000});
const client={async request(path,body){try{return await transport.request(path,body);}catch(e){e.workerPhase=path.endsWith('/complete')?'receipt':path.endsWith('/next')?'claim':'other';throw e;}}};
const session=await startFreshaBrowserSession({root:'/data/NovaBrain/FreshaExecutor',repositoryRoot:'/app',chromium,executablePath:'/usr/bin/chromium',headless:false,localOnly:false});
let workerPhase='starting';
const worker=createFreshaConnectionWorker({client,session,workerId:`fresha-cloud-${process.env.FLY_MACHINE_ID||'unbound'}`,ownerLoginMode:process.env.FRESHA_OWNER_LOGIN_ENABLED==='true',onProgress:phase=>{workerPhase=phase;}});
let busy=false,lastPoll=null,lastError=null,lastFailure=null,stopping=false,lastOperation=null,lastDurationMs=null;
const bootAt=new Date().toISOString();
// Loopback health only. Hosting probe must execute inside the machine.
const health=createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({bootAt,lastPoll,lastError,lastFailure,busy,workerPhase,pageCount:session.context.pages().length,lastOperation,lastDurationMs,capability:'bounded_fresha_executor',generalCustomerWritesEnabled:false,isolatedTestWrites:'exact_server_confirmation_required',remoteLoginEnabled:process.env.FRESHA_OWNER_LOGIN_ENABLED==='true'}));}).listen(8080,'127.0.0.1');
const timer=setInterval(async()=>{if(busy||stopping)return;busy=true;const began=Date.now();try{const result=await worker.runOnce();if(result?.operation)lastOperation=result.operation;lastPoll=new Date().toISOString();lastError=null;}catch(e){lastError='connection_check_failed';lastFailure={at:new Date().toISOString(),code:/^[a-z_]{1,80}$/.test(e.code||'')?e.code:e.name==='TimeoutError'?'timeout':'worker_failure',phase:e.workerPhase||workerPhase,browserOperation:/(?:browserContext|page|locator)\.[A-Za-z]+/.exec(e.message||'')?.[0]||null,status:Number.isInteger(e.statusCode)?e.statusCode:null};}finally{lastDurationMs=Date.now()-began;busy=false;}},15000);
async function stop(){stopping=true;clearInterval(timer);health.close();const until=Date.now()+25000;while(busy&&Date.now()<until)await new Promise(r=>setTimeout(r,250));await session.close();process.exit(0);}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
