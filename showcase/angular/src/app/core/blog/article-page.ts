import { LOCALE_ID, inject } from '@angular/core';

import { buildLocaleUrl } from '../seo/locale-seo';
import { ArticleNav } from './article-nav';
import { applyArticleHead } from './article-seo';
import type { EditorialPost } from './blog-posts';
import { formatDate, formatInt } from './format';

export interface ArticleSection {
  readonly id: string;
  readonly label: string;
}

export class ArticlePage {
  readonly locale = inject(LOCALE_ID);
  readonly nav: ArticleNav;
  readonly view;
  readonly title: string;
  readonly kicker: string;
  readonly dek: string;

  constructor(readonly post: EditorialPost, readonly sections: readonly ArticleSection[]) {
    this.title = post.title();
    this.kicker = post.kicker();
    this.dek = post.dek();
    this.view = {
      publishedLabel: formatDate(this.locale, post.published),
      readMinutes: formatInt(this.locale, post.readingMinutes),
    };
    this.nav = new ArticleNav(sections.map(section => section.id), new URL(buildLocaleUrl(this.locale, post.path)).pathname);
    applyArticleHead({
      ...post, headline: this.title, description: this.dek, category: this.kicker, sections,
    }, this.locale);
  }
}
