# Quick task 261216-9nc: context

Open the app straight on the control panel, show real tokens and cost, rename the stop control "Kill Switch", and add a red "Kill" action to the notification.

This is Unit 1 of the plan the owner approved on 2026-12-16 (`/Users/lakshmanturlapati/.claude/plans/system-instruction-you-are-working-greedy-brook.md`, section "Unit 1"). It answers the owner's items 1, 2, 5, 7 and 8, quoted here verbatim:

> 1. on pairing screen replace vault with control panel, and the default view on opening app after pariding or when bound is control panel
> 2. do the math and show metrics (tokens and parigin expirt in dashboard orange thingy (similar to control panel)
> 5. center the version to the middle (hortzontally)
> 7. replace stop agent button with "Kill Switch"
> 8. replicate this same in the notification tray always visible in red(saying "Kill"

The owner also asked for the cost tile and pricing table.

Sequencing:
- Unit 3 (261216-4ct, the vault as a KeePass file) has landed.
- Unit 2 (261216-600, per-app access and the audit log) is executing. It edits:
  - `shell/ControlPanel.kt` (the Rules tab);
  - `shell/ConsentActivity.kt`, a Rules-tab intent extra only;
  - `BridgeClient.guardRead`;
  - the service.
- Plan this unit only after 600 lands, against the code as it is then.

## Decisions (from the approved plan; locked)

### D-01 Routing (`shell/ConsentActivity.kt`)

Add a pure `shellScreen(stopped, qrUnderReview, bound, panelRequested)`. It returns one of these screens:

| Condition | Screen |
|---|---|
| A stop reason is set and no QR is under review | `Stopped` |
| A QR is under review | `Review` |
| `bound` or `panelRequested` | `Panel` |
| Otherwise | `Pairing` |

- Delete the intermediate Bound page. Its content moves into Overview:
  - the reconnecting text;
  - Pause and Resume;
  - the pair-failed or unreachable message, with "Scan a fresh code".
- On the pairing page, the button row becomes "Accessibility settings" | "Control panel".
- Back returns from the panel to Pairing only while the phone is not bound.
- `VaultActivity` keeps only its agent-authorization mode (`AUTH_ID`). Its settings mode stays reachable until Unit 4 (the Vault tab) replaces it, because quick task 4ct put the vault migration row there. Keep a way into it from the panel, such as a "Saved logins and cards" row, until Unit 4.
- The splash from quick task 302 in `onCreate` must stay intact.

### D-02 Overview (`shell/ControlPanel.kt`)

**Header:** Bound / Paused / Reconnecting / Not paired.

**Analytics card**
- A 135° gradient from #ff6b35 to #ff8c42 (flat #ff6b35 in dark), radius 18 dp, white ink.
- Labels are uppercase, about 12 sp, letter-spacing 0.5, alpha 0.9. Values are about 24 sp, bold.
- Tiles:

  | Tile | Value |
  |---|---|
  | Total tokens | `%,d` |
  | Total cost | `$` with 4 decimals |
  | Requests | |
  | Success rate | `%.1f%%`; "100.0%" when there are no requests |
  | Binding | Full-width: "59 d", "23 h" when under a day, "Expired" or "—", then "until 14 Feb" from `TokenStore.readExpiresAt()` |

- A breakdown row under a white 20% hairline: To agent · From agent · Screenshots.
- `Choice` chips: Today / 7 days / 30 days. The default is 30 days, and the labels change with the range, as in FSB.
- Footnote: "Estimated on this phone: 4 characters per token for text; screenshots by 28 px patches. Priced at <model> list price as of <date>."

**Buttons**
- "Pair a new terminal" when bound, "Scan pairing QR" when not.
- Pause / Resume.
- **Kill Switch:** `KillSwitchButton`, #dc2626, labelled "Kill Switch".
  - Shown while `PhoneAccessibilityService.active != null`.
  - Caption: "Stops the agent, ends the pairing and turns FSB off in Accessibility. Volume down ×3 does the same."
  - It still calls `stopAgent()`.

**Remove**
- The "Agent controls" and "Phone vault" buttons.
- The "8 kinds" or "App access" tile and the "Vol − ×3" tile. 600 may rename the first; remove whichever is there.

### D-03 Meter and cost (new `record/UsageMeter.kt`, pure, plus its store)

**Hooks in `BridgeClient`**
- `onInbound(type, chars, client)`: for every `mcp:*` request except pong, `device:paired` and ping.
- `onResultSent(result, json)`: only when `send()` returns true, at both result sites.

**Token maths**
- From agent: ceil(inbound chars / 4).
- To agent: ceil((json length − image string length) / 4).
- Screenshot tokens:
  - Read the JPEG's bounds from `payload["image"]`.
  - Downscale per the priced model's tier, keeping the aspect ratio. Port the exact rule from Anthropic's reference implementation: https://platform.claude.com/docs/en/build-with-claude/vision-coordinates.md, section "How Claude resizes and pads images".
  - Then tokens = ⌈w/28⌉ × ⌈h/28⌉.

  | Tier | Models | Long edge | Token cap |
  |---|---|---|---|
  | High-resolution | Claude 4.7 and later | 2,576 px | 4,784 |
  | Standard | All others | 1,568 px | 1,568 |

- Test rows from the Vision docs table:

  | Size | Standard | High-resolution |
  |---|---|---|
  | 200x200 | 64 | 64 |
  | 1000x1000 | 1,296 | 1,296 |
  | 1092x1092 | 1,521 | 1,521 |
  | 1920x1080 | 1456x819, 1,560 | 2,691 |
  | 2000x1500 | 1269x952, 1,564 | 3,888 |
  | 3840x2160 | 1456x819, 1,560 | 2576x1449, 4,784 |
  | 720x1600 | 1,456 | 1,508 |
  | 1080x2400 | 1,456 | 3,354 |

**Cost**
- Vendor `extension/utils/mcp-pricing-data.json` from FSB `83b9b3ba` unchanged into `android/app/src/main/assets/`, and record its provenance.
- Price = input tokens × input rate + output tokens × output rate, for the model in effect.
- The model is the MCP client's default from the table. For example, "Claude" maps to `claude-opus-4-7`.
- The client name comes from the request:
  - If the vendored server already stamps the client on phone requests, use that.
  - Otherwise add the stamp from `agent-scope` clientInfo in `vendor/fsb/mcp/src/phone/adapt.ts`, with a `node --test`.
- Unknown models cost $0, as in FSB.
- Unit 5 adds a Settings → "Price as" override. Leave a stored override key ready (`priceAs`), with no UI.
- A phone-side supplement adds current models. It lives outside the vendored file and is offered for "Price as"; the client default stays FSB's mapping. Re-check the prices against https://platform.claude.com/docs/en/about-claude/pricing.md when building. As of 2026-11-03 they were:

  | Model | Input / output, per 1M tokens |
  |---|---|
  | Opus 5.5 | $4 / $20 |
  | Opus 5 | $5 / $25 |
  | Opus 4.8 | $5 / $25 |
  | Sonnet 5.5 | $2 / $10 |
  | Sonnet 5 | $2 / $10 |
  | Haiku 5.5 | $0.10 / $0.50 |
  | Fable 5.2 | $8 / $40 |

**Store**
- SharedPreferences `phone-usage`.
- One JSON bucket per local day and model: `{textIn, textOut, imageTokens, screenshots, requests, ok}`.
- Prune after 30 days. Writes are synchronized.
- Do not touch the SessionJournal manifest or Diagnostics.

### D-04 Notification (`indicator/AgentNotifier.kt`)

- The action is "Kill".
- `setColor(0xFFDC2626)` and `setColorized(true)`.
- `FOREGROUND_SERVICE_IMMEDIATE`.
- Text: the state, then "Kill stops the agent and turns FSB off."
- `setDeleteIntent` sends `KillSwitch.REPOST`, which re-posts the notification after a swipe (Android 14 and up).
- Ask for `POST_NOTIFICATIONS` at runtime, once, from the pairing page. Unit 5 adds the Settings entry.

### D-05 Version

- Text: `"▽" + versionName`.
- Centred with `TextAlign.Center`, monospace, `letterSpacing = 0.4.em`.
- Placed at the bottom of Settings.

### D-06 Tests

| Test | Covers |
|---|---|
| `UsageMeterTest` | chars/4; every Vision docs row above; day and model buckets; 30-day pruning; ranges; cost from the vendored table, with unknown models at $0; "100.0%"; counting only on a successful send |
| `ShellScreenTest` | the routing table |
| `IndicatorTest` | Kill, colorized, immediate and re-post |

- `IndicatorTest` is a file another chat edited earlier today. Check `git log` for it before editing. If another chat has uncommitted work in it in the bilbao tree, add a new test file instead.
- `PairCopyTest` and the other copy tests are updated as needed.
- The server change gets a `node --test`.

## Hard rules

- Work only in `/private/tmp/fsb-261216-9nc`, on branch `quick-261216-9nc`. Rebase onto the bilbao branch after 600 lands, before planning.
- Do not touch `indicator/OverlayBadge.kt`.
- Raw secrets never go on the bridge.
- No Co-Authored-By trailer on any commit.
- Never write the forbidden foreground-service-type substring that `android/check-forbidden.mjs` scans for.
- No `QUERY_ALL_PACKAGES`.
- No emoji.
- Tests are JUnit beside the code, plus `node --test` for server changes. Build and test with `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- Do not install on, or run anything on, the owner's phone.

## Answers to the research's open questions (orchestrator, 2026-12-16)

These are binding for the plan.

1. **Cost direction.** Use the model's point of view:
   - cost = (To agent text + screenshot tokens) × input rate + From agent text × output rate;
   - this matches the approved plan's labels ("To agent", the model's input; "From agent", the model's output);
   - record the difference from FSB's recorder in the summary.
2. **Footnote.**
   - With a single model in the range, name it, for example "Priced at Claude Opus 4.7 list price as of 14 May 2026."
   - Otherwise say "Priced at each agent's default model list price as of <oldest source date>".
   - Dates use the "d MMM yyyy" format.
3. **Pause and Resume** show only while bound.
4. **The emoji key in the vendored pricing JSON.**
   - The owner's standing rule is no emoji anywhere unless asked, and it wins over "unchanged".
   - Vendor the file with that one key removed, and nothing else changed.
   - Record the removal in the provenance note.
   - The parity test compares against upstream minus that key.
5. **Vision docs mismatch.** Pin the tokens. For 2000x1500 at the standard tier, pin the reference code's size, 1270x952; the docs table says 1269x952.
6. **Haiku 5.5's higher rate above 100k-token prompts.** Ignore it. The meter uses the base rate, and the footnote says list price.
7. **POST_NOTIFICATIONS.**
   - Ask only while the accessibility service is off (on the pairing page before it is turned on), because the permission dialog is a locked no-go screen that would stop the agent and revoke the pairing.
   - Never ask while the service is running.
8. **Client name.**
   - Add the hub-side label at `agent:register` and a top-level `client` on send, as the research says, with pure helpers in `phone/adapt.ts` and a `node --test`.
   - The phone must ignore an unknown `client` safely, and older servers that send none must still work.
9. **Size.** Write the plan as three self-contained tasks, each run by its own fresh executor. Follow the research's split.
