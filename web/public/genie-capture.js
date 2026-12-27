// Microphone samples stay in this tab until the user chooses transcription.
class GenieCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Int16Array(800);
    this.offset = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) for (const value of channel) {
      this.chunk[this.offset++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
      if (this.offset === this.chunk.length) {
        this.port.postMessage(this.chunk);
        this.offset = 0;
      }
    }
    return true; // Outputs remain silent.
  }
}
registerProcessor("genie-capture", GenieCapture);
