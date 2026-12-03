// Generate the linked GitHub figures from the same palette, wordmark and trailer as the showcase.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, wordmark } from './build-benchmark-assets.mjs';

const palette = readFileSync(join(ROOT, 'design-system/tokens/colors.css'), 'utf8');
const trailer = JSON.parse(readFileSync(join(ROOT, 'showcase/angular/src/app/core/seo/trailer-video.json'), 'utf8'));
const definitions = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
const dark = definitions(palette.match(/:root\s*\{([^}]+)}/)[1]);
const light = { ...dark, ...definitions(palette.match(/\[data-theme="light"\]\s*\{([^}]+)}/)[1]) };
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function label(x, y, value, role = 'body') {
  return `<text x="${x}" y="${y}" class="${role}">${escape(value)}</text>`;
}

function lines(value, limit) {
  const output = [''];
  for (const word of value.split(' ')) {
    const last = output.length - 1;
    if (output[last] && output[last].length + word.length + 1 > limit) output.push(word);
    else output[last] += (output[last] ? ' ' : '') + word;
  }
  return output;
}

function hero(t) {
  const title = lines(trailer.name, 22).map((line, i) => label(423, 161 + 27 * i, line, 'heading')).join('\n');
  return { title: 'An agent finds the FSB trailer', height: 274, body: `
    ${wordmark(30, 52, 38, t['text-primary'])}
    ${label(116, 49, 'Full Self Browsing', 'mast')}
    <path class="rule" d="M30 73H730"/>
    <rect class="card" x="30" y="102" width="296" height="158" rx="12"/>
    <path class="wire" d="m52 129 5 5-5 5m10 0h9"/>
    ${label(82, 139, 'AGENT REQUEST', 'mono')}
    ${label(52, 180, 'Find the demo trailer.', 'heading')}
    ${label(52, 209, 'Return its title and link.', 'small')}
    <path class="wire" d="M326 180h72m-9 -7 9 7 -9 7"/>
    <rect class="card" x="400" y="88" width="330" height="172" rx="12"/>
    <path class="rule" d="M400 124H730"/>
    <circle cx="417" cy="106" r="3" fill="${t.primary}"/>
    <circle cx="428" cy="106" r="3" fill="${t['border-hover']}"/>
    <circle cx="439" cy="106" r="3" fill="${t['border-hover']}"/>
    ${label(454, 112, 'full-selfbrowsing.com/about', 'address')}
    ${title}
    <path class="wire" d="M423 227h13m-6 -6 6 6-6 6"/>
    ${label(448, 233, 'Watch on YouTube', 'small')}` };
}

function connection() {
  const nodes = [[32, 'AI client', 'Chooses a tool'], [276, 'MCP server', 'Routes the call'], [520, 'FSB extension', 'Works in the tab']];
  const cards = nodes.map(([x, name, detail]) => `<rect class="card" x="${x}" y="62" width="204" height="88" rx="12"/>
      ${label(x + 18, 98, name, 'heading')}${label(x + 18, 128, detail, 'small')}`).join('\n');
  return { title: 'How a browser tool call travels', height: 216, body: `
    ${label(32, 38, 'How a browser tool call travels', 'mast')}
    ${cards}
    <path class="wire" d="M236 106h38m-8 -6 8 6 -8 6M480 106h38m-8 -6 8 6 -8 6"/>
    <path class="return" d="M622 151v30H127v-29m-6 8 6 -8 6 8"/>
    <rect class="back" x="256" y="166" width="235" height="32"/>
    ${label(270, 188, 'Page text and results', 'small')}` };
}

function result() {
  return { title: 'Two reads from one trailer article', height: 214, body: `
    ${label(30, 39, 'Two reads from one trailer article', 'mast')}
    <path class="rule" d="M30 58H730M30 127H730"/>
    ${label(30, 88, 'get_text', 'code')}${label(30, 111, 'Heading text', 'small')}
    <path class="wire" d="M224 94h49m-8 -6 8 6 -8 6"/>
    ${label(293, 101, trailer.name, 'body')}
    ${label(30, 161, 'get_attribute', 'code')}${label(30, 185, 'Link destination · href', 'small')}
    <path class="wire" d="M224 169h49m-8 -6 8 6 -8 6"/>
    ${label(293, 176, trailer.watchUrl.replace('https://www.', ''), 'body')}` };
}

for (const [theme, t] of Object.entries({ dark, light })) {
  for (const [name, draw] of Object.entries({ 'agent-browser': hero, 'local-connection': connection, 'trailer-result': result })) {
    const { title, height, body } = draw(t);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 ${height}" role="img" aria-labelledby="title">
  <title id="title">${escape(title)}</title>
  <style>
    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;fill:${t['text-primary']}}
    .mast{font-size:23px;font-weight:650}.heading{font-size:24px;font-weight:650}
    .address{font:14px monospace;fill:${t["text-secondary"]}}.body{font-size:20px}.small{font-size:17px;fill:${t['text-secondary']}}
    .mono,.code{font-family:"SF Mono",Consolas,monospace}.mono{font-size:14px;letter-spacing:2px;fill:${t['text-secondary']}}.code{font-size:21px}
    .back{fill:${t['bg-body']}}.card{fill:${t['bg-card']};stroke:${t['border-hover']}}
    .rule,.wire,.return{fill:none}.rule{stroke:${t['border-hover']}}.wire{stroke:${t.primary};stroke-width:2}
    .return{stroke:${t['text-secondary']};stroke-width:1.5}
  </style>
  <rect class="back" width="760" height="${height}" rx="16"/>
  ${body.trim()}
</svg>\n`;
    const file = join(ROOT, 'docs/assets', `${name}-${theme}.svg`);
    if (process.argv.includes('--check')) {
      if (readFileSync(file, 'utf8') !== svg) throw new Error(`Regenerate ${file} with node scripts/build-readme-art.mjs`);
    } else {
      writeFileSync(file, svg);
    }
  }
}
