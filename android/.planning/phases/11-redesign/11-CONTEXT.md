# Phase 11: Redesign - Context

**Gathered:** 2026-12-21
**Status:** Approved by the owner, being executed

<domain>
## Phase boundary

The owner redesigned the whole phone app: 459 screens on 24 pages, light and dark, drawn from commit `823638a`. This phase builds that design. What the app gained after that commit (telemetry, the install ID, authenticator apps starting Off, the playback pill, the own-screen and one-agent rules) stays and takes the new look. The server is not touched.

The design is vendored in `design/fsb/phone/`: the HTML with exact sizes, `screens.csv` and its README. The PNGs stay out of git.
</domain>

<decisions>
## Implementation decisions

- **D-01 Languages:** English plus 13, built last. FSB's own extension translations are reused where the English matches; the rest are written here and no native speaker has checked them.
- **D-02 Background agents:** left out. An ordinary app cannot launch another app on a hidden display.
- **D-03 Blocked services:** the row is left out. Nothing is blocked.
- **D-04 Extra rows:** Screenshot detail (Agent and safety) and Install ID (Privacy and developer) stay, in the new style.
- **D-05 Hidden logins:** the agent can use every saved login, including groups the owner had switched off and entries marked hidden. Only the recycle bin and the lock screen PIN stay out. The PIN is matched by its `FSB_DevicePin` marker.
- **D-06 Wake and unlock:** both in the release app too, off by default. One try, and the switch turns itself off after a failed unlock, as before.
- **D-07 Removed:** Test lock screen, Auto-Login, the test PIN, vault groups, the "Always asks you" card, and Overview's Requests, To agent, From agent, Screenshots, Kept from the agent and Saved logins figures.
- **D-08 Rules becomes Safeguard** wherever the owner reads it. The rules do not change.
- **D-09 Overlay motion** stays 1:1 with the extension. App screens keep the no-bounce rule. The splash keeps the showcase's motion.
- **D-10 Agent-facing text stays English** in every language: results, audit codes and the debug log.
- **D-11 One new library:** `com.google.mlkit:text-recognition:16.0.1`, bundled, to read a card on the phone.
- **D-12 The owner's phone** is used only when the owner says so. The emulator is allowed by the plan's approval.
</decisions>

<canonical_refs>
- `design/fsb/phone/` - the design
- `design/fsb/PROVENANCE.md` - where it came from
- `design/fsb/DESIGN.md` and `design/fsb/decisions/` - tokens and rules it follows
</canonical_refs>
