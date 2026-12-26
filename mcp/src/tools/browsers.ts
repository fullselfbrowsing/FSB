import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WebSocketBridge } from '../bridge.js';
import type { TaskQueue } from '../queue.js';
import type { AgentScope } from '../agent-scope.js';
import type { BrowserRefusal, BrowserRosterEntry, MCPMessageType } from '../types.js';
import { browserKeyStems, resolveBrowser } from '../browser-routing.js';
import {
  defaultBrowserProfileFinder,
  type BrowserProfileFinder,
  type BrowserProfilePlace,
  type BrowserProfileRosterEntry,
  type OtherBrowserProfile,
} from '../browser-profiles.js';
import { mapFSBError } from '../errors.js';
import { sleepingBrowsersOf } from '../browser-wake.js';
import { awayPhoneHint } from '../phone/pairing-end.js';
import {
  listedDefault,
  otherPhoneDevices,
  phoneBrowserEntry,
  phoneOnlyRosterHint,
  phoneSessionHint,
} from '../phone/browser-entry.js';

// One slow profile must not hold the whole list back for long: a browser that
// has not answered by now is listed without its tabs.
const BROWSER_DETAIL_TIMEOUT_MS = 2_500;
const MAX_TITLE_LENGTH = 200;
const MAX_URL_LENGTH = 500;

export const LIST_BROWSERS_DESCRIPTION =
  'List every browser FSB is running in on this machine: each Chrome profile that has the extension, other Chromium browsers '
  + '(Edge, Brave, Arc), and Safari. Each entry gives the `browser` value that names it; the browser and profile as the browser shows them '
  + '(`browserName` such as Chrome or Brave, `profileName`, and `profileDirectory`, which tells apart two profiles with the same name), '
  + 'present when FSB can read them from the browser\'s own files on this machine, for Chrome, Edge, Brave and Chromium; its extension version; '
  + 'its regular window and tab counts and the front tab when it is outside Incognito. These details are null when the extension cannot confirm Incognito was excluded. '
  + '`otherProfiles` lists profiles that have FSB installed but are not connected, and why. '
  + '`sleeping`, when present, lists a Safari whose FSB is asleep or closed, since Safari ends an idle extension\'s worker: '
  + 'a call for it waits up to about a minute for it to wake. '
  + 'A paired Android phone is listed with kind `android` and its own name as `deviceName`, and `browser: "android"` selects it; a phone is never the default; '
  + 'a session that named it stays on it, and its entry shows current: true; `otherDevices` lists paired phones that are away, and says when one was unpaired or stopped on the phone and has to pair again. '
  + 'Call it before your first open_tab when the user names a browser or profile, or when the work belongs somewhere other than where you are. '
  + 'Then pass that `browser` value to open_tab, list_tabs or run_task: your later calls stay in that browser, and each agent chooses for itself, '
  + 'so several agents can work in different browsers and profiles at once. Read-only: it opens nothing and does not move you. '
  + 'Related: list_tabs (the tabs of one browser), open_tab (start working in one).';

type BrowserDetails = {
  windows: number | null;
  tabs: number | null;
  activeTab: { title: string; url: string } | null;
};

type SessionPlace = { current: string | null; configured: string | null };

function sessionPlace(agentScope: AgentScope): SessionPlace {
  // An embedder's scope from before per-browser identities knows no place.
  if (typeof agentScope.browserSession !== 'function') return { current: null, configured: null };
  const session = agentScope.browserSession();
  return { current: session.current, configured: session.configured };
}

function isoTime(value: number | null | undefined): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? new Date(value).toISOString()
    : null;
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

/**
 * What one browser has open, asked of that browser alone. It carries no agent
 * identity, so listing registers nobody anywhere, and it names its browser, so
 * it never moves this session or an older client's binding.
 */
async function readBrowserDetails(bridge: WebSocketBridge, browser: string | null): Promise<BrowserDetails | null> {
  try {
    const message = { type: 'mcp:get-diagnostics' as MCPMessageType, payload: {} };
    const result = await bridge.sendAndWait(
      browser ? { ...message, browser } : message,
      { timeout: BROWSER_DETAIL_TIMEOUT_MS },
    );
    if (!result || result.success !== true || result.incognitoExcluded !== true) return null;
    const summary = result.tabsSummary as { totalTabs?: unknown; totalWindows?: unknown } | null | undefined;
    const active = result.activeTab as { id?: unknown; title?: unknown; url?: unknown } | null | undefined;
    const count = (value: unknown) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
    return {
      windows: count(summary?.totalWindows),
      tabs: count(summary?.totalTabs),
      activeTab: active && typeof active.id === 'number'
        ? { title: clip(active.title, MAX_TITLE_LENGTH), url: clip(active.url, MAX_URL_LENGTH) }
        : null,
    };
  } catch {
    return null;
  }
}

function describeRefusal(refusal: BrowserRefusal): Record<string, unknown> {
  return {
    kind: refusal.kind,
    extensionId: refusal.extensionId ?? null,
    reason: refusal.reason,
    at: isoTime(refusal.at),
    ...(refusal.reason === 'extension_origin_pin_mismatch'
      ? { fix: 'The bridge is paired to another extension. Release it with: npx -y fsb-mcp-server@latest pair --reset' }
      : {}),
    ...(refusal.reason === 'another_extension_attached'
      ? { fix: 'Another build of the extension (a different extension ID) is attached, and one ID is served at a time. Close the browser running the other build, or disable FSB there.' }
      : {}),
  };
}

/** The browser and profile fields of an entry, or none when they could not be read. */
function profileFields(place: BrowserProfilePlace | null | undefined): Record<string, unknown> {
  return place
    ? { browserName: place.browserName, profileName: place.profileName, profileDirectory: place.profileDirectory }
    : {};
}

/** Where each attached Chromium browser is on disk. A lookup that fails only leaves names out. */
async function placesOf(
  profiles: BrowserProfileFinder,
  roster: readonly BrowserProfileRosterEntry[],
): Promise<(BrowserProfilePlace | null)[]> {
  return Promise.all(roster.map(async (entry) => {
    if (entry.kind !== 'chrome') return null;
    try {
      return await profiles.placeOf(entry.extensionId, entry.installInstanceId);
    } catch {
      return null;
    }
  }));
}

async function otherProfilesOf(
  profiles: BrowserProfileFinder,
  roster: readonly BrowserProfileRosterEntry[],
): Promise<OtherBrowserProfile[]> {
  try {
    const others = await profiles.otherProfiles(roster);
    return Array.isArray(others) ? others : [];
  } catch {
    return [];
  }
}

/** The list_browsers result. Exported for the tests, which call it without a server. */
export async function listBrowsers(
  bridge: WebSocketBridge,
  agentScope: AgentScope,
  profiles: BrowserProfileFinder = defaultBrowserProfileFinder(),
): Promise<Record<string, unknown>> {
  const place = sessionPlace(agentScope);
  const roster = bridge.browserRoster;
  const refused = bridge.refusedBrowsers.map(describeRefusal);
  // Paired phones that are away. None on a machine with no phone, and then nothing is added.
  const away = otherPhoneDevices(roster ?? [], Date.now());
  const otherDevices = away.length > 0 ? { otherDevices: away } : {};

  if (roster === null) {
    // No roster: this process relays through an older fsb-mcp-server, which
    // serves one Chromium browser and cannot be told which.
    const topology = bridge.topology;
    if (!topology.extensionConnected) {
      const others = await otherProfilesOf(profiles, []);
      return {
        success: true,
        tool: 'list_browsers',
        browsers: [],
        current: null,
        default: null,
        choice: false,
        hint: awayPhoneHint(place.current, false)
          ?? 'No browser is connected. Open a browser with the FSB extension enabled, then call list_browsers again.',
        ...(others.length > 0 ? { otherProfiles: others } : {}),
        ...otherDevices,
      };
    }
    const attachment = topology.extensionAttachment;
    const attached: BrowserProfileRosterEntry[] = attachment
      ? [{ kind: 'chrome', extensionId: attachment.extensionId, installInstanceId: attachment.installInstanceId }]
      : [];
    const [details, places, others] = await Promise.all([
      readBrowserDetails(bridge, null),
      placesOf(profiles, attached),
      otherProfilesOf(profiles, attached),
    ]);
    // Named as a current hub would name it when the older one says which
    // install it holds, so a name written into a client's config, or held by
    // a session, means the same browser whichever server runs the bridge.
    const name = (attachment
      ? browserKeyStems('chrome', attachment.extensionId, attachment.installInstanceId)[0]
      : undefined) ?? 'chrome';
    return {
      success: true,
      tool: 'list_browsers',
      browsers: [{
        browser: name,
        kind: 'chrome',
        ...profileFields(places[0]),
        extensionId: attachment?.extensionId ?? null,
        extensionVersion: attachment?.extensionVersion ?? null,
        windows: details?.windows ?? null,
        tabs: details?.tabs ?? null,
        activeTab: details?.activeTab ?? null,
        connectedAt: attachment?.connectedAt ?? null,
        lastFocusedAt: null,
        paired: false,
        current: true,
        default: true,
      }],
      current: name,
      default: name,
      choice: false,
      hint: 'The FSB bridge on this machine is run by an older fsb-mcp-server, which serves one browser. '
        + 'Restart your MCP clients on the current one (npx -y fsb-mcp-server@latest) to see and choose between browsers and profiles.',
      ...(others.length > 0 ? { otherProfiles: others } : {}),
      ...otherDevices,
    };
  }

  // Where a call that names no browser would go from this session right now.
  const route = roster.length > 0
    ? resolveBrowser({ roster, current: place.current, configured: place.configured })
    : null;
  const defaultBrowser = listedDefault(roster, route, place.configured);
  const current = place.current && roster.some((entry) => entry.key === place.current)
    ? place.current
    : null;

  // The names come from this machine's files, read alongside the browsers'
  // own answers rather than after them.
  const [details, places, others, phones] = await Promise.all([
    Promise.all(roster.map((entry) => (entry.kind === 'android' ? null : readBrowserDetails(bridge, entry.key)))),
    placesOf(profiles, roster),
    otherProfilesOf(profiles, roster),
    // A phone answers for itself, in its own shape, under the same time limit.
    Promise.all(roster.map((entry) => (entry.kind === 'android'
      ? phoneBrowserEntry(bridge, entry, { current: entry.key === current, timeoutMs: BROWSER_DETAIL_TIMEOUT_MS })
      : null))),
  ]);
  const browsers = roster.map((entry: BrowserRosterEntry, index) => phones[index] ?? ({
    browser: entry.key,
    kind: entry.kind,
    ...profileFields(places[index]),
    extensionId: entry.extensionId,
    extensionVersion: entry.extensionVersion,
    windows: details[index]?.windows ?? null,
    tabs: details[index]?.tabs ?? null,
    activeTab: details[index]?.activeTab ?? null,
    connectedAt: isoTime(entry.connectedAt),
    lastFocusedAt: isoTime(entry.focusedAt),
    paired: entry.authorized,
    current: entry.key === current,
    default: entry.key === defaultBrowser,
  }));

  const result: Record<string, unknown> = {
    success: true,
    tool: 'list_browsers',
    browsers,
    current,
    default: defaultBrowser,
    choice: true,
  };
  if (roster.length === 0) {
    result.hint = awayPhoneHint(place.current, false)
      ?? 'No browser is connected. Open a browser with the FSB extension enabled, then call list_browsers again.';
  } else if (phoneOnlyRosterHint(route)) {
    // In no browser, with only a phone attached: a phone has to be named.
    result.hint = phoneOnlyRosterHint(route);
  } else if (route && !route.ok) {
    // This session is tied to a browser that is away. It is not moved for it.
    result.hint = awayPhoneHint(route.browser, true)
      ?? `This session belongs to "${route.browser ?? 'a browser'}", which is not connected. `
        + 'Open it, or pass one of the browsers above to open_tab or list_tabs to work there instead.';
  } else if (phoneSessionHint(roster, route)) {
    // This session's unnamed calls go to a phone, which is never `default`.
    result.hint = phoneSessionHint(roster, route);
  } else if (roster.length > 1) {
    result.hint = 'Pass a `browser` value from this list to open_tab, list_tabs or run_task to work there. '
      + 'A call that names none goes to `default`.';
  }
  if (refused.length > 0) result.notConnected = refused;
  if (others.length > 0) result.otherProfiles = others;
  if (away.length > 0) result.otherDevices = away;

  // Safari ends an idle extension's background worker, so FSB in Safari is
  // often away for a moment. It is listed apart from the attached browsers.
  const sleeping = sleepingBrowsersOf(bridge);
  if (sleeping.length > 0) {
    result.sleeping = sleeping.map((entry) => ({
      browser: entry.key,
      kind: entry.kind,
      lastSeenAt: isoTime(entry.lastSeenAt),
      ...(entry.wakeTimedOut ? { wakeTimedOut: true } : {}),
    }));
    const note = 'FSB in Safari is asleep or closed: Safari ends an idle extension\'s background worker, and FSB reconnects '
      + 'on its own within about a minute while Safari is open. A call that needs it waits for it once; if it does not wake, '
      + 'calls for it fail at once until it is back. Clicking FSB in Safari\'s toolbar or loading any page in Safari wakes it now.';
    result.hint = roster.length === 0 || typeof result.hint !== 'string' ? note : `${result.hint} ${note}`;
  }
  return result;
}

/**
 * Register list_browsers. It lives in the MCP layer and not in the shared tool
 * registry: an extension runs inside one browser and has nothing to list.
 */
export function registerBrowserTools(
  server: McpServer,
  bridge: WebSocketBridge,
  queue: TaskQueue,
  agentScope: AgentScope,
): void {
  server.tool(
    'list_browsers',
    LIST_BROWSERS_DESCRIPTION,
    {},
    async () => queue.enqueue('list_browsers', async () => mapFSBError(await listBrowsers(bridge, agentScope))),
  );
}
