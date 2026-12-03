import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ArticlePage } from '../../core/blog/article-page';
import { WEBWRIGHT_POST } from './blog-webwright-real-sessions.post';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import DATA from './blog-webwright-real-sessions.json';

@Component({
  selector: 'app-blog-webwright-real-sessions-page',
  imports: [RouterLink, BrandMarkComponent],
  templateUrl: './blog-webwright-real-sessions-page.component.html',
  styleUrl: '../../core/blog/blog-article.scss',
})
export class BlogWebwrightRealSessionsPageComponent {
  readonly article = new ArticlePage(WEBWRIGHT_POST, [
    { id: 'bww-shipped', label: $localize`:@@blog.webwright.shipped.title:What Microsoft shipped` },
    { id: 'bww-strength', label: $localize`:@@blog.webwright.strength.title:What Webwright gets right` },
    { id: 'bww-compare', label: $localize`:@@blog.webwright.compare.title:Where FSB fits` },
    { id: 'bww-use', label: $localize`:@@blog.webwright.use.title:Use both` },
  ]);
  readonly view = this.article.view;
  readonly data = DATA;

  private readonly rows = {
    browser: {
      label: $localize`:@@blog.webwright.compare.browser:Browser`,
      wright: $localize`:@@blog.webwright.compare.browserWright:Session launched by the agent`,
      fsb: $localize`:@@blog.webwright.compare.browserFsb:Your existing Chrome profile`,
    },
    signins: {
      label: $localize`:@@blog.webwright.compare.signins:Sign-ins`,
      wright: $localize`:@@blog.webwright.compare.signinsWright:Fresh session by default`,
      fsb: $localize`:@@blog.webwright.compare.signinsFsb:Your signed-in sites`,
    },
    model: {
      label: $localize`:@@blog.webwright.compare.model:Model`,
      wright: $localize`:@@blog.webwright.compare.modelWright:Model chosen for the coding harness`,
      fsb: $localize`:@@blog.webwright.compare.modelFsb:Model in your MCP client`,
    },
    state: {
      label: $localize`:@@blog.webwright.compare.state:What persists`,
      wright: $localize`:@@blog.webwright.compare.stateWright:Scripts, screenshots, and logs`,
      fsb: $localize`:@@blog.webwright.compare.stateFsb:Chrome profile, sign-ins, and tabs`,
    },
    work: {
      label: $localize`:@@blog.webwright.compare.work:Best fit`,
      wright: $localize`:@@blog.webwright.compare.workWright:Reusable public-web scripts`,
      fsb: $localize`:@@blog.webwright.compare.workFsb:Signed-in workflows`,
    },
  };
  readonly comparison = DATA.rows.map(id => ({ id, ...this.rows[id as keyof typeof this.rows] }));
}
