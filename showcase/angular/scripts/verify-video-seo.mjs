#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { validateVideoSitemap } from './validate-video-sitemap.mjs';
import { HOST, decode, jsonLdNodes as nodes, visibleText as text } from './verify-marketing-i18n-seo.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = process.env.DIST_ROOT || join(root, '..', 'dist', 'showcase-angular', 'browser');
const { nineAgents, onboarding, trailer } = JSON.parse(readFileSync(join(root, 'src/app/core/seo/videos.json'), 'utf8'));
const registry = readFileSync(join(root, 'src/app/core/i18n/locale-constants.ts'), 'utf8');
const locales = registry.match(/LOCALES\s*=\s*\[([^\]]+)\]/)[1]
  .split(',').map(value => value.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
const featured = [nineAgents, onboarding];
assert.equal(validateVideoSitemap(sitemap), locales.length * featured.length, 'All localized video entries must pass Google\'s XSD');
const sitemapEntries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(match => match[1]);

function xmlField(xml, field) {
  const value = xml.match(new RegExp(`<${field}>([\\s\\S]*?)</${field}>`))?.[1];
  assert.ok(value, `Missing sitemap field ${field}`);
  return decode(value);
}

for (const media of featured) {
  assert.equal(media.embedUrl, `https://www.youtube-nocookie.com/embed/${media.id}`);
  assert.equal(media.watchUrl, `https://www.youtube.com/watch?v=${media.id}`);
  const thumbnail = new URL(media.thumbnailUrl);
  assert.equal(thumbnail.origin, HOST);
  assert.ok(readFileSync(join(dist, thumbnail.pathname)).length > 0, 'Published thumbnail');
}
assert.notEqual(nineAgents.thumbnailUrl, onboarding.thumbnailUrl);

function verifyVideo(html, url, locale, media, about = false) {
  const graph = nodes(html);
  const videos = graph.filter(node => node['@type'] === 'VideoObject');
  assert.equal(videos.length, 1, `${url}: exactly one VideoObject`);
  const video = videos[0];
  assert.equal(video['@id'], `${HOST}${media.path}#demo-${media.id}`, `${url}: stable identity`);
  assert.equal(video.inLanguage, undefined, `${url}: localized metadata must not claim translated audio`);
  for (const key of ['embedUrl', 'thumbnailUrl', 'uploadDate', 'duration']) {
    assert.equal(video[key], media[key], `${url}: ${key}`);
  }
  assert.equal(video.alternateName, media.originalTitle);
  assert.equal(video.url, media.watchUrl);
  const page = graph.find(node => node['@type'] === (about ? 'AboutPage' : 'WebPage'));
  assert.equal(page.url, url);
  assert.equal(page.inLanguage, locale);
  assert.equal(page.video['@id'], video['@id']);
  assert.equal(video.isPartOf['@id'], page['@id']);
  const frames = html.match(/<iframe\b[^>]*>/g) || [];
  assert.equal(frames.length, 1, `${url}: one player in initial HTML`);
  assert.ok(frames[0].includes(`src="${video.embedUrl}"`) && frames[0].includes('loading="eager"'), url);
  const article = html.match(new RegExp(`<article[^>]* id="demo-${media.id}"[^>]*>([\\s\\S]*?)</article>`))?.[1];
  assert.ok(article, `${url}: addressable video`);
  const heading = about ? 'h3' : 'h1';
  assert.equal(text(article.match(new RegExp(`<${heading}[^>]*>(.*?)</${heading}>`))[1]), video.name);
  assert.equal(text(article.match(/<p[^>]*>([\s\S]*?)<\/p>/)[1]), video.description);
  assert.ok(article.includes(`href="${media.watchUrl}"`), `${url}: YouTube link`);
  if (about) {
    const links = article.match(/<a\b[^>]*>/g);
    const original = links.find(tag => tag.includes(`id="demo-${trailer.id}"`));
    assert.ok(original?.includes(`href="${trailer.watchUrl}"`), 'Original trailer deep link');
    const featuredLink = links.find(tag => tag.includes('class="video-watch"'));
    assert.ok(featuredLink?.includes(`href="${media.watchUrl}"`), 'First-task demo link');
    return;
  }

  const entry = sitemapEntries.find(item => xmlField(item, 'loc') === url);
  assert.ok(entry, `${url}: watch page sitemap entry`);
  for (const [field, expected] of Object.entries({
    'video:title': video.name, 'video:description': video.description,
    'video:player_loc': video.embedUrl, 'video:thumbnail_loc': video.thumbnailUrl,
    'video:publication_date': video.uploadDate, 'video:duration': String(media.durationSeconds),
  })) assert.equal(xmlField(entry, field), expected, `${url}: ${field}`);
}

for (const locale of locales) {
  const prefix = locale === 'en' ? '' : '/' + locale;
  const readPage = path => readFileSync(join(dist, prefix, path, 'index.html'), 'utf8');
  const aboutUrl = HOST + prefix + '/about';
  verifyVideo(readPage('/about'), aboutUrl, locale, nineAgents, true);
  for (const media of featured) verifyVideo(readPage(media.path), HOST + prefix + media.path, locale, media);

  const support = readPage('/support');
  assert.ok(readPage('/').includes(`href="${prefix}${nineAgents.path}"`), `${locale}: localized demo link`);
  const install = support.match(/id="faq-install"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(install?.includes(`href="${prefix}${onboarding.path}"`), `${locale}: localized setup link`);
  const faq = nodes(support).find(node => node['@type'] === 'FAQPage');
  assert.equal(faq.url, aboutUrl.replace(/about$/, 'support'));
  assert.equal(faq.inLanguage, locale);
  const questions = [...support.matchAll(/<button\b[^>]*class="faq-question"[^>]*>([\s\S]*?)<\/button>/g)]
    .map(match => text(match[1]));
  assert.deepEqual(questions, faq.mainEntity.map(question => text(question.name)), `${locale}: visible FAQ question/schema parity`);
  const answers = [...support.matchAll(/class="faq-answer-inner"[^>]*>\s*<p[^>]*>([\s\S]*?)<\/p>/g)]
    .map(match => text(match[1]));
  assert.deepEqual(answers, faq.mainEntity.map(question => text(question.acceptedAnswer.text)), `${locale}: visible FAQ/schema parity`);
  // The page keeps the five questions people ask first; the site's assistant answers the rest.
  assert.equal(answers.length, 5);
  for (const route of ['', 'support']) {
    const other = readFileSync(join(dist, prefix, route, 'index.html'), 'utf8');
    assert.equal(nodes(other).filter(node => node['@type'] === 'VideoObject').length, 0);
  }
}
console.log(`Video XSD validation, metadata, initial HTML, localized video sitemaps, and FAQ parity passed for ${locales.length} locales.`);
