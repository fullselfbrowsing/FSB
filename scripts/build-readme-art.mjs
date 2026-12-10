// Draw the README wordmark, install picker and connection diagram from the showcase assets,
// and fill the shared blocks of the root README in each of its languages.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, fsbScore, loadBenchmark, wordmark } from './build-benchmark-assets.mjs';
import { LOCALES, blogCards, browserAccessTable, languageRow, percent as localPercent, readmeCopy, readmePath } from './readme-locales.mjs';

const read = path => readFileSync(join(ROOT, path), 'utf8');
const palette = read('design-system/tokens/colors.css');
const definitions = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
const dark = definitions(palette.match(/:root\s*\{([^}]+)}/)[1]);
const light = { ...dark, ...definitions(palette.match(/\[data-theme="light"\]\s*\{([^}]+)}/)[1]) };
const widget = JSON.parse(read('showcase/angular/src/app/pages/home/install-widget.json'));
const pixels = JSON.parse(read('showcase/angular/src/app/components/pixel-loader/pixel-sequence.json'));
const featured = ['claude-code', 'codex', 'cursor'].map(id => widget.clients.find(client => client.id === id));
const benchmark = loadBenchmark();
const score = `${fsbScore(benchmark).toFixed(1)}%`;
const mono = "'SF Mono',Monaco,Consolas,monospace";
const sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";

function update(relativePath, contents) {
  const file = join(ROOT, relativePath);
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== contents) throw new Error(`Regenerate ${relativePath} with node scripts/build-readme-art.mjs`);
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
}
const save = (name, svg) => update(`docs/assets/${name}.svg`, svg);

function image(width, height, title, desc, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" id="still" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">
  <title id="title">${title}</title><desc id="desc">${desc}</desc>
  <style>:root:target * { animation: none !important }</style>
  ${body.trim()}
</svg>\n`;
}

// The home header transitions the B's dash, fill and stroke when the name folds.
// An SVG image has no Angular host state. Play those same three property tracks on load.
const foldStyle = read('showcase/angular/src/app/layout/brand-fold/brand-fold.component.scss');
const traceRule = foldStyle.match(/^\.fsbx-bp\s*\{([^}]+)\}/m)[1].trim()
  .replace('transition:', 'animation: soften 165ms ease-out,');
function logo(ink) {
  return image(208, 104, 'FSB', 'Full Self Browsing', `
    <style>@media (prefers-reduced-motion: no-preference) {
      path[pathLength] { color: ${ink}; ${traceRule} animation-fill-mode: forwards, both, forwards, both; }
      @keyframes soften { from { fill-opacity: 1 } to { fill-opacity: .3 } }
      @keyframes stroke-dashoffset { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
      @keyframes fill-opacity { from { fill-opacity: .3 } to { fill-opacity: 1 } }
      @keyframes stroke-opacity { from { stroke-opacity: 1 } to { stroke-opacity: 0 } }
    }</style>
    ${wordmark(0, 94, 120, ink, true)}`);
}

function symbol(id, path) {
  const svg = read(path);
  const viewBox = svg.match(/viewBox="([^"]+)"/)[1];
  const body = svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>')).trim();
  return `<symbol id="${id}" viewBox="${viewBox}" fill="currentColor">${body}</symbol>`;
}
const providers = featured.map(c => symbol(c.id, `showcase/assets/providers/${c.logo}`)).join('\n');
const browser = symbol('chrome', 'docs/assets/fa-chrome.svg');
const percent = (time, duration) => `${Number((100 * time / duration).toFixed(3))}%`;

function pixelLoader(theme) {
  const {letters, revealMs, holdMs, exitMs, blankMs, stagger} = pixels;
  const period = revealMs + holdMs + exitMs + blankMs;
  const duration = letters.length * period + revealMs;
  const faint = theme === 'dark' ? .18 : .13;
  const rules = [], dots = [];
  // The first three sweeps in PixelLoaderComponent run down, across and up.
  // Play F, S and B, then leave a lit F beside the command picker.
  for (const [row, line] of letters[0].entries()) {
    for (let col = 0; col < line.length; col++) {
      const id = `dot-${row}-${col}`;
      const resting = line[col] === '#' ? 1 : faint;
      const frames = new Map([[0, faint]]);
      for (const [i, letter] of [...letters, letters[0]].entries()) {
        if (letter[row][col] !== '#') continue;
        const down = row / (letter.length - 1), across = col / (line.length - 1);
        const offset = [down, across, 1 - down, 1 - across][i] * stagger;
        const start = i * period;
        frames.set(start + revealMs * offset, faint);
        frames.set(start + revealMs * (1 - stagger + offset), 1);
        if (i < letters.length) {
          frames.set(start + revealMs + holdMs + exitMs * offset, 1);
          frames.set(start + revealMs + holdMs + exitMs * (1 - stagger + offset), faint);
        }
      }
      frames.set(duration, resting);
      const stops = [...frames].map(([time, opacity]) => `${percent(time, duration)}{opacity:${opacity};transform:scale(${opacity === 1 ? 1 : .82})}`).join('');
      rules.push(`.${id}{animation:${id} ${duration}ms ease-in-out both}@keyframes ${id}{${stops}}`);
      dots.push(`<rect class="${id}" x="${col * 5}" y="${row * 5}" width="4" height="4" rx=".35" opacity="${resting}"/>`);
    }
  }
  return { rules: rules.join('\n'), dots: dots.join('') };
}

function installPicker(t, theme, compact) {
  const {rotationMs, transitionMs, command} = widget;
  const duration = (featured.length - 1) * rotationMs + transitionMs;
  const loader = pixelLoader(theme);
  const flags = [], rules = [];
  for (const [i, client] of featured.entries()) {
    const start = i * rotationMs, end = start + rotationMs;
    const frames = new Map([[0, i === 0 ? 1 : 0]]);
    if (i > 0) { frames.set(start, 0); frames.set(start + transitionMs, 1); }
    if (i < featured.length - 1) { frames.set(end, 1); frames.set(end + transitionMs, 0); }
    frames.set(duration, i === featured.length - 1 ? 1 : 0);
    const stops = [...frames].map(([time, opacity]) => `${percent(time, duration)} { opacity: ${opacity} }`).join('');
    rules.push(`.client-${i} { animation: client-${i} ${duration}ms ease-in-out both } @keyframes client-${i} { ${stops} }`);
    const x = compact ? 164 : 103 + command.length * 9.1 + 10, y = compact ? 62 : 43;
    const reveal = `flag-${i}`;
    if (i > 0) rules.push(`#${reveal} rect { transform-origin: ${x}px 0; animation: uncover ${transitionMs}ms steps(${client.flag.length}) ${start}ms backwards }`);
    flags.push(`<clipPath id="${reveal}"><rect x="${x}" y="${y - 19}" width="146" height="27"/></clipPath>
      <g class="client-${i}" opacity="${i === 0 ? 1 : 0}"><use href="#${client.id}" x="${compact ? 55 : 63}" y="${compact ? 26 : 23}" width="26" height="26"/>
        <text class="flag" x="${x}" y="${y}" clip-path="url(#${reveal})">${client.flag}</text></g>`);
  }
  const width = compact ? 356 : 592, height = compact ? 84 : 70;
  const base = compact ? command.slice(0, command.lastIndexOf(' ')) : command;
  return image(width, height, 'Works with all of them', 'Choose Claude Code, Codex, Cursor or another MCP client. Open the picker for the install commands.', `
    <style>text { font: 15px ${mono}; fill: currentColor } .flag { fill: ${theme === 'light' ? `color-mix(in srgb, ${t.primary} 52%, ${t['text-primary']})` : t.primary} } .dots rect { transform-box: fill-box; transform-origin: center }
      @media (prefers-reduced-motion: no-preference) {
        ${loader.rules}\n${rules.join('\n')}
        @keyframes uncover { from { transform: scaleX(0) } to { transform: scaleX(1) } }
      }</style>
    <defs>${providers}</defs>
    <g class="dots" transform="translate(11 ${compact ? 29 : 23})" fill="${t.primary}">${loader.dots}</g>
    <rect x="40" y="3" width="${width - 43}" height="${height - 6}" rx="14" fill="${t['bg-elevated']}" stroke="${t['border-hover']}"/>
    <g color="${t['text-primary']}"><text x="${compact ? 92 : 103}" y="${compact ? 34 : 43}">${base}</text>${compact ? '<text x="92" y="62">install</text>' : ''}</g>
    <g color="${t.primary}">${flags.join('\n')}</g>`);
}

function connection(t, compact) {
  const width = compact ? 352 : 760, height = compact ? 374 : 207;
  const nodes = [
    { name: 'MCP client', role: 'Chooses the tool', icon: featured.map((c, i) => `<use href="#${c.id}" x="${i * 30 - 40}" y="-11" width="21" height="21"/>`).join('') },
    { name: 'Local MCP server', role: 'Routes the call', icon: wordmark(-25, 11, 30, t['text-primary']) },
    { name: 'Browser extension', role: 'Worker → task tab', icon: '<use href="#chrome" x="-14" y="-14" width="28" height="28"/>' },
  ];
  const boxes = nodes.map(({ name, role, icon }, i) => {
    const x = compact ? 75 : [100, 380, 660][i], y = compact ? 40 + i * 122 : 64;
    const tx = compact ? 147 : x, ty = compact ? y - 1 : 124;
    return `<g transform="translate(${x} ${y})"><rect x="-60" y="-29" width="120" height="58" rx="12" fill="${t['bg-body']}" stroke="${i === 1 ? t.primary : t['border-hover']}" stroke-width="${i === 1 ? 2 : 1}"/>${icon}</g>
      <text class="node" x="${tx}" y="${ty}">${name}</text><text class="role" x="${tx}" y="${ty + 22}">${role}</text>`;
  }).join('\n');
  const wires = ['stdio', 'WebSocket'].map((transport, i) => {
    const x = compact ? 75 : 160 + 280 * i, y = compact ? 69 + 122 * i : 64;
    return `<path class="wire" d="M${x} ${y}${compact ? 'v59' : 'h153'}" marker-end="url(#arrow)"/>
      <text class="protocol" x="${compact ? x + 13 : x + 77}" y="${compact ? y + 35 : y - 12}">${transport}</text>`;
  }).join('\n');
  return image(width, height, 'How an agent works in your browser', 'The MCP client sends a tool over stdio. The local server routes it over WebSocket to the extension. The worker dispatches the call to the task tab, then returns the result to the client.', `
    <defs>${providers}${browser}
      <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8Z" fill="${t.primary}"/></marker></defs>
    <style>text {font-family:${sans};fill:${t['text-primary']};text-anchor:${compact ? 'start' : 'middle'}}
      .node {font-size:18px;font-weight:650}.role,.protocol,.return {fill:${t['text-secondary']}}
      .role {font-size:15px}.protocol,.return {font:13px ${mono}} .return{text-anchor:middle}
      .wire {fill:none;stroke:${t.primary};stroke-width:2;stroke-dasharray:5 5}
      @media (prefers-reduced-motion: no-preference) { .wire {animation:agFlowWire .6s linear 3} @keyframes agFlowWire { to {stroke-dashoffset:-10} } }</style>
    <rect x="1" y="1" width="${width-2}" height="${height-2}" rx="16" fill="${t['bg-card']}" stroke="${t['border-hover']}"/>
    <g color="${t['text-primary']}">${boxes}</g>${wires}
    <path d="${compact ? 'M75 313v19H8V40h5' : 'M721 64h28v110H18V64h20'}" fill="none" stroke="${t['text-muted']}" marker-end="url(#arrow)"/>
    <text class="return" x="${width/2}" y="${height-12}">Page text, links or an action result</text>`);
}

// npm's web renderer resolves a README image from the repository root. Installed
// READMEs resolve from the package directory. Both paths serve the same bytes.
for (const [theme, t] of Object.entries({ dark, light })) {
  const figures = [[`fsb-logo-${theme}`, logo(theme === 'dark' ? light['bg-body'] : dark['bg-body'])]];
  for (const compact of [false, true]) {
    const suffix = `${compact ? '-compact' : ''}-${theme}`;
    figures.push([`install-picker${suffix}`, installPicker(t, theme, compact)]);
    figures.push([`local-connection${suffix}`, connection(t, compact)]);
  }
  for (const [name, svg] of figures) {
    save(name, svg);
    update(`mcp/docs/assets/${name}.svg`, svg);
  }
}

// A selected #still image also holds its resting frame in Markdown viewers that
// apply the motion preference to <picture> but not inside the SVG document.
function stillSources(name) {
  return [true, false].flatMap(compact => ['dark', 'light'].map(theme => {
    const size = compact ? '(max-width: 560px) and ' : '';
    const file = `${name}${compact ? '-compact' : ''}-${theme}.svg#still`;
    return `    <source media="${size}(prefers-color-scheme: ${theme}) and (prefers-reduced-motion: reduce)" srcset="docs/assets/${file}">`;
  }));
}

function pickerMarkup(copy) {
  const instructions = { 'claude-code': copy.claudeCode, codex: copy.codex, cursor: copy.cursor };
  const block = command => ['```sh', command, '```'].join('\n');
  const choice = client => [
    '<details>', `<summary><strong>${client.name}</strong></summary>`, '',
    block(`${widget.command} ${client.flag}`), '', instructions[client.id], '', '</details>',
  ].join('\n');
  const others = widget.clients.filter(client => !featured.includes(client)).map(client =>
    `**${client.name}**\n\n${block(`${widget.command} ${client.flag}`)}`);
  return [
    '<details open>', `<summary><strong>${copy.chooseClient}</strong><br>`, '  <picture>', ...stillSources('install-picker'),
    '    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">',
    '    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">',
    '    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">',
    '    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">',
    `    <img src="docs/assets/install-picker-compact-light.svg" alt="${copy.pickerAlt}">`,
    '  </picture>', '</summary>', '', ...featured.map(choice), '<details>',
    `<summary>${copy.moreClients}</summary>`, '',
    others.join('\n\n'), '', '**OpenClaw**', '',
    copy.openClaw, '', block('npx -y fsb-mcp-server@latest'), '', `**${copy.allClients}**`, '', block(`${widget.command} --all`), '',
    '</details>', '</details>',
  ].join('\n');
}

// Fill a marker region, keeping everything outside it as written.
function fill(file, doc, name, body, gap = '\n') {
  const region = new RegExp(`<!-- ${name}:start -->\\n[\\s\\S]*?<!-- ${name}:end -->`);
  if (!region.test(doc)) throw new Error(`${file} is missing its ${name} markers`);
  return doc.replace(region, () => `<!-- ${name}:start -->${gap}${body}${gap}<!-- ${name}:end -->`);
}

const valueWidth = 24 + score.length * 8.65;
save('online-mind2web-badge', `<svg xmlns="http://www.w3.org/2000/svg" width="${143 + valueWidth}" height="28" role="img" aria-label="Online-Mind2Web: ${score}">
  <title>Online-Mind2Web: ${score}</title>
  <g shape-rendering="crispEdges"><rect width="143" height="28" fill="#555"/><rect x="143" width="${valueWidth}" height="28" fill="${dark.primary}"/></g>
  <g text-anchor="middle" font-family="Verdana,Geneva,sans-serif" font-size="10"><text x="71.5" y="17.5" fill="#fff" textLength="118">ONLINE-MIND2WEB</text><text x="${143 + valueWidth / 2}" y="17.5" fill="${light['text-primary']}" font-weight="bold" textLength="${valueWidth - 24}">${score}</text></g>
</svg>\n`);

// GitHub readers can open a text equivalent of the chart without leaving the README.
function benchmarkTable(locale, copy) {
  const result = copy.benchmarkResult.replace('{passed}', benchmark.fsb.passed).replace('{total}', benchmark.fsb.total)
    .replace('{score}', localPercent(locale, fsbScore(benchmark)));
  return [
    result,
    '',
    `| ${copy.agentColumn} | ${copy.scoreColumn} |`,
    '| --- | ---: |',
    ...benchmark.leaderboard.map(row => {
      const value = localPercent(locale, row.score);
      return row.fsb ? `| **${row.name}** | **${value}** |` : `| ${row.name} | ${value} |`;
    }),
  ].join('\n');
}

// The root README and its translations share one skeleton. The npm README carries only the picker.
const packageReadme = read('mcp/README.md');
const packagePicker = fill('mcp/README.md', packageReadme, 'install-picker', pickerMarkup(readmeCopy('en')));
if (packagePicker !== packageReadme) update('mcp/README.md', packagePicker);
for (const locale of LOCALES) {
  const file = readmePath(locale);
  const copy = readmeCopy(locale);
  const doc = read(file);
  let next = fill(file, doc, 'readme-languages', languageRow(locale));
  next = fill(file, next, 'install-picker', pickerMarkup(copy));
  next = fill(file, next, 'browser-access', browserAccessTable(locale), '\n\n');
  next = fill(file, next, 'benchmark-table', benchmarkTable(locale, copy), '\n\n');
  next = fill(file, next, 'blog-posts', blogCards(locale), '\n\n');
  if (next !== doc) update(file, next);
}
