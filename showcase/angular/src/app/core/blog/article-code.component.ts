import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';

@Component({
  selector: 'app-article-code',
  template: `
    <div class="ba-install">
      <code [attr.translate]="'no'">{{ value() }}</code>
      <button type="button" class="ba-copy" (click)="copy()">
        @if (state() === 'copied') {
          <span i18n="@@blog.grok.copied">Copied</span>
        } @else {
          <span i18n="@@blog.grok.copy">Copy</span>
        }
      </button>
      <span [class.ba-sr]="state() !== 'error'" class="ba-copy-status" role="status">{{ status() }}</span>
    </div>
  `,
  styleUrl: './blog-article.scss',
})
export class ArticleCodeComponent {
  private readonly doc = inject(DOCUMENT);
  private timer?: ReturnType<typeof setTimeout>;

  readonly value = input.required<string>();
  readonly state = signal<'idle' | 'copied' | 'error'>('idle');
  readonly status = computed(() => {
    switch (this.state()) {
      case 'copied': return $localize`:@@blog.article.clipboardSuccess:Copied to clipboard.`;
      case 'error': return $localize`:@@blog.article.clipboardError:Select the text to copy it manually.`;
      default: return '';
    }
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  async copy(): Promise<void> {
    try {
      const clipboard = this.doc.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error();
      await clipboard.writeText(this.value());
      clearTimeout(this.timer);
      this.state.set('copied');
      this.timer = setTimeout(() => this.state.set('idle'), 1800);
    } catch {
      clearTimeout(this.timer);
      this.state.set('error');
    }
  }
}
