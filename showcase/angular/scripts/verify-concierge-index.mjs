/**
 * Checks the assistant's index after a build: every page is in it, nothing outdated is,
 * and questions people ask find the passage that answers them. Reads only the build and
 * the server's search, so it needs no model and no key.
 */
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS, PAGES } from './build-concierge-index.mjs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '../../dist/showcase-angular/concierge-index.json');
const { createKnowledge } = require('../../server/src/concierge/knowledge.js');
const facts = require('../../server/src/concierge/facts.json');

const problems = [];
const index = JSON.parse(readFileSync(file, 'utf8'));
const knowledge = createKnowledge(index, facts);

for (const { id } of [...PAGES, ...DOCS]) {
  if (!index.chunks.some((chunk) => chunk.p === id)) problems.push(`${id} has no text in the index`);
}
if (statSync(file).size > 1024 * 1024) problems.push('the index is over 1 MB; the server keeps it in memory');
for (const { p, h, x } of index.chunks) {
  if (p === 'doc-android' && /There is no download yet/i.test(x)) problems.push(`${p} > ${h} says the Android app has no download`);
  if (/&(?:amp|lt|gt|quot|nbsp|#\d+);|<\/?(?:p|div|span|a|li|h\d)\b/i.test(x)) problems.push(`${p} > ${h} holds markup`);
}
for (const fact of facts) {
  if (!fact.page) continue;
  const page = index.pages.find(({ id }) => id === fact.page);
  if (!page) problems.push(`"${fact.h}" points at ${fact.page}, which is no page`);
  else if (fact.section !== undefined && !page.sections[fact.section]) problems.push(`"${fact.h}" points at section ${fact.section} of ${fact.page}`);
}

// A question, and words that only the passage answering it holds.
const QUESTIONS = [
  ['what is fsb', /real (?:browser|Chrome)|already signed/i],
  ['is it free', /free/i],
  ['how do I install it', /Chrome Web Store/i],
  ['is there an iphone app', /no iPhone|not.*iPhone/i],
  ['does it work in firefox', /Firefox/],
  ['is there a safari version', /Safari/],
  ['how do I put it on my android phone', /accessibility/i],
  ['why does play protect warn me', /Play Protect|Google Play/i],
  ['does the agent see my passwords', /password/i],
  ['can it use my credit card', /card/i],
  ['what data do you collect', /anonymous|statistics/i],
  ['how do I turn off telemetry', /turn|off/i],
  ['set up claude code', /Claude Code/],
  ['set up codex', /Codex/],
  ['cursor config', /Cursor/],
  ['the extension is not connecting', /doctor|connect/i],
  ['how do I report a bug', /issue/i],
  ['is it open source', /MIT|open source/i],
  ['which models can I use', /model|provider/i],
  ['can I use a local model', /LM Studio|local/i],
  ['what is lattice', /Lattice/],
  ['what is concierge', /Concierge/],
  ['who made this', /made|built|creator/i],
  ['how is it different from playwright', /Playwright|headless/i],
  ['what changed in the latest version', /\d+\.\d+/],
  ['does it work when my phone is locked', /lock/i],
  ['how many stars are there', /GitHub stars/],
  ["why can't I see the globe", /The globe/],
  ['how many people use FSB', /use FSB right now/],
  ['which agent is the most popular', /share of each/],
  ['how many commits', /commits/],
  ['how many tokens have been used', /tokens AI models used/],
  ['how do I switch the chart on stats', /name under the chart/],
  ['do I need an API key', /Complimentary Credits/],
  ['when does Prometheus launch', /counts down to [A-Z][a-z]+ \d+, \d{4}\./],
];
let characters = 0;
for (const [question, answer] of QUESTIONS) {
  const passages = knowledge.search(question);
  characters = Math.max(characters, passages.reduce((sum, { text }) => sum + text.length, 0));
  if (!passages.slice(0, 3).some(({ heading, text }) => answer.test(`${heading} ${text}`))) {
    problems.push(`"${question}" finds ${passages.map(({ source, heading }) => `${source} > ${heading}`).join(' | ') || 'nothing'}`);
  }
}

if (problems.length) {
  console.error(`verify-concierge-index: ${problems.length} problem(s)\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(`verify-concierge-index: ${index.pages.length} pages, ${index.docs.length} guides, ${QUESTIONS.length} questions find their answer; the longest carries ${characters} characters`);
