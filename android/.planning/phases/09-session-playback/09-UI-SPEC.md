# Session playback

This is the design contract for the Sessions tab rows and the player. It uses the product palette and type already in `FsbTokens` and `ProductUi.kt`. The re-drawn overlay uses the overlay palette, as the live overlay does. No new color, font, or dependency.

## Sessions tab

The lead line reads "Recorded on this phone. Playback is look-only." Each row keeps its date, package, and "status · N actions" lines. Under them:

- A recording exists: a primary "Watch" button and a text "Delete" button, each at least 48 dp tall. A caption line reads "N stills · X MB".
- No recording: one line in the secondary text color, "No recording is kept for this session." The "Delete" button stays.

Delete asks once in a dialog: "Delete this session? Its recording is removed from this phone." with "Delete" and "Cancel". It removes the row and its recording.

The Rules tab gains one fact: "Session playback" with "Screenshots of each agent action are kept on this phone for 30 days. Turn off Record sessions in Settings to stop."

## Player

The player replaces the control panel content while it is open. Back returns to the Sessions tab. Top to bottom:

1. Header: "Session playback" in the headline style, and under it the session date and package in the secondary color.
2. Stage: the still, scaled to fit with its aspect ratio kept, on a surface-variant panel with the 12 dp radius. The overlay is drawn over the still in the still's coordinate space: the edge glow with its bead, the target highlight, and the tap ripple. A gap is a slate on the same panel: centered text "Nothing was recorded here: reason".
3. Caption: the eyebrow "Agent" in monospace, the action summary, the tool name in monospace, and the elapsed time of the action in the session as "at m:ss". It announces politely to TalkBack.
4. Transport: previous action, play or pause, next action as 48 dp icon buttons with content descriptions "Previous action", "Play", "Pause", "Next action". Then the time "m:ss / m:ss" in monospace.
5. Scrubber: a slider across the full width with one tick per action above it. Its content description is "Seek".
6. Speed: the existing `Choice` chips with 0.5×, 1×, 2×, 4×. 1× is selected at first.
7. Footnote in the secondary color: "Playback is look-only: nothing here can tap, type or send on this phone."

Slate reasons, sentence case: "a password or code was on screen", "an FSB screen was open", "the phone was locked", "a blocked app was in front", "you paused the agent", "the recording reached its size limit", "the screen could not be captured".

## States

- Loading: the stage shows "Loading recording…".
- Missing or unreadable: the stage shows "No recording was found for this session." and the transport is disabled.
- Ended: playback stops on the last still and the play button starts again from the beginning.
- Truncated: a notice above the stage reads "This recording was cut short because it reached its size limit."

## Motion

The crossfade between stills is 250 ms. The highlight and ripple follow the live overlay: 850 ms fade, ripple radius growing from 12 dp. The bead travels the edge once every 4 seconds. Every value is a function of playback time, so a seek or a speed change shows the same frame for the same time. No bounce, spring, or scale-in. With system animations off, stills cut, the highlight is drawn at full strength without the ripple growing, and the bead stays still.

## Privacy

The player reads only from the app's private storage. It has no share or export control. The stage is not a touch target for the recorded app: taps on it toggle play and pause and nothing else.
