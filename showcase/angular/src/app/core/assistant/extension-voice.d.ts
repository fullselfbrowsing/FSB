/* What assistant-voice.ts uses of the extension's voice mode, whose files are plain
   scripts. They are not changed for the website; each says itself what its parts mean. */

declare module '*/extension/offscreen/voice-host.js' {
  export type Reply = { ok: true; text: string } | { ok: false; reason: string; trial?: string };

  export interface Clip {
    readonly samples: Float32Array;
    readonly rate: number;
    readonly timeoutMs: number;
    readonly signal: AbortSignal;
  }

  type Message =
    | { readonly type: 'asking' | 'open' | 'idle' | 'noise' }
    | { readonly type: 'speech'; readonly on: boolean }
    | { readonly type: 'words'; readonly text: string }
    | { readonly type: 'final'; readonly text: string; readonly failed?: string }
    | { readonly type: 'refused'; readonly reason: string; readonly trial?: string }
    | { readonly type: 'failed'; readonly why: 'denied' | 'no_mic' | 'busy' | 'unsupported' | 'failed' }
    | { readonly type: 'closed'; readonly why: 'refused' | 'failing' | 'mic_lost' | 'done'; readonly reason?: string };

  type Order =
    | { type: 'start'; id: string; mode: 'continuous'; engine: { engine: string; model: string; key: string }; languages: readonly string[] }
    | { type: 'cancel'; id: string };

  const VoiceHost: {
    readonly LIMITS: Readonly<Record<'endMs' | 'idleMs' | 'failures', number>>;
    createHost(deps: {
      send(message: Message): void;
      permission(): Promise<'asks'>;
      openMic(onFrame: (frame: Float32Array) => void, onLost: () => void): Promise<{ close(): void }>;
      recognize(): null;
      transcribe(clip: Clip): Promise<Reply>;
      setTimer(run: () => void, ms: number): unknown;
      clearTimer(timer: unknown): void;
    }): { handle(order: Order): void };
  };
  export default VoiceHost;
}

declare module '*/extension/utils/voice-transcribe.js' {
  const VoiceTranscribe: {
    wav(samples: Float32Array, rate: number): Uint8Array<ArrayBuffer>;
    readReply(status: number, text: string, key: string, service: string): { ok: true; text: string } | { ok: false; reason: string };
    isFiller(text: string): boolean;
  };
  export default VoiceTranscribe;
}
