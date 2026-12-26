// Draw the README wordmark, badges, install picker and connection diagram from the showcase
// assets, and fill the shared blocks of the root README in each of its languages.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, fsbScore, loadBenchmark, wordmark, wordmarkPaths } from './build-benchmark-assets.mjs';
import {
  LOCALES, androidScreens, androidSetup, architectureDiagram, blogCards, browserAccessTable, languageRow, listOf,
  percent as localPercent, readmeCopy, readmePath, researchCallout, videoLinks,
} from './readme-locales.mjs';

const read = path => readFileSync(join(ROOT, path), 'utf8');
const palette = read('design-system/tokens/colors.css');
const definitions = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
const themed = css => {
  const base = definitions(css.match(/:root\s*\{([^}]+)}/)[1]);
  return { dark: base, light: { ...base, ...definitions(css.match(/\[data-theme="light"\]\s*\{([^}]+)}/)[1]) } };
};
const { dark, light } = themed(palette);
const effects = themed(read('design-system/tokens/effects.css'));
const widget = JSON.parse(read('showcase/angular/src/app/pages/home/install-widget.json'));
const pixels = JSON.parse(read('showcase/angular/src/app/components/pixel-loader/pixel-sequence.json'));
const featured = ['claude-code', 'codex', 'cursor'].map(id => widget.clients.find(client => client.id === id));
const benchmark = loadBenchmark();
const score = `${fsbScore(benchmark).toFixed(1)}%`;
const mono = "'SF Mono',Monaco,Consolas,monospace";
const fontMono = read('design-system/tokens/fonts.css').match(/--font-mono:\s*([^;]+);/)[1];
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

// SVG images cannot run the showcase component. Use its intro hold and B outline timings
// and draw the completed mark as the default frame for static and reduced-motion readers.
const foldComponent = 'showcase/angular/src/app/layout/brand-fold/brand-fold.component';
const holdMs = Number(read(foldComponent + '.ts').match(/const HOLD_MS = (\d+);/)[1]);
const bTransitions = read(foldComponent + '.scss').match(/^\.fsbx-bp\s*\{[^}]*transition: ([^;]+);/m)[1];
const bAnimations = bTransitions.replace(/ (\d+)ms(?=,|$)/g, ' calc(var(--hold) + $1ms) backwards');

function logo(ink) {
  // Coordinates are in 100px type units. Pin each text run's advance so the word
  // boundaries line up with the three paths even when the system font changes.
  const paths = wordmarkPaths(-86, 36, 100, true);
  const words = [
    { initial: 'F', openX: -427, markX: -86, advance: 55, tail: 'ull', tailWidth: 110 },
    { initial: 'S', openX: -242, markX: -39.1, advance: 64, tail: 'elf', tailWidth: 120 },
    { initial: 'B', openX: -14, markX: 24.4, advance: 65, tail: 'rowsing', tailWidth: 374 },
  ];
  const groups = words.map(({ initial, openX, markX, advance, tail, tailWidth }, i) => {
    const key = initial.toLowerCase();
    const color = initial === 'S' ? 'url(#self)' : ink;
    return `<g class="word" style="--offset:${openX - markX}px">
      <g transform="translate(${markX} 36)">
        <g class="initial-${key}" opacity="0" fill="${color}"><text${initial === 'S' ? ' id="initial-s"' : ''} textLength="${advance}" lengthAdjust="spacingAndGlyphs">${initial}</text></g>
        ${initial === 'S' ? '<use href="#initial-s" class="sweep" opacity="0"/>' : ''}
        <g transform="translate(${advance} 0)"><g class="tail" opacity="0">
          <text textLength="${tailWidth}" lengthAdjust="spacingAndGlyphs" fill="${color}">${tail}</text>
          ${initial === 'S' ? '<text x="120" textLength="44" lengthAdjust="spacingAndGlyphs">-</text>' : ''}
        </g></g>
      </g>
      <g class="mark-${key}">${paths[i]}</g>
      ${initial === 'F' ? `<g transform="translate(${markX} -36)"><rect class="scan" x="-3" width="60" height="4" rx="2" fill="${dark.primary}" opacity="0"/></g>` : ''}
    </g>`.replace(/^ +\n/gm, '');
  });
  return image(360, 100, 'Full Self-Browsing', 'Full Self-Browsing folds into the FSB wordmark.', `
    <defs><linearGradient id="self" x2="1" y2="1"><stop stop-color="${dark.primary}"/><stop offset="1" stop-color="${dark['primary-tint']}"/></linearGradient></defs>
    <style>
      @media (prefers-reduced-motion: no-preference) {
        svg { --hold: ${holdMs}ms }
        .fold { animation: grow 302ms ease-in-out calc(var(--hold) + 145ms) backwards }
        .word { animation: converge 330ms cubic-bezier(.7,0,.2,1) calc(var(--hold) + 28ms) backwards }
        .tail { animation: tuck 220ms ease-in var(--hold) backwards }
        .initial-f { animation: wipe-out 248ms ease-in-out calc(var(--hold) + 165ms) backwards }
        .mark-f { animation: wipe-in 248ms ease-in-out calc(var(--hold) + 165ms) backwards }
        .scan { animation: scan 248ms ease-in-out calc(var(--hold) + 165ms) backwards }
        .initial-s { animation: fade-out 121ms ease calc(var(--hold) + 286ms) backwards }
        .sweep { transform-box: fill-box; animation: sweep-in 209ms ease-in-out calc(var(--hold) + 77ms) backwards, fade-out 121ms ease calc(var(--hold) + 286ms) forwards }
        .mark-s { transform-box: fill-box; transform-origin: 50% 80%; animation: settle 231ms cubic-bezier(.2,1.5,.4,1) calc(var(--hold) + 286ms) backwards }
        .initial-b { animation: fade-out 165ms ease calc(var(--hold) + 138ms) backwards }
        .mark-b path { stroke: ${ink}; stroke-width: 4; stroke-linejoin: round; stroke-dasharray: 1; stroke-opacity: 0; animation: ${bAnimations} }
        .initial-f, .mark-f { transform-box: fill-box }
        @keyframes grow { from { transform: scale(.39) } to { transform: scale(1) } }
        @keyframes converge { from { transform: translateX(var(--offset)) } to { transform: translateX(0) } }
        @keyframes tuck { from { opacity: 1; transform: scaleX(1) } to { opacity: 0; transform: scaleX(0) } }
        @keyframes wipe-out { from { opacity: 1; clip-path: inset(0) } to { opacity: 1; clip-path: inset(100% 0 0) } }
        @keyframes wipe-in { from { clip-path: inset(0 0 100%) } to { clip-path: inset(0) } }
        @keyframes sweep-in { from { opacity: 1; clip-path: inset(0 0 0 100%) } to { opacity: 1; clip-path: inset(0) } }
        @keyframes scan { 0% { opacity: 0; transform: translateY(0) } 18%,82% { opacity: 1 } 100% { opacity: 0; transform: translateY(72px) } }
        @keyframes fade-out { from { opacity: 1 } to { opacity: 0 } }
        @keyframes settle { from { opacity: 0; transform: scale(.9) } to { opacity: 1; transform: scale(1) } }
        @keyframes stroke-dashoffset { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
        @keyframes fill-opacity { from { fill-opacity: 0 } to { fill-opacity: 1 } }
        @keyframes stroke-opacity { from { stroke-opacity: 1 } to { stroke-opacity: 0 } }
      }
    </style>
    <g transform="translate(180 50)" fill="${ink}" font-family="${sans}" font-size="100" font-weight="800" aria-hidden="true">
      <g class="fold">${groups.join('\n      ')}</g>
    </g>`);
}

function symbolOf(id, svg) {
  const viewBox = svg.match(/viewBox="([^"]+)"/)[1];
  const body = svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>')).trim();
  return `<symbol id="${id}" viewBox="${viewBox}" fill="currentColor">${body}</symbol>`;
}
const symbol = (id, path) => symbolOf(id, read(path));
const logoId = client => `logo-${client.logo.replace(/\.svg$/, '')}`;
const logos = clients => [...new Map(clients.map(c => [logoId(c), c])).values()]
  .map(c => symbol(logoId(c), `showcase/assets/providers/${c.logo}`)).join('\n');
const browser = symbol('chrome', 'docs/assets/fa-chrome.svg');
const percent = (time, duration) => `${Number((100 * time / duration).toFixed(3))}%`;
const ms = time => `${Number(time.toFixed(1))}ms`;
// A CSS shadow token as an SVG drop shadow: blur radius = 2 × standard deviation.
function dropShadow(token) {
  const [, dx, dy, blur, r, g, b, a] = token.match(/^(-?[\d.]+)(?:px)? (-?[\d.]+)(?:px)? ([\d.]+)px rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  return `<feDropShadow in="SourceGraphic" dx="${dx}" dy="${dy}" stdDeviation="${blur / 2}" flood-color="rgb(${r},${g},${b})" flood-opacity="${a}"/>`;
}
// A seeded generator keeps the scramble frames identical from build to build, so --check holds.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// PixelLoaderComponent spells F, S and B forever, turning its sweep through eight directions,
// one per letter. These mirror the DIRECTIONS of pixel-frame.ts, in order. After 24 letters the pairing repeats,
// so one 24-letter CSS loop plays the component's sequence without end.
function pixelLoader(theme) {
  const { letters, revealMs, holdMs, exitMs, blankMs, stagger } = pixels;
  const rows = letters[0].length, cols = letters[0][0].length;
  const down = r => r / (rows - 1), across = c => c / (cols - 1);
  const directions = [
    r => down(r), (r, c) => across(c), r => 1 - down(r), (r, c) => 1 - across(c),
    (r, c) => (down(r) + across(c)) / 2, (r, c) => (down(r) + 1 - across(c)) / 2,
    (r, c) => (2 - down(r) - across(c)) / 2, (r, c) => (1 - down(r) + across(c)) / 2,
  ];
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const cycle = letters.length * directions.length / gcd(letters.length, directions.length);
  const period = revealMs + holdMs + exitMs + blankMs;
  const duration = cycle * period;
  const faint = theme === 'dark' ? .18 : .13;
  const rules = [], dots = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lit = [], dim = [0, duration];
      for (let i = 0; i < cycle; i++) {
        if (letters[i % letters.length][row][col] !== '#') continue;
        const offset = directions[i % directions.length](row, col) * stagger, start = i * period;
        dim.push(start + revealMs * offset, start + revealMs + holdMs + exitMs * (1 - stagger + offset));
        lit.push(start + revealMs * (1 - stagger + offset), start + revealMs + holdMs + exitMs * offset);
      }
      const id = `d${row}${col}`;
      // The reduced-motion frame is a lit F, the letter the component starts on.
      const resting = letters[0][row][col] === '#' ? 1 : faint;
      if (lit.length) {
        const stops = list => [...new Set(list.map(time => percent(time, duration)))].join(',');
        rules.push(`.${id}{animation:${id} ${duration}ms ease-in-out infinite}@keyframes ${id}{${stops(dim)}{opacity:${faint};transform:scale(.82)}${stops(lit)}{opacity:1;transform:none}}`);
      }
      dots.push(`<rect class="${id}${resting === 1 ? '' : ' dim'}" x="${col * 5}" y="${row * 5}" width="4" height="4" rx=".35" opacity="${resting}"/>`);
    }
  }
  return { rules: rules.join('\n'), dots: dots.join('') };
}

// The showcase install bar on the home page, frame for frame: every client in turn, the flag
// scrambling into the next one, and the mark glitching before its logo swaps.
// Each client holds for rotationMs, and its last transitionMs carry the change to the next.
function installPicker(t, theme, compact) {
  const { rotationMs, transitionMs, command, clients } = widget;
  const loop = clients.length * rotationMs;
  const size = compact ? 12 : 15.2, advance = size * .6;
  const margin = 16, box = 44, glyph = 22;
  const barX = margin + box + (compact ? 12 : 16), barH = compact ? 60 : 56;
  const glyphX = barX + (compact ? 14 : 18), textX = glyphX + glyph + (compact ? 8 : 12);
  const baseW = command.length * advance;
  const longest = Math.max(...clients.map(c => c.flag.length)) * advance;
  const flagX = compact ? textX : textX + baseW + 8;
  const barW = (compact ? Math.max(baseW, longest) : baseW + 8 + longest) + (textX - barX) + 18;
  const width = Math.ceil(barX + barW + margin), height = barH + 2 * margin, middle = margin + barH / 2;
  const line = size * 1.3 + 2;
  const baseY = compact ? middle - line / 2 + size * .35 : middle + size * .35;
  const flagY = compact ? baseY + line : baseY;
  const delay = start => start ? ` style="animation-delay:${ms(start - loop)}"` : '';

  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789-_/';
  const frameCount = 16, frameMs = transitionMs / frameCount;
  const marks = [], flags = [];
  for (const [i, client] of clients.entries()) {
    const start = i * rotationMs;
    marks.push(`<g class="mark"${delay(start)}${i ? ' opacity="0"' : ''}><use href="#${logoId(client)}" width="${glyph}" height="${glyph}"/></g>`);
    flags.push(`<text class="rest"${delay(start)}${i ? ' opacity="0"' : ''}>${client.flag}</text>`);
    // HomePageComponent.scramble(): letters lock in from the left over the first 82% of the change.
    const target = clients[(i + 1) % clients.length].flag, random = seeded(i + 1);
    for (let f = 0; f < frameCount; f++) {
      const elapsed = f * frameMs;
      const text = [...target].map((char, n) => elapsed >= (n + 1) / target.length * transitionMs * .82
        ? char : alphabet[Math.floor(random() * alphabet.length)]).join('');
      flags.push(`<text class="frame"${delay(start + rotationMs - transitionMs + elapsed)} opacity="0">${text}</text>`);
    }
  }
  const hold = rotationMs - transitionMs;
  const at = time => percent(time, loop);
  const loader = pixelLoader(theme);
  const fx = effects[theme];
  const names = listOf('en', clients.map(c => c.name));
  return image(width, height, 'One command. Pick your agent.', `${command}, with the flag for ${names} in turn.`, `
    <style>text { font: ${size}px ${fontMono}; fill: ${t['text-primary']} } .flag text { fill: ${t.primary}; font-weight: 600 }
      .mark, .dots rect { transform-box: fill-box; transform-origin: center } .dim { transform: scale(.82) }
      @media (prefers-reduced-motion: no-preference) {
        .rest { animation: rest ${loop}ms step-end infinite }
        .frame { animation: frame ${loop}ms step-end infinite }
        .mark { animation: mark ${loop}ms steps(12, end) infinite }
        @keyframes rest { 0% { opacity: 1 } ${at(hold)}, 100% { opacity: 0 } }
        @keyframes frame { 0% { opacity: 1 } ${at(frameMs)}, 100% { opacity: 0 } }
        @keyframes mark { 0%, ${at(hold)} { opacity: 1; transform: none }
          ${at(hold + transitionMs * .3)} { opacity: .45; transform: translate(-1px, 1px) scale(.9) }
          ${at(hold + transitionMs * .6)} { opacity: .6; transform: translate(-1px, -1px) scale(.92) }
          ${at(rotationMs - 1)} { opacity: 1; transform: none } ${at(rotationMs)}, 100% { opacity: 0; transform: none } }
        ${loader.rules}
      }</style>
    <defs>${logos(clients)}
      <filter id="lift" x="-10%" y="-60%" width="120%" height="220%">${dropShadow(fx['shadow-md'])}${dropShadow(`0 0 30px ${t['primary-faint']}`)}</filter>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.4"/><feComponentTransfer><feFuncA type="linear" slope=".55"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <rect x="${margin + .5}" y="${middle - box / 2 + .5}" width="${box - 1}" height="${box - 1}" rx="8" fill="${t['bg-body']}" stroke="${t['border-color']}"/>
    <g class="dots" transform="translate(${margin + 15} ${middle - 12})" fill="${t.primary}" filter="url(#glow)">${loader.dots}</g>
    <rect x="${barX + .5}" y="${margin + .5}" width="${Number((barW - 1).toFixed(1))}" height="${barH - 1}" rx="14" fill="${t['bg-body']}" stroke="${t['border-color']}" filter="url(#lift)"/>
    <g transform="translate(${glyphX} ${middle - glyph / 2})" color="${t.primary}">${marks.join('')}</g>
    <text x="${textX}" y="${Number(baseY.toFixed(1))}" textLength="${Number(baseW.toFixed(1))}" lengthAdjust="spacing">${command}</text>
    <g class="flag" transform="translate(${Number(flagX.toFixed(1))} ${Number(flagY.toFixed(1))})">${flags.join('\n')}</g>`);
}

function connection(t, compact) {
  const width = compact ? 352 : 760, height = compact ? 374 : 207;
  const nodes = [
    { name: 'MCP client', role: 'Chooses the tool', icon: featured.map((c, i) => `<use href="#${logoId(c)}" x="${i * 30 - 40}" y="-11" width="21" height="21"/>`).join('') },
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
    <defs>${logos(featured)}${browser}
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

function pickerMarkup(locale, copy, setupLink) {
  const alt = copy.pickerAlt.replace('{clients}', listOf(locale, widget.clients.map(client => client.name)));
  const instructions = { 'claude-code': copy.claudeCode, codex: copy.codex, cursor: copy.cursor };
  const block = command => ['```sh', command, '```'].join('\n');
  const choice = client => [
    '<details>', `<summary><strong>${client.name}</strong></summary>`, '',
    block(`${widget.command} ${client.flag}`), '', instructions[client.id], '', '</details>',
  ].join('\n');
  const others = widget.clients.filter(client => !featured.includes(client)).map(client =>
    `**${client.name}**\n\n${block(`${widget.command} ${client.flag}`)}`);
  return [
    '<details open>', `<summary><strong>${copy.installLabel}</strong><br>`, '  <picture>', ...stillSources('install-picker'),
    '    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">',
    '    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">',
    '    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">',
    '    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">',
    `    <img src="docs/assets/install-picker-compact-light.svg" alt="${alt}">`,
    '  </picture>', '</summary>', '', ...(setupLink ? [setupLink, ''] : []), ...featured.map(choice), '<details>',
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

// One badge for both stores' builds: the Chrome and Safari marks from the showcase's brand font.
const browsers = [['chrome', 'CHROME'], ['safari', 'SAFARI']];
const storeLabel = 96, storeValue = 10 + browsers.length * (12 + 5 + 50) + (browsers.length - 1) * 12 + 10;
save('extension-badge', `<svg xmlns="http://www.w3.org/2000/svg" width="${storeLabel + storeValue}" height="28" role="img" aria-label="Extension: Chrome and Safari">
  <title>Extension: Chrome and Safari</title>
  <defs>${browsers.map(([id]) => symbol(id, `docs/assets/fa-${id}.svg`)).join('')}</defs>
  <g shape-rendering="crispEdges"><rect width="${storeLabel}" height="28" fill="#555"/><rect x="${storeLabel}" width="${storeValue}" height="28" fill="${dark.success}"/></g>
  <g font-family="Verdana,Geneva,sans-serif" font-size="10" fill="${light['text-primary']}"><text x="${storeLabel / 2}" y="17.5" fill="#fff" text-anchor="middle" textLength="71">EXTENSION</text>
    ${browsers.map(([id, name], i) => {
      const x = storeLabel + 10 + i * (12 + 5 + 50 + 12);
      return `<use href="#${id}" x="${x}" y="8" width="12" height="12" color="${light['text-primary']}"/><text x="${x + 17}" y="17.5" font-weight="bold" textLength="50">${name}</text>`;
    }).join('\n    ')}</g>
</svg>\n`);

// The phone app's badge, at the scale of the one above. The robot is the mark on the site's Android page;
// its license asks for the credit line at the foot of every root README.
const robot = decodeURIComponent(read('showcase/angular/src/styles/phone.scss').match(/--robot: url\("data:image\/svg\+xml,([^"]+)"\)/)[1]);
const appLabel = 49, robotWidth = 17, appValue = 10 + robotWidth + 5 + 57 + 10;
save('android-badge', `<svg xmlns="http://www.w3.org/2000/svg" width="${appLabel + appValue}" height="28" role="img" aria-label="App: Android">
  <title>App: Android</title>
  <defs>${symbolOf('android', robot)}</defs>
  <g shape-rendering="crispEdges"><rect width="${appLabel}" height="28" fill="#555"/><rect x="${appLabel}" width="${appValue}" height="28" fill="${dark.success}"/></g>
  <g font-family="Verdana,Geneva,sans-serif" font-size="10" fill="${light['text-primary']}"><text x="${appLabel / 2}" y="17.5" fill="#fff" text-anchor="middle" textLength="23">APP</text>
    <use href="#android" x="${appLabel + 10}" y="8" width="${robotWidth}" height="12" color="${light['text-primary']}"/><text x="${appLabel + 10 + robotWidth + 5}" y="17.5" font-weight="bold" textLength="57">ANDROID</text></g>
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
const packagePicker = fill('mcp/README.md', packageReadme, 'install-picker', pickerMarkup('en', readmeCopy('en')));
if (packagePicker !== packageReadme) update('mcp/README.md', packagePicker);
for (const locale of LOCALES) {
  const file = readmePath(locale);
  const copy = readmeCopy(locale);
  const doc = read(file);
  let next = fill(file, doc, 'readme-languages', languageRow(locale, copy));
  const videos = videoLinks(locale, copy);
  next = fill(file, next, 'featured-video', videos.demo);
  next = fill(file, next, 'android-screens', androidScreens(locale));
  next = fill(file, next, 'install-picker', pickerMarkup(locale, copy, videos.setup));
  next = fill(file, next, 'browser-access', browserAccessTable(locale), '\n\n');
  next = fill(file, next, 'research-callout', researchCallout(locale), '\n\n');
  next = fill(file, next, 'android-setup', androidSetup(locale), '\n\n');
  next = fill(file, next, 'architecture', architectureDiagram(locale, copy), '\n\n');
  next = fill(file, next, 'benchmark-table', benchmarkTable(locale, copy), '\n\n');
  next = fill(file, next, 'blog-posts', blogCards(locale), '\n\n');
  if (next !== doc) update(file, next);
}
