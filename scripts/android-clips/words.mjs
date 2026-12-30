// The words a phone shows in the clips, in each language: the app's own from its strings.xml, and the rest from
// words.json. There, android_* are Android's own words, from its Settings and Clock apps and its permission dialog;
// home_* are the home screen, the Clock and what the agent says it is doing; camera_* is the computer the camera sees.
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const more = JSON.parse(read('words.json'));

export const CLIPS = ['home', 'onboarding'];
// The site plays the clips of the languages in this list.
export const { languages: LANGUAGES } = JSON.parse(read('../../showcase/angular/src/app/core/android/android-clips.json'));
export const direction = language => ['ar', 'he'].includes(language) ? 'rtl' : 'ltr';

// Android's own names for some of the languages.
const FOLDERS = { en: '', id: '-in', he: '-iw', 'pt-BR': '-pt-rBR', 'zh-CN': '-zh-rCN', 'zh-TW': '-zh-rTW' };
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function appWords(language) {
  const xml = read(`../../android/app/src/main/res/values${FOLDERS[language] ?? `-${language}`}/strings.xml`);
  return Object.fromEntries([...xml.matchAll(/<string name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)].map(([, name, text]) => [name,
    text.replace(/&(\w+);/g, (all, entity) => ENTITIES[entity] ?? all).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')]));
}

/** Everything `language`'s clips show, by the names the pages use. */
export function wordsFor(language) {
  const app = appWords(language), own = more[language];
  // The project writes Arabic with these digits everywhere.
  const locale = language === 'ar' ? 'ar-u-nu-latn' : language;
  const time = (hour, minute) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
    .formatToParts(Date.UTC(2026, 0, 1, hour, minute)).filter(part => part.type !== 'dayPeriod').map(part => part.value).join('').trim();
  const between = (from, to) => from + ({ ja: '～', ko: ' ~ ' }[language] ?? ' – ') + to;
  return {
    ...app, ...own,
    home_done: app.consent_done,
    // What the user has asked the agent on the computer, so without the quotation marks.
    camera_asked: app.onboarding_pair_phrase.replace(/^[«“„「"]\s*|\s*[»”“」"]$/g, ''),
    home_review_time: between(time(10, 0), time(10, 45)),
    home_ship_time: between(time(14, 0), time(14, 30)),
    blocked: app.common_sentences.replace('%1$s', () => `*${app.onboarding_blocked}*`).replace('%2$s', () => app.onboarding_blocked_how),
    scanned: app.onboarding_scanned.replace('%1$s', app.onboarding_wifi),
    until: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(Date.UTC(2027, 1, 19)),
    // The day on the calendar in the READMEs, where nothing can be drawn live: Tuesday the 15th.
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 11, 15)),
  };
}

/** Only the words the page of `clip` shows. */
export function clipWords(clip, language) {
  const names = new Set(read(`${clip}.html`).match(/\w+/g));
  return Object.fromEntries(Object.entries(wordsFor(language)).filter(([name]) => names.has(name)));
}
