// One continuous capture; averaging downsampling keeps channel/rate handling
// identical for every section. Live Voice uses a different worklet.
class NovaDictation extends AudioWorkletProcessor {
  constructor() {
    super(); this.buffer = new Float32Array(4000); this.used = 0;
    this.phase = 0; this.sum = 0; this.count = 0; this.closed = false;
    this.port.onmessage = ({data}) => {
      if (data === 'stop') {
        this.closed = true;
        if (this.count) this.push(this.sum / this.count);
        this.flush(); this.port.postMessage({stopped: true});
      }
    };
  }
  flush() {
    if (this.used) { const part = this.buffer.slice(0, this.used); this.port.postMessage({pcm: part}, [part.buffer]); this.used = 0; }
  }
  push(value) { this.buffer[this.used++] = value; if (this.used === this.buffer.length) this.flush(); }
  process(inputs) {
    if (this.closed) return false;
    const channels = inputs[0]; if (!channels?.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      let value = 0; for (const channel of channels) value += channel[i];
      this.sum += value / channels.length; this.count++; this.phase += 16000;
      if (this.phase >= sampleRate) { this.push(this.sum / this.count); this.phase -= sampleRate; this.sum = 0; this.count = 0; }
    }
    return true;
  }
}
registerProcessor('nova-dictation', NovaDictation);
