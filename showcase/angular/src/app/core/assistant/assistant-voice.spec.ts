import { Voice, VoiceEvents, kindOf, startVoice } from './assistant-voice';

/* The listener itself is tested where it lives (tests/voice-host.test.js). Here: what of it
   reaches the bar, what is sent, and what each refusal of the server comes to. */

// 20 ms at 16 kHz of a voice: the harmonics of 150 Hz, which begins again in each frame.
const sound = (level: number): Float32Array =>
  Float32Array.from({ length: 320 }, (_, i) => level * [1, 2, 3, 4, 5].reduce((sum, h) => sum + Math.sin((2 * Math.PI * 150 * h * i) / 16000) / h, 0));
const VOICE = sound(0.2);
const ROOM = sound(0.0005);

describe('assistant voice', () => {
  let told: unknown[][];
  let asked: boolean;
  let frame: (samples: Float32Array) => void;
  let lost: () => void;
  let closed: number;
  let voice: Voice;
  let clips: RequestInit[];
  let reply: () => Response;

  const settle = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
  const json = (body: unknown, status = 200) => (): Response => new Response(JSON.stringify(body), { status });

  async function play(samples: Float32Array, ms: number): Promise<void> {
    for (let at = 0; at < ms; at += 20) frame(samples);
    await settle();
  }
  async function say(ms = 1000): Promise<void> {
    await play(ROOM, 500);
    await play(VOICE, ms);
    await play(ROOM, 900);
    await settle(20);
  }

  async function start(error?: string): Promise<void> {
    told = [];
    asked = false;
    closed = 0;
    clips = [];
    reply = json({ text: 'How many stars does it have?' });
    const on = new Proxy({} as VoiceEvents, {
      get: (_, name) => (...args: unknown[]) => (name === 'asked' ? asked : void told.push([name, ...args])),
    });
    voice = startVoice(on, async (context, onFrame, onLost) => {
      if (error) throw Object.assign(new Error('no'), { name: error });
      frame = onFrame;
      lost = onLost;
      return { close: () => { closed += 1; void context.close(); } };
    });
    await settle(5);
  }
  beforeEach(() => {
    spyOn(window, 'fetch').and.callFake(async (address, init) => {
      expect(address).toBe('/api/concierge/speech');
      clips.push(init!);
      return reply();
    });
  });
  afterEach(() => voice.stop());

  it('sends what is said, and nothing while nobody speaks', async () => {
    await start();
    await play(ROOM, 20000);
    expect(told).toEqual([['open']]);
    expect(clips).toEqual([]);
    await say();
    expect(told.slice(1)).toEqual([['hearing', true], ['hearing', false], ['sentence', 'question', 'How many stars does it have?']]);
    const { method, credentials, headers, body } = clips.at(-1)!;
    expect([method, credentials, headers]).toEqual(['POST', 'omit', { 'Content-Type': 'audio/wav' }]);
    const wav = body as Uint8Array;
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF');
    // The sentence with a little silence on both sides: over a second, and no recording of the room.
    expect(wav.length / 32000).toBeGreaterThan(1);
    expect(wav.length / 32000).toBeLessThan(2);
  });

  it('shows the words while they are said', async () => {
    await start();
    await play(ROOM, 500);
    reply = json({ text: 'How many' });
    await play(VOICE, 800);
    await settle(20);
    reply = json({ text: 'How many stars' });
    await play(VOICE, 800);
    await settle(20);
    expect(told.slice(2)).toEqual([['words', 'How many']]);
  });

  it('tells a question from what needs no answer', async () => {
    const kinds: [string, string][] = [
      ['How many stars does it have?', 'question'], ['¿Cuántas estrellas tiene?', 'question'], ['No.', 'question'], ['How do I stop it?', 'question'],
      ['Stop.', 'stop'], ['Okay, stop, please.', 'stop'], ['Never mind.', 'stop'],
      ['Goodbye.', 'bye'], ['Thank you, bye bye!', 'bye'], ["That’s all for now, thanks.", 'bye'], ['I think that is everything, goodbye.', 'bye'],
      ['What happens when I say goodbye?', 'question'],
      ['Okay, thank you.', 'nothing'], ['Yes.', 'nothing'], ['', 'nothing'],
    ];
    for (const [words, kind] of kinds) expect(kindOf(words, false)).withContext(words).toBe(kind as never);
    // After a question of its own, a "yes" is a reply.
    expect([kindOf('Yes.', true), kindOf('Goodbye.', true), kindOf('', true)]).toEqual(['question', 'bye', 'nothing']);
    await start();
    reply = json({ text: 'Yes, please.' });
    asked = true;
    await say();
    expect(told.at(-1)).toEqual(['sentence', 'question', 'Yes, please.']);
  });

  it('ends at a limit, and says which one', async () => {
    for (const [reason, why] of [['daily_limit', 'daily_limit'], ['spend_cap_reached', 'spend_cap_reached'], ['disabled', 'unavailable'], ['upstream_auth', 'unavailable']]) {
      await start();
      reply = json({ ok: false, reason }, 503);
      await say();
      expect([told.at(-1), closed]).withContext(reason).toEqual([['off', why], 1]);
      const sent = clips.length;
      await say();
      expect(clips.length).withContext(reason).toBe(sent);
    }
  });

  it('says that a sentence was lost, and gives up after three', async () => {
    await start();
    reply = json({ ok: false, reason: 'upstream_unavailable' }, 502);
    await say(400);
    expect(told.at(-1)).toEqual(['sentence', 'lost', '']);
    expect(clips.length).withContext('the sentence while it was spoken, the whole of it, and one more try').toBe(3);
    await say(400);
    await say(400);
    expect(told.slice(-2)).toEqual([['sentence', 'lost', ''], ['off', 'failing']]);
    expect(closed).toBe(1);
  });

  it('waits a minute after too much at once', async () => {
    await start();
    reply = json({ ok: false, reason: 'rate_limited' }, 429);
    for (let i = 0; i < 3; i += 1) await say(400);
    expect(told.at(-1)).toEqual(['off', 'too_fast']);
    expect(clips.length).withContext('no second try').toBe(6);
  });

  it('goes off after five quiet minutes, and when the microphone is gone', async () => {
    await start();
    await play(ROOM, 300000);
    expect(told).toEqual([['open'], ['off', 'quiet']]);
    expect(closed).toBe(1);
    voice.stop();
    await start();
    lost();
    expect(told).toEqual([['open'], ['off', 'mic_lost']]);
  });

  it('is off at once when it is stopped, in the middle of a sentence too', async () => {
    await start();
    await play(ROOM, 500);
    await play(VOICE, 600);
    voice.stop();
    expect(closed).toBe(1);
    const before = told.length;
    await play(VOICE, 1000);
    await play(ROOM, 1000);
    expect([told.length, clips.length]).toEqual([before, 0]);
  });

  it('says why the microphone did not open', async () => {
    for (const [error, why] of [['NotAllowedError', 'denied'], ['NotFoundError', 'no_mic'], ['NotReadableError', 'busy'], ['NotSupportedError', 'failed'], ['Error', 'failed']]) {
      await start(error);
      expect(told).withContext(error).toEqual([['off', why]]);
    }
  });
});
