#!/usr/bin/env node
// Adds the Android page's clips to the built site, once. It runs after every `ng build` (package.json "postbuild").
//
// `ng build` copies the assets into the folder of every language. The clips are in every language themselves, so angular.json
// leaves them out of the build. Every page asks for its clips under /assets/android, which is this one copy.

import { cpSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

cpSync(here('../../assets/android'), here('../../dist/showcase-angular/browser/assets/android'), {
  recursive: true,
  // scripts/build-android-clips.mjs keeps unfinished recordings in a hidden folder there.
  filter: (path) => !basename(path).startsWith('.'),
});
