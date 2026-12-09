import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {acquireExecutorLock,lockIsStale,observeLockProcess} from '../src/booking/fresha-executor-lock.js';

test('signal permission denial preserves a same-boot lock but cannot retain an old-boot lock',async()=>{
 const denied=()=>{throw Object.assign(Error('denied'),{code:'EPERM'});};
 const observed=await observeLockProcess(630,{probe:denied,readIdentity:async()=>{throw Object.assign(Error('denied'),{code:'EACCES'});}});
 assert.equal(observed.alive,true);
 assert.equal(lockIsStale({pid:630,bootId:'previous'},{...observed,bootId:'current'}),true);
 assert.equal(lockIsStale({pid:630,bootId:'current'},{...observed,bootId:'current'}),false);
 assert.equal(lockIsStale({pid:630},{...observed,bootId:'current',bootAtMs:2000,mtimeMs:3000}),false);
 await assert.rejects(observeLockProcess(630,{probe:()=>{throw Object.assign(Error('unexpected'),{code:'EINVAL'});}}),{code:'EINVAL'});
});
test('reused PID after VM restart is stale; a live lock on this boot is not',()=>{
 const observation={alive:true,bootId:'new',startTicks:'42',bootAtMs:2000,mtimeMs:1000};
 assert.equal(lockIsStale({pid:20,bootId:'old',startTicks:'42'},observation),true);
 assert.equal(lockIsStale({pid:20,bootId:'new',startTicks:'42'},observation),false);
 assert.equal(lockIsStale({pid:20,bootId:'new',startTicks:'40'},observation),true);
 assert.equal(lockIsStale({pid:20},observation),true);
 assert.equal(lockIsStale({pid:20},{...observation,mtimeMs:3000}),false);
 assert.throws(()=>lockIsStale({pid:0},observation));
});
test('a live executor cannot acquire twice, and its release cannot remove a replacement lock',async()=>{
 const root=await mkdtemp(join(tmpdir(),'nova-executor-lock-')),path=join(root,'executor.lock');
 try{const release=await acquireExecutorLock(path);await assert.rejects(acquireExecutorLock(path),{code:'executor_already_running'});const first=await readFile(path,'utf8');await writeFile(path,JSON.stringify({...JSON.parse(first),nonce:'different-owner'}));await release();assert.notEqual(await readFile(path,'utf8'),first);}finally{await rm(root,{recursive:true,force:true});}
});
