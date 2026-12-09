import {VoiceValidationError, VoiceUnavailableError, VoiceProviderError, VoiceTimeoutError} from './voice-service.js';

// Composer-only service. It neither verifies a speaker nor enters the agent,
// retrieves context, writes memory, or sends a chat message.
export async function transcribeDictation(input, {config, fetchImpl = fetch}) {
  if (!config.voiceV2.openAIApiKey) throw new VoiceUnavailableError('OpenAI transcription is not configured.');
  let audio = Buffer.from(String(input?.audioBase64 || ''), 'base64');
  if (audio.length < 46 || audio.length > 1_920_044 || audio.toString('ascii', 0, 4) !== 'RIFF' || audio.toString('ascii', 8, 12) !== 'WAVE' || audio.readUInt16LE(20) !== 1 || audio.readUInt16LE(22) !== 1 || audio.readUInt32LE(24) !== 16000 || audio.readUInt16LE(34) !== 16 || audio.toString('ascii', 36, 40) !== 'data' || audio.readUInt32LE(40) !== audio.length - 44 || (audio.length - 44) % 2) {
    throw new VoiceValidationError('Dictation section must be mono 16 kHz PCM WAV, at most 60 seconds.');
  }
  const durationSeconds = (audio.length - 44) / 32000;
  // Duration comes from actual samples, never the whole recording's timer.
  // Retain even a very short final word: pad audio, never discard its samples.
  if (durationSeconds < .2) {const padded = Buffer.alloc(6444); audio.copy(padded); padded.writeUInt32LE(6436,4); padded.writeUInt32LE(6400,40); audio = padded;}
  let energy = 0; for (let i = 44; i < audio.length; i += 2) energy += (audio.readInt16LE(i) / 32768) ** 2;
  if (energy / ((audio.length - 44) / 2) < .000001) return {transcript: '', durationSeconds, silence: true};
  const form = new FormData();
  form.append('model', config.voiceV2.sttModel);
  form.append('file', new Blob([audio], {type: 'audio/wav'}), 'dictation.wav');
  form.append('prompt', 'Transcribe only the speech actually audible, in its original Arabic and English, including mixed language. Preserve repetitions, names and numbers. Do not answer, translate or invent speech during silence.');
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 90_000);
  try {
    const response = await fetchImpl('https://api.openai.com/v1/audio/transcriptions', {method: 'POST', headers: {Authorization: `Bearer ${config.voiceV2.openAIApiKey}`}, body: form, signal: controller.signal});
    if (!response.ok) throw new VoiceProviderError('openai', `Dictation provider returned HTTP ${response.status}. Your recording is retained; retry this section later.`, response.status);
    const result = await response.json();
    if (typeof result.text !== 'string') throw new VoiceProviderError('openai', 'Dictation returned an unreadable result. Your audio is retained.');
    return {transcript: result.text.trim(), durationSeconds, providerRequestId: response.headers.get('x-request-id') || null};
  } catch (error) { if (controller.signal.aborted) throw new VoiceTimeoutError('Dictation'); throw error; }
  finally { clearTimeout(timeout); }
}
