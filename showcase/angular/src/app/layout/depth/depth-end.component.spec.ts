import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { DepthEndComponent } from './depth-end.component';

describe('DepthEndComponent', () => {
  it('lists the blog as one of the pages, not as a group of its own', async () => {
    await TestBed.configureTestingModule({
      imports: [DepthEndComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(DepthEndComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    const hrefs = (selector: string) => Array.from(root.querySelectorAll(`${selector} a`)).map((a) => a.getAttribute('href'));
    expect(hrefs('[aria-labelledby="fsb-end-pages"]')).toEqual(['/', '/android', '/about', '/blog', '/privacy', '/support']);
    expect(root.querySelectorAll('.fsb-end-group').length).toBe(4);
  });
});
