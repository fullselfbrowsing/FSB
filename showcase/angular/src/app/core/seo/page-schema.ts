import { HOST, buildLocaleUrl } from './locale-seo';

/** Document identity is local to the language URL. The product it describes can have a shared identity. */
export function pageSchema(locale: string, path: string, title: string, description: string) {
  const url = buildLocaleUrl(locale, path);
  return {
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: title,
    description,
    inLanguage: locale,
    publisher: { '@id': `${HOST}/#org` },
  };
}

/** The blog and its articles link back through the same localized navigation hierarchy. */
export function blogBreadcrumbs(locale: string, path: string, articleTitle?: string) {
  const links = [
    { name: 'FSB', item: buildLocaleUrl(locale, '') },
    { name: $localize`:@@shell.footer.col.blog.title:Blog`, item: buildLocaleUrl(locale, '/blog') },
  ];
  if (articleTitle) links.push({ name: articleTitle, item: buildLocaleUrl(locale, path) });
  return {
    '@type': 'BreadcrumbList',
    itemListElement: links.map((link, i) => ({ '@type': 'ListItem', position: i + 1, ...link })),
  };
}
