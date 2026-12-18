import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
// Numeric operational evidence only. No URLs, tokens, customer data or DOM.
export function createFreshaTelemetry({root,clock=Date.now}){
 let rows=[],loaded=false,lastCpu=null,stages={},lastOperation=null;const file=join(root,'health-observations.json');
 const cleanMs=x=>Math.max(0,Math.min(900000,Math.round(x||0)));
 return{
  timing(name,ms){if(/^[a-z_]{1,60}$/.test(name)){const v=stages[name]||{count:0,totalMs:0,maxMs:0,lastMs:0};v.count++;v.lastMs=cleanMs(ms);v.totalMs+=v.lastMs;v.maxMs=Math.max(v.maxMs,v.lastMs);stages[name]=v;}},
  begin(operation){const started=clock();let previous=started,current='business';return{mark(name){const now=clock();this.record(current,now-previous);previous=now;current=name;return name;},record:(name,ms)=>this.timing(operation+'_'+name,ms),end:()=>{const now=clock();this.timing(operation+'_'+current,now-previous);lastOperation={operation,durationMs:cleanMs(now-started),at:new Date(now).toISOString()};}};},
  snapshot(){return{stages,lastOperation};},
  async sample(health){if(!loaded){try{rows=JSON.parse(await readFile(file,'utf8'));}catch{}loaded=true;}
   const cpu=(await readFile('/proc/stat','utf8')).split('\n')[0].trim().split(/\s+/).slice(1,9).map(Number);const total=cpu.reduce((a,b)=>a+b,0),steal=cpu[7],idle=cpu[3]+cpu[4],delta=lastCpu?total-lastCpu.total:0;
   const mem=(await readFile('/proc/meminfo','utf8'));const availableKb=Number(/MemAvailable:\s+(\d+)/.exec(mem)?.[1]||0);
   const sample={at:new Date(clock()).toISOString(),bootAt:health.bootAt,operationAgeMs:health.operationAgeMs||0,busy:health.busy,phase:health.workerPhase,error:health.lastError||null,cpuStealPercent:delta?Math.round(1000*(steal-lastCpu.steal)/delta)/10:null,cpuBusyPercent:delta?Math.round(1000*(delta-(idle-lastCpu.idle)-(steal-lastCpu.steal))/delta)/10:null,availableMemoryMb:Math.round(availableKb/1024),pageCount:health.pageCount,lastDurationMs:health.lastDurationMs};lastCpu={total,steal,idle};
   rows.push(sample);rows=rows.filter(x=>Date.parse(x.at)>clock()-48*3600000).slice(-2880);await mkdir(root,{recursive:true,mode:0o700});await writeFile(file+'.tmp',JSON.stringify(rows),{mode:0o600});await rename(file+'.tmp',file);
   return {...sample,observedSince:rows[0]?.at,observations:rows.length,stages,lastOperation};
  }
 };
}
