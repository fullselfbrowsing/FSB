#!/usr/bin/env node
'use strict';

/**
 * Shows what the website assistant would be handed for a question, without any model:
 *   node scripts/concierge-search.js "is there an iphone app"
 * Build the site first; the index is part of its output.
 */

const path = require('path');
const { loadKnowledge } = require('../src/concierge/knowledge');

const knowledge = loadKnowledge([path.join(__dirname, '..', '..', 'dist', 'showcase-angular', 'concierge-index.json')]);
if (!knowledge) process.exit(1);
const question = process.argv.slice(2).join(' ');
if (!question) {
  console.log(knowledge.siteMap());
  process.exit(0);
}
for (const passage of knowledge.search(question)) {
  console.log(`\n${passage.source} > ${passage.heading}${passage.page ? ` (page ${passage.page}, section ${passage.section})` : ''}\n${passage.text}`);
}
