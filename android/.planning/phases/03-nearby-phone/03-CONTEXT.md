# Phase 3: Nearby phone - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

A coding agent can drive a nearby Android phone over stdio. This phase builds the Kotlin AccessibilityService, the projector, the executor, the safety rails, the QR scan, and `install --phone`. It does not deploy to Fly, does not add OAuth, and does not advertise `run_task`, `stop_task`, or `get_task_status`.

</domain>

<decisions>
## Implementation Decisions

### App
- **D-01:** One app module at `android/`, applicationId `com.fullselfbrowsing.phone`, minSdk 30, compileSdk 36, Kotlin 2.2.10, AGP 9.5.3. Never `isAccessibilityTool`. Never `QUERY_ALL_PACKAGES`. Never `dataSync`.
- **D-02:** The service declares `canRetrieveWindowContent`, `canPerformGestures`, `canTakeScreenshot`, `FLAG_RETRIEVE_INTERACTIVE_WINDOWS`, `FLAG_REPORT_VIEW_IDS`, and `FLAG_INPUT_METHOD_EDITOR` only on API 33+.
- **D-03:** Visual language is PR #173 tokens, snapshotted into `design/fsb/` and translated to `FsbTokens`. Product accent `#ff6b35`. Overlay accent `#ff8c00`. They are not swapped. No Material You.

### Safety
- **D-04:** SafetySupervisor sits in front of every inbound action. While a confirmation gate is open, `click`, `click_at`, `press_enter`, `press_key`, `navigate`, global actions, and IME commits do nothing. There is no `confirmed` argument.
- **D-05:** Password nodes are masked from the first snapshot. A ref miss returns `refStale` and performs no gesture. Own package and overlay windows are excluded from every snapshot.
- **D-06:** No-go packages, Advanced Protection, lock, lost pairing, and the classifier hook refuse on the phone. Pause on user touch and do not auto-resume. The human enters OTPs. Kill switch is a volume chord and a notification action.
- **D-07:** Tree text in tool results is datamarked untrusted content. Messaging bodies are not retained.

### Bridge
- **D-08:** The phone dials `ws://127.0.0.1:7225` through `adb reverse`. It speaks `{id, type, payload}`. It does not speak MCP. OkHttp 5.5.1. QR scan uses CameraX and bundled ML Kit, not Play Services ML Kit.
- **D-09:** `install --phone` uses `adb` on PATH, an explicit serial, and prints a 60-second QR. It does not claim ADB skips Restricted Settings. A missing device is a logged gap. JVM tests for grammar, hash, envelope, and the safety rules do not need a device.

### Claude's Discretion
- Package layout under `android/app/src/main/java/com/fullselfbrowsing/phone/`, as long as SafetySupervisor is the only path to gestures.
- How the volume chord is detected, as long as it unbinds and revokes without using the screen the agent is driving.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

- `.planning/ROADMAP.md` — Phase 3 goal and success criteria
- `.planning/REQUIREMENTS.md` — the Phase 3 requirement ids
- `.planning/PROJECT.md` — safety timing and design lock
- `.planning/research/SUMMARY.md` — Phase 3 exit criteria
- `.planning/sources/architecture.md` — snapshot grammar and tool classification
- `spike/MEASUREMENTS.md` — grammar_change is none. Do not change the grammar.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `vendor/fsb/` is the hub. Do not fork it again. `install --phone` calls that package.
- `spike/` is not imported by `android/`.

### Established Patterns
- Tests beside the code. No TDD gate. No Co-Authored-By. No push to `fullselfbrowsing/FSB`.

### Integration Points
- Hub already accepts an authenticated `fsb-device://` socket and forwards `mcp:*` when no Chrome client is attached.

</code_context>

<specifics>
## Specific Ideas

The cross-app demo is launcher to a messaging app to calendar, only if an emulator can run it. Otherwise log the gap. Device-side time is not the success story.

</specifics>

<deferred>
## Deferred Ideas

- Fly relay, OAuth, and `run_task` — Phase 4.
- Keystore vault and live-observe triggers — Phase 5.
- Remaining hub review notes that do not block a phone-only process: a second device plus a live Chrome client still prefers Chrome; the DOM resource path should use the shared payload builder. Do not treat those as a reason to skip the rails.

</deferred>

---
*Phase: 03-nearby-phone*
*Context gathered: 2026-12-02*
