import { inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { HOST } from './locale-seo';
import { pageSchema } from './page-schema';
import VIDEOS from './videos.json';

const videos = {
  nineAgents: {
    ...VIDEOS.nineAgents,
    name: $localize`:@@nineAgents.meta.title:Nine agents in nine tabs with FSB`,
    description: $localize`:@@nineAgents.meta.description:Watch nine AI agents work in parallel across two Chrome profiles and one Brave window. Each agent uses its own tab to find templates, icons or fonts for three projects.`,
    imageAlt: $localize`:@@nineAgents.og.imageAlt:FSB’s nine-tab map beside an agent browsing templates in Brave`,
  },
  onboarding: {
    ...VIDEOS.onboarding,
    name: $localize`:@@onboarding.meta.title:Connect Cursor to Chrome with FSB`,
    description: $localize`:@@onboarding.meta.description:Install the FSB extension in Chrome, choose Cursor and run the MCP setup command in your terminal. The video also shows how to connect all supported clients at once.`,
    imageAlt: $localize`:@@onboarding.og.imageAlt:Selecting Cursor in the FSB MCP installer`,
  },
};

export type VideoKey = keyof typeof videos;

export function injectVideo(key: VideoKey) {
  const video = videos[key];
  // Only the two player URLs in the bundled catalog can reach this resource binding.
  const player = inject(DomSanitizer).bypassSecurityTrustResourceUrl(video.embedUrl);
  return { ...video, player, fragment: 'demo-' + video.id };
}

export function videoSchema(video: ReturnType<typeof injectVideo>, page: ReturnType<typeof pageSchema>) {
  const id = HOST + video.path + '#' + video.fragment;
  const watchPage = page.url.endsWith(video.path);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        ...page,
        '@type': watchPage ? 'WebPage' : 'AboutPage',
        video: { '@id': id },
        ...(watchPage && { mainEntity: { '@id': id } }),
      },
      {
        '@type': 'VideoObject',
        '@id': id,
        name: video.name,
        alternateName: video.originalTitle,
        description: video.description,
        url: video.watchUrl,
        embedUrl: video.embedUrl,
        thumbnailUrl: video.thumbnailUrl,
        uploadDate: video.uploadDate,
        duration: video.duration,
        isPartOf: { '@id': page['@id'] },
        publisher: page.publisher,
        author: { '@type': 'Person', name: 'Parzival', url: 'https://www.youtube.com/@parzival5707' },
      },
    ],
  };
}
