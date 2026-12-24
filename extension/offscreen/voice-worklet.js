/**
 * The microphone's samples in frames of 20 ms, for offscreen/voice-host.js.
 * Runs on the audio thread of the offscreen document.
 */
'use strict';

const FRAME = 320;   // 20 ms at 16 kHz

class FsbVoiceFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(FRAME);
    this.filled = 0;
  }

  process(inputs) {
    const samples = inputs[0] && inputs[0][0];
    if (!samples) return true;
    for (let at = 0; at < samples.length;) {
      const take = Math.min(FRAME - this.filled, samples.length - at);
      this.frame.set(samples.subarray(at, at + take), this.filled);
      this.filled += take;
      at += take;
      if (this.filled < FRAME) break;
      this.port.postMessage(this.frame, [this.frame.buffer]);
      this.frame = new Float32Array(FRAME);
      this.filled = 0;
    }
    return true;
  }
}

registerProcessor('fsb-voice-frames', FsbVoiceFrames);
