// Phase 261 / ROUTE-02 -- MIRROR of showcase/angular/src/app/core/i18n/locale-constants.ts
// CI invariant: showcase/angular/scripts/verify-locale-sync.mjs asserts the two
// files declare identical LOCALES lists. Any divergence fails CI.
'use strict';

const SOURCE_LOCALE = 'en';

const LOCALES = ['en', 'es', 'de', 'fr', 'nb', 'pt-BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh-CN', 'zh-TW'];

const LOCALE_NATIVE_LABELS = {
  'en':    'English',
  'es':    'Espanol',
  'de':    'Deutsch',
  'fr':    'Fran\u00e7ais',
  'nb':    'Norsk bokm\u00e5l',
  'pt-BR': 'Português (Brasil)',
  'id':    'Bahasa Indonesia',
  'vi':    'Ti\u1ebfng Vi\u1ec7t',
  'ru':    '\u0420\u0443\u0441\u0441\u043a\u0438\u0439',
  'he':    '\u05e2\u05d1\u05e8\u05d9\u05ea',
  'ar':    '\u0627\u0644\u0639\u0631\u0628\u064a\u0629',
  'ja':    '\u65e5\u672c\u8a9e',
  'ko':    '\ud55c\uad6d\uc5b4',
  'zh-CN': '\u7b80\u4f53\u4e2d\u6587',
  'zh-TW': '\u7e41\u9ad4\u4e2d\u6587'
};

const LOCALE_SUBPATHS = {
  'en':    '',
  'es':    'es',
  'de':    'de',
  'fr':    'fr',
  'nb':    'nb',
  'pt-BR': 'pt-BR',
  'id':    'id',
  'vi':    'vi',
  'ru':    'ru',
  'he':    'he',
  'ar':    'ar',
  'ja':    'ja',
  'ko':    'ko',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW'
};

function isValidLocale(value) {
  return typeof value === 'string' && LOCALES.includes(value);
}

module.exports = {
  SOURCE_LOCALE,
  LOCALES,
  LOCALE_NATIVE_LABELS,
  LOCALE_SUBPATHS,
  isValidLocale
};
