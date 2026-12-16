import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { mapFSBError } from '../src/errors.js';

// Quick task 261216-2pi. The phone sends its own failure codes, which this
// server mostly does not know: without words they all read as the generic
// "page state" refusal and an invitation to retry. The phone app now attaches
// `error` and `recoveryHint` to every refusal (android/.../act/ResultWords.kt).
// This runs each entry of that table through the real formatter, unchanged
// from upstream, and checks that the agent reads the phone's reason and next step.

const TABLE = new URL(
  '../../../../android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt',
  import.meta.url,
);
const LITERAL = '"((?:[^"\\\\]|\\\\.)*)"';
const ENTRY = new RegExp(`"([A-Za-z][A-Za-z_-]*)" to Words\\(\\s*${LITERAL},\\s*${LITERAL},?\\s*\\)`, 'g');
const GENERAL = new RegExp(`val GENERAL = Words\\(\\s*${LITERAL},\\s*${LITERAL},?\\s*\\)`);
// The vault codes get the server's own next step (errors.ts VAULT_ERROR_CODE).
const VAULT_CODE = /^(vault_[a-z_]+|credential_[a-z_]+|payments?_[a-z_]+|card_[a-z_]+|multiple_credentials|page_changed|merchant_changed|invalid_request|fill_failed)$/;
const GENERIC = 'did not allow the requested tool call';

function kotlinString(raw: string): string {
  return raw.replace(/\\(.)/g, (_, char: string) => char);
}

const source = readFileSync(TABLE, 'utf8');
const entries = [...source.matchAll(ENTRY)].map((match) => ({
  code: match[1],
  why: kotlinString(match[2]),
  next: kotlinString(match[3]),
}));

function textOf(result: Record<string, unknown>): string {
  const mapped = mapFSBError(result);
  assert.equal(mapped.isError, true);
  return mapped.content[0].text;
}

describe('phone refusal words through the real formatter', () => {
  test('the table is read whole', () => {
    // Every "code" to Words( line, so an entry the pattern cannot read fails here, not silently.
    const declared = source.match(/"[A-Za-z][A-Za-z_-]*" to Words\(/g) ?? [];
    assert.ok(entries.length >= 50, `only ${entries.length} entries read`);
    assert.equal(entries.length, declared.length);
    for (const code of ['observation_unavailable', 'confirmation_pending', 'paused', 'locked', 'not-ready']) {
      assert.ok(entries.some((entry) => entry.code === code), code);
    }
  });

  test('every phone code reads as its own reason, never the generic page-state refusal', () => {
    for (const { code, why, next } of entries) {
      const text = textOf({ success: false, errorCode: code, error: why, recoveryHint: next });
      assert.ok(text.includes(`Why: ${why}`), `${code}: ${text}`);
      assert.ok(!text.includes(GENERIC), `${code}: ${text}`);
      assert.ok(!text.includes('Raw error:'), `${code}: ${text}`);
      if (VAULT_CODE.test(code)) {
        assert.ok(text.includes('Next action: '), `${code}: ${text}`);
      } else {
        assert.ok(text.includes(`Next action: ${next}`), `${code}: ${text}`);
      }
    }
  });

  test('the words the agent saw after pairing replace the generic refusal', () => {
    const bare = textOf({ success: false, errorCode: 'observation_unavailable' });
    assert.ok(bare.includes(GENERIC), 'without words the server falls back to the generic sentence');
    const entry = entries.find((candidate) => candidate.code === 'observation_unavailable');
    assert.ok(entry);
    const worded = textOf({ success: false, errorCode: entry.code, error: entry.why, recoveryHint: entry.next });
    assert.ok(worded.includes("the FSB app's own screen"), worded);
    assert.ok(worded.includes('Next action: Ask the owner to leave the FSB app'), worded);
  });

  test('a code outside the table still gets the general reason', () => {
    const general = source.match(GENERAL);
    assert.ok(general, 'GENERAL is not a plain Words of two literals');
    const why = kotlinString(general[1]);
    const next = kotlinString(general[2]);
    const text = textOf({ success: false, errorCode: 'some_future_code', error: why, recoveryHint: next });
    assert.ok(text.includes(`Why: ${why}`));
    assert.ok(text.includes(`Next action: ${next}`));
  });
});
