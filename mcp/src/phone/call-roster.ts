import type { WebSocketBridge } from '../bridge.js';
import { resolveBrowser } from '../browser-routing.js';
import type { BrowserRosterEntry } from '../types.js';
import { isPhoneBrowser } from './adapt.js';

function rosterOf(bridge: WebSocketBridge): BrowserRosterEntry[] | null {
  const roster = (bridge as { browserRoster?: unknown }).browserRoster;
  return Array.isArray(roster) ? roster as BrowserRosterEntry[] : null;
}

/** Whether a name means a phone: the kind, or a phone's key. */
function namesPhone(name: string | null): boolean {
  return name === 'android' || isPhoneBrowser(name);
}

/**
 * The roster one call is resolved against.
 *
 * It is the bridge's roster, with one exception. A bridge that relays through
 * a hub from before the roster, and holds a phone of its own, lists that phone
 * alone. Read as the whole truth, that list refuses every call that is not
 * for the phone, while the hub's one browser is there and takes the unnamed
 * frame it has always taken. So behind such a hub a call is resolved against
 * the phones only when it is tied to one: by the name it gives, by its tab,
 * by where the session is, or by where the client was configured to start.
 * Any other call is resolved with no roster, as it is behind such a hub when
 * no phone is held. A hub that says it has no browser is not asked: the
 * phones are then all there is, and the call is told so.
 *
 * With no phone held this is the bridge's roster as it is, so a call is
 * resolved as it is on a computer with browsers alone.
 */
export function rosterForCall(
  bridge: WebSocketBridge,
  call: Pick<Parameters<typeof resolveBrowser>[0], 'named' | 'tabId' | 'seenIn' | 'current' | 'configured'>,
): BrowserRosterEntry[] | null {
  const roster = rosterOf(bridge);
  const view = bridge as { hubTakesNoBrowser?: unknown; topology?: { extensionConnected?: unknown } };
  if (roster === null || view.hubTakesNoBrowser !== true) return roster;
  const route = resolveBrowser({ ...call, roster });
  if (namesPhone(route.browser)) return roster;
  return view.topology?.extensionConnected === true ? null : roster;
}
