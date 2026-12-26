import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { DepthStateService } from '../../layout/depth/depth-state.service';
import { AssistantBarComponent } from './assistant-bar.component';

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

  async function start(url: string, available = true): Promise<void> {
    asked = [];
    stopped = false;
    spyOn(window, 'fetch').and.callFake(async (address, init) => {
      if (String(address).endsWith('/status')) return new Response(JSON.stringify({ ok: true, available }));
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
    fixture.detectChanges();
    await settle(20);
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
});
