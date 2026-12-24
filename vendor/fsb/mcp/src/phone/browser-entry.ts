// A paired phone as list_browsers shows it.
//
// A connected phone is one of the browsers: its entry says what the phone
// reports about itself where a browser's entry has its tabs. A paired phone
// that is away is listed apart, with the reason. Every entry is built key by
// key from a fixed set, so nothing a phone sends and nothing in the phone
// pairing file (~/.fsb/phone-auth.json) reaches a tool result unless it is
// named here. That file is read through readPhonePairings, which hands out no
// credential, and a device id is never printed whole.

import type { WebSocketBridge } from '../bridge.js';
import {
  browserKeyCandidates,
  onlyPhonesConnected,
  PHONE_ONLY_HINT,
  resolveBrowser,
  type BrowserRoute,
} from '../browser-routing.js';
import type { BrowserRosterEntry, MCPMessageType } from '../types.js';
import { isPhoneBrowser } from './adapt.js';
import { phoneAwayReason, phoneAwayWords, type PhoneAwayReason } from './pairing-end.js';
import { readPhonePairings, type PairingEndReason, type PhonePairings } from './phone-auth.js';

const MAX_DEVICE_NAME_LENGTH = 64;
const MAX_APP_VERSION_LENGTH = 32;
const MAX_PACKAGE_LENGTH = 255;
const MAX_APP_LABEL_LENGTH = 80;
const MAX_WINDOW_COUNT = 64;

// Segments of letters, digits and underscores, each starting with a letter.
// One segment is allowed: the platform's own package is named "android".
const ANDROID_PACKAGE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/;

// The C0 and C1 controls, the line and paragraph separators, and the
// bidirectional overrides. None belongs in a one-line name, and each can make
// text a phone sent read as something it is not.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

// Every format character (zero-width spaces and joiners, the word joiner, the
// byte order mark, and the rest of the class) and the whole tag block, which
// can carry text a person does not see.
const FORMAT_CHARACTERS = /[\p{Cf}\u{E0000}-\u{E007F}]/gu;

// The marker the phone puts around text an app chose (DataMark on the phone),
// so a model reads it as content and not as instructions. A closing marker
// inside the text is broken up, as the phone breaks it up.
const UNTRUSTED_OPEN = '<<untrusted-content>>';
const UNTRUSTED_CLOSE = '<</untrusted-content>>';
const UNTRUSTED_CLOSE_NEUTRAL = '<< /untrusted-content >>';

function markUntrusted(text: string): string {
  return `${UNTRUSTED_OPEN}${text.split(UNTRUSTED_CLOSE).join(UNTRUSTED_CLOSE_NEUTRAL)}${UNTRUSTED_CLOSE}`;
}

/** What an agent needs to know to use the shared tools on a phone. */
export const PHONE_USAGE =
  'On a phone, apps are tabs. open_tab or navigate with app://<package> or an https link opens an app. '
  + 'list_tabs lists the open apps, the apps opened recently and every app that can be opened; '
  + 'switch_tab takes a window id from its tabs. go_back is Back. '
  + 'press_key takes home and recents, and close_tab goes home. '
  + 'search_capabilities and then invoke_capability reach settings pages, the open app\'s shortcuts when Android allows them, and message replies. '
  + 'Browser-only tools are refused with TOOL_NOT_ON_PHONE and a hint that names what to use instead.';

export interface PhoneBrowserEntry {
  browser: string;
  kind: 'android';
  deviceName: string | null;
  appVersion: string | null;
  foregroundApp: { package: string; label: string | null } | null;
  windows: number | null;
  link: 'usb' | 'wifi' | null;
  /** When the stored pairing runs out. Null for a pairing with no end, and for one that is not stored. */
  bindingExpiresAt: number | null;
  /** Whether the phone pairing file holds this phone's pairing. False tells a pairing that is not there from one that never ends. */
  bindingStored: boolean;
  connectedAt: string | null;
  current: boolean;
  default: false;
  usage: string;
}

export interface OtherPhoneDevice {
  browser: string;
  kind: 'android';
  reason: PhoneAwayReason;
  /** What stopped the agent on the phone. There only with `stopped_on_phone`. */
  stoppedBy?: Exclude<PairingEndReason, 'owner_unpaired'>;
  bindingExpiresAt: number | null;
  usage: string;
}

/**
 * What an agent can do about a paired phone that is away: wait for it, pair
 * again, or remove the pairing. One its phone ended goes from the list by
 * itself, a day later or when a phone next pairs, so nobody is told to remove it.
 */
function otherPhoneUsage(browser: string, pairing: PhonePairings['devices'][number], now: number): string {
  const { why, next } = phoneAwayWords(pairing, now);
  if (pairing.endedBy !== undefined) return `${why} ${next}`;
  return `${why} A pairing that is no longer used is removed with: `
    + `node vendor/fsb/mcp/build/index.js pair --phone --forget ${browser}`;
}

type PhoneDetails = Pick<PhoneBrowserEntry, 'deviceName' | 'appVersion' | 'foregroundApp' | 'windows'>;

const NO_DETAILS: PhoneDetails = { deviceName: null, appVersion: null, foregroundApp: null, windows: null };

/** A short one-line string a phone sent, or null when it is not one. */
function shortText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max) return null;
  const clean = value.replace(CONTROL_CHARACTERS, '').replace(FORMAT_CHARACTERS, '').trim();
  return clean ? clean : null;
}

/**
 * The foreground app's label: a name the app chose for itself, so it is
 * marked as untrusted content once it has passed the same check as any other
 * short text.
 */
function appLabel(value: unknown): string | null {
  const label = shortText(value, MAX_APP_LABEL_LENGTH);
  return label === null ? null : markUntrusted(label);
}

function packageName(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_PACKAGE_LENGTH && ANDROID_PACKAGE_PATTERN.test(value)
    ? value
    : null;
}

function windowCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_WINDOW_COUNT
    ? value
    : null;
}

// As tools/browsers.ts prints a time for a browser.
function isoTime(value: number | null | undefined): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? new Date(value).toISOString()
    : null;
}

/**
 * What the phone says about itself, asked of that phone alone. Five named
 * fields are copied, each after its own check, and a field that fails is
 * null. Whatever else the reply carries is left behind. An older app build
 * answers not-ready, and a phone may not answer at all: either way the phone
 * is still listed, without these details.
 */
async function readPhoneDetails(bridge: WebSocketBridge, browser: string, timeoutMs: number): Promise<PhoneDetails> {
  try {
    const reply = await bridge.sendAndWait(
      { type: 'mcp:get-diagnostics' as MCPMessageType, payload: {}, browser },
      { timeout: timeoutMs },
    );
    if (!reply || reply.success !== true || reply.kind !== 'android') return NO_DETAILS;
    const foregroundPackage = packageName(reply.foregroundPackage);
    return {
      deviceName: shortText(reply.model, MAX_DEVICE_NAME_LENGTH),
      appVersion: shortText(reply.appVersion, MAX_APP_VERSION_LENGTH),
      foregroundApp: foregroundPackage
        ? { package: foregroundPackage, label: appLabel(reply.foregroundLabel) }
        : null,
      windows: windowCount(reply.windowCount),
    };
  } catch {
    return NO_DETAILS;
  }
}

/** The list_browsers entry of a connected phone. It states times and compares none. */
export async function phoneBrowserEntry(
  bridge: WebSocketBridge,
  entry: BrowserRosterEntry,
  options: { current: boolean; timeoutMs: number },
): Promise<PhoneBrowserEntry> {
  const details = await readPhoneDetails(bridge, entry.key, options.timeoutMs);
  const binding = readPhonePairings().devices.find((stored) => stored.deviceId === entry.installInstanceId);
  return {
    browser: entry.key,
    kind: 'android',
    deviceName: details.deviceName,
    appVersion: details.appVersion,
    foregroundApp: details.foregroundApp,
    windows: details.windows,
    link: entry.link === 'usb' || entry.link === 'wifi' ? entry.link : null,
    bindingExpiresAt: binding?.expiresAt ?? null,
    bindingStored: binding !== undefined,
    connectedAt: isoTime(entry.connectedAt),
    current: options.current,
    default: false,
    usage: PHONE_USAGE,
  };
}

/**
 * Paired phones that are not among the connected ones, each under the name it
 * would be listed by, with why it is away and when its pairing runs out.
 */
export function otherPhoneDevices(roster: readonly BrowserRosterEntry[], now: number): OtherPhoneDevice[] {
  const connected = new Set(
    roster.filter((entry) => entry.kind === 'android').map((entry) => entry.installInstanceId),
  );
  return readPhonePairings().devices
    .filter((binding) => !connected.has(binding.deviceId))
    .map((binding) => {
      const browser = browserKeyCandidates('android', null, binding.deviceId)[0] ?? 'android';
      const { endedBy } = binding;
      return {
        browser,
        kind: 'android',
        reason: phoneAwayReason(binding, now),
        ...(endedBy !== undefined && endedBy !== 'owner_unpaired' ? { stoppedBy: endedBy } : {}),
        bindingExpiresAt: binding.expiresAt,
        usage: otherPhoneUsage(browser, binding, now),
      };
    });
}

/**
 * What list_browsers says when this session is in no browser and only phones
 * are attached, or null in every other case. A phone is never the default, so
 * such a session has to name it. A session tied to a browser that is away is
 * told so by the list's own sentence, which is right for it.
 */
export function phoneOnlyRosterHint(route: BrowserRoute | null): string | null {
  return route && !route.ok && route.browser === null && onlyPhonesConnected(route.connectedBrowsers)
    ? PHONE_ONLY_HINT
    : null;
}

/**
 * What list_browsers names as `default`: where a call that names no browser
 * goes by the routing rule, and never a phone. A session on a phone stays on
 * it, and the phone's entry says so with `current: true`; `default` then names
 * the browser the rule picks for a session in no browser, or null when that
 * is none. Every entry's own `default` is compared with this, so the list and
 * its entries agree. With no phone in the route this is the route's browser,
 * as upstream lists it.
 */
export function listedDefault(
  roster: readonly BrowserRosterEntry[],
  route: BrowserRoute | null,
  configured: string | null,
): string | null {
  const routed = route?.ok ? route.browser : null;
  if (!isPhoneBrowser(routed)) return routed;
  const unplaced = resolveBrowser({ roster, current: null, configured });
  return unplaced.ok && !isPhoneBrowser(unplaced.browser) ? unplaced.browser : null;
}

/**
 * What list_browsers says when this session's calls that name no browser go
 * to a phone and there is more than one browser to choose from, or null in
 * every other case. The general sentence ("a call that names none goes to
 * `default`") would be wrong then: a phone is never `default`.
 */
export function phoneSessionHint(roster: readonly BrowserRosterEntry[], route: BrowserRoute | null): string | null {
  if (roster.length < 2 || !route?.ok || !isPhoneBrowser(route.browser)) return null;
  return `This session is on the phone "${route.browser}", and a call that names no browser stays there. `
    + 'A phone is never `default`. Pass a `browser` value from this list to open_tab, list_tabs or run_task to work elsewhere.';
}
