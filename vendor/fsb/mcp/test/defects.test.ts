import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { adaptForPhone } from '../src/phone/adapt.js';
import { buildGetDomPayload, normalizeRefSelector } from '../src/phone/ref-selector.js';

function productionFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'test' || entry.name === '.git') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) productionFiles(path, out);
    else if (entry.isFile() && statSync(path).size < 2_000_000) out.push(path);
  }
  return out;
}

describe('selector and element cap', () => {
  test('selector e5 becomes ref e5 and a css selector is left alone', () => {
    const ref = normalizeRefSelector({ selector: 'e5' });
    assert.equal(ref.ref, 'e5');
    assert.equal(Object.prototype.hasOwnProperty.call(ref, 'selector'), false);
    const css = normalizeRefSelector({ selector: '#submit' });
    assert.equal(css.selector, '#submit');
    assert.equal(Object.prototype.hasOwnProperty.call(css, 'ref'), false);
  });

  test('omitted get_dom maxElements is 2000 in both places and an explicit value is honored', () => {
    const omitted = buildGetDomPayload({});
    assert.equal(omitted.maxElements, 2000);
    assert.equal((omitted.options as { maxElements: number }).maxElements, 2000);
    const explicit = buildGetDomPayload({ maxElements: 12 });
    assert.equal(explicit.maxElements, 12);
    assert.equal((explicit.options as { maxElements: number }).maxElements, 12);

    // The default reaches a phone through the adapter, on the frame the
    // get_dom_snapshot tool builds when the caller gives no cap. The tool
    // itself is upstream's and sets none.
    const sent = adaptForPhone({ type: 'mcp:get-dom', payload: { maxElements: undefined } });
    assert.equal(sent.send, true);
    if (!sent.send) return;
    assert.equal(sent.payload.maxElements, 2000);
    assert.equal((sent.payload.options as { maxElements: number }).maxElements, 2000);
    const capped = adaptForPhone({ type: 'mcp:get-dom', payload: { maxElements: 12 } });
    assert.equal(capped.send, true);
    if (!capped.send) return;
    assert.equal(capped.payload.maxElements, 12);
    assert.equal((capped.payload.options as { maxElements: number }).maxElements, 12);
  });

  test('two snapshot forwards carry no seen-set and production files do not name isFsbElement', () => {
    const first = buildGetDomPayload({});
    const second = buildGetDomPayload({});
    for (const payload of [first, second]) {
      const text = JSON.stringify(payload);
      assert.equal(text.includes('seen'), false);
      assert.equal(text.includes('seenIds'), false);
      assert.equal(text.includes('alreadySeen'), false);
    }
    const vendor = fileURLToPath(new URL('../../', import.meta.url));
    for (const path of productionFiles(vendor)) {
      if (relative(vendor, path).startsWith('mcp/test')) continue;
      const text = readFileSync(path, 'utf8');
      assert.equal(text.includes('isFsbElement'), false, path);
    }
  });
});
