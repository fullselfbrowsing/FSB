import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type Brand = 'fsb' | 'grok-bot';

/* Bound as a custom property rather than written into the stylesheet, so the build leaves the
   root-relative asset path alone (the agents page binds its provider marks the same way). */
const GROK_BOT_MASK = 'url("/assets/providers/grok-bot.png")';

/**
 * The FSB wordmark or the Grok Bot mark, sized by the parent's font-size and drawn in
 * currentColor so it follows the theme. Decorative: always pair it with visible or visually
 * hidden text that names the brand.
 */
@Component({
  selector: 'app-brand-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class.is-fsb]': "brand() === 'fsb'",
    '[class.is-grok-bot]': "brand() === 'grok-bot'",
    '[style.--brand-mark-mask]': "brand() === 'grok-bot' ? grokBotMask : null",
  },
  template: `
    @if (brand() === 'fsb') {
      <span class="bm-row">
        <span class="bm-f"></span>
        <span class="bm-s"></span>
        <svg class="bm-b" viewBox="-3 -3 78 103" focusable="false">
          <path d="M0 0 L40 0 C58 0 70 10 70 26 C70 38 62 46 50 49 C64 51 72 60 72 74 C72 90 60 100 40 100 L0 100 Z"></path>
        </svg>
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: baseline;
      line-height: 1;
    }

    .bm-row {
      display: inline-flex;
      align-items: baseline;
      font-family: 'Poppins', system-ui, sans-serif;
      letter-spacing: 0;
      line-height: 1;
    }

    .bm-f { font-weight: 100; }
    .bm-f::before { content: 'F'; }
    .bm-s { font-weight: 900; }
    .bm-s::before { content: 'S'; }

    .bm-b {
      display: inline-block;
      width: auto;
      height: 0.74em;
      margin-left: 0.01em;
      fill: currentColor;
      vertical-align: baseline;
    }

    :host(.is-grok-bot) {
      width: 1.15em;
      height: 1.15em;
      background-color: currentColor;
      -webkit-mask: var(--brand-mark-mask) center / contain no-repeat;
      mask: var(--brand-mark-mask) center / contain no-repeat;
      vertical-align: -0.2em;
    }
  `,
})
export class BrandMarkComponent {
  readonly brand = input.required<Brand>();
  protected readonly grokBotMask = GROK_BOT_MASK;
}
