/**
 * Online-Mind2Web benchmark parity.
 *
 * The leaderboard on the showcase home page, the README chart, the social card, the home
 * page's structured data and the llms crawler files all state the same result. Their numbers
 * come from showcase/angular/src/app/core/seo/online-mind2web.json; this test fails when any
 * of them drifts from that file or from the wording the site uses for the result.
 *
 * Regenerate the artwork with `node scripts/build-benchmark-assets.mjs --og`.
 *
 * The root README also ships in every showcase language. Each translation keeps the
 * English file's anchors, images, generated blocks and commands, so a deep link or an asset works
 * the same in every language; only the labels of the generated architecture diagram are translated.
 * Regenerate their shared blocks, badges and install picker with `node scripts/build-readme-art.mjs`,
 * the rotating screens with `node scripts/build-readme-screens.mjs` and the two phones with
 * `node scripts/build-readme-phones.mjs`.
 */

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label} -- ${detail}`); }
}

const RESULT_NOTE = 'Other values are transcribed from the leaderboard.';
// The project never describes this result with the past participle of "assist"; it is built
// from parts so this file does not contain it either.
const FORBIDDEN_TERM = new RegExp(`\\b${['as', 'sisted'].join('')}\\b`, 'i');
const METHOD_NOTE = 'Evaluation methods differ; numerical placement is illustrative, not an official leaderboard ranking.';

function pngSize(file) {
  const bytes = fs.readFileSync(file);
  const signature = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { signature, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The picture track of an animated AVIF: how long each frame stays, in seconds, and the longest run from one key frame to the next. */
function avifFrames(bytes) {
  const boxes = (from, to) => {
    const found = [];
    for (let at = from; at + 8 <= to;) {
      const size = bytes.readUInt32BE(at);
      if (size < 8) break;
      found.push({ type: bytes.toString('latin1', at + 4, at + 8), from: at + 8, to: at + size });
      at += size;
    }
    return found;
  };
  const inside = (box, ...path) => path.reduce((held, type) => held && boxes(held.from, held.to).find(child => child.type === type), box);
  const track = inside({ from: 0, to: bytes.length }, 'moov', 'trak', 'mdia');
  const [clock, table] = [inside(track, 'mdhd'), inside(track, 'minf', 'stbl')];
  if (!clock || !table) return { times: [], longestRun: Infinity };
  const timescale = bytes.readUInt32BE(clock.from + (bytes[clock.from] === 1 ? 20 : 12));
  const [durations, keys] = [inside(table, 'stts'), inside(table, 'stss')];
  const times = [];
  for (let i = 0; i < bytes.readUInt32BE(durations.from + 4); i++) {
    const entry = durations.from + 8 + i * 8;
    times.push(...Array(bytes.readUInt32BE(entry)).fill(bytes.readUInt32BE(entry + 4) / timescale));
  }
  // Without a list of key frames, every frame is one.
  if (!keys) return { times, longestRun: 1 };
  const starts = Array.from({ length: bytes.readUInt32BE(keys.from + 4) }, (_, i) => bytes.readUInt32BE(keys.from + 8 + i * 4));
  return { times, longestRun: Math.max(...starts.map((start, i) => (starts[i + 1] ?? times.length + 1) - start)) };
}

async function main() {
  const assets = await import(pathToFileURL(path.join(ROOT, 'scripts/build-benchmark-assets.mjs')).href);
  const data = assets.loadBenchmark();
  const { leaderboard, fsb } = data;
  const percent = (score) => `${score.toFixed(1)}%`;
  const result = `AI-reviewed result (${fsb.passed}/${fsb.total})`;

  console.log('\n--- data ---');
  check('ten leaderboard rows', leaderboard.length === 10, `${leaderboard.length} rows`);
  const scores = leaderboard.map((row) => row.score);
  check('rows are sorted by score', scores.every((score, i) => i === 0 || scores[i - 1] >= score), scores.join(', '));
  const fsbRows = leaderboard.filter((row) => row.fsb);
  check('exactly one FSB row', fsbRows.length === 1, `${fsbRows.length} FSB rows`);
  check('FSB score equals passed/total', fsbRows[0] && fsbRows[0].score === assets.fsbScore(data), `${fsbRows[0] && fsbRows[0].score} vs ${assets.fsbScore(data)}`);
  check('agent names are unique', new Set(leaderboard.map((row) => row.name)).size === leaderboard.length, 'duplicate agent name');

  console.log('\n--- README artwork ---');
  for (const [theme, file] of Object.entries(assets.SVG_PATHS)) {
    const committed = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    check(`${theme} SVG matches the generator`, committed === assets.renderBenchmarkSvg(data, theme), `rerun node scripts/build-benchmark-assets.mjs (${path.relative(ROOT, file)})`);
    check(`${theme} SVG states the FSB result`, committed.includes(result), result);
    // The README prose stays short; the chart is where its readers see the site's two caveats.
    check(`${theme} SVG carries both site notes`, committed.includes(RESULT_NOTE) && committed.includes(METHOD_NOTE), 'note missing');
    check(`${theme} SVG honors reduced motion`, committed.includes('prefers-reduced-motion'), 'missing reduced-motion rule');
  }
  const og = pngSize(assets.OG_PATH);
  check('social card is a 1200x630 PNG', og.signature && og.width === 1200 && og.height === 630, `${og.width}x${og.height}`);

  console.log('\n--- README ---');
  const readme = read('README.md');
  check('README links the benchmark from the hero', readme.includes('[Benchmark](#benchmark)') && readme.includes('href="' + data.reportUrl + '"'), 'nav or chart link missing');
  check('README has a Benchmark section', /^## Benchmark$/m.test(readme), 'missing ## Benchmark');
  for (const theme of ['dark', 'light']) {
    check(`README picture uses the ${theme} SVG`, readme.includes(`srcset="docs/assets/online-mind2web-${theme}.svg"`), `${theme} source missing`);
  }
  // The README picker shares its commands with the live showcase and also ships inside the npm tarball.
  require('node:child_process').execFileSync(process.execPath, ['scripts/build-readme-art.mjs', '--check'], { cwd: ROOT });
  const widget = JSON.parse(read('showcase/angular/src/app/pages/home/install-widget.json'));
  const packageReadme = read('mcp/README.md');
  const sections = [readme, packageReadme].map(doc => doc.match(/<div align="center">([\s\S]*?)<\/div>/u)?.[1] || '');
  for (const theme of ['dark', 'light']) {
    const name = `docs/assets/fsb-logo-${theme}.svg`;
    const logo = read(name);
    const ink = theme === 'dark' ? '#ffffff' : '#000000';
    const paths = assets.wordmarkPaths(-86, 36, 100, true);
    check(`both ${theme} README logos use the canonical wordmark`, sections.every(s => s.includes(name) && s.includes(`${name}#still`))
      && paths.every(part => logo.includes(part)) && logo.includes(`fill="${ink}"`), name);
    const fullName = [...logo.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).join('');
    check(`${theme} logo spells out the full name before folding`, fullName === 'FullSelf-Browsing'
      && logo.includes('--hold: 2200ms') && ['tuck', 'wipe-in', 'scan', 'settle', 'stroke-dashoffset', 'fill-opacity'].every(track => logo.includes('@keyframes ' + track)), name);
    check(`${theme} logo plays once and supports a still final frame`, logo.includes('@media (prefers-reduced-motion: no-preference)')
      && logo.includes(':root:target * { animation: none !important }') && !/infinite|:hover|<script\b|<image\b/.test(logo), name);
    check(`${theme} wordmark ships with the package`, logo === read(`mcp/${name}`), name);
  }
  check('both headers use version-free badges', sections.every(s => !/shields\.io\/(?:chrome-web-store|npm)\/v\/|badge\/version-|fsb_logo_.*\.png/.test(s)), 'version badge or tagged logo in header');
  // One generated badge names both browser builds. The store link replaces a separate install badge,
  // and the live counters (users, downloads, rating, stars) replace the last-commit date.
  const badges = ['badge/FSB-', 'extension-badge.svg', 'android-badge.svg', 'badge/license-', 'online-mind2web-badge.svg',
    'public-stats%2Fglobal', 'npm/dm/fsb-mcp-server', 'chrome-web-store/rating/', 'github/stars/', 'github/forks/', 'github/issues/'];
  const retiredBadges = /badge\/Web_Store-|badge\/Extension-|github\/last-commit\/|Users%20\(365d\)/;
  check('masthead includes the project and activity badges', badges.every(badge => sections[0].includes(badge)), 'missing badge');
  check('masthead drops the retired badges', !retiredBadges.test(sections[0]), 'install, Chrome-only, last-commit or 365d badge');
  const extensionBadge = read('docs/assets/extension-badge.svg');
  check('extension badge names Chrome and Safari with both marks', ['<symbol id="chrome"', '<symbol id="safari"', '>CHROME<', '>SAFARI<'].every(part => extensionBadge.includes(part)), 'badge content');
  const androidBadge = read('docs/assets/android-badge.svg');
  check('Android badge names the app beside the robot', ['<symbol id="android"', '>APP<', '>ANDROID<'].every(part => androidBadge.includes(part)), 'badge content');
  check('Safari mark is outlined from the showcase font', read('docs/assets/fa-safari.svg').includes('Font Awesome Free Safari by Fonticons, Inc. (CC BY 4.0)'), 'fa-safari.svg attribution');
  for (const name of ['install-picker-dark', 'install-picker-light', 'install-picker-compact-dark', 'install-picker-compact-light']) {
    const svg = read(`docs/assets/${name}.svg`);
    check(`${name} cycles every showcase client`, widget.clients.every(c => svg.includes(`>${c.flag}</text>`)) && svg.includes(`animation: rest ${widget.clients.length * widget.rotationMs}ms`), 'client or loop missing');
    check(`${name} holds still for reduced motion and #still`, svg.includes(':root:target * { animation: none !important }') && svg.includes('@media (prefers-reduced-motion: no-preference)'), 'motion guard missing');
    check(`${name} stays within 80 KB`, Buffer.byteLength(svg) <= 80 * 1024, `${Buffer.byteLength(svg)} bytes`);
  }
  check('npm masthead links to the package', sections[1].includes('www.npmjs.com/package/fsb-mcp-server'), 'missing npm badge');
  for (const [i, doc] of [readme, packageReadme].entries()) {
    const picker = doc.match(/<!-- install-picker:start -->([\s\S]*?)<!-- install-picker:end -->/)?.[1] || '';
    check(`picker ${i + 1} has copyable commands for all showcase clients`, widget.clients.every(c => picker.includes('```sh\n' + widget.command + ' ' + c.flag + '\n```')), 'missing fenced install command');
    check(`picker ${i + 1} has native client controls`, ['Claude Code', 'Codex', 'Cursor'].every(n => picker.includes(`<summary><strong>${n}</strong></summary>`)), 'missing client disclosure');
  }
  // npm shows the drawn connection figure. The root README draws the same path as a Mermaid diagram.
  check('package architecture uses both mobile and desktop figures', ['dark', 'light'].every(t => packageReadme.includes(`local-connection-${t}.svg`) && packageReadme.includes(`local-connection-compact-${t}.svg`)), 'missing themed diagram');
  check('README architecture opens with the high-level Mermaid diagram', /^## Architecture$\n\n[^\n]+\n\n<!-- architecture:start -->\n\n```mermaid\nflowchart TB\n/mu.test(readme) && !readme.includes('local-connection-'), 'diagram missing or connection figure still in README.md');
  check('README includes the full extension architecture as a native diagram', /^## Architecture$[\s\S]*?^```mermaid\nflowchart [\s\S]*?MV3 background worker/mu.test(readme), 'missing runtime map');
  check('package links to its complete architecture reference', packageReadme.includes('runtime.md#bridge-architecture') && read('mcp/docs/runtime.md').includes('accTitle: FSB MCP server and browser tools'), 'missing MCP architecture');
  const videos = JSON.parse(read('showcase/angular/src/app/core/seo/videos.json'));
  const demo = videos.nineAgents;
  const demoTitle = read('showcase/angular/src/app/core/seo/video.ts').match(/@@nineAgents.meta.title:([^`]+)/)[1];
  for (const file of ['README.md', 'mcp/README.md']) {
    const doc = read(file);
    check(`${file} finds the featured demo even with a second link`, doc.includes(demoTitle) && doc.includes(demo.watchUrl)
      && doc.includes('".video-demo-copy .video-watch"'), 'featured video walkthrough drift');
  }
  check('README links the video immediately after product screenshots',
    /readme-screens-light\.webp[^>]*>\s*<\/picture>\s*<\/a>\s*<!-- featured-video:start -->/.test(readme)
      && readme.includes(`href="https://full-selfbrowsing.com${demo.path}"`)
      && readme.includes(`src="showcase${new URL(demo.thumbnailUrl).pathname}"`), 'demo thumbnail missing');
  check('setup video is inside the README install picker', readme.match(/<!-- install-picker:start -->([\s\S]*?)<!-- install-picker:end -->/)[1]
    .includes(videos.onboarding.path), 'missing setup link');
  const resultsGuide = read('mind2web/README.md');
  check('README links its text alternative', readme.includes('mind2web/README.md#benchmark-results'), 'text alternative missing');
  for (const [index, row] of leaderboard.entries()) {
    const rank = String(index + 1).padStart(2, '0');
    const line = row.fsb ? `| **${rank}** | **FSB** | **${percent(row.score)}** |` : `| ${rank} | ${row.name} | ${percent(row.score)} |`;
    check(`README table row ${rank}`, resultsGuide.includes(line), line);
  }
  check('README states the result with its report link', resultsGuide.includes(`[${result}](${data.reportUrl})`), result);

  console.log('\n--- translated READMEs ---');
  const locales = await import(pathToFileURL(path.join(ROOT, 'scripts/readme-locales.mjs')).href);
  const screens = await import(pathToFileURL(path.join(ROOT, 'scripts/build-readme-screens.mjs')).href);
  const phones = await import(pathToFileURL(path.join(ROOT, 'scripts/build-readme-phones.mjs')).href);
  const SITE = 'https://full-selfbrowsing.com';
  const ids = doc => [...doc.matchAll(/<a id="([^"]+)"/g)].map(m => m[1]).join(' ');
  const assetsOf = doc => [...doc.matchAll(/\b(?:src|srcset)="([^"]+)"/g)].map(m => m[1]).join(' ');
  const markers = doc => [...doc.matchAll(/<!-- ([\w-]+:(?:start|end)) -->/g)].map(m => m[1]).join(' ');
  // The architecture diagram's labels are translated, so its structure is compared on its own.
  const architecture = /<!-- architecture:start -->([\s\S]*?)<!-- architecture:end -->/;
  const fences = doc => [...doc.replace(architecture, '').matchAll(/^```[\w-]*\n[\s\S]*?^```$/gm)].map(m => m[0]).join('\n');
  const diagramShape = doc => (doc.match(architecture)?.[1] || '').replace(/^\s*acc(?:Title|Descr): .*$/gm, '').replace(/"[^"]*"/g, '""').replace(/\[[^\]]*\]\(/g, '](');
  // Translations point site links at their own language; compare them in their English form.
  const links = doc => [...doc.matchAll(/\bhref="([^"]+)"|\]\(([^)\s]+)\)/g)].map(m => (m[1] || m[2])
    .replace(new RegExp(`^${SITE}/(?:${locales.LOCALES.filter(l => l !== 'en').join('|')})(?=[/#]|$)`), SITE)
    .replace(new RegExp(`^${SITE}#`), `${SITE}/#`)
    .replace(/^(android\/)?README\.[\w-]+\.md(?=#|$)/, '$1README.md')).sort().join(' ');
  check('README.md carries the KeePass disclaimer', readme.includes('FSB is not affiliated with KeePassXC or KeePass.'), 'decision 0019 line missing');
  for (const theme of ['dark', 'light']) {
    const file = `docs/assets/readme-screens-${theme}.webp`;
    const bytes = fs.existsSync(path.join(ROOT, file)) ? fs.readFileSync(path.join(ROOT, file)) : Buffer.alloc(0);
    const animated = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP' && bytes.includes(Buffer.from('ANIM'));
    check(`${theme} rotating screens are an animated WebP`, animated, `rerun node scripts/build-readme-screens.mjs (${file})`);
    check(`${theme} rotating screens stay within budget`, bytes.length > 0 && bytes.length <= screens.MAX_BYTES, `${bytes.length} bytes`);
    const still = `docs/assets/screenshots/${screens.SCREENS[0]}${theme === 'dark' ? '-dark' : ''}.webp`;
    check(`README hero holds the ${theme} first screen for reduced motion`, sections[0].includes(file) && sections[0].includes(`srcset="${still}"`), still);
  }
  // The phone app follows the video with two clips. Safari draws every frame since the last key frame again to show
  // the next one, so a clip with too few of them starts at full speed there and then falls behind.
  check('README shows the phones right after the video', /<!-- featured-video:end -->\s*<!-- android-screens:start -->/.test(sections[0]), 'phones moved');
  for (const [name, theme] of Object.keys(phones.CLIPS).flatMap(name => phones.THEMES.map(theme => [name, theme]))) {
    const [file, still] = [phones.clip(name, theme), phones.still(name, theme)];
    const [bytes, held] = [file, still].map(asset => fs.existsSync(path.join(ROOT, asset)) ? fs.readFileSync(path.join(ROOT, asset)) : Buffer.alloc(0));
    const { times, longestRun } = avifFrames(bytes);
    check(`${theme} phone ${name} plays at exactly ${phones.FPS} frames per second`, times.length > phones.FPS && times.every(time => time === 1 / phones.FPS), `${times.length} frames; rerun node scripts/build-readme-phones.mjs (${file})`);
    check(`${theme} phone ${name} has a key frame every ${phones.KEY_EVERY} frames`, longestRun <= phones.KEY_EVERY, `${longestRun} frames without one; Safari falls behind`);
    check(`${theme} phone ${name} stays within budget`, bytes.length > 0 && bytes.length <= phones.MAX_BYTES, `${bytes.length} bytes`);
    check(`README holds a still of the ${theme} phone ${name} for reduced motion`, held.length > 0 && !held.includes(Buffer.from('ANIM'))
      && sections[0].includes(`type="image/avif" srcset="${file}"`) && sections[0].includes(`(prefers-reduced-motion: reduce)" srcset="${still}"`), still);
  }
  const english = { ids: ids(readme), assets: assetsOf(readme), markers: markers(readme), fences: fences(readme), links: links(readme), diagram: diagramShape(readme) };
  for (const locale of locales.LOCALES) {
    const file = locales.readmePath(locale);
    const exists = fs.existsSync(path.join(ROOT, file));
    check(`${file} exists`, exists, 'missing translation');
    if (!exists) continue;
    const doc = read(file);
    const header = doc.match(/<div align="center">([\s\S]*?)<\/div>/u)?.[1] || '';
    check(`${file} header keeps every project and activity badge`, badges.every(badge => header.includes(badge)), 'missing badge');
    check(`${file} header stays version-free`, !/shields\.io\/(?:chrome-web-store|npm)\/v\/|badge\/version-|fsb_logo_.*\.png/.test(header), 'version badge in header');
    check(`${file} language row links every README`, locales.LOCALES.every(other => other === locale
      ? header.includes(`<strong>${locales.LABELS[other]}</strong>`)
      : header.includes(`<a href="${locales.readmePath(other)}">${locales.LABELS[other]}</a>`)), 'language row drift');
    if (locale === 'en') continue;
    check(`${file} keeps the English anchors`, ids(doc) === english.ids, 'anchor list differs from README.md');
    check(`${file} shows the same images`, assetsOf(doc) === english.assets, 'image list differs from README.md');
    check(`${file} keeps every generated block`, markers(doc) === english.markers, 'marker list differs from README.md');
    check(`${file} keeps the code and commands`, fences(doc) === english.fences, 'fenced blocks differ from README.md');
    check(`${file} draws the same architecture`, english.diagram.includes('flowchart TB') && diagramShape(doc) === english.diagram, 'Mermaid nodes or edges differ from README.md');
    check(`${file} links the same places`, links(doc) === english.links, 'link list differs from README.md');
  }
  for (const locale of locales.LOCALES) {
    const file = locales.readmePath(locale);
    if (!fs.existsSync(path.join(ROOT, file))) continue;
    const doc = read(file);
    check(`${file} runs the published MCP server`, !/fsb-mcp-server@(?!latest\b)/.test(doc) && !/npx -y fsb-mcp-server(?!@latest)/.test(doc), 'pin fsb-mcp-server to @latest');
    check(`${file} keeps the Chromium requirement`, doc.includes('Chromium 116+'), 'Chromium 116+ missing');
    // Each language links its own copy of the phone guide, at an anchor that exists there.
    const guide = `android/${file}`;
    const guideLinks = [...doc.matchAll(/\]\((android\/README[^)#\s]*)(?:#([\w-]+))?\)/g)];
    check(`${file} links the Android guide in its language`, guideLinks.length > 0 && guideLinks.every(([, target, anchor]) => target === guide
      && (!anchor || read(guide).includes(`<a id="${anchor}"></a>`))), guide);
    check(`${file} credits the Android robot`, doc.includes('The Android robot is reproduced or modified from work created and shared by Google'), 'Google asks for this line beside its robot');
    check(`${file} has no emoji`, !/\p{Extended_Pictographic}/u.test(doc), 'emoji found');
  }

  console.log('\n--- showcase ---');
  const home = read('showcase/angular/src/app/pages/home/home-page.component.ts');
  const template = read('showcase/angular/src/app/pages/home/home-page.component.html');
  check('home leaderboard reads the shared JSON', home.includes("import ONLINE_MIND2WEB from '../../core/seo/online-mind2web.json';") && home.includes('= ONLINE_MIND2WEB.leaderboard;'), 'home component no longer imports the JSON');
  check('home social image is the benchmark card', home.includes('`${HOST}/assets/og/online-mind2web.png`'), 'OG_IMAGE changed');
  // Search previews describe the extension. The benchmark card, dataset and visible leaderboard carry the score.
  const title = home.match(/@@home\.meta\.title:([^`]+)/)?.[1];
  check('home search title names FSB, Chrome browser automation and MCP', title === 'Full Self-Browsing (FSB) | Chrome Browser Automation & MCP', 'meta title');
  check('home structured data restates the result', home.includes(`'@id': \`\${HOST}/#online-mind2web\``) && home.includes(`FSB: ${result}, ${percent(fsbRows[0].score)}.`), 'Dataset node');
  check('visible leaderboard links match the JSON', template.includes(`href="${data.leaderboardUrl}"`) && template.includes(`href="${data.resultsUrl}"`), 'template links drifted from the JSON');

  console.log('\n--- crawler files ---');
  for (const file of ['showcase/angular/scripts/llms.source.md', 'showcase/angular/scripts/llms-full.source.md', 'showcase/angular/public/llms.txt', 'showcase/angular/public/llms-full.txt']) {
    const text = read(file);
    check(`${path.basename(file)} links the videos and the setup timestamp`, [demo, videos.onboarding].every(video =>
      text.includes(video.watchUrl) && text.includes(video.path)) && text.includes(videos.onboarding.watchUrl + '&t=18s'), 'video references missing');
    check(`${path.basename(file)} states the result`, text.includes(result) && text.includes(percent(fsbRows[0].score)), result);
    check(`${path.basename(file)} carries the method note`, text.includes(METHOD_NOTE), 'method note missing');
    check(`${path.basename(file)} lists every agent`, leaderboard.every((row) => text.includes(row.name) && text.includes(percent(row.score))), 'agent missing');
  }
  check('robots.txt points crawlers at llms.txt', read('showcase/angular/public/robots.txt').includes('https://full-selfbrowsing.com/llms.txt'), 'pointer missing');

  console.log('\n--- wording ---');
  const surfaces = {
    'README.md': readme,
    'online-mind2web.json': read('showcase/angular/src/app/core/seo/online-mind2web.json'),
    'build-benchmark-assets.mjs': read('scripts/build-benchmark-assets.mjs'),
    'online-mind2web-dark.svg': fs.readFileSync(assets.SVG_PATHS.dark, 'utf8'),
    'online-mind2web-light.svg': fs.readFileSync(assets.SVG_PATHS.light, 'utf8'),
    'llms.source.md': read('showcase/angular/scripts/llms.source.md'),
    'llms-full.source.md': read('showcase/angular/scripts/llms-full.source.md'),
    'home-page.component.ts': home,
  };
  for (const [name, text] of Object.entries(surfaces)) {
    check(`${name} avoids the retired result wording`, !FORBIDDEN_TERM.test(text), 'use "AI-reviewed", as the site does');
  }

  console.log(`\n=== benchmark-assets-parity results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.log(`  FAIL: Test harness failed: ${error && error.stack ? error.stack : error}`);
  console.log(`\n=== benchmark-assets-parity results: ${passed} passed, ${failed + 1} failed ===`);
  process.exit(1);
});
