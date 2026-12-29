'use strict';

/**
 * The website assistant's two halves agree: what the server may send, the browser
 * understands, and every page, question and link it may name exists on the site.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const angular = path.join(root, 'showcase', 'angular');
const ts = require(path.join(angular, 'node_modules', 'typescript'));
const { CONTRACT } = require(path.join(root, 'showcase/server/src/concierge/contract.js'));
const { toolDefinitions } = require(path.join(root, 'showcase/server/src/concierge/prompt.js'));
const { FIGURE_VIEWS } = require(path.join(root, 'showcase/server/src/concierge/figures.js'));
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function loadMirror() {
  const source = read('showcase/angular/src/app/core/assistant/assistant-contract.ts');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  new Function('module', 'exports', outputText)(module, module.exports);
  return module.exports;
}
const mirror = loadMirror();

test('addresses, steps, acts, links and limits are the same on both sides', () => {
  assert.equal(mirror.ASSISTANT_ASK, CONTRACT.BASE_PATH + CONTRACT.PATHS.ask);
  assert.equal(mirror.ASSISTANT_STATUS, CONTRACT.BASE_PATH + CONTRACT.PATHS.status);
  assert.equal(mirror.ASSISTANT_SPEECH, CONTRACT.BASE_PATH + CONTRACT.PATHS.speech);
  assert.deepEqual([...mirror.STEPS], [...CONTRACT.STEPS]);
  assert.deepEqual([...mirror.ACTS], [...CONTRACT.ACTS]);
  assert.deepEqual([...mirror.SUPPORT_QUESTIONS], [...CONTRACT.SUPPORT_QUESTIONS]);
  assert.deepEqual(Object.keys(mirror.LINKS), [...CONTRACT.LINKS]);
  for (const [name, value] of Object.entries(mirror.LIMITS)) assert.equal(value, CONTRACT.LIMITS[name], name);
});

test('every page the assistant may open has a route and a name', async () => {
  const { PAGES } = await import(pathToFileURL(path.join(angular, 'scripts/build-concierge-index.mjs')).href);
  const routes = read('showcase/angular/src/app/app.routes.ts');
  for (const page of PAGES) {
    assert.equal(mirror.pathOfPage(page.id), `/${page.path}`, page.id);
    assert.equal(mirror.pageOfPath(`/${page.path}`), page.id);
    if (page.path) assert.match(routes, new RegExp(`path: '${page.path.split('/')[0]}`), page.path);
  }
  const ids = new Set(PAGES.map((page) => page.id));
  for (const id of Object.keys(mirror.PAGE_NAMES)) assert.ok(ids.has(id), `${id} is not in the index`);
});

test('every view of the Stats page is described, has its numbers and can be opened', async () => {
  const { VIEWS, indexViews } = await import(pathToFileURL(path.join(angular, 'scripts/build-concierge-index.mjs')).href);
  const source = read('showcase/angular/src/app/pages/stats/stats-page.component.ts');
  const { page, chunks } = indexViews({ id: 'stats', title: 'Statistics', name: 'Stats' }, source);
  assert.deepEqual(page.sections, ['Stars', 'Commits', 'Active now', 'Tokens', 'Popular']);
  assert.deepEqual([...page.views].sort(), [...FIGURE_VIEWS].sort(), 'figures.js has a line for each view');
  page.views.forEach((view, at) => assert.deepEqual([chunks[at].s, chunks[at].h, chunks[at].x.startsWith(VIEWS[view])], [at, `Stats: ${page.sections[at]}`, true]));
  // A view the page gains or loses stops the build, so the assistant never tells of a page that is gone.
  assert.throws(() => indexViews({ id: 'stats' }, source.replace("id: 'fsb-tokens'", "id: 'fsb-costs'")), /has the views .*fsb-costs/);
  assert.throws(() => indexViews({ id: 'stats' }, 'nothing here'), /has the views \(none\)/);
  // The numbers in the index are the ones on the page's buttons (assistant-pointer.ts presses them).
  const html = read('showcase/angular/src/app/pages/stats/stats-page.component.html');
  assert.match(html, /\[attr\.data-view-shown\]="viewNumber\(selectedView\)"/);
  assert.match(html, /<button type="button" \[attr\.data-view\]="viewNumber\(opt\.id\)"/);
});

test('the index reads a button that is part of a sentence, and a line of the Android page only once', async () => {
  const { PAGES, readBlocks } = await import(pathToFileURL(path.join(angular, 'scripts/build-concierge-index.mjs')).href);
  const { blocks } = readBlocks(`<main>
    <p><button class="play" type="button">Google Play</button> doesn’t allow agents.</p>
    <button class="more" type="button">Why not <u>Google Play</u>?</button>
    <button class="faq-question" type="button">Is it free?</button>
    <p><a href="/"><span class="wide">Get the <u>browser extension</u> instead?</span><span class="narrow"><u>Browser extension</u> instead?</span></a></p>
  </main>`);
  assert.deepEqual(blocks.map(({ text }) => text), ['Google Play doesn’t allow agents.', 'Is it free?', 'Get the browser extension instead?']);
  // The two classes are the page's own, and the page goes by the app's name rather than by its long title.
  const html = read('showcase/angular/src/app/pages/android/android-page.component.html');
  assert.match(html, /<p i18n="@@android\.hero\.note"><button class="play"/);
  for (const name of ['narrow', 'wide']) assert.ok(html.includes(`<span class="${name}" i18n="@@android.hero.extension`), name);
  assert.equal(PAGES.find(({ id }) => id === 'android').title, 'FSB for Android');
});

test('the questions are the ones on the Support page', () => {
  const support = read('showcase/angular/src/app/pages/support/support-page.component.ts');
  for (const id of CONTRACT.SUPPORT_QUESTIONS) assert.ok(support.includes(`\n  ${id}: {\n    q: `), id);
});

test('links are fixed https addresses, and guides point at files in this repository', () => {
  for (const [name, { url, name: words }] of Object.entries(mirror.LINKS)) {
    assert.match(url, /^https:\/\/(github\.com\/fullselfbrowsing\/FSB|chromewebstore\.google\.com|clawhub\.ai)(\/|$)/, name);
    assert.ok(words.length > 0);
    const file = /\/blob\/main\/(.+)$/.exec(url)?.[1];
    if (file) assert.ok(fs.existsSync(path.join(root, file)), file);
  }
});

test('the model is given no tool that opens a link, and may pass over only what was spoken', () => {
  const names = (options) => toolDefinitions({ pageIds: ['home', 'support'], docIds: ['doc-mcp'] }, options).map((tool) => tool.function.name);
  assert.deepEqual(names(), ['search_site', 'read_page', 'go_to_page', 'offer_link']);
  assert.deepEqual(names({ spoken: true }), [...names(), 'not_for_me']);
});

/** A tone at a device's own rate, through the site's audio script as the audio thread runs it. */
function convert(sampleRate, hertz) {
  const frames = [];
  let Frames = null;
  vm.runInNewContext(read('showcase/angular/public/voice-frames.js'), {
    sampleRate,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (frame) => frames.push(frame) }; } },
    registerProcessor: (name, processor) => {
      assert.ok(read('showcase/angular/src/app/core/assistant/assistant-voice.ts').includes(`new AudioWorkletNode(context, '${name}'`), name);
      Frames = processor;
    },
  });
  const processor = new Frames();
  for (let at = 0; at < sampleRate; at += 128) {
    assert.equal(processor.process([[Float32Array.from({ length: 128 }, (_, i) => Math.sin((2 * Math.PI * hertz * (at + i)) / sampleRate))]]), true);
  }
  assert.equal(processor.process([[]]), true, 'a microphone that has nothing yet does not end it');
  assert.ok(frames.every((frame) => frame.length === 320));
  const samples = frames.slice(1).flatMap((frame) => [...frame]);
  return {
    seconds: (frames.length * 320) / 16000,
    level: Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length) * Math.SQRT2,
    hertz: (samples.filter((sample, i) => i > 0 && samples[i - 1] < 0 && sample >= 0).length * 16000) / samples.length,
  };
}

test('the microphone reaches the listener at 16 kHz, whatever rate the device has', () => {
  const near = (value, wanted, by, message) => assert.ok(Math.abs(value - wanted) <= by, `${message}: ${value} is not ${wanted}`);
  for (const rate of [8000, 16000, 24000, 44100, 48000, 96000]) {
    const tone = convert(rate, 440);
    near(tone.seconds, 1, 0.03, `seconds at ${rate}`);
    near(tone.level, 1, 0.01, `level at ${rate}`);
    near(tone.hertz, 440, 3, `pitch at ${rate}`);
    // What 16 kHz cannot hold is gone. Without a filter it would come back as a tone nobody made.
    if (rate > 24000) near(convert(rate, 12000).level, 0, 0.003, `12 kHz at ${rate}`);
  }
});

test('the container gets every file of the extension that the website is built from', () => {
  // One that is missing would fail the build of a deploy, and nothing before it.
  const needed = new Set();
  const need = (file) => {
    if (needed.has(file)) return;
    needed.add(file);
    for (const [, next] of read(file).matchAll(/require\('(\.[\w./-]+\.js)'\)/g)) need(path.posix.join(path.posix.dirname(file), next));
  };
  const voice = read('showcase/angular/src/app/core/assistant/assistant-voice.ts');
  for (const [, file] of voice.matchAll(/^import .* from '[./]+\/(extension\/[\w./-]+\.js)';$/gm)) need(file);
  assert.ok(needed.size >= 2, [...needed].join(', '));
  const ignored = read('.dockerignore').split('\n');
  const literal = (text) => text.replace(/[/.]/g, '\\$&');
  for (const file of needed) {
    assert.ok(ignored.includes('!' + file), `.dockerignore keeps out ${file}`);
    assert.match(read('Dockerfile'), new RegExp(`^COPY (?:\\S+ )*${literal(file)} (?:\\S+ )*\\.\\./${literal(path.posix.dirname(file))}/`, 'm'), `Dockerfile leaves out ${file}`);
  }
});
