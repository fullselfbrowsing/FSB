---
quick_id: 261223-ryv
mode: quick
phase: quick-261223-ryv
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# The connection line in Settings: flat and red when not connected, and a beat that follows the ping

## Context

You asked for two changes to the heartbeat line on the Settings connection card:

1. Paired but not connected: a red flat line.
2. Low ping: a smoother, slower beat. High ping: a higher beat.

Yes, it makes sense. It reads like a heart: calm on a good connection, racing on a bad one.

Today every answered ping draws the same beat, whatever the ping was. The red flat line exists, but only once the phone has stopped retrying. While it retries, which is the default, the line is grey with small blips.

## What you will see

| Situation | Today | After |
|---|---|---|
| Connected, ping up to 40 ms | A sharp beat every 2 s | A low, smooth wave every 2 s, each lasting about twice as long |
| Connected, about 125 ms | The same beat | The beat you designed, every 2 s |
| Connected, above about 130 ms | The same beat | Taller, 2 beats every 2 s; from about 260 ms, 3 beats |
| Connected, 400 ms and up | The same beat | The tallest: 14 dots up instead of 10 |
| Paired, reconnecting | Grey with small blips | **Red flat line** |
| Paired, waiting for Reconnect | Red flat line | Same |
| Paired, FSB off in Accessibility | Empty grid | **Red flat line** |
| Not paired | Empty grid | Same |

Two seconds of the line, drawn from the numbers below:

```
40 ms or less
          ▄▄▄▄
      ▄▄██▀ ▀██▄   ▄▄▄▄▄▄▄▄
▄███▀▀▀▀      ▀▀██▀▀▀    ▀▀███▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄

about 125 ms, your design's beat
      ▄
     ██
     ██
    ▄██▄
 ▄▄▄█  █  ▄███▄
█▀▀██  █▄█▀   ▀█▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄
    ▀  █▀

400 ms or more
     ▄              ▄              ▄
     █              █              █
    ██             ██             ██
    ██             ██             ██
    █▀█            █▀█            █▀█
    █ █  ▄▄▄       █ █  ▄▄▄       █ █  ▄▄▄
 ██▄█ █ ▄█▀▀█   ██▄█ █ ▄█▀▀█   ██▄█ █ ▄█▀▀█
█▀▀█▀ ███   ▀█▄█▀▀█▀ ███   ▀█▄█▀▀█▀ ███   ▀█▄▄
   ▀  ██          ▀  ██          ▀  ██
      ▀              ▀              ▀
```

I read "higher" as both taller and more often. If you meant only taller, say so and it stays at one beat every 2 s.

No words change, so there is nothing to translate. "No answer yet", the turning arrow, the header and the Reconnect button stay as they are.

## Changes

In `android/app/src/main/java/com/fullselfbrowsing/phone/shell/`:

1. **`HandsetState.kt`**: `answers` keeps each ping's time as well as when it was answered (`data class Answer(at, ms)`). `answered(ms, at)` keeps its signature, so the service, the bridge and the 2 s ping are not touched.
2. **`ConnectionTrace.kt`**
   - `TraceState` becomes `Bound`, `Lost` and `Still`. `Reconnecting` and its `WEAK_BEAT` go.
   - The fixed `BOUND_BEAT` table becomes one curve that the ping stretches, smooths or scales (numbers below). Each of its 25 shapes is built once and kept.
   - An answer starts 1, 2 or 3 evenly spaced beats. The next answer drops any that have not started, so nothing already drawn changes, and the line goes flat when answers stop.
   - `live` and `still` become one `column(at, state, beats)`. With animations removed, the still picture follows the ping too.
3. **`ConnectionCard.kt`**: `CardState.trace()` gives `Lost` for Reconnecting, Disconnected and FSB off, and `Still` only for Not paired.
4. **`SettingsTab.kt`**: the type of `answers`. **`SettingsPalette.kt`**: the two grey trace colours go, since nothing draws them.

### The beat's numbers

Already checked in a script: level 12 gives the design's 16 columns dot for dot, every level is at least as tall and no wider than the one before, and all of them fit the box and their spacing.

```
level    round(24 * log10(ms / 40)), held to 0..24
beats    1 up to level 12, 2 up to level 19, 3 above; start j at j * 46 / beats columns (whole numbers)
0..12    stretch 1.7 to 1, gain .95 to 1, Gaussian smoothing sigma 2.2 to 0 columns (17 taps, cut at 2.2 sigma)
12..24   stretch 1 to .86, gain 1 to 1.45, no smoothing
curve x  -.7 .5 1.5 2 2.5 3.5 4 4.5 5.5 5.75 6.5 7.1 7.5 8.5 9.5 10.5 11.5 12 12.5 13.5 14.5 15.7   (columns)
curve v  0 .8 1.5 1.75 1.5 .25 -.4 3.85 9.2 9.85 3.83 -2.2 -1.2 .2 1 2 2.6 2.8 2.5 1.85 .85 0        (rows above the baseline)
dots     16 samples a column at (i + .5) / 16; rows within .5 of their span are main, .7 mid, 1.1 faint
         baseline columns are trimmed from both ends
```

## Tests

Beside the code, in `android/app/src/test/java/com/fullselfbrowsing/phone/shell/`:

- **`ConnectionTraceTest`**
  - At 125 ms the frame is still `Settings.html`'s, dot for dot.
  - A higher ping is never shorter, wider or less frequent; every beat fits the box and its spacing.
  - At 40 ms and below there is no dip and no spike.
  - What the pen has drawn never changes when a later answer arrives.
  - `Lost` is the red baseline whatever answers are left.
- **`ConnectionCardTest`**: the new state mapping. **`RoundTripStateTest`**: the ms is kept. **`SettingsParityTest`**: without the grey pair.

## Verification

1. `./gradlew :app:testDebugUnitTest :app:lintDebug` in `android/`, then `android/check-forbidden.mjs`, `scripts/check-repo-boundary.mjs` and `scripts/check-readme.mjs`.
2. On the Android 15 emulator, in light and dark, with the throwaway terminal from the Settings check (`.context/settings-check/tools/fake-terminal.mjs`) copied and given an adjustable answer delay:
   - about 5, 125 and 500 ms: the three beats above;
   - terminal stopped: red and flat at once; started again: the beat returns;
   - Reconnect automatically off, FSB off, and unpaired;
   - animations removed.
3. I will show you a picture of each state.

Approving this plan is your go-ahead to run the app on the emulator. Every `adb` command will name the emulator, so nothing touches your S24.

## How it lands

- A `/gsd-quick` task: a commit for the code with its tests, a review of the diff with fixes, then a docs commit. No Co-Authored-By trailer.
- Another chat is finishing the card scan fix (261223-pzw) in this folder. I will build in a separate worktree under `.context/tmp/`, start my emulator once theirs is done, and land after its last commit. The two share no code file.
- Records: your choice in `CLAUDE.md` and `design/fsb/PROVENANCE.md`, so nobody puts the grey back to match the design; `android/DEVICE-GAP.md`, `13-HUMAN-UAT.md` (its check 7 still expects grey) and `STATE.md`. The vendored design files stay as they are.
- Not included unless you ask: installing on the S24, or pushing, which would update [PR 1](https://github.com/fullselfbrowsing/FSB-for-Android/pull/1).

## Known limit

If the computer vanishes without closing the connection, for example when its lid closes, the phone takes 25 to 50 seconds to notice. Until then the line is flat but orange, and the header still says Bound, as today. Then it turns red.
