// Continuous, non-overlapping PCM partitions. No recorder restart and no text
// suffix deduplication (which would erase intentionally repeated words).
export const DICTATION_RATE = 16000;
export function wav(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2), v = new DataView(bytes.buffer);
  const str = (i, s) => [...s].forEach((c, j) => v.setUint8(i + j, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, bytes.length - 8, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, DICTATION_RATE, true); v.setUint32(28, DICTATION_RATE * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true));
  return new Blob([bytes], {type: 'audio/wav'});
}
export function createDictationPartitioner(onChunk) {
  let pending = new Float32Array(0), offset = 0, total = 0;
  function emit(n) {
    const pcm = pending.slice(0, n);
    onChunk({audio: wav(pcm), startSample: offset, samples: n, durationSeconds: n / DICTATION_RATE});
    pending = pending.slice(n); offset += n;
  }
  return {
    write(block) {
      const joined = new Float32Array(pending.length + block.length);
      joined.set(pending); joined.set(block, pending.length); pending = joined; total += block.length;
      // Prefer an actual pause after 20s. At 55s choose the quietest 40ms in
      // the last 5s rather than clipping at an arbitrary wall-clock instant.
      if (pending.length < 20 * DICTATION_RATE) return;
      const forced = pending.length >= 55 * DICTATION_RATE;
      const window = forced ? 640 : 4800;
      let quiet = Infinity, cut = pending.length;
      const start = forced ? 50 * DICTATION_RATE : Math.max(0, pending.length - 8000);
      for (let i = start; i + window <= pending.length; i += window) {
        let energy = 0; for (let j = i; j < i + window; j++) energy += pending[j] ** 2;
        if (energy < quiet) { quiet = energy; cut = i + window / 2; }
      }
      if (quiet / window < .000004 || pending.length >= 55 * DICTATION_RATE) emit(cut);
    },
    finish() { if (pending.length) emit(pending.length); },
    get samples() { return total; }
  };
}
