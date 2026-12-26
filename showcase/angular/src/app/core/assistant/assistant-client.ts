import { ASSISTANT_ASK, ASSISTANT_STATUS, AssistantEvent, LIMITS, STEPS, Turn } from './assistant-contract';

/* Talks to the site's own server. Nothing is kept here, and no cookie is sent. */

/** Whether the server says someone is there to answer, and to listen. */
export async function assistantStatus(): Promise<{ available: boolean; voice: boolean }> {
  try {
    const response = await fetch(ASSISTANT_STATUS, { credentials: 'omit', cache: 'no-store' });
    const status = response.ok ? await response.json() : null;
    return { available: status?.available === true, voice: status?.available === true && status.voice === true };
  } catch {
    return { available: false, voice: false };
  }
}

export interface Question {
  readonly question: string;
  readonly history: readonly Turn[];
  readonly page: string;
  /* The part of that page on screen, by its number in the assistant's index. */
  readonly section?: number;
  /* The microphone heard it, so it may not have been meant for the assistant. */
  readonly spoken?: boolean;
}

/**
 * Asks, and reports what comes back in order. Always ends with one `done` or `error`,
 * except when `signal` stops it: then nothing more is reported.
 */
export async function askAssistant(asked: Question, signal: AbortSignal, on: (event: AssistantEvent) => void): Promise<void> {
  const report = (event: AssistantEvent): void => {
    if (!signal.aborted) on(event);
  };
  try {
    const response = await fetch(ASSISTANT_ASK, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: asked.question.slice(0, LIMITS.QUESTION_CHARS),
        history: asked.history.slice(-LIMITS.HISTORY_TURNS).map(({ q, a }) => ({
          q: q.slice(0, LIMITS.QUESTION_CHARS),
          a: a.slice(0, LIMITS.HISTORY_ANSWER_CHARS),
        })),
        page: asked.page,
        ...(asked.section !== undefined && asked.section <= LIMITS.SECTION_MAX ? { section: asked.section } : {}),
        ...(asked.spoken ? { spoken: true } : {}),
      }),
      signal,
    });
    if (!response.ok || !response.body || !/^text\/event-stream/.test(response.headers.get('Content-Type') ?? '')) {
      const refusal = await response.json().catch(() => null);
      report({ event: 'error', reason: typeof refusal?.reason === 'string' ? refusal.reason : 'server_error' });
      return;
    }
    for await (const event of readEvents(response.body)) {
      report(event);
      if (event.event === 'done' || event.event === 'error') return;
    }
    report({ event: 'error', reason: 'server_error' });
  } catch {
    report({ event: 'error', reason: 'offline' });
  }
}

/** Reads a server-sent event stream. What is not in the contract is passed over. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AssistantEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
        const event = parseEvent(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (event) yield event;
      }
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

function parseEvent(block: string): AssistantEvent | null {
  const field = (name: string): string | undefined =>
    block.split('\n').find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(field('data') ?? '');
  } catch {
    return null;
  }
  if (data === null || typeof data !== 'object') return null;
  switch (field('event')) {
    case 'step': {
      const step = STEPS.find((known) => known === data['step']);
      return step ? { event: 'step', step, ...(typeof data['title'] === 'string' ? { title: data['title'] } : {}) } : null;
    }
    case 'text':
      return typeof data['text'] === 'string' ? { event: 'text', text: data['text'] } : null;
    case 'act':
      // The arguments are checked where they are used, by the library's own schemas.
      return typeof data['name'] === 'string' ? { event: 'act', act: { name: data['name'], args: data['args'] } as never } : null;
    case 'done':
      return data['ignored'] === true ? { event: 'done', ignored: true } : { event: 'done' };
    case 'error':
      return { event: 'error', reason: typeof data['reason'] === 'string' ? data['reason'] : 'server_error' };
    default:
      return null;
  }
}
