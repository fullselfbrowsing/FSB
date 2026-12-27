/**
 * The microphone's samples for the website's assistant, in frames of 20 ms at 16 kHz
 * whatever rate the device runs at (src/app/core/assistant/assistant-voice.ts). Runs on
 * the audio thread. extension/offscreen/voice-worklet.js cuts the same frames where the
 * browser does the converting; Firefox connects no microphone to a context of another rate.
 */
'use strict';

const RATE = 16000;
const FRAME = 320;
const LOBES = 16;     // of the filter's wave on each side: the more, the sharper its edge
const PASS = 0.92;    // of the band 16 kHz can hold; the rest is where the edge falls

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/** One row of weights for each place a new sample can have between two old ones. */
function weights(from, places, half) {
  const band = PASS * Math.min(1, RATE / from);
  return Array.from({ length: places }, (_row, place) => {
    const row = Float32Array.from({ length: 2 * half + 1 }, (_weight, at) => {
      const x = at - half - place / places;
      if (Math.abs(x) >= half) return 0;
      const wave = x === 0 ? 1 : Math.sin(Math.PI * band * x) / (Math.PI * band * x);
      return wave * (0.5 + 0.5 * Math.cos(Math.PI * x / half));
    });
    const sum = row.reduce((all, weight) => all + weight, 0);
    return row.map((weight) => weight / sum);
  });
}

class SiteVoiceFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    const shared = gcd(sampleRate, RATE);
    this.places = RATE / shared;
    this.step = sampleRate / shared;
    const half = Math.ceil(LOBES * Math.max(1, sampleRate / RATE));
    this.rows = weights(sampleRate, this.places, half);
    this.size = 2 * half + 1;
    // The latest samples, each written twice, so that they always lie in one piece.
    this.line = new Float32Array(2 * this.size);
    this.at = 0;
    this.place = 0;
    this.frame = new Float32Array(FRAME);
    this.filled = 0;
  }

  process(inputs) {
    const samples = inputs[0] && inputs[0][0];
    if (!samples) return true;
    for (const sample of samples) {
      this.line[this.at] = this.line[this.at + this.size] = sample;
      this.at = (this.at + 1) % this.size;
      for (; this.place < this.places; this.place += this.step) this.write(this.rows[this.place]);
      this.place -= this.places;
    }
    return true;
  }

  write(row) {
    let sum = 0;
    for (let i = 0; i < this.size; i += 1) sum += row[i] * this.line[this.at + i];
    this.frame[this.filled] = sum;
    this.filled += 1;
    if (this.filled < FRAME) return;
    this.port.postMessage(this.frame, [this.frame.buffer]);
    this.frame = new Float32Array(FRAME);
    this.filled = 0;
  }
}

registerProcessor('fsb-site-voice-frames', SiteVoiceFrames);
