import {open,readFile,stat,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

// Persistent disks outlive VM boots. A PID alone is not process identity.
export function lockIsStale(previous,{alive,bootId,startTicks,bootAtMs,mtimeMs}){
 if(!Number.isInteger(previous.pid)||previous.pid<=0)throw Error('invalid_executor_lock');
 if(!alive)return true;
 if(previous.bootId&&bootId&&previous.bootId!==bootId)return true;
 if(previous.startTicks&&startTicks&&previous.bootId===bootId&&previous.startTicks!==startTicks)return true;
 // Safely upgrade the old numeric lock only when it predates this Linux boot.
 if(!previous.bootId&&bootAtMs&&mtimeMs<bootAtMs)return true;
 return false;
}

async function linuxIdentity(pid){
 const [bootId,processStat]=await Promise.all([readFile('/proc/sys/kernel/random/boot_id','utf8'),readFile(`/proc/${pid}/stat`,'utf8')]);
 const fields=processStat.slice(processStat.lastIndexOf(')')+2).trim().split(/\s+/);
 return{bootId:bootId.trim(),startTicks:fields[19]};
}
export async function observeLockProcess(pid,{probe=process.kill,readIdentity}={}){
 // EPERM means the PID may be alive under another UID. It is not evidence
 // that this boot owns the persisted lock, nor permission to signal it.
 try{probe(pid,0);}catch(e){if(e.code==='ESRCH')return{alive:false};if(e.code!=='EPERM')throw e;}
 if(!readIdentity)return{alive:true};
 try{return{alive:true,...await readIdentity(pid)};}catch(e){
  if(['ESRCH','ENOENT'].includes(e.code))return{alive:false};
  if(['EPERM','EACCES'].includes(e.code))return{alive:true};
  throw e;
 }
}
export async function acquireExecutorLock(path){
 const linux=process.platform==='linux',identity=linux?await linuxIdentity(process.pid):{};
 const payload=JSON.stringify({pid:process.pid,...identity,nonce:randomUUID()});
 let handle;
 try{handle=await open(path,'wx',0o600);}catch(e){
  if(e.code!=='EEXIST')throw e;
  const raw=await readFile(path,'utf8'),parsed=JSON.parse(raw),previous=typeof parsed==='number'?{pid:parsed}:parsed;
  if(!previous||!Number.isInteger(previous.pid)||previous.pid<=0)throw Error('invalid_executor_lock');
  const live=await observeLockProcess(previous.pid,{readIdentity:linux?linuxIdentity:undefined});
  const bootAtMs=linux?Number(/^btime (\d+)$/m.exec(await readFile('/proc/stat','utf8'))?.[1])*1000:0;
  if(!lockIsStale(previous,{...live,bootId:identity.bootId,bootAtMs,mtimeMs:(await stat(path)).mtimeMs}))throw Object.assign(Error('Dedicated browser is already running.'),{code:'executor_already_running'});
  if(await readFile(path,'utf8')!==raw)throw Error('executor_lock_changed');
  await rm(path);handle=await open(path,'wx',0o600);
 }
 try{await handle.writeFile(payload);}finally{await handle.close();}
 return async()=>{if(await readFile(path,'utf8').catch(()=>null)===payload)await rm(path);};
}
