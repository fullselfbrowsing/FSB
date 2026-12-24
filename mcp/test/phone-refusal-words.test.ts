import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mapFSBError } from '../src/errors.js';
import { PHONE_GENERAL_WORDS, PHONE_WORDS, PHONE_WORDS_DECLARED } from './phone-words.js';

// The phone sends its own failure codes, which this server mostly does not
// know: without words they all read as the generic "page state" refusal and an
// invitation to retry. The phone app attaches `error` and `recoveryHint` to
// every refusal (phone-words.ts). This runs each entry of that table through
// the real formatter and checks that the agent reads the phone's reason and
// next step.

// The vault codes get the server's own next step (errors.ts VAULT_ERROR_CODE).
const VAULT_CODE = /^(vault_[a-z_]+|credential_[a-z_]+|payments?_[a-z_]+|card_[a-z_]+|multiple_credentials|page_changed|merchant_changed|invalid_request|fill_failed)$/;
const GENERIC = 'did not allow the requested tool call';

function textOf(result: Record<string, unknown>): string {
  const mapped = mapFSBError(result);
  assert.equal(mapped.isError, true);
  return mapped.content[0].text;
}

describe('phone refusal words through the real formatter', () => {
  test('the table is read whole, names each code once, and has the ones every tool can meet', () => {
    assert.ok(PHONE_WORDS.length >= 50, `only ${PHONE_WORDS.length} entries read`);
    assert.equal(PHONE_WORDS.length, PHONE_WORDS_DECLARED);
    assert.equal(new Set(PHONE_WORDS.map((entry) => entry.code)).size, PHONE_WORDS.length);
    for (const code of ['observation_unavailable', 'confirmation_pending', 'paused', 'locked', 'not-ready']) {
      assert.ok(PHONE_WORDS.some((entry) => entry.code === code), code);
    }
  });

  test('every phone code reads as its own reason, never the generic page-state refusal', () => {
    for (const { code, why, next } of PHONE_WORDS) {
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
    const own = PHONE_GENERAL_WORDS.OWN_SCREEN;
    const worded = textOf({ success: false, errorCode: 'confirmation_pending', error: own.why, recoveryHint: own.next });
    assert.ok(worded.includes("Why: The FSB app's own screen is open on the phone"), worded);
    assert.ok(worded.includes('Next action: Ask the owner to leave the FSB app'), worded);
  });

  test('a call refused during a vault fill names the fill, not the FSB app\'s screen', () => {
    // A login fill shows nothing on the phone, so the agent is not sent to ask the owner to leave it.
    const fill = PHONE_GENERAL_WORDS.VAULT_FILL;
    const text = textOf({ success: false, errorCode: 'confirmation_pending', error: fill.why, recoveryHint: fill.next });
    assert.ok(text.includes(`Why: ${fill.why}`), text);
    assert.ok(text.includes(`Next action: ${fill.next}`), text);
    assert.ok(text.includes('vault fill'), text);
    assert.ok(!text.includes('leave the FSB app'), text);
    assert.ok(!text.includes(GENERIC), text);
  });

  test('the words that go with no single code are printed as the phone sent them', () => {
    for (const [name, { why, next }] of Object.entries(PHONE_GENERAL_WORDS)) {
      const text = textOf({ success: false, errorCode: 'confirmation_pending', error: why, recoveryHint: next });
      assert.ok(text.includes(`Why: ${why}`), `${name}: ${text}`);
      assert.ok(text.includes(`Next action: ${next}`), `${name}: ${text}`);
      assert.ok(!text.includes(GENERIC), `${name}: ${text}`);
    }
  });

  test('a code outside the table still gets the general reason', () => {
    const general = PHONE_GENERAL_WORDS.GENERAL;
    const text = textOf({ success: false, errorCode: 'some_future_code', error: general.why, recoveryHint: general.next });
    assert.ok(text.includes(`Why: ${general.why}`));
    assert.ok(text.includes(`Next action: ${general.next}`));
  });

  test('an app the owner set to Off or Ask reads as the owner\'s choice, and Ask points at Grant in the app', () => {
    // The agent is never pointed at the notification, whose Grant it could reach.
    for (const code of ['app_off', 'app_ask']) {
      const entry = PHONE_WORDS.find((candidate) => candidate.code === code);
      assert.ok(entry, `${code} is not in the table`);
      const text = textOf({ success: false, errorCode: code, error: entry.why, recoveryHint: entry.next });
      assert.ok(text.includes(`Why: ${entry.why}`), text);
      assert.ok(text.includes(`Next action: ${entry.next}`), text);
      assert.ok(!text.includes(GENERIC), text);
    }
    const ask = PHONE_WORDS.find((candidate) => candidate.code === 'app_ask');
    assert.ok(ask);
    const text = textOf({ success: false, errorCode: 'app_ask', error: ask.why, recoveryHint: ask.next });
    const at = text.indexOf('Next action: ');
    assert.ok(at >= 0, text);
    const next = text.slice(at);
    assert.ok(next.includes('Grant'), next);
    assert.ok(!next.includes('notification'), next);
  });

  test('a vault code keeps the phone\'s step in its reason, since the server prints its own next step', () => {
    const entry = PHONE_WORDS.find((candidate) => candidate.code === 'vault_entry_unavailable');
    assert.ok(entry);
    const text = textOf({ success: false, errorCode: entry.code, error: entry.why, recoveryHint: entry.next });
    assert.ok(text.includes('list_credentials or list_payment_methods gives the current ids'), text);
  });

  test('the refusals the vault probe sends carry the owner\'s step in their reason', () => {
    // A fill on a vault not yet updated, on a phone with no screen lock, on a vault whose
    // key is lost or on one that cannot be read is refused before any sheet opens. The server prints a vault code's
    // reason and drops its hint, so the step the owner takes has to sit in the reason. Asserting on the reason as well keeps it there even if the server later prints the hint.
    const steps: Record<string, string> = {
      vault_update_pending: 'Ask the owner to open the Vault tab',
      vault_needs_screen_lock: 'Ask the owner to set a screen lock',
      vault_key_invalidated: 'the owner can start a new vault in the FSB app on the phone',
      vault_unreadable: 'Ask the owner to open the Vault tab in the FSB app on the phone',
    };
    for (const [code, step] of Object.entries(steps)) {
      const entry = PHONE_WORDS.find((candidate) => candidate.code === code);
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
    // One code, three reasons: waking is off, no PIN is saved, or the saved one failed.
    const off = PHONE_WORDS.find((candidate) => candidate.code === 'locked');
    for (const words of [off, PHONE_GENERAL_WORDS.LOCKED_NO_PIN, PHONE_GENERAL_WORDS.LOCKED_PIN_FAILED]) {
      assert.ok(words, 'a reason for a locked phone is missing');
      const text = textOf({ success: false, errorCode: 'locked', error: words.why, recoveryHint: words.next });
      assert.ok(text.includes(words.why), text);
      assert.ok(text.includes(words.next), text);
      assert.ok(words.why.endsWith('The agent is still on and the phone is still paired.'), words.why);
      assert.ok(!text.includes(GENERIC), text);
    }
  });

  test('vault_unavailable names the unlocks the vault accepts, since a face unlock can open the phone and not its key', () => {
    // The server prints its own next step for this code, which sends the
    // agent to a browser Vault page, so the phone's step has to end the reason.
    const entry = PHONE_WORDS.find((candidate) => candidate.code === 'vault_unavailable');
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
