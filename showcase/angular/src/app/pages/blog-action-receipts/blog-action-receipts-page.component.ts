import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ArticlePage } from '../../core/blog/article-page';
import { RECEIPTS_POST } from './blog-action-receipts.post';
import { formatInt, formatPercent, widthOf } from '../../core/blog/format';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import DATA from './blog-action-receipts.json';

@Component({
  selector: 'app-blog-action-receipts-page',
  imports: [RouterLink, BrandMarkComponent],
  templateUrl: './blog-action-receipts-page.component.html',
  styleUrl: '../../core/blog/blog-article.scss',
})
export class BlogActionReceiptsPageComponent {
  readonly article = new ArticlePage(RECEIPTS_POST, [
    { id: 'brc-jitter', label: $localize`:@@blog.receipts.jitter.title:The cost of a jittery page` },
    { id: 'brc-report', label: $localize`:@@blog.receipts.report.title:FSB’s change report` },
    { id: 'brc-measured', label: $localize`:@@blog.receipts.measured.title:The independent measurement` },
    { id: 'brc-agents', label: $localize`:@@blog.receipts.agents.title:What it means for browser agents` },
  ]);
  readonly view = this.article.view;
  readonly data = DATA;

  readonly example = JSON.stringify(DATA.example, null, 2);
  readonly truncationThreshold = formatInt(this.article.locale, DATA.reportTruncationThreshold);
  readonly minimumText = formatInt(this.article.locale, DATA.minTextLength);
  readonly runsPerArm = formatInt(this.article.locale, DATA.runsPerArm);
  readonly bars = DATA.test.map(row => ({
    id: row.id,
    label: row.id === 'html'
      ? $localize`:@@blog.receipts.measured.fullHtml:Full HTML`
      : $localize`:@@blog.receipts.measured.receipt:Action receipt`,
    percent: formatPercent(this.article.locale, row.fraction),
    width: widthOf(row.fraction, 1),
  }));
  readonly before = this.bars[0].percent;
  readonly after = this.bars[1].percent;
}
