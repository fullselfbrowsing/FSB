'use strict';

/**
 * Check the tools/list contract against the published 0.95.0 shape. Only the
 * optional expect argument may differ. Its schema is bounded and identical
 * across all 28 supported actions. The older fixture records retired names.
 *
 * Run: npm --prefix mcp run build && node tests/mcp-tools-list-shape-freeze.test.js
 */

const path = require('path');
const { pathToFileURL } = require('url');

const EXPECT_REQUIRED = true;
const EXPECT_SCHEMA_BYTE_CAP = 600;

const HELPER_PATH = path.join(__dirname, 'helpers', 'mcp-in-process.mjs');
// SHA-256 of the canonical, sorted description-free tools/list built from
// 1a9abc52d (MCP 0.95.0). This also pins the titles and annotations.
const RELEASE_SHAPE_SHA256 = 'f2de36a909a0360d944854ff9ccd5b577108078e0790105bb558c955c41bd311';
const FORBIDDEN_EXPECT_KEYWORDS = ['$ref', '$defs', 'anyOf', 'oneOf'];

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

// Every key used anywhere inside a JSON value.
function collectKeys(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      out.add(key);
      collectKeys(child, out);
    }
  }
  return out;
}

function hasOwn(object, key) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

(async () => {
  const h = await import(pathToFileURL(HELPER_PATH).href);
  const fixture = h.readBaselineFixture();
  const baselineTools = fixture.tools;
  const current = h.sortByName(await h.listCurrentTools());
  const expectNames = new Set(h.EXPECT_TOOL_NAMES_VERBATIM);

  console.log('\n--- the D-12 expect list ---');
  check(h.EXPECT_TOOL_NAMES_VERBATIM.length === 28 && expectNames.size === 28,
    'EXPECT_TOOL_NAMES_VERBATIM holds 28 unique names');
  const baselineNames = new Set(baselineTools.map((tool) => tool.name));
  const unknownExpectNames = h.EXPECT_TOOL_NAMES_VERBATIM.filter((name) => !baselineNames.has(name));
  check(unknownExpectNames.length === 0,
    `every expect tool exists in the 8a058bdf baseline${unknownExpectNames.length ? ` (unknown: ${unknownExpectNames.join(', ')})` : ''}`);
  const baselineWithExpect = baselineTools.filter((tool) => hasOwn(tool.inputSchema && tool.inputSchema.properties, 'expect'));
  check(baselineWithExpect.length === 0, 'no baseline tool already has an `expect` property');

  console.log('\n--- names (settings excluded by name, no total count asserted) ---');
  const settingsTool = current.find((tool) => tool.name === h.SETTINGS_TOOL_NAME);
  if (settingsTool) console.log('  settings present (Phase 66.1), excluded by name');
  else console.log('  settings absent from the current build');
  const currentNames = current.map((tool) => tool.name).filter((name) => name !== h.SETTINGS_TOOL_NAME);
  const missing = [...baselineNames].filter((name) => !currentNames.includes(name));
  const extra = currentNames.filter((name) => !baselineNames.has(name) && name !== 'list_browsers');
  const unexpectedMissing = missing.filter((name) => !h.RETIRED_TOOL_NAMES.includes(name));
  check(JSON.stringify([...missing].sort()) === JSON.stringify([...h.RETIRED_TOOL_NAMES].sort()),
    'the 8a058bdf names missing from the current build are exactly the 0.11.5 retirements'
      + ` (missing: ${missing.join(', ') || 'none'})`);
  check(unexpectedMissing.length === 0 && extra.length === 0,
    'current tool names minus settings equal the 8a058bdf baseline names minus the retired tools'
      + (unexpectedMissing.length ? `; missing: ${unexpectedMissing.join(', ')}` : '')
      + (extra.length ? `; unexpected: ${extra.join(', ')}` : ''));
  check(new Set(currentNames).size === currentNames.length, 'current tool names are unique');

  console.log('\n--- description-free projection per baseline tool ---');
  const publishedExpect = [];
  const releaseShapes = [];
  for (const tool of current) {
    const name = tool.name;
    const projection = h.projectShape(tool);
    const properties = tool.inputSchema && tool.inputSchema.properties;
    const required = (tool.inputSchema && Array.isArray(tool.inputSchema.required)) ? tool.inputSchema.required : [];

    if (hasOwn(properties, 'expect')) {
      if (expectNames.has(name)) {
        publishedExpect.push({ name, schema: properties.expect });
        delete projection.inputSchema.properties.expect;
      } else {
        check(false, `${name}: \`expect\` is published on a tool outside the 28 D-12 tools`);
      }
    } else if (EXPECT_REQUIRED && expectNames.has(name)) {
      check(false, `${name}: \`expect\` is missing (EXPECT_REQUIRED)`);
    }
    if (required.includes('expect')) check(false, `${name}: \`expect\` must never be in required`);

    releaseShapes.push(projection);
  }
  check(h.sha256Hex(h.canonicalJson(releaseShapes)) === RELEASE_SHAPE_SHA256,
    'apart from the optional expect property, every published tool matches the 0.95.0 release');

  console.log('\n--- the optional `expect` schema ---');
  if (publishedExpect.length === 0) {
    console.log(`  no tool publishes \`expect\` yet (EXPECT_REQUIRED=${EXPECT_REQUIRED})`);
  } else {
    console.log(`  \`expect\` published on ${publishedExpect.length} of 28 tools`);
  }
  if (EXPECT_REQUIRED) {
    check(publishedExpect.length === 28, `every D-12 tool publishes \`expect\` (got ${publishedExpect.length})`);
  }
  if (publishedExpect.length > 0) {
    const reference = h.canonicalJson(publishedExpect[0].schema);
    const differing = publishedExpect.filter((entry) => h.canonicalJson(entry.schema) !== reference).map((entry) => entry.name);
    check(differing.length === 0,
      `every published \`expect\` schema is byte-identical${differing.length ? ` (differs: ${differing.join(', ')})` : ''}`);
    for (const { name, schema } of publishedExpect) {
      const bytes = h.canonicalBytes(schema);
      const keys = collectKeys(schema);
      const subProperties = (schema && schema.properties) || {};
      const describedSubProperties = Object.entries(subProperties)
        .filter(([, sub]) => collectKeys(sub).has('description'))
        .map(([key]) => key);
      check(bytes <= EXPECT_SCHEMA_BYTE_CAP, `${name}: \`expect\` is ${bytes} canonical bytes (cap ${EXPECT_SCHEMA_BYTE_CAP})`);
      check(schema && schema.type === 'object' && schema.additionalProperties === false,
        `${name}: \`expect\` is type object with additionalProperties false`);
      const forbidden = FORBIDDEN_EXPECT_KEYWORDS.filter((keyword) => keys.has(keyword));
      check(forbidden.length === 0, `${name}: \`expect\` has no $ref/$defs/anyOf/oneOf${forbidden.length ? ` (found ${forbidden.join(', ')})` : ''}`);
      check(describedSubProperties.length === 0,
        `${name}: \`expect\` sub-properties carry no descriptions${describedSubProperties.length ? ` (${describedSubProperties.join(', ')})` : ''}`);
    }
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
})().catch((err) => {
  console.error('  FAIL: mcp-tools-list-shape-freeze threw:', err && err.stack ? err.stack : err);
  process.exit(1);
});
