import { Component, DOCUMENT, LOCALE_ID, OnDestroy, OnInit, Renderer2, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { emitLocaleHead } from '../../core/seo/locale-seo';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import { pageSchema } from '../../core/seo/page-schema';
import { injectVideo, videoSchema, type VideoKey } from '../../core/seo/video';

@Component({
  selector: 'app-video-page',
  templateUrl: './video-page.component.html',
  styleUrl: './video-page.component.scss',
})
export class VideoPageComponent implements OnInit, OnDestroy {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly locale = inject(LOCALE_ID);
  private readonly jsonLd = inject(PageJsonLdService);
  readonly video = injectVideo(inject(ActivatedRoute).snapshot.data['video'] as VideoKey);

  ngOnInit(): void {
    const { path, name, description, embedUrl, thumbnailUrl, imageAlt } = this.video;
    const page = pageSchema(this.locale, path, name, description);
    this.title.setTitle(name);
    this.meta.updateTag({ name: 'description', content: description });
    emitLocaleHead(this.renderer, this.doc, this.locale, path);
    const preview = { title: name, description, image: thumbnailUrl, 'image:alt': imageAlt };
    for (const [key, content] of Object.entries({
      ...preview, type: 'video.other', url: page.url, site_name: $localize`:@@site.name:FSB - Full Self-Browsing`,
      'image:width': '1280', 'image:height': '720', video: embedUrl, 'video:type': 'text/html',
      'video:width': '1280', 'video:height': '720',
    })) {
      this.meta.updateTag({ property: 'og:' + key, content });
    }
    for (const [key, content] of Object.entries({ ...preview, card: 'summary_large_image' })) {
      this.meta.updateTag({ name: 'twitter:' + key, content });
    }
    this.jsonLd.set('watch-video', videoSchema(this.video, page));
  }

  ngOnDestroy(): void {
    this.jsonLd.remove('watch-video');
    for (const property of ['og:video', 'og:video:type', 'og:video:width', 'og:video:height']) {
      this.meta.removeTag(`property="${property}"`);
    }
  }
}
