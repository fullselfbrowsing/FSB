import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ArticlePage } from '../../core/blog/article-page';
import { MIT_POST } from '../../core/blog/blog-posts';
import { formatDate } from '../../core/blog/format';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import DATA from './blog-fsb-is-mit.json';

@Component({
  selector: 'app-blog-fsb-is-mit-page',
  imports: [RouterLink, BrandMarkComponent],
  templateUrl: './blog-fsb-is-mit-page.component.html',
  styleUrl: '../../core/blog/blog-article.scss',
})
export class BlogFsbIsMitPageComponent {
  readonly article = new ArticlePage(MIT_POST, [
    { id: 'bmit-short', label: $localize`:@@blog.mit.short.title:The short version` },
    { id: 'bmit-changed', label: $localize`:@@blog.mit.changed.title:What changed` },
    { id: 'bmit-unblocks', label: $localize`:@@blog.mit.unblocks.title:What MIT opens up` },
    { id: 'bmit-build', label: $localize`:@@blog.mit.build.title:Projects building on FSB` },
    { id: 'bmit-cite', label: $localize`:@@blog.mit.cite.title:If you wrote about FSB` },
  ]);
  readonly view = this.article.view;
  readonly data = DATA;

  readonly mitDate = formatDate(this.article.locale, DATA.timeline[2].date!);
  readonly timeline = DATA.timeline.map(entry => ({
    ...entry,
    label: entry.date ? formatDate(this.article.locale, entry.date) : '',
  }));
  private readonly changeDate = formatDate(this.article.locale, DATA.changeDate);
  private readonly allowed = $localize`:@@blog.mit.changed.allowed:Allowed`;
  private readonly licensed = $localize`:@@blog.mit.changed.licensed:Commercial license required`;
  private readonly termsById = {
    production: {
      label: $localize`:@@blog.mit.changed.production:Production use`,
      bsl: this.licensed, mit: this.allowed,
    },
    fork: {
      label: $localize`:@@blog.mit.changed.fork:Commercial fork in production`,
      bsl: this.licensed, mit: this.allowed,
    },
    redistribution: {
      label: $localize`:@@blog.mit.changed.redistribution:Redistribution`,
      bsl: $localize`:@@blog.mit.changed.redistributionBsl:Keep the BSL terms and display the license`,
      mit: $localize`:@@blog.mit.changed.redistributionMit:Keep the copyright and license notice`,
    },
    change: {
      label: $localize`:@@blog.mit.changed.changeDate:Change date`,
      bsl: $localize`:@@blog.mit.changed.apache:${this.changeDate}:date: to Apache 2.0`,
      mit: $localize`:@@blog.mit.changed.noChange:No scheduled change`,
    },
  };
  readonly terms = DATA.rows.map(id => ({ id, ...this.termsById[id as keyof typeof this.termsById] }));
}
