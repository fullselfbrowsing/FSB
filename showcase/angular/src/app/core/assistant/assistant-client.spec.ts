import { askAssistant, assistantStatus, readEvents } from './assistant-client';
import { AssistantEvent, pageOfPath, pathOfPage } from './assistant-contract';

function stream(...parts: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
}

describe('assistant client', () => {
  async function ask(response: Response | Error): Promise<AssistantEvent[]> {
    const fetched = spyOn(window, 'fetch');
    if (response instanceof Error) fetched.and.rejectWith(response);
    else fetched.and.resolveTo(response);
    const seen: AssistantEvent[] = [];
    await askAssistant({ question: 'q', history: [], page: 'home' }, new AbortController().signal, (event) => seen.push(event));
    return seen;
  }

  it('reads events however the network cuts them up', async () => {
    const seen: AssistantEvent[] = [];
    const parts = ['event: step\ndata: {"step":"rea', 'ding","title":"About"}\n', '\n: waiting\n\nevent: text\ndata: {"text":"Yes."}\n\nevent: done\nda', 'ta: {}\n\n'];
    for await (const event of readEvents(stream(...parts))) seen.push(event);
    expect(seen).toEqual([{ event: 'step', step: 'reading', title: 'About' }, { event: 'text', text: 'Yes.' }, { event: 'done' }]);
  });

  it('passes over what is not in the contract', async () => {
    const seen: AssistantEvent[] = [];
    const body = stream('event: step\ndata: {"step":"hacking"}\n\nevent: run\ndata: {}\n\nevent: text\ndata: nope\n\nevent: text\ndata: null\n\n');
    for await (const event of readEvents(body)) seen.push(event);
    expect(seen).toEqual([]);
  });

  it('says why there is no answer', async () => {
    const refusal = new Response('{"ok":false,"reason":"daily_limit"}', { status: 429, headers: { 'Content-Type': 'application/json' } });
    expect(await ask(refusal)).toEqual([{ event: 'error', reason: 'daily_limit' }]);
  });

  it('reports a page that is not the assistant, a lost connection and a stream that just ends', async () => {
    expect(await ask(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }))).toEqual([{ event: 'error', reason: 'server_error' }]);
    (window.fetch as jasmine.Spy).and.rejectWith(new TypeError('network'));
    const seen: AssistantEvent[] = [];
    await askAssistant({ question: 'q', history: [], page: 'home' }, new AbortController().signal, (event) => seen.push(event));
    (window.fetch as jasmine.Spy).and.resolveTo(new Response(stream('event: text\ndata: {"text":"a"}\n\n'), { headers: { 'Content-Type': 'text/event-stream' } }));
    await askAssistant({ question: 'q', history: [], page: 'home' }, new AbortController().signal, (event) => seen.push(event));
    expect(seen).toEqual([{ event: 'error', reason: 'offline' }, { event: 'text', text: 'a' }, { event: 'error', reason: 'server_error' }]);
  });

  it('sends only the last turns, cut to what the server takes', async () => {
    const fetched = spyOn(window, 'fetch').and.resolveTo(new Response('{}', { status: 500 }));
    const history = Array.from({ length: 9 }, (_, n) => ({ q: `q${n}`, a: 'x'.repeat(5000) }));
    await askAssistant({ question: 'y'.repeat(900), history, page: 'support' }, new AbortController().signal, () => undefined);
    const init = fetched.calls.mostRecent().args[1]!;
    const body = JSON.parse(init.body as string);
    expect(init.credentials).toBe('omit');
    expect(body.question.length).toBe(600);
    expect(body.history.map((turn: { q: string }) => turn.q)).toEqual(['q6', 'q7', 'q8']);
    expect(body.history[0].a.length).toBe(900);
  });

  it('says that a question was spoken, and nothing of it for a typed one', async () => {
    const fetched = spyOn(window, 'fetch').and.callFake(async () => new Response('{}', { status: 500 }));
    for (const spoken of [true, false]) {
      await askAssistant({ question: 'q', history: [], page: 'home', spoken }, new AbortController().signal, () => undefined);
    }
    const bodies = fetched.calls.allArgs().map(([, init]) => JSON.parse(init!.body as string));
    expect(bodies).toEqual([{ question: 'q', history: [], page: 'home', spoken: true }, { question: 'q', history: [], page: 'home' }]);
  });

  it('answers and listens only when the server says so', async () => {
    const fetched = spyOn(window, 'fetch');
    const status = async (body: string) => {
      fetched.and.resolveTo(new Response(body));
      const { available, voice } = await assistantStatus();
      return [available, voice];
    };
    expect(await status('{"ok":true,"available":true,"voice":true}')).toEqual([true, true]);
    expect(await status('{"ok":true,"available":true,"voice":false}')).toEqual([true, false]);
    expect(await status('{"ok":true,"available":false,"voice":true}')).toEqual([false, false]);
    expect(await status('<html>')).toEqual([false, false]);
    fetched.and.rejectWith(new TypeError('network'));
    expect(await assistantStatus()).toEqual({ available: false, voice: false });
  });

  it('knows pages by id and by address, and nothing else', () => {
    expect(['home', 'support', 'blog-fsb-is-mit'].map(pathOfPage)).toEqual(['/', '/support', '/blog/fsb-is-mit']);
    expect(['admin', 'toString', '//evil.example', 'blog-../x', ''].map(pathOfPage)).toEqual([null, null, null, null, null]);
    expect(['/', '/support?x=1#faq', '/blog/fsb-is-mit'].map(pageOfPath)).toEqual(['home', 'support', 'blog-fsb-is-mit']);
  });
});
