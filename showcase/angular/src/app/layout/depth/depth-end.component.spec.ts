import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FOOTER_POSTS } from '../../core/blog/blog-posts';
import { DepthEndComponent } from './depth-end.component';

describe('DepthEndComponent', () => {
  it('gives the blog its own group: the newest posts, then all posts', async () => {
    await TestBed.configureTestingModule({
      imports: [DepthEndComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(DepthEndComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    const hrefs = (selector: string) => Array.from(root.querySelectorAll(`${selector} a`)).map((a) => a.getAttribute('href'));
    expect(hrefs('.fsb-end-group-blog')).toEqual([...FOOTER_POSTS.map((post) => post.path), '/blog']);
    expect(hrefs('[aria-labelledby="fsb-end-pages"]')).not.toContain('/blog');
  });
});
