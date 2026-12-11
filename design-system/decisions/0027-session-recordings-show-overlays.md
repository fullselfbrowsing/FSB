# 0027. Session recordings show FSB's overlays

- Status: Accepted
- Date: 2026-12-03

## Context and problem statement

A session recording should look like what happened on the page, and FSB's own overlays (the status pill, the viewport and action glows, the trigger badge and the replay player) are part of that. The page capture records only `<body>` and open shadow roots. Every overlay host sits on `<html>` in the top layer ([0006](0006-overlays-in-shadow-dom-top-layer.md)), and the glows and the badge have closed roots. Playback drew only a stand-in: a thin box around the target and a short label.

## Considered options

1. Capture the hosts with the page. Not possible: they are outside `<body>`, and closed roots cannot be read by the capture kit.
2. Record the messages that drive the overlays and run `visual-feedback.js` again in the player. Its debounces, holds and exit beats run on the wall clock, so speed changes and seeking would drift from what the page showed.
3. Serialize each overlay's shadow root into the overlay events the recorder already sends, and draw it back in the player's mirror.

## Decision outcome

Option 3. The recorder picks hosts by `data-fsb-overlay-role` and sends each one's style, CSS and markup once per document, with quoted text blanked as in captions. The player redraws them on `<html>` after `<body>`, sanitized, and patches them in place so CSS animations and transitions replay. A "Show FSB overlays" switch on the playback page hides them; it is on by default and remembered. The "Load page images" switch is hidden and images always load.

## Consequences

- The vault pill and the element inspector are never recorded: one shows logins and card digits, the other raw field values.
- Motion painted on every animation frame (the glow's bead, the pill's sweep, orbit, ring and breathe) plays at rest. The pill's timer runs from a recorded start time instead of a change every second, so skipping idle time still works.
- Recordings made before this change keep the kit's box and label.
- A rename of a role or a motion class in `visual-feedback.js` fails `tests/page-recorder-content.test.js`.
- Playback always fetches a page's public images from their original sites; private-network hosts stay blocked.

## Evidence

[extension/content/page-recorder.js](../../extension/content/page-recorder.js) `buildScene` · [extension/ui/recording-player-overlays.js](../../extension/ui/recording-player-overlays.js) · [extension/ui/recording-player.js](../../extension/ui/recording-player.js) `paintOverlays` · [design-system/surfaces/overlays.md](../surfaces/overlays.md)
