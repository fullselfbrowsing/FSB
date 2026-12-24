---
phase: quick-261216-0id
reviewed: 2026-12-16T06:48:16Z
depth: deep
files_reviewed: 14
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/StaleRef.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/DomProjector.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/UiNode.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowMapper.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/trigger/LiveTriggers.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/PerceptionTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorGrammarTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/RefTableTest.kt
findings:
  critical: 4
  warning: 9
  info: 10
  total: 23
status: issues_found
---

# Quick 261216-0id: Code Review Report

**Reviewed:** 2026-12-16T06:48:16Z
**Depth:** deep
**Files Reviewed:** 14
**Status:** issues_found

## Narrative Findings (AI reviewer)

## Summary

I reviewed the diff `85ab3a4..HEAD` (fd4f9ff code, d081c26 tests). I also traced the callers in `ActionExecutor`, `PlatformGestureSink`, `BridgeClient`, `VaultController`, `PasswordMask`, `TypedSecrets`, `NoGoList`, and the vendored server's `errors.ts`, `read-only.ts` and `phone/ref-selector.ts`.

To confirm the main hypotheses I ran throwaway JVM probe tests against a scratch copy of `android/` at `/tmp/fsb-0id-review-copy`. No source file in the worktree was touched. Every BLOCKER below is reproduced by a probe. The outputs are quoted.

The wire contract with the MCP server holds:
- Refs still match `/^e\d+$/`.
- `refStale` results now carry `error` and `recoveryHint`. The server shows these as "Why" and "Next action" through the default arm of `buildLayeredDetail`.
- Neither string trips the server's "not found" or "timeout" substring mapping.

The node handling in `LiveTree.find` is correct. Every intermediate node is recycled, the root is never recycled, and the result is recycled by every caller.

The problems are in what the projection shows and in which node a ref lands on:

- **OTP leak.** A one-time code nested inside a clickable row now reaches the agent unmasked.
- **Text loss.** Text inside rows, chat bubbles and clickable fragment roots is cut to 80 characters and can no longer be read at all. `read_page` serves this same projection.
- **Wrong node after a list shift.** Duplicate controls are keyed by screen position, so a ref lands on a sibling after the list moves.
- **Wrong field label.** Unlabeled form fields take the first label in their parent, not the nearest one.

## Critical Issues

### CR-01: A one-time code nested inside a clickable row is printed unmasked

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:136-137, 145, 284-295`

**Issue:** The `otp` context is computed only from the node itself and its direct children (lines 136-137). A clickable row then merges every descendant text through `descendantTexts(node, otp)`, which masks each descendant with that same fixed flag (line 289). When the label and the code sit one level deeper, the row's `otp` is false:

```
row (clickable) > LinearLayout > [TextView "Your verification code", TextView "482913"]
```

`PasswordMask.maskNode` only masks a 4-8 digit text when `otpContext` is true. So the code goes out in the row's name. The old projector walked every node and passed `childOtp` down, so the same tree was masked.

Probe output for the tree above:

```
`e1: button "••••, 482913"`
```

The same tree without `clickable` (the old per-node path) prints `e1: text "••••"` and `e2: text "••••"`.

This can happen anywhere a code is shown inside a tappable card or list row: bank "login code" cards, authenticator-style apps not on the NoGo list, SMS apps other than Google Messages, and notification rows in the shade. The project rule is that one-time codes never reach the model.

**Fix:** Recompute the context at every level inside `descendantTexts`, the way `walk()` does:

```kotlin
private fun descendantTexts(node: UiNode, otp: Boolean): List<String> {
    val out = ArrayList<String>()
    fun walk(parent: UiNode, context: Boolean) {
        val here = context || PasswordMask.matchesOtp(MaskNode(parent.text, parent.hint, parent.contentDescription)) ||
            parent.children.any { PasswordMask.matchesOtp(MaskNode(it.text, it.hint, it.contentDescription)) }
        for (child in parent.children) {
            if (!child.visible || actionable(child) || scrolls(child) || isKeyboard(child)) continue
            ownName(child, mask(child, here)).takeIf { it.isNotBlank() }?.let(out::add)
            walk(child, here)
        }
    }
    walk(node, otp)
    return out
}
```

A simpler, stricter option is to set `otp` for a row whenever any node in its subtree matches the OTP pattern. Apply the same change to `nearbyLabel`, which calls `descendantTexts(child, otp)`. Add a test that uses the nested tree above.

### CR-02: Text the agent must read is cut to 80 characters, merged into its container, and cannot be read back

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:145-158, 169, 200, 214, 409-412`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt:66, 80`

**Issue:** Three changes combine to drop content.

1. **Every name is clipped.** `clip()` cuts every name and value to 77 characters plus "..." (`NAME_CHARS = 80`). This applies to plain text lines (line 200) as well as controls. The old projector printed full text.
2. **Rows absorb their text.** Any `clickable || longClickable || checkable` node with at most 8 texts and no scrollable inside becomes a "row". Its descendant texts are joined into its own name, clipped to 80 characters, and marked consumed (lines 147, 153-158, 214), so they get no line and no ref. There is no size check, despite the comment on line 146 ("a clickable screen-sized container does not"). Two common cases:
   - Fragment roots with `android:clickable="true"`, the standard way to block click-through.
   - Long-clickable chat bubbles, which are long-clickable for copy and reactions.
3. **`get_text` cannot recover it.** On a merged ref, `Perception.readNode` returns the container's own `text`/`contentDescription` (line 80). For a View-based row that is empty.

`read_page` goes through `Perception.handle`, then `projector.project` (line 66), so it returns the same clipped projection. That breaks the `read_page` contract in `tool-definitions.js` ("Read the text content of the current page").

Probe outputs:

```
`e2: button "Hey, the meeting moved to 4:30 PM in room 12B on the third floor. Bring the s..."`   <- long-clickable bubble
getText on bubble e2 -> '<<untrusted-content>><</untrusted-content>>' success=true
`e1: button "Sign in failed, Incorrect password. You have 2 attempts left before your acco..."` <- clickable fragment root
```

The agent cannot read a full chat message, a notification body, an error dialog inside a clickable root, or a chat-list row's time and unread count, because those come after the snippet and fall past the clip.

**Fix:**
- Do not clip non-actionable text lines, or clip at a much higher bound such as 500, matching the 2,048 `get_text` limit.
- Only merge texts into a row when the row is row-sized. For example, require all of:
  - `area(node) < area(windowRoot) / 3`
  - the node is not a window root and not scrollable itself
  - the joined text fits in `NAME_CHARS`

  Otherwise leave the texts as their own lines with their own refs.
- In `Perception.readNode`, when the located node has no own text, return the masked, joined `descendantTexts` of its subtree (up to 2,048 characters), so `get_text` on a row returns its content.
- Treat `longClickable` alone as "row-capable" only for small nodes.
- Add tests for a 200-character bubble and a clickable root with a long message.

### CR-03: A ref for one of several identical controls lands on a sibling after the list shifts (data-loss risk)

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:7-12, 99-108`
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt:249-262`

**Issue:** Twins with the same window, resourceId, class and label are keyed only by their 50 px bucket of `(left, top)`, then `#n` in tree order. Any twin that later sits in the same bucket takes over the key.

The executor republishes the screen right before it dispatches (`ActionExecutor.kt:105` and `:110` call `tree()`). So whatever twin is in that bucket at action time receives the action. `find()` only checks class, resourceId and text (`LiveTree.kt:259`), which twins share by definition.

Probe: rows Alice, Bob and Carol each have an `ImageButton` "Delete" at a 150 px pitch. The agent's `e2` is Alice's Delete. Alice's row is then removed, so Bob moves up:

```
PROBE8 ref=e2 key=1||android.widget.ImageButton|delete@18,6
PROBE8 path=[0, 1] -> row Bob
```

`e2` still resolves (not `refStale`) and clicks Bob's Delete. The same happens when a new item arrives at the top of an inbox or chat list while the agent acts. It also happens when the agent retries a click whose first attempt took effect after the 500 ms settle window.

The class comment says "a ref never silently lands on a sibling". `RefTableTest.aMovedTwinGoesStaleInsteadOfHittingItsSibling` picks coordinates that never move a twin into another's bucket, so it does not test that claim.

**Fix:** Use these together:
- Put context from the twin's container into the key before the position. For example, use the label of the nearest ancestor whose `firstDescendantText` differs from the node's own label, which is the row title, such as `delete` under `alice`.
- Put the twin count into the bucketed key so adding or removing any twin makes every twin ref stale:
  ```kotlin
  val bucketed = "$base/n=${counts[base]}@${node.bounds.left / BUCKET_PX},${node.bounds.top / BUCKET_PX}"
  ```
- Add a regression test using the Alice/Bob/Carol tree above. Assert that `keyFor(e2)` is null after the shift.

### CR-04: An unlabeled field or control is named after the first label in its parent, not its own

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:298-310`

**Issue:** `nearbyLabel` walks `ancestor.children` from index 0 and returns the first named sibling that is not a control. In a flat form every unlabeled field gets the same, first label:

```
LinearLayout > [TextView "First name", EditText, TextView "Last name", EditText]
```

Probe output, also seen in `get_dom_snapshot`:

```
`e4: textbox "First name"`
`e6: textbox "First name"`
```

The same happens with flat radio groups (`[RadioButton, "Light", RadioButton, "Dark"]` labels both radios "Light") and with payment forms (Card number, Expiry, CVV). The agent is told the wrong field name and will type the wrong data into it.

**Fix:** Prefer the nearest preceding sibling, then the nearest following one, and skip candidates that are closer to another control:

```kotlin
val siblings = ancestor.children
val at = siblings.indexOfFirst { it === below }
val order = (at - 1 downTo 0) + (at + 1 until siblings.size)
for (i in order) { val child = siblings[i]; if (actionable(child) || scrolls(child)) break /* another control owns what follows */ ... }
```

Add a test with the two-field form above.

## Warnings

### WR-01: The tie-break suffix is not escaped, so two different elements can share one ref

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:85, 104-107`

**Issue:** The base key ends in the raw normalized label, and the tie-break appends `@x,y` and `#n` with no escaping. A node whose label is literally `<twin label>@x,y` gets a base key equal to a twin's bucketed key.

Probe: buttons `Pay` at (200,1000) and (200,1500), plus a button labeled `Pay@4,20`:

```
`e1: button "Pay@4,20"`
`e1: button "Pay"`
`e2: button "Pay"`
```

`pathTo` then returns whichever comes first in tree order. On web content the page controls both labels and order, so it can steer clicks meant for a legitimate control.

**Fix:** Escape `@`, `#` and `|` in the label (for example, percent-encode them), or build the key from a structured tuple. After `keysOf`, assert that final keys are unique and add a further suffix if one repeats.

### WR-02: A merged switch row prints the switch's state, but its ref reads the row

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt:75-93`
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:164-176`

**Issue:** For a merged row the line shows the role and `[checked]` of `sole`, but the ref is assigned to the row. `get_attribute(ref, "checked")` returns the row's `checked`.

Probe: `e1: switch "Wi-Fi calling" [checked]`, then `getAttribute checked on e1 -> false`.

An agent that checks the toggle this way sees the opposite of the screen and may toggle again. The same applies to `selected` and `enabled`, and to `trigger` watches on that ref.

**Fix:** Share the `soleCheckable` resolution with `readNode` and `LiveTriggers.extract`. When the located node is a clickable row whose sole control is a non-clickable checkable, answer `checked`, `selected` and `enabled` from that control. Alternatively, store the target path next to the key when the element is emitted.

### WR-03: A checkable container that is the row's only control swallows the controls and text inside it

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:178, 267-279`

**Issue:** `soleCheckable` stops at the first actionable child and does not look inside it. The merged branch then returns early (`if (merged) return`) without walking the row's subtree.

If the sole checkable is a container (for example a non-clickable checkable `LinearLayout` holding a title and a clickable "Delete alarm" button), both the text and the inner button disappear.

Probe output: `e1: checkbox [checked]`, with no name and no "Delete alarm".

**Fix:** In `soleCheckable`, only accept a control that has no actionable or scrollable descendants (`only.children.none { holdsControl(it) }`). Otherwise, do not return early: keep walking children with `consumed = true` so nested controls still get lines.

### WR-04: Case-insensitive substring de-duplication drops distinct short texts

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:155`

**Issue:** `parts.none { it.contains(text, ignoreCase = true) }` drops any text that is a substring of an earlier part. The dropped text is also consumed, so it is lost.

Probe:
- `button "Location"`: the "On" summary is gone, because "location" contains "on".
- `button "Alice, 12:30"`: the unread count "2" is gone.

"Notifications / On" and "Connections / On" behave the same way.

**Fix:** De-duplicate by exact, case-insensitive equality. Only drop a text when an existing part contains it as whole words and that part came from the node's own `contentDescription`:

```kotlin
val word = Regex("(?i)(^|\\W)${Regex.escape(text)}(\\W|$)")
if (parts.none { it.equals(text, true) || (it === descText && word.containsMatchIn(it)) }) parts.add(text)
```

### WR-05: Package filtering (NoGo and own app) now applies to window roots only, not to every node

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:110`

**Issue:** The old projector called `WindowFilter.keep(stamped)` on every node and skipped the subtree of any node whose package is refused. The new `collect` filters only `fixture.nodes` (the roots).

Nodes whose `packageName` differs from their window root are now printed even when their package is on the NoGo list or is `com.fullselfbrowsing.phone`. This applies to cross-app ActivityEmbedding and `SurfaceControlViewHost`-embedded views. `Perception.readNode` still filters per node, so the snapshot and `get_text` now disagree.

The likelihood is low, but this is a safety boundary that used to be enforced in depth.

**Fix:** In `walk`, return early when `!WindowFilter.keep(node.packageName.ifBlank { fixture.packageName }, node.windowType)`. Apply the same check in `descendantTexts` and `nearbyLabel`.

### WR-06: Each action resolves its ref through about 7 full-window captures, plus several full snapshots

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt:237-264`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:573-574, 761-764`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt:73-77, 105, 110`

**Issue:** `find()` now copies the whole window into a `UiNode` tree and runs `keysOf` on it every time:
- `identity()` on every node, which reads `actionList`, the `extras` Bundle and `rangeInfo`.
- `primaryKey`, `firstDescendantText`, two OTP regexes and a fresh `Regex("\\s+")` per node.

For one `click` with a ref:
- `actionContext` calls `mask` and `packageOf`.
- `dispatchAction` calls `packageOf` and `mask`.
- The executor calls `nodeLookup` and `packageLookup`.
- `perform` runs once.

That is 7 full captures of one window. On top of that come 2 `tree()` snapshots before dispatch and 2-6 more in `SettledWait`. Each snapshot is a capture of every window that publishes twice (see IN-08). The old `find` stopped at the first match.

The project's core value says the agent's round trip should be the slow part. This puts several hundred milliseconds of tree work on the phone for every action on a dense screen.

**Fix:** Resolve once per request. Have `publish` keep a per-key `(windowId, path, expected identity)` from the tree it already holds. `find` then walks that path on the live root and verifies the full `primaryKey` at the end. It falls back to a full capture only on a mismatch. Memoize the result for the current request so `mask`, `packageOf` and `perform` share it.

### WR-07: Keys built from descendant text churn for scroll containers and edit fields, so their refs go stale on every scroll or keystroke

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:77-86, 113-123`

**Issue:**
- A RecyclerView or ScrollView has no own text, so its key now takes the first visible item's text (`firstDescendantText`). The `list [scrollable]` ref therefore changes after every scroll. Before this change the key was `w|id|RecyclerView|` and stayed the same.
- An EditText is keyed by its current text. This was already true, but `firstDescendantText` now spreads it into the keys of every container above the field. After `type`, `clear_input e4` returns `refStale`.

**Fix:**
- Never take a label from descendants for `scrollable` nodes. Key them by resourceId, class and contentDescription.
- Key `editable` nodes by hint or contentDescription, not text.
- Stop `firstDescendantText` at editable descendants.

### WR-08: System windows that are not active disappear from the snapshot even when they cover the app

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:233-239`

**Issue:** `shownWindows` keeps only `TYPE_APPLICATION` roots unless a system window is the active one. An overlay that is not focused but covers the app is now invisible to the agent. Examples:
- `TYPE_APPLICATION_OVERLAY` chat heads and call pills
- Samsung floating or Edge windows
- An OEM volume or power panel that does not take focus

The old projector listed every kept window. On One UI, also confirm on a device that the expanded notification panel is reported `isActive`. If it is not, the snapshot shows the app underneath while the shade covers it. This is a device check to log per the project's device-check rule.

**Fix:** Also include non-app windows whose bounds intersect the active app window and that sit above it in the window list (lower z-order index), or at least name them in the header. Add a DEVICE-GAP entry for the One UI shade `isActive` check.

### WR-09: The tests assert little and miss the failure modes above

**Files:**
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/PerceptionTest.kt:38`
- `android/app/src/test/java/com/fullselfbrowsing/phone/project/RefTableTest.kt:39-49, 69-75`
- `android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorGrammarTest.kt:59, 236-251`

**Issue:**
- `PerceptionTest:38` asserts the absence of `"elementId":"secret"`. That string can never appear now that `elementId` is a ref, so the assertion always passes.
- `aMovedTwinGoesStaleInsteadOfHittingItsSibling` uses positions that never move a twin into a sibling's bucket (see CR-03).
- `aSecretNeverBecomesPartOfAKey` covers only a node that carries its own secret. A container keyed through `firstDescendantText` takes a code whose label is a sibling ("482913" becomes the row's key label).
- `secretsStayMaskedInNamesAndValues` covers only a password EditText. It has no OTP-in-a-row case (CR-01) and no vault value in a merged row, `stateDescription` or DOM JSON.
- `assertFalse(out.contains("`e1: text \""))` only checks `e1`.
- No test exercises `LiveTree.find`'s path walk or recycling. No test covers `nearbyLabel` with more than one sibling, long text, or `get_text` and `get_attribute` on merged refs.

**Fix:** Replace the vacuous assertion. Add the probes from CR-01 to CR-04 and WR-01 to WR-04 as regressions. Add a Robolectric or instrumented test for `find` that counts `recycle()` calls on a fake node tree.

## Info

### IN-01: Ref maps are never pruned and keep raw labels, including sibling-labeled codes and typed text, for the life of the service

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:14-15, 113-123`

`keyToRef` and `refToKey` only grow, and are not cleared on disconnect. Keys hold normalized raw text, including codes picked up through `firstDescendantText` and vault-filled usernames. They stay in memory only, but they should be scrubbed with `PasswordMask.looksLikeCode` and `TypedSecrets`, and cleared in `onDisconnected`.

### IN-02: `publish` and `assign` are not atomic

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:21-37` and `Projector.kt:111, 167`

A `publish` from another thread between `collect`'s own `publish` and its `assign` calls would send `assign` to the `primaryKey` fallback, which is an un-bucketed key that is never live. This is safe today only because every publisher runs under `BridgeClient.serializeRequest`.

A more robust design: have `collect` take the identity map that `publish` returns, and pass the key to an `assignKey(key)`.

### IN-03: `DomProjector.project` uses a throwaway `RefTable`

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/DomProjector.kt:8-11`

Its `eN` ids do not resolve against the service's table and collide with live refs. Only `VaultSafetyTest` calls it. Remove it, or require a `RefTable` parameter.

### IN-04: A regex is compiled per call

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:130`

`normalize` compiles `Regex("\\s+")` on every call, which is once per node per `keysOf`. Hoist it to the companion object.

### IN-05: The scroll header reports "scrollable" for containers that cannot move

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:139, 218-224`

The scroller is picked on `node.scrollable` alone. Probe: a RecyclerView with neither scroll action gives `Scroll: scrollable`, with no `[scrollable]` line. Use `scrolls(node)` on line 139.

### IN-06: Edge cases in the caps

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:65, 91-98`

- `elementCount` still counts lines that the character cap removed.
- `[N more elements not shown]` always goes under Main Content.
- A `charCap` shorter than `TRUNCATED` gives output longer than the cap.

### IN-07: `settledForeground` adds up to 300 ms to every read when the front window never gets a tree

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:558-567, 794-801`

This happens with accessibility-data-sensitive windows, which `LiveTree.secureWindow()` already treats as secure. It also happens inside every `SettledWait` sample.

Separately, `hasRoot` adds a `window.root` call on the main thread for every `TOUCH_INTERACTION_START` and `WINDOW_STATE_CHANGED` event.

### IN-08: Each snapshot publishes twice

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:501, 532`

`projectSnapshot` and `currentFixture` publish raw nodes, then `Projector.collect` publishes the stamped copies. The first `keysOf` pass is wasted on every snapshot and every `tree()` sample.

### IN-09: `role()` treats switcher views as switches

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt:348`

`name.contains("Switch")` matches `TextSwitcher`, `ViewSwitcher` and `ImageSwitcher`, so a clickable one is labeled `switch`.

### IN-10: Position buckets merge across zero, and `find` verifies too little

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt:104`
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt:259`

- `left / 50` rounds toward zero, so -49..49 fall into the same bucket. Use `Math.floorDiv`.
- `find`'s final check compares class, resourceId and text only. For icon buttons, text is empty, so the check is weak. Compare the recomputed `primaryKey`, or `contentDescription` as well.

---

_Reviewed: 2026-12-16T06:48:16Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
