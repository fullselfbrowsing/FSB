import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { DepthStateService } from '../../layout/depth/depth-state.service';
import { AssistantBarComponent } from './assistant-bar.component';
import { VoiceEvents } from './assistant-voice';

@Component({ template: '<main><h1>A page</h1><h2>Usage statistics</h2></main>' })
class PageStub {}

@Component({
  template: `<h1>Support</h1><div class="faq-item"><button class="faq-question" aria-controls="faq-costs" aria-expanded="false"> Is it free? </button></div>`,
})
class SupportStub {}

describe('AssistantBarComponent', () => {
  let fixture: ComponentFixture<AssistantBarComponent>;
  let bar: AssistantBarComponent;
  let asked: Record<string, unknown>[];
  let send: (event: string, data: unknown) => void;
  let end: () => void;
  let stopped: boolean;
  let heard: VoiceEvents;
  let micOpen: number;

  const shadow = (): ShadowRoot => fixture.nativeElement.shadowRoot;
  const dock = (): HTMLElement => shadow().querySelector('.dock')!;
  const text = (selector: string): string => (shadow().querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const settle = async (ms = 0): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    fixture.detectChanges();
  };
  async function type(words: string): Promise<void> {
    const field = shadow().querySelector<HTMLInputElement>(bar.mode() === 'steer' ? '.steer .field' : '.compose .field')!;
    field.value = words;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
  }

  async function start(url: string, available = true, voice = true): Promise<void> {
    asked = [];
    stopped = false;
    micOpen = 0;
    spyOn(window, 'fetch').and.callFake(async (address, init) => {
      if (String(address).endsWith('/status')) return new Response(JSON.stringify({ ok: true, available, voice }));
      asked.push(JSON.parse(init!.body as string));
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          send = (event, data) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          end = () => controller.close();
          init!.signal!.addEventListener('abort', () => {
            stopped = true;
            controller.error(new DOMException('stopped', 'AbortError'));
          });
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    TestBed.configureTestingModule({
      imports: [AssistantBarComponent],
      providers: [provideRouter([{ path: 'support', component: SupportStub }, { path: '**', component: PageStub }])],
    });
    await TestBed.inject(Router).navigateByUrl(url);
    fixture = TestBed.createComponent(AssistantBarComponent);
    bar = fixture.componentInstance;
    bar.loadVoice = async () => ({
      startVoice: (on) => {
        heard = on;
        micOpen += 1;
        return { stop: () => (micOpen -= 1) };
      },
    });
    fixture.detectChanges();
    await settle(20);
  }

  const press = async (selector: string): Promise<void> => {
    shadow().querySelector<HTMLButtonElement>(selector)!.click();
    await settle(5);
  };
  /** Presses the mic, agrees, and gives the browser's permission. */
  async function listen(): Promise<void> {
    await press('.mic');
    if (bar.mic() === 'card') await press('.pop.show .cbtn.go');
    heard.open();
    await settle();
  }
  async function answer(words: string): Promise<void> {
    if (words) send('text', { text: words });
    send('done', words ? {} : { ignored: true });
    end();
    await settle(10);
  }

  // TestBed clears away elements by the id it gave them, and the bar takes an id of its own.
  // Left behind, it would make room for itself in the other suites' planes (assistant.scss).
  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('shows nothing when no one is there to answer', async () => {
    await start('/support', false);
    expect(dock()).toBeNull();
    expect(fixture.nativeElement.id).toBe('');
  });

  it('stands on Support, and elsewhere only when called', async () => {
    await start('/support');
    expect(dock().classList).toContain('m-compose');
    expect(fixture.nativeElement.id).toBe('fsb-support-concierge');
    await TestBed.inject(Router).navigateByUrl('/about');
    await settle();
    expect(dock().classList).toContain('m-hidden');
    expect(dock().hasAttribute('inert')).toBeTrue();
    fixture.componentRef.setInput('summons', 1);
    await settle();
    expect(dock().classList).toContain('m-compose');
  });

  it("wears the site's orange, and black on the page that is that orange itself", async () => {
    await start('/support');
    const site = document.body.appendChild(document.createElement('i'));
    site.style.color = 'var(--primary)';
    const orange = getComputedStyle(site).color;
    site.remove();
    const send = () => getComputedStyle(shadow().querySelector('.orb.go')!);
    expect(send().backgroundColor).toBe(orange);
    await TestBed.inject(Router).navigateByUrl('/concierge');
    await settle();
    await settle(300);
    expect(send().backgroundColor).toBe('rgb(0, 0, 0)');
    await TestBed.inject(Router).navigateByUrl('/support');
    await settle();
    await settle(300);
    expect(send().backgroundColor).toBe(orange);
  });

  it('lets no shadow fall on that orange, which would be a darker one there', async () => {
    await start('/support');
    const pill = getComputedStyle(shadow().querySelector('.pill')!);
    const under = getComputedStyle(dock(), '::before');
    // The pill lies above the round buttons. Its shadow is a layer below them, in its place and size.
    expect(pill.boxShadow).not.toContain('32px');
    expect(under.boxShadow).toContain('32px');
    expect(under.zIndex).toBe('-1');
    expect([under.width, under.height]).toEqual([pill.width, pill.height]);
    expect(parseFloat(under.left)).toBe(shadow().querySelector<HTMLElement>('.pill')!.offsetLeft);
  });

  it('streams an answer into the card and remembers it for the next question', async () => {
    await start('/support');
    await type('Is it free?');
    expect(dock().classList).toContain('m-run');
    expect(asked[0]).toEqual({ question: 'Is it free?', history: [], page: 'support' });
    send('step', { step: 'reading', title: 'About' });
    await settle(10);
    expect(text('.line')).toBe('Reading About');
    send('text', { text: 'It is <b>free</b>.' });
    send('done', {});
    end();
    await settle(10);
    expect(text('.ans')).toBe('It is <b>free</b>.');
    expect(dock().classList).toContain('m-done');
    expect(text('.sr')).toBe('It is <b>free</b>.');
    await type('And later?');
    expect(asked[1]['history']).toEqual([{ q: 'Is it free?', a: 'It is <b>free</b>.' }]);
    bar.stop();
  });

  it('says which part of the page is open, when the page has parts', async () => {
    await start('/support');
    TestBed.inject(DepthStateService).active.set(1);
    await type('What is this?');
    expect(asked[0]).toEqual({ question: 'What is this?', history: [], page: 'support', section: 1 });
    bar.stop();
  });

  it('stops at once and keeps nothing of it', async () => {
    await start('/support');
    await type('Long one');
    shadow().querySelector<HTMLButtonElement>('.r2')!.click();
    await settle(10);
    expect(stopped).toBeTrue();
    expect(text('.line')).toBe('Stopped');
    expect(bar.turns()).toEqual([]);
  });

  it('asks again with what was added', async () => {
    await start('/support');
    await type('Does it run on');
    shadow().querySelector<HTMLButtonElement>('.orb.r')!.click();
    await settle();
    expect(dock().classList).toContain('m-steer');
    expect(shadow().activeElement).toBe(shadow().querySelector('.steer .field'));
    await type('a phone?');
    expect(stopped).toBeTrue();
    expect(asked[1]['question']).toBe('Does it run on\na phone?');
    bar.stop();
  });

  it('walks to a page and carries on there', async () => {
    await start('/support');
    await type('Show me');
    const main = document.createElement('main');
    main.innerHTML = '<h1>A page</h1><div><h2>Usage statistics</h2><p>Text</p></div>';
    document.body.appendChild(main);
    send('act', { name: 'goToPage', args: { page: 'privacy', heading: 'Usage statistics' } });
    send('text', { text: 'It is here.' });
    send('done', {});
    end();
    await settle(1200);
    expect(TestBed.inject(Router).url).toBe('/privacy');
    expect(main.querySelector('div')!.classList).toContain('fsb-shown');
    expect(dock().classList).not.toContain('m-hidden');
    expect(text('.ans')).toBe('It is here.');
    main.remove();
  });

  it('asks before it opens a link', async () => {
    await start('/support');
    const opened = spyOn(window, 'open').and.returnValue({ opener: window } as unknown as Window);
    await type('Where do I report a bug?');
    send('act', { name: 'proposeLink', args: { target: 'issues' } });
    await settle(30);
    expect(text('.cq')).toBe('Open GitHub issues in a new tab?');
    send('done', {});
    end();
    await settle(30);
    expect(opened).not.toHaveBeenCalled();
    expect(bar.mode()).toBe('done');
    expect(shadow().querySelector<HTMLButtonElement>('.cbtn.go')!.disabled).toBeFalse();
    shadow().querySelector<HTMLButtonElement>('.cbtn.go')!.click();
    await settle(30);
    expect(opened).toHaveBeenCalledOnceWith('https://github.com/fullselfbrowsing/FSB/issues', '_blank');
    expect(text('.consent')).toContain('Opened in a new tab');
  });

  it('says why there was no answer, and does not remember that as one', async () => {
    await start('/support');
    await type('Hello?');
    send('error', { reason: 'spend_cap_reached' });
    end();
    await settle(10);
    expect(text('.ans')).toContain('reached its limit for now');
    expect(bar.turns()).toEqual([]);
  });

  it('closes its card with Escape and a press elsewhere, and finds the answer again', async () => {
    await start('/support');
    await type('Is it free?');
    send('text', { text: 'Yes.' });
    send('done', {});
    end();
    await settle(10);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(shadow().querySelectorAll('.pop.show').length).toBe(0);
    await settle(1700);
    shadow().querySelector<HTMLButtonElement>('.orb.l')!.click();
    await settle();
    expect(text('.pop.show .hrow')).toBe('Is it free?Yes.');
    shadow().querySelector<HTMLButtonElement>('.hrow')!.click();
    await settle();
    expect(text('.pop.show .ans')).toBe('Yes.');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await settle();
    expect(shadow().querySelectorAll('.pop.show').length).toBe(0);
  });

  it('has a microphone only where the server listens', async () => {
    await start('/support', true, false);
    expect(shadow().querySelector('.mic')).toBeNull();
    expect(shadow().querySelector('.compose .field')).not.toBeNull();
  });

  it('says where the words go before the microphone is used, once in a visit', async () => {
    await start('/support');
    await press('.mic');
    expect(text('.pop.show .ans')).toContain("goes through FSB's server to OpenRouter");
    expect(shadow().activeElement).toBe(shadow().querySelector('.pop.show .cbtn.go'));
    expect(micOpen).toBe(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle(5);
    expect([shadow().querySelectorAll('.pop.show').length, bar.mic()]).toEqual([0, 'off']);
    expect(shadow().activeElement).toBe(shadow().querySelector('.mic'));
    await press('.mic');
    await press('.pop.show .cbtn.go');
    expect(dock().classList).toContain('m-listen');
    expect(text('.line')).toBe('Allow the microphone');
    heard.open();
    await settle();
    expect(text('.line')).toBe('Listening');
    expect(shadow().querySelector('.level')).not.toBeNull();
    expect(shadow().activeElement?.getAttribute('aria-label')).toBe('Stop listening');
    await press('.orb.r');
    expect([micOpen, bar.mic()]).toEqual([0, 'off']);
    expect(dock().classList).toContain('m-compose');
    await press('.mic');
    expect([micOpen, bar.mic()]).toEqual([1, 'starting']);
    bar.mute();
  });

  it('asks what it hears, and listens on', async () => {
    await start('/support');
    await listen();
    heard.hearing(true);
    heard.words('how many stars');
    await settle();
    expect(text('.line')).toBe('“how many stars”');
    heard.hearing(false);
    heard.sentence('question', 'How many stars does it have?');
    await settle();
    expect(asked[0]).toEqual({ question: 'How many stars does it have?', history: [], page: 'support', spoken: true });
    expect(text('.line')).toBe('“How many stars does it have?”');
    send('step', { step: 'searching' });
    await settle(10);
    expect(text('.line')).toBe('Searching the site');
    await answer('Many.');
    expect(text('.pop.show .heard')).toBe('“How many stars does it have?”');
    expect(text('.pop.show .ans')).toBe('Many.');
    expect(text('.sr')).toBe('Many.');
    await settle(1700);
    expect(text('.line')).toBe('Listening');
    expect(text('.pop.show .ans')).toBe('Many.');
    expect(micOpen).toBe(1);
    // A typed question has no such line above its answer.
    await press('.orb.r');
    await type('And forks?');
    await answer('Some.');
    expect(asked[1]).toEqual({ question: 'And forks?', history: [{ q: 'How many stars does it have?', a: 'Many.' }], page: 'support' });
    expect(shadow().querySelector('.heard')).toBeNull();
  });

  it('adds a sentence to the question at work, and stops when told to', async () => {
    await start('/support');
    await listen();
    heard.sentence('question', 'Does it run on');
    await settle();
    heard.sentence('question', 'a phone?');
    await settle();
    expect(stopped).toBeTrue();
    expect(asked[1]['question']).toBe('Does it run on\na phone?');
    stopped = false;
    heard.sentence('nothing', 'Okay.');
    await settle();
    expect(stopped).toBeFalse();
    heard.sentence('stop', 'Stop.');
    await settle();
    expect([stopped, bar.turns().length, micOpen]).toEqual([true, 0, 1]);
    expect(text('.line')).toBe('Stopped');
    bar.mute();
  });

  it('leaves everything as it was after talk that was not for it', async () => {
    await start('/support');
    await listen();
    heard.sentence('question', 'Is it free?');
    await settle();
    await answer('Yes.');
    for (let i = 0; i < 7; i += 1) {
      heard.sentence('question', 'Dinner is ready.');
      await settle();
      expect(text('.pop.show .ans')).withContext('while it is asked').toBe('Yes.');
      await answer('');
      expect([dock().classList.contains('m-listen'), text('.line'), text('.pop.show .ans')]).toEqual([true, 'Listening', 'Yes.']);
    }
    expect(bar.turns()).toEqual([{ q: 'Is it free?', a: 'Yes.' }]);
    // Nobody seems to be talking to it any more.
    heard.sentence('question', 'Come on, it gets cold.');
    await settle();
    await answer('');
    expect([micOpen, bar.mic()]).toEqual([0, 'off']);
    expect(text('.pop.show .ans')).toContain('did not seem to be for FSB');
    // The note goes first, and the answer is still under it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(text('.pop.show .ans')).toBe('Yes.');
  });

  it('knows whether a "yes" answers something', async () => {
    await start('/support');
    await listen();
    expect(heard.asked()).toBeFalse();
    heard.sentence('question', 'What about costs?');
    await settle();
    await answer('Shall I show you the page?');
    expect(heard.asked()).toBeTrue();
    heard.sentence('question', 'Yes.');
    await settle();
    expect(heard.asked()).withContext('while an answer is on its way').toBeFalse();
    await answer('Here.');
    expect(heard.asked()).toBeFalse();
    bar.mute();
  });

  it('asks for a press on Open, since a voice cannot give it', async () => {
    await start('/support');
    await listen();
    heard.sentence('question', 'Where do I report a bug?');
    await settle();
    send('act', { name: 'proposeLink', args: { target: 'issues' } });
    await answer('On GitHub.');
    await settle(1700);
    expect(text('.line')).toBe('Press Open to go there');
    // Talk in the room takes neither the link nor the visitor's say in it.
    heard.sentence('question', 'Dinner is ready.');
    await settle();
    await answer('');
    const opened = spyOn(window, 'open').and.returnValue({ opener: window } as unknown as Window);
    await press('.pop.show .cbtn.go');
    await settle(30);
    expect(opened).toHaveBeenCalledOnceWith('https://github.com/fullselfbrowsing/FSB/issues', '_blank');
    expect(text('.line')).toBe('Listening');
    bar.mute();
  });

  it('turns the microphone off on goodbye, when the tab is left, and when it cannot go on', async () => {
    await start('/support');
    await listen();
    heard.sentence('bye', 'Goodbye.');
    await settle();
    expect([micOpen, bar.mic(), shadow().querySelectorAll('.pop.show').length]).toEqual([0, 'off', 0]);
    await listen();
    const hidden = spyOnProperty(document, 'hidden').and.returnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(micOpen).toBe(0);
    expect(text('.pop.show .ans')).toBe('The mic went off when you left this tab.');
    // Permission that comes while nobody looks opens nothing either.
    await press('.mic');
    heard.open();
    await settle();
    expect([micOpen, bar.mic()]).toEqual([0, 'off']);
    hidden.and.returnValue(false);
    await listen();
    expect(shadow().querySelectorAll('.pop.show').length).toBe(0);
    heard.off('daily_limit');
    await settle();
    expect(bar.mic()).toBe('off');
    expect(text('.pop.show .ans')).toContain('You can still type your questions.');
    expect(text('.sr')).toBe(text('.pop.show .ans'));
  });

  it('turns the microphone off when no more questions are answered', async () => {
    await start('/support');
    await listen();
    heard.sentence('question', 'Hello?');
    await settle();
    send('error', { reason: 'daily_limit' });
    end();
    await settle(10);
    expect([micOpen, bar.mic()]).toEqual([0, 'off']);
    expect(text('.pop.show .ans')).toContain('all the questions one person can ask in a day');
    expect(text('.sr')).toBe(`${text('.pop.show .ans')} The mic is off.`);
  });

  it('says so when a sentence was lost or the microphone does not start', async () => {
    await start('/support');
    await listen();
    heard.sentence('lost', '');
    await settle();
    expect(text('.line')).toBe('That did not come through. Say it again.');
    heard.hearing(true);
    await settle();
    expect(text('.line')).toBe('Listening');
    await press('.orb.r');
    bar.loadVoice = async () => { throw new Error('offline'); };
    (bar as unknown as { voiceFile: undefined }).voiceFile = undefined;
    await press('.mic');
    expect(bar.mic()).toBe('off');
    expect(text('.pop.show .ans')).toBe('The microphone could not be started. Try again.');
  });
});
