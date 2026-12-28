class CloudMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Int16Array(1600);
    this.index = 0;
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const x of samples) {
      this.chunk[this.index++] = Math.round(Math.max(-1, Math.min(1, x)) * 32767);
      if (this.index === this.chunk.length) {
        this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
        this.chunk = new Int16Array(1600);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor("cloud-mic", CloudMic);
