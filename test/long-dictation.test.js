import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createDictationPartitioner, wav} from '../assets/dictation-pcm.js';
import {createDictationQueue,createLongDictationControl} from '../assets/long-dictation.js';
import {transcribeDictation} from '../src/voice/dictation-service.js';
import {createVoiceService} from '../src/voice/voice-service.js';
import {validateAgentRequest} from '../src/http/validation.js';
import {continuityRouteAllowed} from '../src/identity/continuity-preview.js';
import {createApi} from '../src/http/api.js';

const config = {voiceV2:{openAIApiKey:'test-only',sttModel:'gpt-transcribe',minDurationSeconds:.2,maxDurationSeconds:30,maxAudioBytes:2*1024*1024}};
const speech = n => Float32Array.from({length:n},(_,i)=>.2*Math.sin(i*.07));
const input = async pcm => ({audioBase64:Buffer.from(await wav(pcm).arrayBuffer()).toString('base64')});

test('reproduces observed 30.34s whole-recording rejection; dedicated dictation accepts actual 55s samples',async()=>{
  let calls=0;
  const fetchImpl=async(_url,options)=>{calls++;assert.equal(options.body.get('model'),'gpt-transcribe');return new Response(JSON.stringify({text:'مرحبا Nova, this is long dictation.'}),{headers:{'x-request-id':'synthetic-receipt'}});};
  const payload=await input(speech(55*16000));
  await assert.rejects(createVoiceService({config,fetchImpl}).transcribe({...payload,mimeType:'audio/wav',durationSeconds:30.34}),/durationSeconds must be between 0.2 and 30/);
  assert.equal(calls,0);
  const result=await transcribeDictation({...payload,durationSeconds:10000},{config,fetchImpl});
  assert.equal(result.durationSeconds,55);assert.equal(result.transcript,'مرحبا Nova, this is long dictation.');assert.equal(calls,1);
});

test('eleven-minute continuous capture partitions every sample exactly once, including final tail',async()=>{
  const parts=[];const partition=createDictationPartitioner(part=>parts.push(part));
  const block=speech(4000),count=11*60*4;
  for(let i=0;i<count;i++)partition.write(block);
  partition.write(block.subarray(0,123));partition.finish();
  assert.ok(parts.length>=12);assert.equal(partition.samples,11*60*16000+123);
  let offset=0;
  for(const part of parts){assert.equal(part.startSample,offset);assert.ok(part.durationSeconds<=55.25);const bytes=new DataView(await part.audio.arrayBuffer());assert.equal(bytes.getUint32(40,true),part.samples*2);
    for(let i=0;i<part.samples;i++)assert.equal(bytes.getInt16(44+i*2,true),Math.round(block[(offset+i)%4000]*32767));
    offset+=part.samples;
  }
  assert.equal(offset,partition.samples);
});

test('continuous worklet mixes stereo, resamples 48k and 44.1k, and flushes the last partial buffer',async()=>{
  const code=await readFile(new URL('../assets/dictation-worklet.js',import.meta.url),'utf8');
  for(const rate of [48000,44100]){
    let Processor;const output=[];
    class Base{constructor(){this.port={postMessage:value=>output.push(value)};}}
    vm.runInNewContext(code,{AudioWorkletProcessor:Base,sampleRate:rate,Float32Array,registerProcessor:(_name,value)=>Processor=value});
    const p=new Processor();const total=rate*4+64;
    for(let i=0;i<total;i+=128){const n=Math.min(128,total-i);p.process([[new Float32Array(n).fill(.6),new Float32Array(n).fill(.2)]]);}
    p.port.onmessage({data:'stop'});
    const samples=output.filter(x=>x.pcm).flatMap(x=>Array.from(x.pcm));
    assert.ok(Math.abs(samples.length-total*16000/rate)<1);assert.ok(samples.every(x=>Math.abs(x-.4)<.00001));assert.equal(output.at(-1).stopped,true);
  }
});

test('failed section retains audio, blocks later text, and retry preserves Arabic/English order and deliberate repetition',async()=>{
  const records=new Map([[0,{audio:'one'}],[1,{audio:'two'}],[2,{audio:'three'}]]),texts=['مرحبا مرحبا','English English','نهاية the end'];
  let rejectSecond=true;const calls=[],commits=[];
  const queue=createDictationQueue({load:i=>records.get(i),save:(i,p)=>records.set(i,p),transcribe:async p=>{const i=['one','two','three'].indexOf(p.audio);calls.push(i);if(i===1&&rejectSecond)throw new Error('offline');return{transcript:texts[i]};},commit:p=>commits.push(p.result.transcript)});
  await queue.add(3);assert.deepEqual(commits,[texts[0]]);assert.equal(queue.pending,2);assert.equal(records.get(1).audio,'two');assert.deepEqual(calls,[0,1]);
  rejectSecond=false;await queue.retry();await queue.retry();assert.deepEqual(commits,texts);assert.deepEqual(calls,[0,1,1,2]);assert.equal(queue.pending,0);
});

test('resume uses retained provider result without another transcription call',async()=>{
  let calls=0;const committed=[];
  const queue=createDictationQueue({load:async()=>({result:{transcript:'already transcribed'}}),save(){},transcribe(){calls++;},commit:p=>committed.push(p.result.transcript)});
  queue.restore(2,1);await queue.add(2);assert.equal(calls,0);assert.deepEqual(committed,['already transcribed']);
});

test('short final speech is padded rather than discarded; malformed and oversized audio rejected',async()=>{
  let size=0;const r=await transcribeDictation(await input(speech(1600)),{config,fetchImpl:async(_url,options)=>{size=options.body.get('file').size;return new Response('{"text":"end"}');}});
  assert.equal(r.transcript,'end');assert.equal(size,6444);
  await assert.rejects(transcribeDictation(await input(speech(61*16000)),{config}),/at most 60 seconds/);
  await assert.rejects(transcribeDictation({audioBase64:'bad'},{config}),/PCM WAV/);
});

test('provider failure is explicit, with no implicit retries',async()=>{
  let count=0;await assert.rejects(transcribeDictation(await input(speech(16000)),{config,fetchImpl:async()=>{count++;return new Response('{}',{status:429});}}),/HTTP 429/);assert.equal(count,1);
});

test('long composer messages do not expand live Voice bounds',()=>{
  assert.equal(validateAgentRequest({message:'ع'.repeat(20000),context:{composerDictation:true}}).message.length,20000);
  assert.throws(()=>validateAgentRequest({message:'x'.repeat(4001),context:{voice:true,composerDictation:true}}));
  assert.throws(()=>validateAgentRequest({message:'x'.repeat(60001),context:{composerDictation:true}}));
  assert.equal(continuityRouteAllowed('/api/composer/dictation','POST',{connected:true}),true);
  assert.equal(continuityRouteAllowed('/api/composer/dictation','POST',{connected:false}),false);
});

test('dictation route requires verified owner and same origin; never invokes speaker, Brain or database initialization',async()=>{
  const payload=JSON.stringify(await input(new Float32Array(4*16000)));
  let actor={ownerId:'owner',workspaceId:'owner',role:'owner'};let privateCalls=0;
  const app=createApi({config:{...config,allowedOrigins:[],maxBodyBytes:65536},ownerId:'owner',connectedPreview:true,continuityPreview:true,
    authorizeConsole:async()=>actor,agent:{tools:{list:()=>[]},run:()=>privateCalls++},storage:{},initialize:async()=>{privateCalls++;},speakerEngines:{recognize:()=>privateCalls++},logger:{info(){},error(){}}});
  async function run(headers){let body='';const res={setHeader(){},end(value){body=value;}};await app.handle({method:'POST',url:'/api/composer/dictation',headers,async *[Symbol.asyncIterator](){yield Buffer.from(payload);}},res);return{status:res.statusCode,body:JSON.parse(body)};}
  const headers={host:'nova.test',origin:'https://nova.test','content-type':'application/json'};
  const valid=await run(headers);assert.equal(valid.status,200);assert.equal(valid.body.durationSeconds,4);
  assert.equal((await run({...headers,origin:'https://other.test'})).status,403);
  actor={ownerId:'other',workspaceId:'other',role:'owner'};assert.equal((await run(headers)).status,403);
  actor=null;assert.equal((await run(headers)).status,403);assert.equal(privateCalls,0);
});

test('actual composer controller records beyond 3s, shows timer, preserves edits, releases mic and never submits',async()=>{
  class Target {constructor(){this.value='Existing draft';this.dataset={};this.style={};this.children=[];this.attrs={};this.listeners={};this.hidden=false;}addEventListener(n,f){this.listeners[n]=f;}setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}click(){this.listeners.click?.();}}
  const elements=new Map();const doc={querySelector(key){if(!elements.has(key))elements.set(key,new Target());return elements.get(key);}};
  const data=new Map();const indexedDB={open(){const req={};queueMicrotask(()=>{req.result={transaction(){const tx={};tx.objectStore=()=>({get:key=>run(()=>data.get(key)),put:(v,k)=>run(()=>{data.set(k,structuredClone(v));}),clear:()=>run(()=>data.clear())});function run(fn){const r={};queueMicrotask(()=>{r.result=fn();tx.oncomplete?.();});return r;}return tx;}};req.onsuccess();});return req;}};
  let node,stops=0,closed=0,submitted=0;
  class Worklet{constructor(){node=this;this.port={postMessage:()=>queueMicrotask(()=>this.port.onmessage({data:{stopped:true}}))};}disconnect(){}}
  class Context{constructor(){this.state='running';this.audioWorklet={addModule:async()=>{}};}async resume(){}createMediaStreamSource(){return{connect(){},disconnect(){}};}async close(){closed++;}}
  const track={stop(){stops++;},addEventListener(){}};
  const saved={fetch:globalThis.fetch,AudioWorkletNode:globalThis.AudioWorkletNode,indexedDB:globalThis.indexedDB};
  Object.assign(globalThis,{indexedDB,AudioWorkletNode:Worklet,fetch:async()=>new Response('{"workspaceId":"test-only"}')});
  try{
    const input=new Target(),button=new Target(),status=new Target(),waveform=new Target();
    const c=createLongDictationControl({input,button,statusTarget:status,errorTarget:new Target(),waveformTarget:waveform,documentRef:doc,dependencies:{AudioContext:Context,mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})},transcribe:async()=>({transcript:'مرحبا hello hello'})}});
    doc.querySelector('#sendButton').listeners.click=()=>submitted++;
    button.click();
    for(let i=0;i<20&&!node;i++)await new Promise(r=>setTimeout(r,1));
    assert.equal(c.getState(),'recording');
    for(let i=0;i<36;i++)node.port.onmessage({data:{pcm:speech(4000)}});
    assert.match(status.textContent,/Recording 00:09/);assert.equal(c.blocksSend(),true);
    input.value='My edited draft';await c.stopForReview();
    for(let i=0;i<50&&c.getState()==='processing';i++)await new Promise(r=>setTimeout(r,1));
    assert.equal(c.getState(),'complete');assert.equal(input.value,'My edited draft مرحبا hello hello');
    assert.equal(c.blocksSend(),false);assert.equal(submitted,0);assert.equal(stops,1);assert.equal(closed,1);assert.equal(data.get('meta').done,1);
    assert.equal(data.get('part:0').audio.size,44+9*32000);
  }finally{Object.assign(globalThis,saved);}
});
