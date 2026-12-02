import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';

@Component({
  selector: 'app-article-code',
  template: `
    <div class="ba-install">
      <code [attr.translate]="'no'">{{ value() }}</code>
      <button type="button" class="ba-copy" (click)="copy()">
        @if (copied()) {
          <span i18n="@@blog.grok.copied">Copied</span>
        } @else {
          <span i18n="@@blog.grok.copy">Copy</span>
        }
      </button>
      <span class="ba-sr" role="status">{{ status() }}</span>
    </div>
  `,
  styleUrl: './blog-article.scss',
})
export class ArticleCodeComponent {
  private readonly doc = inject(DOCUMENT);
  private timer?: ReturnType<typeof setTimeout>;

  readonly value = input.required<string>();
  readonly copied = signal(false);
  readonly status = signal('');

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  async copy(): Promise<void> {
    try {
      const clipboard = this.doc.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error();
      await clipboard.writeText(this.value());
      this.copied.set(true);
      this.status.set($localize`:@@blog.article.clipboardSuccess:Copied to clipboard.`);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.copied.set(false);
        this.status.set('');
      }, 1800);
    } catch {
      this.status.set($localize`:@@blog.article.clipboardError:Select the text to copy it manually.`);
    }
  }
}
