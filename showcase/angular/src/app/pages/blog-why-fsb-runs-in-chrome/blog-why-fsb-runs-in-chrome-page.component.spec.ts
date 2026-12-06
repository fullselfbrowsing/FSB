import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import manifest from '../../../../../../extension/manifest.json';
import { testEditorialArticle } from '../../core/blog/article-page.testing';
import { BlogWhyFsbRunsInChromePageComponent } from './blog-why-fsb-runs-in-chrome-page.component';

testEditorialArticle(BlogWhyFsbRunsInChromePageComponent);

it('documents each manifest permission once', () => {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(BlogWhyFsbRunsInChromePageComponent);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const rows = Array.from(root.querySelectorAll('.ba-permissions tbody th'), th => th.textContent?.trim());
  expect(rows).toEqual([...manifest.permissions, ...manifest.host_permissions]);
});
