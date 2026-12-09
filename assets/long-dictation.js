import {createDictationPartitioner} from './dictation-pcm.js';
import {openDictationStore} from './dictation-store.js';

export async function requestDictation(part, fetchImpl = fetch) {
  const bytes = new Uint8Array(await part.audio.arrayBuffer());
  let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const response = await fetchImpl('/api/composer/dictation', {
    method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({audioBase64: btoa(binary), recordingId: part.recordingId, index: part.index}),
    signal: AbortSignal.timeout(100_000)
  });
  let data; try { data = await response.json(); } catch { throw new Error(`Dictation response could not be read (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(data.error || `Dictation failed (HTTP ${response.status}).`);
  return data;
}

// Serial, receipt-based processing. A failed part blocks subsequent parts but
// does not stop capture. A retry never appends an already committed part twice.
export function createDictationQueue({load, save, transcribe, commit, onError = () => {}}) {
  let next = 0, count = 0, running = false, failed = false;
  async function pump() {
    if (running || failed) return;
    running = true;
    try {
      while (next < count) {
        const part = await load(next);
        if (!part) throw new Error('A recorded section is not available. Keep this tab open and download the recovery audio.');
        if (!part.result) { part.result = await transcribe(part); await save(next, part); }
        await commit(part, next + 1); next++;
      }
    } catch (error) { failed = true; onError(error); }
    finally { running = false; }
  }
  return {add(n) { count = n; return pump(); }, retry() { failed = false; return pump(); }, restore(n, done) { count = n; next = done; failed = false; }, get pending() {return count - next;}, get running() {return running;}, get failed() {return failed;}};
}

export function createLongDictationControl({input, button, statusTarget, errorTarget, waveformTarget, resizeInput, getAudioConstraints, documentRef = document, dependencies = {}}) {
  const media = dependencies.mediaDevices || navigator.mediaDevices;
  const Context = dependencies.AudioContext || globalThis.AudioContext || globalThis.webkitAudioContext;
  const supported = Boolean(media?.getUserMedia && Context && globalThis.AudioWorkletNode && globalThis.indexedDB);
  const retry = documentRef.querySelector('#dictationRetry'), download = documentRef.querySelector('#dictationDownload');
  const restore = documentRef.querySelector('#dictationRestore'), discard = documentRef.querySelector('#dictationDiscard');
  const send = documentRef.querySelector('#sendButton'), voiceMode = documentRef.querySelector('#voiceModeButton');
  let state = 'idle', store, meta, stream, context, source, node, partitioner, wake, stopped, stopping = false;
  let saveChain = Promise.resolve(), storageFailure = false, error = '', storeReady, accessGeneration = 0, textWasDictated = false;
  const volatile = new Map();
  const active = () => ['connecting', 'recording', 'processing'].includes(state);
  const duration = () => meta ? meta.samples / 16000 : 0;
  const clock = () => `${Math.floor(duration() / 60).toString().padStart(2, '0')}:${Math.floor(duration() % 60).toString().padStart(2, '0')}`;
  function render() {
    const pending = queue.pending;
    button.disabled = !supported || state === 'connecting' || state === 'processing' || Boolean(meta && state !== 'recording');
    button.dataset.voiceState = state; button.setAttribute('aria-pressed', String(state === 'recording'));
    button.setAttribute('aria-label', state === 'recording' ? 'Stop dictation and review text' : 'Record dictation');
    button.title = button.getAttribute('aria-label');
    const label = state === 'recording' ? `● Recording ${clock()} · ${pending} section(s) pending · press Stop when done`
      : state === 'connecting' ? 'Connecting microphone…'
      : state === 'processing' ? `Transcribing ${clock()} · ${pending} section(s) remaining`
      : state === 'complete' ? `Dictation ${clock()} complete · edit and press Send yourself`
      : state === 'error' ? `Recording retained · ${pending} section(s) need retry`
      : supported ? 'Record once · Arabic + English · 10 minutes or longer' : 'Long dictation requires a secure browser with AudioWorklet and site storage.';
    if (statusTarget.textContent !== label) statusTarget.textContent = label;
    errorTarget.textContent = error || (input.value.length > 60000 ? 'Your full transcript is retained. Shorten it to 60,000 characters or send it in separate messages.' : '');
    retry.hidden = !queue.failed; retry.disabled = queue.running;
    download.hidden = !meta?.count; download.disabled = state === 'recording' || state === 'connecting';
    discard.hidden = !meta; discard.disabled = active();
    if (send) send.disabled = active() || queue.pending > 0 || input.value.length > 60000;
    if (voiceMode) voiceMode.disabled = active();
    waveformTarget.dataset.voiceState = state;
  }
  function fail(e) { error = `${e.message || 'Transcription failed.'} Captured audio and completed text are retained. Use Retry; nothing has been sent.`; if (state !== 'recording') state = 'error'; render(); }
  function persist() {
    saveChain = saveChain.then(() => store.put('meta', meta)).catch(e => { storageFailure = true; fail(new Error(`Local recovery storage failed: ${e.message}`)); void stop(); });
    return saveChain;
  }
  const queue = createDictationQueue({
    load: async i => volatile.get(i) || store.get(`part:${i}`),
    save: async (i, part) => { volatile.set(i, part); await store.put(`part:${i}`, part); volatile.delete(i); },
    transcribe: dependencies.transcribe || requestDictation,
    commit: async (part, done) => {
      if (done <= meta.done) return;
      const text = part.result.transcript;
      // Append only the newly committed text; never replace edits the owner made.
      if (text) input.value += `${input.value && !/\s$/.test(input.value) ? ' ' : ''}${text}`;
      textWasDictated = true;
      input.dir = /[\u0600-\u06ff]/.test(input.value) ? 'rtl' : 'ltr'; resizeInput?.();
      meta.done = done; meta.text = input.value; await persist();
    },
    onError: fail
  });
  async function drain(retryFailed = false) {
    if (retryFailed) await queue.retry(); else await queue.add(meta.count);
    if (state !== 'recording' && state !== 'connecting') state = queue.failed || storageFailure ? 'error' : queue.pending ? 'processing' : 'complete';
    render();
  }
  storeReady = (async () => {
    const r = await fetch('/api/preview/session', {credentials: 'same-origin', cache: 'no-store'});
    if (!r.ok) throw new Error('Sign into Nova before recording.');
    const session = await r.json(); if (!session.workspaceId) throw new Error('Verified workspace is unavailable.');
    store = await openDictationStore(session.workspaceId);
    meta = await store.get('meta');
    if (meta) { queue.restore(meta.count, meta.done); restore.hidden = false; button.disabled = true; discard.hidden = false; statusTarget.textContent = 'A retained dictation is available. Restore it or discard its local audio before recording.'; }
  })().catch(e => { fail(e); button.disabled = true; });
  async function start() {
    await storeReady; if (!store || meta || active()) return;
    error = ''; storageFailure = false; state = 'connecting'; render();
    const generation = ++accessGeneration;
    try {
      // Open worklet before asking for audio. No whole-recording time limit.
      context = new Context(); await context.resume();
      await context.audioWorklet.addModule(new URL('./dictation-worklet.js', import.meta.url));
      let timer;
      try {
        stream = await Promise.race([
          media.getUserMedia({audio: getAudioConstraints?.() || {echoCancellation: true, noiseSuppression: true, autoGainControl: true}, video: false}).then(s => {if (generation !== accessGeneration) {s.getTracks().forEach(t => t.stop()); throw new Error('Microphone request expired.');} return s;}),
          new Promise((_, reject) => { timer = setTimeout(() => {accessGeneration++; reject(new Error('Microphone permission timed out.'));}, 20000); })
        ]);
      } finally {clearTimeout(timer);}
      meta = {recordingId: crypto.randomUUID(), createdAt: Date.now(), text: input.value, count: 0, done: 0, samples: 0};
      queue.restore(0, 0); await persist(); if(storageFailure) throw new Error('Recovery storage is unavailable; recording was not started.');
      partitioner = createDictationPartitioner(part => {
        const index = meta.count++;
        const record = {...part, index, recordingId: meta.recordingId}; volatile.set(index, record);
        saveChain = saveChain.then(async () => {await store.put(`part:${index}`, record); volatile.delete(index); await store.put('meta', meta);}).catch(e => {storageFailure = true; fail(e); void stop();});
        void saveChain.then(() => {if (!storageFailure) return drain();});
      });
      node = new AudioWorkletNode(context, 'nova-dictation', {numberOfOutputs: 0});
      node.port.onmessage = ({data}) => {
        if (data.stopped) {stopped?.(); return;}
        if (data.pcm) {
          partitioner.write(data.pcm); meta.samples = partitioner.samples;
          let energy = 0; for (const sample of data.pcm) energy += sample * sample;
          const level = Math.min(1, Math.sqrt(energy / data.pcm.length) * 8);
          [...waveformTarget.children].forEach((bar, i) => {bar.style.height = `${5 + level * (15 + i % 7 * 3)}px`;});
          render();
        }
      };
      source = context.createMediaStreamSource(stream); source.connect(node); state = 'recording';
      stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => {if (state === 'recording') {error = 'The microphone disconnected; captured sections are retained.'; void stop();}}));
      context.onstatechange = () => {if (state === 'recording' && context?.state !== 'running') {error = 'The browser suspended microphone capture. Captured audio is retained; recording has stopped.'; void stop();}};
      try {wake = await navigator.wakeLock?.request('screen');} catch {}
      render();
    } catch (e) {release(); state = 'error'; fail(e);}
  }
  function release() {
    source?.disconnect(); node?.disconnect(); if (node) node.port.onmessage = null;
    for (const t of stream?.getTracks() || []) t.stop();
    if (context) {context.onstatechange = null; void context.close();}
    void wake?.release(); stream = source = node = context = wake = null;
  }
  async function stop() {
    if (stopping || state !== 'recording') return false;
    stopping = true; state = 'processing'; render();
    if (node) {
      let timer;
      const flushed = await Promise.race([new Promise(resolve => {stopped = () => resolve(true); node.port.postMessage('stop');}), new Promise(resolve => {timer = setTimeout(() => resolve(false), 1500);})]);
      clearTimeout(timer); stopped = null;
      if (!flushed) error = 'Capture stopped unexpectedly; the final fraction of a second may be missing. Earlier audio is retained.';
    }
    release(); partitioner?.finish(); await saveChain; await persist(); stopping = false; await drain(); return true;
  }
  async function clear() {
    if (active()) return;
    if (!confirm('Discard this browser’s retained dictation audio? Text already in the composer stays.')) return;
    await store.clear(); volatile.clear(); meta = null; queue.restore(0, 0); state = 'idle'; error = ''; restore.hidden = true; render();
  }
  async function restoreDraft() {input.value = meta.text || ''; textWasDictated = Boolean(meta.done); resizeInput?.(); restore.hidden = true; state = 'error'; await drain();}
  async function downloadAudio() {
    const data = [];
    for (let i = 0; i < meta.count; i++) {const part = volatile.get(i) || await store.get(`part:${i}`); if (part) data.push((await part.audio.arrayBuffer()).slice(44));}
    // Concatenate PCM, not complete WAV files with repeated headers.
    const bytes = data.reduce((n, b) => n + b.byteLength, 0), header = new Uint8Array(44);
    const first = volatile.get(0) || await store.get('part:0'); header.set(new Uint8Array(await first.audio.slice(0,44).arrayBuffer()));
    const v = new DataView(header.buffer); v.setUint32(4, 36 + bytes, true); v.setUint32(40, bytes, true);
    const url = URL.createObjectURL(new Blob([header, ...data], {type: 'audio/wav'}));
    const a = documentRef.createElement('a'); a.href = url; a.download = 'nova-dictation.wav'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  button.addEventListener('click', () => {if (state === 'recording') void stop(); else void start();});
  retry.addEventListener('click', () => {error = ''; void drain(true);});
  restore.addEventListener('click', () => void restoreDraft());
  discard.addEventListener('click', () => void clear());
  download.addEventListener('click', () => void downloadAudio());
  input.addEventListener('input', () => {if (meta) {meta.text = input.value; void persist();} render();});
  globalThis.addEventListener?.('beforeunload', e => {if (active()) {e.preventDefault(); e.returnValue = '';}});
  render();
  return {controller: {supported}, getState: () => state, hasDictation: () => textWasDictated, blocksSend: () => active() || queue.pending > 0 || input.value.length > 60000, commit: () => !active(), stopForReview: stop, getLanguage: () => 'auto', setLanguage() {}, destroy() {accessGeneration++; release();}};
}
