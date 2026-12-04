# FSB for Safari

Safari build of the FSB extension. **`extension/` is the only source tree** —
this directory holds the Xcode project and the native host, and the browser
payload is generated into `build/safari/` by `npm run build:safari`.

```
npm run build:safari      # esbuild -> build/safari/ -> Version.xcconfig
npm run validate:safari   # manifest + JS syntax + Safari negative invariants
npm run test:safari       # includes native bridge tests on macOS
```

## Why there is no fork

15 test files read `extension/` source and assert on its exact contents. Two
pin counts: `background.js` is pinned to 329 script-import mentions / 326 call
sites, and the tool registry is pinned by SHA-256 (cross-checked against
`mcp/ai/tool-definitions.cjs`). So Safari behaviour is delivered by, in order
of preference:

1. **Runtime shim** — `extension/utils/platform-adapter.js` installs stand-ins
   for `chrome.debugger` and `system.memory`. It is a
   hard no-op on Chrome.
2. **Inert-on-Chrome guards** — gated on `globalThis.FsbPlatform`, which is
   `undefined` on Chrome and in every Node harness.
3. **Build-output transform** — `scripts/build-safari.mjs`, never on `extension/`.

`tests/safari-source-parity.test.js` enforces this: every emitted file must be
byte-identical to its `extension/` counterpart except `manifest.json` and
`background.js`.

## Layout

```
safari/
  Config/
    Version.xcconfig               GENERATED from extension/manifest.json
    ExportOptions-DeveloperID.plist
    ExportOptions-AppStore.plist
  FSB/
    FSB.xcodeproj
    FSB/                           container app  (+ FSB.entitlements)
    FSB Extension/                 web extension  (+ FSB_Extension.entitlements)
      SafariWebExtensionHandler.swift
      Resources/                   <- point this at ../../../build/safari
    Shared/                        member of BOTH targets
      NativeFraming.swift          wire codec + chunking
      MCPSocketSession.swift       one real WebSocket (per channel)
      BridgeCoordinator.swift      one per channel: relay + linger/adoption
      GrantedRoots.swift           security-scoped folder grants
      FileReadService.swift        sandbox-scoped chunked file reads
  Tests/
    BridgeChannels/main.swift      command-line harness over Shared/*.swift,
                                   run by tests/safari-native-bridge-channels.test.js
```

## MCP on the same port

The MCP server, the port (**7225**) and the wire protocol are identical to
Chrome. Only the pipe differs, and the extension picks it at runtime:

| transport | how | server changes |
|---|---|---|
| `ws` | `new WebSocket('ws://localhost:7225')` from the service worker | `safari-web-extension://` added to the origin allowlist |
| `native` | the container app holds the socket; frames relayed over `runtime.connectNative` | the same allowlist entry: the app sends the extension's `Origin` |

On Safari 26.5 the direct pipe is not an option at all, and not because of
CSP. Safari runs the extension's service worker on its WebContent process's
main thread, and a worker `new WebSocket()` hands its setup to the main thread
and blocks on a semaphore until it finishes: the worker waits on itself and the
whole process deadlocks. Every later fetch, extension resource load and
extension page in that process hangs with it, and Safari abandons the
background after about two minutes (`WKWebExtensionContextErrorDomain`
Code=6). Seen on-device by sampling the stuck process.

So `extension/utils/platform-adapter.js` makes `WebSocket` throw `SecurityError`
inside the Safari worker. The extension still **probes** (direct first, pin to
native after two failures, remembered in `chrome.storage.local` for 7 days),
but it reads a construct-time `SecurityError` as final and pins native on the
first attempt.

Both transports present the extension's own `Origin`. `URLSessionWebSocketTask`
sends none by default, so `MCPSocketSession` sets it from the `open` frame: the
server treats an Origin-less socket as an MCP relay that must say
`relay:hello`, never as the extension. The `safari-web-extension://` allowlist
entry exists only on this branch. Published `fsb-mcp-server` (0.11.5 at the
time of writing) refuses that origin on both transports, so Safari needs an MCP
release cut from here.

**Safari and Chrome at the same time.** The hub keeps one slot per browser, told
apart by the scheme of the `Origin` each extension connects with. So Safari no
longer competes with Chrome for the one extension socket, and Chrome needs no
update for this: its installed extension is recognised by its Origin.

An agent chooses its browser with an optional `browser` argument (`"chrome"` or
`"safari"`) on `open_tab` and `list_tabs`. Every other call follows
the tab it names, or the browser the agent used last, so naming a browser once
is the switch. A client can be started in one browser with `FSB_BROWSER=safari`
in its MCP config, which is how one agent is kept in Safari while another works
in Chrome. A call with nothing to tie it to a browser goes to Chrome, until
every attached browser reports when it last had focus: from then on it goes to
the one focused most recently. An extension from before this change reports
no focus, so agents that have always driven Chrome are not moved to Safari the
day Safari attaches. `list_tabs` lists the connected browsers. `mcp/README.md`
("Several browsers on one server") has the full rule.

Three things hold whatever the order of events:

- A call that belongs to one browser is never sent to another. If Safari is
  away, a call for a Safari tab fails with `BROWSER_NOT_CONNECTED`.
- One browser going away fails only its own calls. A reply is accepted only
  from the browser the request went to.
- Whichever server binds port 7225 first is the hub. A hub from a published
  package before this change serves one Chromium browser. A current client that
  is asked for Safari there says so (`BROWSER_CHOICE_UNAVAILABLE`).

**Safari stays unpaired.** Pairing is unchanged in effect: with no pin, each
browser attaches unpaired, and with a pin only the pinned browser attaches.
What is new is that pairing Chrome while Safari is attached closes Safari's
slot, so the outcome is the same whichever came first. A refused upgrade is a
bare 403 that carries no reason to the browser, so the reason is shown by
`fsb-mcp-server status`, by `doctor`, and in the error an agent gets when it
names Safari. `fsb-mcp-server pair --reset` clears the pin. Safari cannot pair
yet:

- Chrome gets its pairing code from the Node native host, which reads `~/.fsb`.
  Safari's native messages go to the sandboxed app, which cannot.
- Safari gives the extension a new `safari-web-extension://<UUID>` on every
  browser launch ([WebKit bug 244330](https://bugs.webkit.org/show_bug.cgi?id=244330)),
  so an exact-origin pin would not survive a relaunch.

Unpaired, the MCP tools work. Delegated agent runs, which need pairing and the
Node native host, do not. Safari pairing is planned as a separate change: a
short code the server prints and the user types into FSB in Safari, in place of
a folder grant, because a security-scoped bookmark made by the app cannot be
resolved by the extension process.

**Socket lifetime is slaved to port lifetime, deliberately.** If the app kept
:7225 open across a service-worker eviction, the hub would never see a close,
`sendAndWait` would sit until its 30 s timeout, and that timeout string is not
in `BRIDGE_DISCONNECT_MESSAGES` — so the server's `sw_evicted` recovery would
never arm. A 3 s linger (under the extension's 10 s staged-release grace) makes
the common evict-and-revive case adopt the live socket instead of redialling.

The Live Dashboard relay was retired in 0.9.99. The extension uses the native transport for MCP.

## Toolbar icon

Safari decides whether to tint a toolbar icon with `-[NSImage
safari_isGrayscale]` (SafariShared). Calling it directly on test images gives
the rule:

- A pixel counts as colored when its premultiplied channel spread (max minus
  min of R, G, B, after multiplying by alpha) is at least 25/255.
- The icon keeps its own colors only when at least 3% of its non-transparent
  pixels are colored.

Any other icon is tinted: Safari keeps only the alpha and paints it gray, or the
accent color while the extension is active on the page. `icon*.png` are black
and white, so the tile showed as a solid square, and a letters-only template
came out as tinted lettering. An earlier faint warm tint did not help either:
it was too weak, and only 1 to 2% of its pixels cleared the spread. A white tile
with black lettering has no color at all, so it is tinted like the original.
Warming only the lettering is not enough: it covers 2 to 5% of the tile, and
the breathe dims it to 45%.

An even tint over the whole tile works, but no even tint Safari accepts looks
black and white: even the 10% minimum is visibly warm.

So Safari shows Chrome's icon exactly, black tile, white lettering and rounded
corners, with a rim. The tile's outermost CSS pixel, the ring where Chrome's
white tile draws its gray hairline, moves 16% of the way to `#ff8c00`. On the
black tile the rim reads `#291600`, and each of its pixels has a spread of about
41. The rim is 17 to 21% of the icon, where Safari needs 3%. Probed on real
files, Safari accepts a 10% mix (spread 25) and tints anything weaker. 16% is
the margin: the same color measures about 14% less on a wide-gamut display.

- `action.default_icon` points at
  `extension/assets/safari-toolbar-{16,19,32,38,48,64}.png`, written by
  `node scripts/generate-safari-toolbar-icons.mjs` from `icon16.png`,
  `icon48.png` and `icon128.png`. 16/32 and 19/38 are the toolbar's 1x and 2x,
  depending on the macOS version. `icons` keeps the original tile, which Safari
  Settings shows untinted.
- The animated toolbar draws Chrome's frames: the same tiles, corners, motions
  and theme choice, plus the black tile's lifted twin, shown only where FSB
  can't act (below). `utils/action-icon.js` adds the same rim (`TOOLBAR_RIM`)
  to every tile. On the white tile it lies over Chrome's hairline and reads
  `#d4c2ab`. The rim is drawn with the plate, so no state fades it, the motions
  paint over it, and even the breathe's dimmest frame stays in color.
- The icon follows FSB's theme as on Chrome. Light and Dark choose the tile,
  and System follows the OS theme an open FSB page sees. The Control Panel
  copies its choice to `chrome.storage.local` and then messages the worker
  (`fsbToolbarThemeChanged`), because the storage event alone did not move the
  icon on Safari.

### Where FSB can't act

On a tab FSB can't act on, Safari greys the icon out: the Start Page, an empty
new tab, `about:` pages, other extensions' pages, local files, and sites the
user has not allowed FSB on. Safari decides this with
`hasPermissionToAccessURL:inTab:`. The greyed-out icon
(`ExtensionIconTintedImageRep`) fills the icon's shape with the label color. It
draws the icon's own brightness back over it only when the icon's average
luminance (`-[NSImage safari_computeAverageLuminance]`, Rec.709 luma over a 4x4
reduction) is above 0.1.

| Tile | Average luminance | Greyed out |
|---|---|---|
| Black | 0.050, or 0.034 at the breathe's dimmest | a plain square: white in dark appearance, black in light |
| Black lifted to `#1a1a1a` | 0.138, or 0.123 | a gray tile with white FSB letters |
| White | 0.92 | the white tile with its letters |

Safari draws that brightness back at 70% in dark appearance and 90% in light,
over the label color. So in dark appearance no greyed-out tile can be darker
than about 30% gray, and in light appearance the lifted tile looks almost like
the normal black icon.

So while the focused tab is one FSB can't act on, `utils/action-icon.js` shows
the black tile's lifted twin (`TILES.lifted`, `LIFT_FLOOR`). Every channel is
raised to `#1a1a1a` right after the mark is drawn, so the letters, the motions
and the rim (`#3f2c16` here) stay as they are. Tabs FSB can act on keep the
black tile. The white tile needs no twin.

- **When it checks.** The worker asks `tabs.query` for the active tab on these
  events:
  - `tabs.onActivated`;
  - `tabs.onUpdated`, when the active tab's URL or status changes;
  - `windows.onFocusChanged`, asking about the window that gained focus;
  - `permissions.onAdded` and `permissions.onRemoved`.

  The listeners are added as the module loads, so Safari wakes the worker for
  them.
- **What counts.** FSB can act on its own pages, and on an http or https site
  that `permissions.contains` reports allowed. That call asks by scheme and
  host, because a match pattern takes no port. No URL, any other scheme, or a
  site not allowed counts as a tab FSB can't act on. When the worker can't
  tell, the black tile stays.
- **A tab switch keeps the clock.** A running motion carries on from where it
  was, so neither the icon nor the status pill starts over.
- **Known costs:**
  - The icon is global, so with two windows it follows the focused one.
  - On a new tab the plain square shows until the worker repaints.
  - The static `safari-toolbar-*.png` stay black.

Chrome draws its icon in color on every page, so it tracks nothing.

`tests/safari-toolbar-icons.test.js` checks that the files are what the script
makes: every pixel off the rim is Chrome's own. It checks that the script and
`TOOLBAR_RIM` agree, and that all three tiles stay in color at full strength and
at the breathe's dimmest. A plain-JS port of the average luminance keeps the
black tile under 0.1, and the lifted and white tiles over it. On macOS it also
runs Safari's own classifier and luminance on the files and on those frames.
`tests/action-icon-behavior.test.js` (ICON-25) covers which tab gets which
tile, the events, and the clock kept across a swap.

## Control Panel and MCP

Click FSB in Safari’s toolbar to open its Control Panel. Click again to focus that tab.
Use the MCP setup in onboarding to connect an external agent. Browser actions, logs,
recordings, consent, the vault, and basic site exploration are available in Safari.
Built-in AI settings appear disabled, and the API Configuration tab is hidden: its
keys only serve built-in AI. Safari rejects Autopilot tasks, including
`run_task`, with `capability_unavailable`. Use direct MCP tools such as `open_tab`,
`read_page` and `click`.

The current MCP protocol shows credential and payment prompts on the web page.
Older MCP clients request card approval in the Control Panel.

## Remaining manual Xcode steps

The converter cannot do these, and they need the Xcode UI (target membership
and build settings live in `project.pbxproj`):

1. ~~Add `Shared/` to BOTH targets~~ — **already done.** Every Swift file in
   `safari/FSB/Shared` belongs to both the *FSB* and *FSB Extension* source
   phases.
2. ~~Wire the entitlements~~ — **already done.** `CODE_SIGN_ENTITLEMENTS` points
   at `FSB/FSB.entitlements` for the app target and
   `FSB Extension/FSB_Extension.entitlements` for the extension target.
3. **Enable the App Group capability** on both targets and confirm the group id
   matches `$(TeamIdentifierPrefix)com.fullselfbrowsing.fsb`. Do this by hand in the
   two `.entitlements` files, not through the Signing & Capabilities UI — the
   sandbox keys live there and Xcode rewrites the file when you toggle a
   capability. In particular `com.apple.security.files.bookmarks.app-scope` has no
   build-setting equivalent and is what `GrantedRoots` needs to persist and
   resolve folder grants; drop it and `upload_file` silently reports
   `no_granted_folders` forever. `tests/safari-source-parity.test.js` asserts both
   files still declare it.
4. ~~Replace the static Resources copy~~ — **already done.**
   `FSB Extension/Resources` is a symlink to `../../../build/safari`, so the
   existing pbxproj path resolves to the generated payload with no Xcode
   surgery. The converter's `--copy-resources` had duplicated all 518 files
   (30 MB) into the tracked project; that copy is gone and
   `tests/safari-source-parity.test.js` now fails if it comes back. Run
   `npm run build:safari` before building, or the link dangles.
5. ~~Apply `Config/Version.xcconfig`~~ — **already done.** Project-level Debug
   and Release configurations feed both targets' `MARKETING_VERSION` /
   `CURRENT_PROJECT_VERSION` values.
6. ~~Set the deployment target to macOS 14.0~~ — **already done** at the
   project level for both targets.
7. For local dev: *Signing → Sign to Run Locally*, then in Safari enable
   *Develop ▸ Allow Unsigned Extensions*. No Developer Program needed until you
   distribute.

Do **not** re-run the converter with `--force`: it clobbers the Swift above AND
reintroduces the 30 MB duplicate payload.
`npm run build:safari` refreshes the payload in place.

## Distribution

Both channels come from the same archive:

```
node scripts/release-safari.mjs --archive
node scripts/release-safari.mjs --export=developer-id --notarize --profile=<notarytool-profile>
node scripts/release-safari.mjs --export=app-store
```

**Ship Developer ID first.** App Review is a real risk for FSB — `<all_urls>`
host permissions, `nativeMessaging`, a localhost socket to an out-of-band
server, and browser automation as the core function. Treat App Store approval
as upside, not a dependency.

## Known gaps

- **`upload_file`** — implemented, but **requires a folder grant**. See
  "File uploads" below. (`drop_file` is unaffected: it is a `_route:'content'`
  DOM tool that synthesizes dropzone content and never used CDP.)
- **`network_capture`** — unavailable. Capture returns
  `RECIPE_CAPTURE_UNAVAILABLE`, after the consent gate has run. Safari 18's
  `webRequest` is non-blocking and exposes no response bodies, so there is no
  CDP `Network` domain to replace it, and the build does not request
  `webRequest` at all. The consent gate, redactor and bounds port unchanged;
  only the transport is missing.
- **Device memory**: `chrome.system.memory` is Chrome-only, so the agent-cap
  recommendation (`utils/agent-cap-recommendation.js`) falls back to its
  default. `get_memory_stats` is unaffected: it reports FSB's memory store.
- **`capture_screenshot`**: the visible viewport only. Without CDP,
  `utils/screenshot-capture.js` captures through `tabs.captureVisibleTab`:
  `viewport` is that image, `region` and `element` are cropped out of it at
  device pixels, and FSB's overlays are hidden for the capture as on Chrome.
  `full_page`, device emulation and targets that are not on screen return
  `INVALID_SCREENSHOT_ARGUMENTS` or `SCREENSHOT_REGION_OUT_OF_BOUNDS`, and a tab
  that is not the active one returns a retryable `SCREENSHOT_CAPTURE_FAILED`
  that says to `switch_tab` first. Safari paints nothing while its window is
  covered or minimized, so the wait for the page's next frame is cut short after
  2 s there: the capture still succeeds, with `SCREENSHOT_SETTLE_INCOMPLETE`
  (2.4 s on a covered window, where it used to hang until the caller's 45 s
  timeout). A browser that returns no frame within 5 s gives a retryable
  `SCREENSHOT_CAPTURE_FAILED`, and a page that answers nothing hits the same
  15 s deadline as the CDP path, as `PAGE_UNRESPONSIVE`.
- **Trusted input** — `press_key`, the drag family and `scroll_at` dispatch
  untrusted DOM events. They report `trusted:false, degraded:true` rather than
  claiming success, and will not work on sites gating on `event.isTrusted` or
  inside cross-origin iframes.
- **Telemetry** — Safari installs send the same anonymous payload as Chrome and
  are counted, but nothing in it names the browser, so the two cannot be told
  apart.
- **MCP pairing and delegated agent runs** — unavailable; see "MCP on the same
  port".
- **Pre-existing, not Safari-specific:** `ui/speech-to-text.js` sends
  `stt-start` / `stt-stop`, but no `background.js` handler relays them to
  `content/stt-recognition.js`. The content-script STT path is dead on Chrome
  today; the Safari port neither fixes nor worsens it.

## File uploads

Chrome sets a file input with CDP `DOM.setFileInputFiles`, handing the browser
process an absolute path. Safari has no CDP, and page JavaScript cannot read the
filesystem, so the bytes must come from native code — and **App Sandbox forbids
the extension from reading arbitrary absolute paths.** That is true for the
direct-download build too, not just the App Store one: the extension target is
sandboxed either way.

So the user grants folders once, in the FSB app ("Grant Folder Access…"). The
grant is stored as a security-scoped bookmark in the shared App Group and
resolved by the extension process.

**Two independent constraints apply, in this order (the first one twice):**

1. `background.js executeUploadFile()` runs the sensitive-path denylist + audit
   chokepoint, in the service worker, before any native message is sent. This is
   unchanged from Chrome. A denied path never reaches the native host.
2. `FileReadService` serves the file only if it is contained by a granted root.
   Containment is checked on symlink-resolved paths at a path-component
   boundary, so neither `…/Downloads-old` nor a symlink planted inside a granted
   folder can escape the grant. The path is resolved only after the root's
   security-scoped access starts: before that the sandbox hides the link, and
   `resolvingSymlinksInPath` quietly returns it unresolved.
3. The host reports the resolved path back, and the denylist runs again on it
   before any chunk is fetched. A link inside a broad grant (say `~`) can be
   named `notes.txt` and point at `~/.ssh/id_rsa`, and step 1 only ever saw
   the name.

The read is a handshake plus N chunk fetches (`readFile` → `readChunk`) because
Safari caps a single native message near 1 MB; files are bounded at 32 MB. The
content script then builds a real `File`, puts it in a `DataTransfer`, and
assigns `input.files` — the one in-page route that works.

Result shape is honest: `method: 'dom_set_file_input'`, `trusted: false`,
`degraded: true`. A site gating on `event.isTrusted` will still refuse the
upload even though `input.files` is genuinely populated. Refusals are typed
(`no_granted_folders`, `outside_granted_folders`, `file_too_large`, …) so the
agent gets something actionable rather than a generic failure.

One cosmetic wart: the `upload_file` tool DESCRIPTION in
`extension/ai/tool-definitions.js` still says it works "via the browser DevTools
protocol (DOM.setFileInputFiles)", which is only true on Chrome. It is left
alone on purpose — `tests/tool-definitions-parity.test.js` pins a SHA-256 over
the whole registry, cross-checked against `mcp/ai/tool-definitions.cjs`, so
editing the prose would break two files. The model learns the truth from the
result anyway (`method: 'dom_set_file_input'`, `trusted: false`). The same stale
prose appears in `extension/site-guides/utilities/file-upload.js`.

Granted folder paths are deliberately **not** sent back over the wire or written
to any log or audit record — `executeUploadFile` keeps filesystem structure out
of its results by design, and the app already lists the roots in its own UI.

## Must be verified on-device

| # | Question | Fallback if it fails |
|---|---|---|
| V1 | Does `connect-src ws://localhost:7225` unblock the direct WebSocket on Safari 26? | probe pins to native |
| V2 | Does Safari keep ONE host process alive per `connectNative` port? | move the socket to the app over XPC |
| V3 | Real single-message ceiling, and the failure mode (silent drop?) | lower `maxFrameBytes` via the `opened` frame |
| V4 | Does sandboxed `URLSession` reach `localhost:7225`, and which process does the Local Network prompt name? | — |
| V5 | Does the `Origin` the host sets on its `URLRequest` reach the server unchanged? | none: without it the server treats the socket as a relay and refuses it as the extension |
| V6 | Does `content_scripts.world:"MAIN"` work on Safari 26? The converter warns it does not, but MDN records support from Safari 18. | register the MAIN-world script via `scripting.registerContentScripts` (Safari 16.4+) |
| V7 | Does `port.onDisconnect` fire on SW eviction, or only explicit disconnect? | app-side inactivity timer closes :7225 |
| V8 | Can the **extension** process resolve a security-scoped bookmark the **app** created, via the App Group? This is the documented pattern, but it is the one part of upload_file that cannot be unit-tested. | fall back to `NSOpenPanel` per upload (worse UX, still functional) |
| V13 | With Chrome and Safari both running, do both attach to one hub, and do two MCP clients (`FSB_BROWSER=safari` and `FSB_BROWSER=chrome`) work at once without touching each other's tabs? | none: this is the feature |
| V14 | Does `windows.getLastFocused()` report `focused: true` only while Safari is the frontmost app, so the extension's focus time can pick the default browser? | the default stays Chrome; naming a browser and `FSB_BROWSER` do not depend on it |
| V15 | Where FSB can't act (the Start Page, a new tab, `about:blank`, a site not allowed), does the toolbar show the gray tile with white FSB letters in dark and light appearance, while allowed sites and the Control Panel tab keep the black tile? Does allowing a site turn it black without a tab switch, and does the icon follow the focused window? | adjust `canActOn` in `utils/action-icon.js` to what Safari reports; without tracking, the black tile shows as a plain square there |

### Results (Safari 26.5, macOS 26.6, ad-hoc signed Debug build)

Driven through MCP against a local test page, with this branch's server as the
hub on :7225.

| # | Result |
|---|---|
| V1 | No. The direct WebSocket deadlocks the worker's process (see "MCP on the same port"); with the worker guard the bridge pins native on its first attempt. |
| V2 | Yes. One `FSB Extension` process (same PID for 6+ hours) served every native port. When the worker recycled, the host saw its port torn down and the same process took the next one. |
| V3 | Results of 0.5, 1.5 and 3 MB crossed the native transport intact in 350 to 430 ms, so chunking works past the ~1 MB single-message ceiling. The raw ceiling itself was not probed. |
| V4 | Yes. The sandboxed host reached `localhost:7225`; loopback is exempt from the Local Network prompt. |
| V5 | Yes. The hub registered the host's socket as the extension, not as an Origin-less relay. |
| V6 | Yes. `canvas-interceptor.js` ran in the page's main world (`window.__canvasInterceptorInstalled === true`). |
| V7 | Partly. On a worker recycle the host saw the port close and :7225 was re-dialled; the extension reconnected and re-armed (`lastWakeReason: delegation-authority-ready`). After a hub restart it reconnected in about 12 s. |
| V8 | Not verified: needs "Grant Folder Access" in the app. Without a grant, `upload_file` returns the typed `no_granted_folders` refusal. |
| V13 | Yes, against Chrome with its installed 0.9.95 extension, unchanged. Both browsers attached to one hub. Two MCP clients, one started with `FSB_BROWSER=safari` and one with `FSB_BROWSER=chrome`, each opened a tab and ran a script at the same time, and `navigator.userAgent` confirmed each ran in its own browser. One client then moved by naming a browser, and calls that named a tab kept going to that tab's browser. A client on the published `fsb-mcp-server` 0.11.5, connected as a relay, worked and stayed in one browser. Not run on a device: a browser quitting in the middle of a call (covered by `tests/mcp-bridge-topology.test.js`). |
| V14 | Mostly. With Safari in front the focus time advanced on every keepalive (20 s apart), and it stopped advancing once another app was in front. It also read as focused once at connect while another app was in front, straight after tab operations the extension itself had made in Safari, so automation can set it as well as the user. The installed Chrome extension reports no focus time, so on this machine the default stays Chrome until Chrome's extension is updated. |
| V15 | Partly. In dark appearance a new tab showed the gray tile with the FSB letters, and a website FSB is allowed on kept the black tile. Not yet checked on a device: light appearance, a site not allowed, the Control Panel tab, two windows, and allowing a site. Offline, every frame of the three tiles was rendered with the real `utils/action-icon.js` in WebKit and put through Safari's own greyed-out drawing. The black tile is a plain square in idle, orbit, sweep and breathe (luminance 0.034 to 0.067), and every lifted frame keeps its letters (0.121 to 0.279). Safari's classifier tints none of them. |
