// Checks README.md and its 14 translations. Run `node android/scripts/check-readme.mjs`; it exits 1 on a finding.
// A smaller take on the translated README checks in tests/benchmark-assets-parity.test.js:
// a translation has the English file's anchors, images, links, commands and chart, and every local target exists.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRAMES, MAX_BYTES, THEMES, capture, rotating, still } from './build-readme-screens.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const LABELS = {
  en: 'English', es: 'Español', de: 'Deutsch', fr: 'Français', nb: 'Norsk bokmål', 'pt-BR': 'Português (Brasil)', id: 'Bahasa Indonesia',
  vi: 'Tiếng Việt', ru: 'Русский', he: 'עברית', ar: 'العربية', ja: '日本語', ko: '한국어', 'zh-CN': '简体中文', 'zh-TW': '繁體中文',
};
const RIGHT_TO_LEFT = ['he', 'ar'];
const fileOf = locale => (locale === 'en' ? 'README.md' : `README.${locale}.md`);
const findings = [];
const check = (ok, text) => { if (!ok) findings.push(text); };
const all = (doc, pattern) => [...doc.matchAll(pattern)].map(m => m[1]);

const MERMAID = /```mermaid\n[\s\S]*?```/;
/** Node names, arrows and classes of the chart, without its labels, which are translated. */
const shape = doc => (doc.match(MERMAID)?.[0] ?? '').replace(/"[^"]*"/g, '""').replace(/acc(Title|Descr):.*/g, 'acc$1');
const outside = doc => doc.replace(MERMAID, '');
/** Command, JSON and snapshot blocks. The prompt, in a `text` block, is translated. */
const commands = doc => all(outside(doc).replace(/^```text\n[\s\S]*?^```$/gm, ''), /^ *(```[\w-]+\n[\s\S]*?```)$/gm).join('\n');
const anchors = doc => all(doc, /<a id="([^"]+)"/g);
/** The pictures, with the clip of the agent at work in its English form: each guide shows it in its own language. */
const images = (doc, locale) => all(doc, /(?:src|srcset)="([^"]+)"/g).map(image => image.replace(`docs/assets/${locale}/`, 'docs/assets/'));
const links = doc => [...all(outside(doc), /\]\(([^)\s]+)\)/g), ...all(doc, /href="([^"]+)"/g)]
  .map(link => link.replace(/^README\.[\w-]+\.md$/, 'README.md')).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** GitHub's own heading anchors, for links into the docs. */
const headingAnchors = doc => all(doc, /^#{1,6} (.+)$/gm)
  .map(h => h.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-'));

const english = readFileSync(join(ROOT, 'README.md'), 'utf8');
for (const locale of Object.keys(LABELS)) {
  const file = fileOf(locale);
  if (!existsSync(join(ROOT, file))) { findings.push(`${file} is missing`); continue; }
  const doc = readFileSync(join(ROOT, file), 'utf8');
  check(!/\p{Extended_Pictographic}/u.test(doc.replace(/[©®™]/g, '')), `${file} has an emoji`);
  for (const [other, label] of Object.entries(LABELS)) {
    const wanted = other === locale ? `<strong>${label}</strong>` : `<a href="${fileOf(other)}">${label}</a>`;
    check(doc.includes(wanted), `${file} language row lacks ${label}`);
  }
  for (const target of new Set([...links(doc), ...all(doc, /(?:src|srcset)="([^"]+)"/g)])) {
    if (/^(https?:|mailto:)/.test(target)) continue;
    const [path, hash] = target.split('#');
    if (path) check(existsSync(join(ROOT, path)), `${file} points at ${path}, which does not exist`);
    if (!hash || path.endsWith('.svg')) continue;
    const text = path ? readFileSync(join(ROOT, path), 'utf8') : doc;
    check(anchors(text).includes(hash) || (path && headingAnchors(text).includes(hash)), `${file} points at ${target}, which has no such anchor`);
  }
  if (locale === 'en') continue;
  check(same(anchors(doc), anchors(english)), `${file} anchors differ from README.md`);
  check(same(images(doc, locale), images(english, 'en')), `${file} images differ from README.md`);
  check(same(links(doc), links(english)), `${file} links differ from README.md`);
  check(commands(doc) === commands(english), `${file} commands differ from README.md`);
  check(shape(doc) === shape(english), `${file} chart differs from README.md`);
  for (const [name, pattern] of [['headings', /^(#{2,3}) /gm], ['folds', /(<\/details>)/g], ['list items', /^ *(- |\*\*\d\.)/gm], ['table rows', /^(\|)/gm]]) {
    check(all(doc, pattern).length === all(english, pattern).length, `${file} has ${all(doc, pattern).length} ${name}, README.md has ${all(english, pattern).length}`);
  }
  check(RIGHT_TO_LEFT.includes(locale) === doc.startsWith(`<div dir="rtl" lang="${locale}">`), `${file} direction is wrong`);
}

for (const theme of THEMES) {
  for (const name of FRAMES.flat()) check(existsSync(join(ROOT, capture(name, theme))), `${capture(name, theme)} is missing`);
  check(existsSync(join(ROOT, still(theme))), `${still(theme)} is missing`);
  const image = readFileSync(join(ROOT, rotating(theme)));
  check(image.includes('ANIM') && image.toString('latin1').split('ANMF').length - 1 >= FRAMES.length, `${rotating(theme)} is not animated`);
  check(statSync(join(ROOT, rotating(theme))).size <= MAX_BYTES, `${rotating(theme)} is over ${MAX_BYTES} bytes`);
  // The clip of the agent at work is the root README's. tests/benchmark-assets-parity.test.js checks how it plays.
  for (const locale of Object.keys(LABELS)) {
    const own = `docs/assets/${locale === 'en' ? '' : `${locale}/`}android-demo-${theme}.avif`;
    const shown = existsSync(join(ROOT, '..', own)) ? own : `docs/assets/android-demo-${theme}.avif`;
    check(readFileSync(join(ROOT, fileOf(locale)), 'utf8').includes(`srcset="../${shown}"`), `${fileOf(locale)} does not show ${shown}`);
  }
}

if (findings.length) {
  console.error(findings.join('\n'));
  process.exit(1);
}
console.log(`README checks passed: ${Object.keys(LABELS).length} languages, ${FRAMES.flat().length * THEMES.length} captures`);
