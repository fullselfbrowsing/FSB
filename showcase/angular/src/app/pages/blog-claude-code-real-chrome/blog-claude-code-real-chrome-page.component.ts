import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ArticlePage } from '../../core/blog/article-page';
import { CLAUDE_POST } from './blog-claude-code-real-chrome.post';
import { ArticleCodeComponent } from '../../core/blog/article-code.component';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import DATA from './blog-claude-code-real-chrome.json';

@Component({
  selector: 'app-blog-claude-code-real-chrome-page',
  imports: [RouterLink, BrandMarkComponent, ArticleCodeComponent],
  templateUrl: './blog-claude-code-real-chrome-page.component.html',
  styleUrl: '../../core/blog/blog-article.scss',
})
export class BlogClaudeCodeRealChromePageComponent {
  readonly article = new ArticlePage(CLAUDE_POST, [
    { id: 'bcc-why', label: $localize`:@@blog.claude.why.title:Why use your existing browser?` },
    { id: 'bcc-setup', label: $localize`:@@blog.claude.setup.title:Connect in three steps` },
    { id: 'bcc-reviews', label: $localize`:@@blog.claude.reviews.title:What people say` },
    { id: 'bcc-try', label: $localize`:@@blog.claude.try.title:Things to try` },
    { id: 'bcc-know', label: $localize`:@@blog.claude.know.title:Good to know` },
  ]);
  readonly view = this.article.view;
  readonly data = DATA;

  readonly firstPrompt = $localize`:@@blog.claude.setup.prompt:Use FSB to summarize the page I have open and list the main links.`;
}
