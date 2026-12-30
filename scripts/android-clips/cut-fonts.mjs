#!/usr/bin/env node
// Cuts Android's Noto fonts down to the characters in the clips and in the phones of the READMEs, for the languages
// Roboto has no letters for. Run it when the recorder reports a character without a font. It takes a folder with the font
// files from a phone or emulator:
//   adb pull /system/fonts <folder> && node scripts/android-clips/cut-fonts.mjs <folder>
// Needs hb-subset, from HarfBuzz.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS, clipWords, wordsFor } from './words.mjs';

const CJK = 'NotoSansCJK-Regular.ttc';
// The weights the pages use. The font holds them all, but cut to one weight each, because Chrome on a Mac draws a variable
// font of this kind too heavy where the letters are light and too thin where they are dark.
const WEIGHTS = [400, 500, 600, 700, 800];
// The language, the file it becomes, the font it comes from, which one inside a collection, and its weight there.
const FONTS = [
  ['ar', 'ar-400.ttf', 'NotoNaskhArabic-Regular.ttf'], ['ar', 'ar-700.ttf', 'NotoNaskhArabic-Bold.ttf'],
  ['he', 'he-400.ttf', 'NotoSansHebrew-Regular.ttf'], ['he', 'he-700.ttf', 'NotoSansHebrew-Bold.ttf'],
  ...['ja', 'ko', 'zh-CN', 'zh-TW'].flatMap((language, index) => WEIGHTS.map(weight => [language, `${language}-${weight}.otf`, CJK, index, weight])),
];

const [from] = process.argv.slice(2);
if (!from) throw new Error("say where Android's fonts are");
for (const [language, name, font, index = 0, weight] of FONTS) {
  const text = CLIPS.flatMap(clip => Object.values(clipWords(clip, language))).join('') + wordsFor(language).weekday;
  const letters = [...new Set(text)].filter(letter => letter > '\x7f').sort().join('');
  execFileSync('hb-subset', [join(from, font), `--face-index=${index}`, `--text=${letters}`,
    // Without `halt`, Chrome gives a full stop at the end of a line its full width, as Android does.
    '--layout-features-=halt',
    // The other three hold the letters for vertical text, and as other countries write them.
    ...(weight ? ['--layout-features-=vert,vrt2,locl', `--variations=wght=${weight}`, '--downgrade-cff2'] : []),
    `--output-file=${fileURLToPath(new URL(`fonts/${name}`, import.meta.url))}`], { stdio: 'inherit' });
  console.log(name, [...letters].length, 'characters');
}
