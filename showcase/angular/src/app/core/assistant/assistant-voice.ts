import VoiceHost, { type Clip, type Reply } from '../../../../../../extension/offscreen/voice-host.js';
import VoiceTranscribe from '../../../../../../extension/utils/voice-transcribe.js';

import { ASSISTANT_SPEECH } from './assistant-contract';

/* The microphone of the website's assistant. The listener of FSB's own voice mode finds
   the sentences and tells a voice from a noise, here in the browser. Only speech is sent,
   to this website's server, which answers with its words and keeps nothing. The bar loads
   this file when the visitor first asks for the microphone. */

/** A sentence is a question, or one of the few things that are settled right here. */
export type Sentence = 'question' | 'stop' | 'bye' | 'nothing' | 'lost';

/** Why the microphone is off. */
export type VoiceEnd =
  | 'denied' | 'no_mic' | 'busy' | 'failed' | 'mic_lost' | 'quiet'
  | 'failing' | 'too_fast' | 'daily_limit' | 'spend_cap_reached' | 'unavailable';

export interface VoiceEvents {
  /** The last answer asked something, so "yes" is a reply to it. */
  asked(): boolean;
  /** The microphone is on. */
  open(): void;
  /** Somebody began to speak, or stopped. */
  hearing(on: boolean): void;
  /** The sentence so far. */
  words(text: string): void;
  sentence(kind: Sentence, text: string): void;
  /** The microphone went off by itself. */
  off(why: VoiceEnd): void;
}

export interface Voice {
  /** Turns the microphone off at once. Nothing more is sent or told. */
  stop(): void;
}

type OpenMic = (context: AudioContext, onFrame: (frame: Float32Array) => void, onLost: () => void) => Promise<{ close(): void }>;

const RESUME_MS = 4000;

/** Turns the microphone on. Call it in the visitor's press: Safari starts a page's audio only then. */
export function startVoice(on: VoiceEvents, open: OpenMic = openMic): Voice {
  const id = crypto.randomUUID();
  const context = new AudioContext();
  void context.resume().catch(() => undefined);
  let refusal = '';
  const host = VoiceHost.createHost({
    send(message) {
      switch (message.type) {
        case 'open':
          return on.open();
        case 'speech':
          return on.hearing(message.on);
        case 'words':
          return on.words(message.text);
        case 'final':
          return on.sentence(message.failed && !message.text ? 'lost' : kindOf(message.text, on.asked()), message.text);
        case 'idle':
          host.handle({ type: 'cancel', id });
          return on.off('quiet');
        case 'refused':
          refusal = message.trial ?? '';
          return;
        case 'failed':
          return on.off(message.why === 'unsupported' ? 'failed' : message.why);
        case 'closed':
          if (message.why === 'mic_lost') return on.off('mic_lost');
          if (message.why === 'failing') return on.off(message.reason === 'rate_limited' ? 'too_fast' : 'failing');
          return on.off(refusal === 'daily_limit' || refusal === 'spend_cap_reached' ? refusal : 'unavailable');
      }
    },
    // Opening the microphone asks the visitor, and waits for the answer.
    permission: async () => 'asks',
    openMic: (onFrame, onLost) => open(context, onFrame, onLost),
    recognize: () => null,
    transcribe,
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer as number),
  });
  host.handle({ type: 'start', id, mode: 'continuous', engine: { engine: 'site', model: '', key: '' }, languages: ['en', ...navigator.languages] });
  return { stop: () => host.handle({ type: 'cancel', id }) };
}

async function openMic(context: AudioContext, onFrame: (frame: Float32Array) => void, onLost: () => void): Promise<{ close(): void }> {
  let stream: MediaStream | undefined;
  const close = (): void => {
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    if (context.state !== 'closed') void context.close().catch(() => undefined);
  };
  try {
    await context.audioWorklet.addModule('/voice-frames.js').catch(() => {
      throw new Error('The audio script did not load.'); // its own error has the name of a busy microphone's
    });
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const frames = new AudioWorkletNode(context, 'fsb-site-voice-frames', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    frames.port.onmessage = (event) => onFrame(event.data);
    context.createMediaStreamSource(stream).connect(frames);
    frames.connect(context.destination); // it writes nothing there; unconnected nodes may not run
    // A context the browser holds back would be a microphone that is on and hears nothing.
    await Promise.race([context.resume(), new Promise((_, refuse) => setTimeout(() => refuse(new Error('The audio did not start.')), RESUME_MS))]);
  } catch (error) {
    close();
    throw error;
  }
  for (const track of stream.getTracks()) track.onended = onLost;
  return { close };
}

/* The server's refusals in the listener's own terms: `trial` ends the listening and tells
   why, `rejected` and `rate_limited` lose this clip, and anything else is tried once more. */
const ENDS = ['daily_limit', 'spend_cap_reached', 'disabled', 'not_configured', 'origin_refused', 'upstream_auth', 'upstream_billing', 'unavailable_model'];
const LOST = ['invalid_request', 'unsupported_media_type', 'payload_too_large', 'upstream_rejected'];

function refused(reason: string): Reply {
  if (ENDS.includes(reason)) return { ok: false, reason: 'trial', trial: reason };
  return { ok: false, reason: LOST.includes(reason) ? 'rejected' : reason === 'rate_limited' ? reason : 'unavailable' };
}

/** The words of one clip. Never rejects. */
async function transcribe({ samples, rate, timeoutMs, signal }: Clip): Promise<Reply> {
  const stop = new AbortController();
  const abort = (): void => stop.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal.addEventListener('abort', abort);
  try {
    const response = await fetch(ASSISTANT_SPEECH, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'audio/wav' },
      body: VoiceTranscribe.wav(samples, rate),
      signal: stop.signal,
    });
    if (response.ok) return VoiceTranscribe.readReply(200, await response.text(), '', '');
    return refused(String((await response.json().catch(() => null))?.reason));
  } catch {
    return { ok: false, reason: signal.aborted ? 'aborted' : stop.signal.aborted ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

// Said around the words that count: "okay, stop please".
const AROUND = '(?:no|please|now|okay|ok|wait|just|well|alright|thanks|thank you|for now|for today|fsb|concierge)';
const TRIM = new RegExp(`^(?:${AROUND} )+|(?: ${AROUND})+$`, 'g');
const STOP = ['stop', 'stop it', 'stop that', 'cancel', 'cancel it', 'cancel that', 'never mind', 'nevermind', 'forget it', 'forget that'];
const BYE = ["that's all", 'that is all', "that'll be all", 'that will be all', "that's everything", "i'm done", 'stop listening', 'turn off the mic', 'turn off the microphone', 'mic off'];

/** What a finished sentence is. Whether a question was meant for the assistant, the model tells. */
export function kindOf(text: string, asked: boolean): Exclude<Sentence, 'lost'> {
  const words = text.toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9']+/g, ' ').trim().replace(TRIM, '');
  if (STOP.includes(words)) return 'stop';
  // "I think that is everything, goodbye." But not "What happens when I say goodbye?"
  if (BYE.includes(words) || (/(?:^| )(?:good ?)?bye$/.test(words) && words.split(' ').length <= 8 && !/\?\s*$/.test(text))) return 'bye';
  return !text.trim() || (!asked && VoiceTranscribe.isFiller(text)) ? 'nothing' : 'question';
}
