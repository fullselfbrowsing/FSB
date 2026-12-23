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
const NAMED = new RegExp(`val ([A-Z_]+) = Words\\(\\s*${LITERAL},\\s*${LITERAL},?\\s*\\)`, 'g');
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
// GENERAL for a code outside the table, OWN_SCREEN for the FSB app's own screen in front.
const named = new Map([...source.matchAll(NAMED)].map((match) => [
  match[1],
  { why: kotlinString(match[2]), next: kotlinString(match[3]) },
]));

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
      // The settings tool's codes are printed before their sentence (errors.ts, the SETTING_ branch).
      const reason = code.startsWith('SETTING_') ? `${code}: ${why}` : why;
      assert.ok(text.includes(`Why: ${reason}`), `${code}: ${text}`);
      assert.ok(!text.includes(GENERIC), `${code}: ${text}`);
      assert.ok(!text.includes('Raw error:'), `${code}: ${text}`);
      if (VAULT_CODE.test(code)) {
        assert.ok(text.includes('Next action: '), `${code}: ${text}`);
      } else {
        assert.ok(text.includes(`Next action: ${next}`), `${code}: ${text}`);
      }
    }
  });

  test('the refusal the agent saw after pairing names the FSB app instead of a page state', () => {
    // With the FSB app in front the phone answers every call confirmation_pending, with these words.
    const bare = textOf({ success: false, errorCode: 'confirmation_pending' });
    assert.ok(bare.includes(GENERIC), 'without words the server falls back to the generic sentence');
    const own = named.get('OWN_SCREEN');
    assert.ok(own, 'OWN_SCREEN is not a plain Words of two literals');
    const worded = textOf({ success: false, errorCode: 'confirmation_pending', error: own.why, recoveryHint: own.next });
    assert.ok(worded.includes("Why: The FSB app's own screen is open on the phone"), worded);
    assert.ok(worded.includes('Next action: Ask the owner to leave the FSB app'), worded);
  });

  test('a call refused during a vault fill names the fill, not the FSB app\'s screen', () => {
    // Review IN-06: a login fill shows nothing on the phone, so the agent is not sent to ask the owner to leave it.
    const fill = named.get('VAULT_FILL');
    assert.ok(fill, 'VAULT_FILL is not a plain Words of two literals');
    const text = textOf({ success: false, errorCode: 'confirmation_pending', error: fill.why, recoveryHint: fill.next });
    assert.ok(text.includes(`Why: ${fill.why}`), text);
    assert.ok(text.includes(`Next action: ${fill.next}`), text);
    assert.ok(text.includes('vault fill'), text);
    assert.ok(!text.includes('leave the FSB app'), text);
    assert.ok(!text.includes(GENERIC), text);
  });

  test('a code outside the table still gets the general reason', () => {
    const general = named.get('GENERAL');
    assert.ok(general, 'GENERAL is not a plain Words of two literals');
    const text = textOf({ success: false, errorCode: 'some_future_code', error: general.why, recoveryHint: general.next });
    assert.ok(text.includes(`Why: ${general.why}`));
    assert.ok(text.includes(`Next action: ${general.next}`));
  });

  test('an app the owner set to Off or Ask reads as the owner\'s choice, and Ask points at Grant in the app', () => {
    // Quick task 261216-600: the agent is never pointed at the notification, whose Grant it could reach.
    for (const code of ['app_off', 'app_ask']) {
      const entry = entries.find((candidate) => candidate.code === code);
      assert.ok(entry, `${code} is not in the table`);
      const text = textOf({ success: false, errorCode: code, error: entry.why, recoveryHint: entry.next });
      assert.ok(text.includes(`Why: ${entry.why}`), text);
      assert.ok(text.includes(`Next action: ${entry.next}`), text);
      assert.ok(!text.includes(GENERIC), text);
    }
    const ask = entries.find((candidate) => candidate.code === 'app_ask');
    assert.ok(ask);
    const text = textOf({ success: false, errorCode: 'app_ask', error: ask.why, recoveryHint: ask.next });
    const at = text.indexOf('Next action: ');
    assert.ok(at >= 0, text);
    const next = text.slice(at);
    assert.ok(next.includes('Grant'), next);
    assert.ok(!next.includes('notification'), next);
  });

  test('a vault code keeps the phone\'s step in its reason, since the server prints its own next step', () => {
    const entry = entries.find((candidate) => candidate.code === 'vault_entry_unavailable');
    assert.ok(entry);
    const text = textOf({ success: false, errorCode: entry.code, error: entry.why, recoveryHint: entry.next });
    assert.ok(text.includes('list_credentials or list_payment_methods gives the current ids'), text);
  });

  test('the refusals the vault probe sends carry the owner\'s step in their reason', () => {
    // Quick task 261216-pn6. A fill on a vault not yet updated, on a phone with no screen lock, on a vault whose
    // key is lost or on one that cannot be read is refused before any sheet opens. The server prints a vault code's
    // reason and drops its hint, so the step the owner takes has to sit in the reason (review 2 IN-04 for the last
    // two). Asserting on the reason as well keeps it there even if the server later prints the hint.
    const steps: Record<string, string> = {
      vault_update_pending: 'Ask the owner to open the Vault tab',
      vault_needs_screen_lock: 'Ask the owner to set a screen lock',
      vault_key_invalidated: 'the owner can start a new vault in the FSB app on the phone',
      vault_unreadable: 'Ask the owner to open the Vault tab in the FSB app on the phone',
    };
    for (const [code, step] of Object.entries(steps)) {
      const entry = entries.find((candidate) => candidate.code === code);
      assert.ok(entry, `${code} is not in the table`);
      const text = textOf({ success: false, errorCode: code, error: entry.why, recoveryHint: entry.next });
      assert.ok(text.includes(`Why: ${entry.why}`), text);
      assert.ok(text.includes('Next action: '), text);
      assert.ok(!text.includes(GENERIC), text);
      assert.ok(text.includes(step), `${code}: ${text}`);
      assert.ok(entry.why.includes(step), `${code}: ${entry.why}`);
    }
  });

  test('a locked phone says it stopped nothing, and why FSB did not unlock it', () => {
    // Quick task 261223-30e. One code, three reasons: waking is off, no PIN is saved, or the saved one failed.
    const named = new Map([...source.matchAll(NAMED)].map((match) => [match[1], { why: kotlinString(match[2]), next: kotlinString(match[3]) }]));
    const off = entries.find((candidate) => candidate.code === 'locked');
    for (const words of [off, named.get('LOCKED_NO_PIN'), named.get('LOCKED_PIN_FAILED')]) {
      assert.ok(words, 'a reason for a locked phone is missing');
      const text = textOf({ success: false, errorCode: 'locked', error: words.why, recoveryHint: words.next });
      assert.ok(text.includes(words.why), text);
      assert.ok(text.includes(words.next), text);
      assert.ok(words.why.endsWith('The agent is still on and the phone is still paired.'), words.why);
      assert.ok(!text.includes(GENERIC), text);
    }
  });

  test('vault_unavailable names the unlocks the vault accepts, since a face unlock can open the phone and not its key', () => {
    // Quick task 261216-pn6, review WR-02. The server prints its own next step for this code, which sends the
    // agent to a browser Vault page, so the phone's step has to end the reason.
    const entry = entries.find((candidate) => candidate.code === 'vault_unavailable');
    assert.ok(entry, 'vault_unavailable is not in the table');
    const text = textOf({ success: false, errorCode: entry.code, error: entry.why, recoveryHint: entry.next });
    assert.ok(text.includes(`Why: ${entry.why}`), text);
    assert.ok(entry.why.includes('face unlock'), entry.why);
    assert.ok(
      entry.why.endsWith('Ask the user to unlock the phone with its PIN, pattern, password or fingerprint.'),
      entry.why,
    );
  });
});
