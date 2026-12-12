import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { connectedBrowserSummary } from '../src/agent-bridge.js';
import type { WebSocketBridge } from '../src/bridge.js';
import {
  BROWSER_KEY_PATTERN,
  browserKeyCandidates,
  browserRouteFailure,
  isBrowserKind,
  matchBrowser,
  pickDefaultBrowser,
  resolveBrowser,
  type BrowserRoute,
} from '../src/browser-routing.js';
import { mapFSBError } from '../src/errors.js';
import type { BrowserKind, BrowserRosterEntry } from '../src/types.js';

// A paired phone as a third kind of browser, in the pure routing rules only.
// Nothing here opens a socket.

const CHROME = 'chrome-4187c196';
const SAFARI = 'safari-b25e9d04';
const PHONE_A = 'android-abcdefgh';
const PHONE_B = 'android-zyxwvuts';

function entry(key: string, kind: BrowserKind, extra: Partial<BrowserRosterEntry> = {}): BrowserRosterEntry {
  return {
    key,
    kind,
    extensionId: kind === 'chrome' ? 'abcdefghijklmnopabcdefghijklmnop' : null,
    extensionVersion: kind === 'android' ? null : '0.9.99',
    installInstanceId: null,
    windows: kind === 'android' ? null : 1,
    authorized: kind === 'android',
    focusedAt: null,
    connectedAt: 2_000,
    ...(kind === 'android' ? { link: 'usb' as const } : {}),
    ...extra,
  };
}

function refused(route: BrowserRoute): Extract<BrowserRoute, { ok: false }> {
  assert.equal(route.ok, false);
  return route as Extract<BrowserRoute, { ok: false }>;
}

describe('phone routing', () => {
  test('android is a browser kind and an unknown name is not', () => {
    assert.equal(isBrowserKind('android'), true);
    assert.equal(isBrowserKind('chrome'), true);
    assert.equal(isBrowserKind('safari'), true);
    assert.equal(isBrowserKind('firefox'), false);
    assert.equal(isBrowserKind('android-abcdefgh'), false);
  });

  test('a phone key is android- and the first 8 compacted characters of its device id', () => {
    const candidates = browserKeyCandidates('android', null, 'AbC-dEf_GhIjKlMnOpQrSt');
    assert.equal(candidates[0], 'android-abcdefgh');
    // A longer one is there for a second device whose id starts the same way.
    assert.equal(candidates[1], 'android-abcdefghijkl');
    assert.ok(candidates[1].length > candidates[0].length);
    assert.ok(candidates.every((candidate) => BROWSER_KEY_PATTERN.test(candidate)));
    assert.ok(candidates.every((candidate) => candidate.startsWith('android-')));
  });

  test('a phone is never the default, whatever it reports and whenever it attached', () => {
    assert.equal(pickDefaultBrowser([entry(CHROME, 'chrome'), entry(PHONE_A, 'android')]), CHROME);
    assert.equal(pickDefaultBrowser([entry(PHONE_A, 'android')]), null);
    assert.equal(pickDefaultBrowser([]), null);

    // Attached first, and with a focus report the browser lacks: still not it.
    const phoneFirst = [
      entry(PHONE_A, 'android', { connectedAt: 1_000, since: 1_000, focusedAt: 9_000, windows: 3 }),
      entry(CHROME, 'chrome', { connectedAt: 5_000, since: 5_000, windows: 0 }),
    ];
    assert.equal(pickDefaultBrowser(phoneFirst), CHROME);
    // Safari is still the default when no Chromium browser is attached.
    assert.equal(pickDefaultBrowser([entry(PHONE_A, 'android'), entry(SAFARI, 'safari')]), SAFARI);
    assert.equal(pickDefaultBrowser([entry(PHONE_A, 'android'), entry(PHONE_B, 'android')]), null);
  });

  test('the name android resolves by kind, and the exact key resolves to itself', () => {
    const roster = [entry(CHROME, 'chrome'), entry(PHONE_A, 'android')];
    assert.deepEqual(resolveBrowser({ roster, named: 'android' }), { ok: true, browser: PHONE_A });
    assert.deepEqual(resolveBrowser({ roster, named: ' Android ' }), { ok: true, browser: PHONE_A });
    assert.deepEqual(resolveBrowser({ roster, named: PHONE_A }), { ok: true, browser: PHONE_A });
    assert.equal(matchBrowser(roster, 'android'), PHONE_A);
    // The configured start browser may name the kind, as it may name chrome.
    assert.deepEqual(resolveBrowser({ roster, configured: 'android' }), { ok: true, browser: PHONE_A });
    // Naming chrome is unchanged by a phone being there.
    assert.deepEqual(resolveBrowser({ roster, named: 'chrome' }), { ok: true, browser: CHROME });
  });

  test('a session already on a phone keeps that phone when it names the kind', () => {
    // B attached first, so B is what the kind would mean to a new session.
    const roster = [
      entry(PHONE_B, 'android', { connectedAt: 1_000, since: 1_000 }),
      entry(PHONE_A, 'android', { connectedAt: 5_000, since: 5_000 }),
    ];
    assert.deepEqual(resolveBrowser({ roster, named: 'android' }), { ok: true, browser: PHONE_B });
    assert.deepEqual(resolveBrowser({ roster, named: 'android', current: PHONE_A }), { ok: true, browser: PHONE_A });

    // While its phone is away the session is not moved to the other one.
    const away = refused(resolveBrowser({ roster: [roster[0]], named: 'android', current: PHONE_A }));
    assert.equal(away.code, 'BROWSER_NOT_CONNECTED');
    assert.equal(away.browser, PHONE_A);
    assert.deepEqual(away.connectedBrowsers, [PHONE_B]);
    assert.equal(Object.hasOwn(browserRouteFailure(away), 'hint'), false);
  });

  test('with only a phone attached a call that names no browser is refused and names the phone', () => {
    const route = refused(resolveBrowser({ roster: [entry(PHONE_A, 'android')] }));
    assert.equal(route.code, 'BROWSER_NOT_CONNECTED');
    assert.equal(route.browser, null);
    assert.deepEqual(route.connectedBrowsers, [PHONE_A]);

    const failure = browserRouteFailure(route);
    assert.equal(failure.success, false);
    assert.equal(failure.errorCode, 'BROWSER_NOT_CONNECTED');
    assert.deepEqual(failure.connectedBrowsers, [PHONE_A]);
    assert.ok(JSON.stringify(failure).includes('browser: \\"android\\"'));
    assert.ok(String(failure.hint).includes('browser: "android"'));

    // The tool result an agent reads says the same thing.
    const mapped = mapFSBError(failure);
    assert.equal(mapped.isError, true);
    const text = mapped.content[0].text;
    assert.ok(text.startsWith('Detected: Browser choice\n'));
    assert.ok(text.includes('Next action: Only a phone is connected'));
    assert.ok(text.includes('browser: "android"'));
    assert.ok(text.includes('It was not sent.'));

    // Two phones and nothing else is the same refusal, listing both.
    const two = refused(resolveBrowser({ roster: [entry(PHONE_A, 'android'), entry(PHONE_B, 'android')] }));
    assert.deepEqual(two.connectedBrowsers, [PHONE_A, PHONE_B]);
    assert.ok(String(browserRouteFailure(two).hint).includes('browser: "android"'));
  });

  test('a call that names no browser goes to the browser, not the phone beside it', () => {
    const roster = [entry(PHONE_A, 'android', { connectedAt: 1_000 }), entry(CHROME, 'chrome')];
    assert.deepEqual(resolveBrowser({ roster }), { ok: true, browser: CHROME });
  });

  test('a session whose current browser is a phone stays there without naming it', () => {
    const roster = [entry(CHROME, 'chrome'), entry(PHONE_A, 'android')];
    assert.deepEqual(resolveBrowser({ roster, current: PHONE_A }), { ok: true, browser: PHONE_A });
    assert.deepEqual(resolveBrowser({ roster: [entry(PHONE_A, 'android')], current: PHONE_A }), {
      ok: true,
      browser: PHONE_A,
    });
  });

  test('a phone in the roster does not hide which browser was focused last', () => {
    const EDGE = 'chrome-9c1d7e22';
    const browsers = [
      entry(CHROME, 'chrome', { focusedAt: 5_000 }),
      entry(EDGE, 'chrome', { focusedAt: 9_000 }),
    ];
    /** The summary an agent is shown to choose a browser, from a bridge with this roster. */
    const summaryOf = (roster: BrowserRosterEntry[], current: string | null = null) =>
      connectedBrowserSummary({ browserRoster: roster } as unknown as WebSocketBridge, current);
    const withoutPhone = summaryOf(browsers);
    assert.deepEqual(withoutPhone, [
      { browser: CHROME, current: false, lastFocused: false },
      { browser: EDGE, current: false, lastFocused: true },
    ]);

    // The phone is listed, is never the one focused last, and changes nothing the browsers say.
    const withPhone = summaryOf([...browsers, entry(PHONE_A, 'android')], PHONE_A);
    assert.deepEqual(withPhone, [
      { browser: CHROME, current: false, lastFocused: false },
      { browser: EDGE, current: false, lastFocused: true },
      { browser: PHONE_A, current: true, lastFocused: false },
    ]);
    // Wherever the phone stands in the roster, and whatever it claims about focus.
    const phoneFirst = summaryOf([entry(PHONE_A, 'android', { focusedAt: 99_000 }), ...browsers]);
    assert.deepEqual(phoneFirst?.map((line) => line.lastFocused), [false, false, true]);

    // A browser that reports no focus still leaves it unknown, as it always did.
    const unknown = summaryOf([entry(CHROME, 'chrome', { focusedAt: 5_000 }), entry(SAFARI, 'safari'), entry(PHONE_A, 'android')]);
    assert.deepEqual(unknown?.map((line) => line.lastFocused), [false, false, false]);
    // With one browser and a phone there is still a choice to show, and that browser is the one.
    assert.deepEqual(summaryOf([entry(CHROME, 'chrome', { focusedAt: 5_000 }), entry(PHONE_A, 'android')]), [
      { browser: CHROME, current: false, lastFocused: true },
      { browser: PHONE_A, current: false, lastFocused: false },
    ]);
  });

  test('an empty roster resolves as it always has', () => {
    // Upstream's answer when nothing is attached and nothing ties the call.
    assert.deepEqual(resolveBrowser({ roster: [] }), { ok: true, browser: null });
    // A kind names no particular browser there, android as much as chrome.
    assert.deepEqual(resolveBrowser({ roster: [], named: 'chrome' }), { ok: true, browser: null });
    assert.deepEqual(resolveBrowser({ roster: [], named: 'android' }), { ok: true, browser: null });
    // A key still ties the call, so a browser attaching meanwhile is not handed it.
    assert.deepEqual(resolveBrowser({ roster: [], named: PHONE_A }), { ok: true, browser: PHONE_A });
    assert.deepEqual(resolveBrowser({ roster: [], named: 'android', current: PHONE_A }), {
      ok: true,
      browser: PHONE_A,
    });
  });

  test('the phone sentence is not added when a browser is named or a browser is attached', () => {
    const named = refused(resolveBrowser({ roster: [entry(PHONE_A, 'android')], named: 'chrome' }));
    assert.equal(named.browser, 'chrome');
    const namedFailure = browserRouteFailure(named);
    assert.equal(Object.hasOwn(namedFailure, 'hint'), false);
    const namedText = mapFSBError(namedFailure).content[0].text;
    assert.ok(namedText.includes('This call belongs to chrome, which is not connected.'));
    assert.equal(namedText.includes('Only a phone is connected'), false);

    const mixed = refused(resolveBrowser({
      roster: [entry(CHROME, 'chrome'), entry(PHONE_A, 'android')],
      named: 'safari',
    }));
    assert.equal(Object.hasOwn(browserRouteFailure(mixed), 'hint'), false);

    // Nothing attached at all is not "only a phone".
    const none = browserRouteFailure({
      ok: false,
      code: 'BROWSER_NOT_CONNECTED',
      browser: null,
      connectedBrowsers: [],
    });
    assert.equal(Object.hasOwn(none, 'hint'), false);
    assert.equal(mapFSBError(none).content[0].text.includes('Only a phone is connected'), false);
  });
});
