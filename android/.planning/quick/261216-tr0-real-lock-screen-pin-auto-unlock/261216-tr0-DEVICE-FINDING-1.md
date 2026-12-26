# tr0 on-device finding 1 — the S24 One UI PIN bouncer keypad shape

**Date:** 2026-12-20. Device: Galaxy S24 Ultra (SM-S928U1), Android 17 / One UI, debug build from tr0 HEAD f921117.

## Outcome (safe)
First watched auto-unlock run. The phone woke, the secure PIN bouncer showed, FSB read the
whole bouncer window, but `KeyguardAutoUnlock` found **0 of 10 digit keys**, pressed nothing,
and the call ended `authentication_timeout`. The breaker did NOT trip and the locked-usable
copy (`vault.lockpin`) stayed intact. No wrong PIN was entered; no attempt was burned. This is
the fail-closed path (`hasAllDigits()` false -> NOT_READY every poll).

`FsbProtectedSession`: WAKING 23:51:00.160 -> AWAITING_AUTHENTICATION 23:51:00.261 ->
RELOCKING authentication_timeout 23:51:20.146 -> IDLE 23:51:20.262.

## Root cause
`KeyguardAutoUnlock` matches a digit key as `android.widget.Button` whose own text or
contentDescription trims to one ASCII digit. On this One UI build the keypad is NOT that shape.

`FsbKeyguardUnlock` dump of the bouncer (`type=3 pkg=com.android.systemui`),
`keypad keys found=0 clear=true confirm=false entry=true`:

- Entry field: `android.widget.EditText role=entry` bounds (129,595 - 950,719), clickable, kept.
- Ten digit keys are each `android.view.ViewGroup` (clickable=true), in a numeric grid. Each
  grid cell has a non-clickable `android.widget.TextView` child holding the digit glyph:
  - Row 1  y 747-927:  cells x 184-364 / 450-630 / 716-896  -> 1 2 3 (TextViews at x 253/519/785, y 771-869)
  - Row 2  y 973-1153: same x cells                          -> 4 5 6 (TextViews y 997-1095)
  - Row 3  y 1199-1379: same x cells                         -> 7 8 9 (TextViews y 1223-1321)
  - Row 4  y 1425-1605: left cell x 184-364 is the CLEAR `ImageButton role=clear`;
            center cell x 450-630 is a ViewGroup -> 0 (TextView x 519, y 1466-1564)
- Backspace/clear: `android.widget.ImageButton role=clear` bounds (184,1425 - 364,1605), found OK.
- No separate confirm/Enter node: `confirm=false`. One UI auto-submits once the 6-digit PIN is full.

So the clickable node (the ViewGroup cell) carries no digit; the digit is on its non-clickable
TextView descendant, whose bounds sit inside the cell.

## Fix (digit matcher only; keep every safety invariant)
In `KeyguardAutoUnlock`'s keypad parse, accept a digit key as a **clickable** node whose digit
is EITHER on the node itself (Button case, keep it) OR on exactly one single-ASCII-digit TextView
whose bounds are enclosed by that clickable node (this One UI case). Press the clickable ancestor.
Keep, unchanged:
- exactly ten distinct digit keys 0-9 required, each a distinct clickable node, or NOT_READY (press nothing);
- the clock / notification TextViews are excluded because they are not inside a clickable keypad cell;
- clear-before-press, one submission per wake, settle-before-confirm, confirm optional (auto-submit),
  the breaker, PIN never logged (the dump logs class/role/bounds/clickable only, never the digit text).

## Test
Add a JVM fixture built from the exact nodes above (ViewGroup cells with single-digit TextView
children, the ImageButton clear, the EditText entry, no confirm) and assert the matcher now finds
all ten digits, maps each to its clickable cell, and still rejects a layout where a single-digit
TextView lies outside any clickable cell (the clock).

## Update 2026-12-21 — auto-unlock confirmed working on the S24

After the keypad fix, two more on-device gaps were found and fixed, then a full watched run succeeded.

- The Samsung keypad has auto-confirm OFF: the PIN pad does not auto-submit, it needs an explicit OK tap.
- The OK key is NOT present when the keypad is first drawn. It appears only AFTER digits are entered. The up-front
  single scan therefore saw `confirm=false` and never pressed it, so the PIN sat entered but unsubmitted (no OK tap =
  no credential check = no failed attempt burned; verified by strongAuthRequired=0x0 after each miss).
- The OK key's identity (captured by the widened dump): `cls=android.widget.TextView
  id=com.android.systemui:id/key_enter_text`, text "OK" (contentDescription "OK, Button"), clickable, role=confirm.
  It matched `isConfirm` via its exact "OK" text once present.

Fix (KeyguardAutoUnlock.enter): after entering the digits and the settle, if the up-front confirm was null, RE-SCAN a
fresh view of the same bouncer window for the confirm key (which Samsung has now revealed), re-check the field still
holds the full-length entry on that fresh tree, and press it once. A post-entry dump is emitted so a future miss is
explainable. Auto-submit keypads still need no confirm (a still-null confirm presses nothing).

Successful run 00:15:06-08: WAKING -> AWAITING_AUTHENTICATION -> ACTIVE in ~1.8s; first poll keypad not drawn
(found=0), second found=10 confirm=false, re-scan found=10 confirm=true -> OK pressed -> isKeyguardShowing=false,
deviceLocked=0, the touch-to-lock layer up, breaker not tripped, the agent read the home screen under the layer.

## Update 2026-12-23 — both keys are known by id (quick task 261223-4ut)

- The clear key's id, missing above, is in the S24's own dump of 2026-12-21 00:10:34: `android.widget.ImageButton
  id=com.android.systemui:id/delete_button`. `isClear` accepts that id, so it never depended on the English label.
- The OK key's id, `key_enter_text`, was in no list, so only the exact text "OK" found it. `isConfirm` now accepts the id.
  Without it, on a phone whose language labels the key differently, the PIN would be typed and never submitted.
