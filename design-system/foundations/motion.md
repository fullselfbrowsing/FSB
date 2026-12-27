# Motion

Quick, eased and quiet. One long loop, the hero glow, and nothing that bounces.

## Rules

- **MUST** use the three durations, all eased: 150ms for colour and border, 250ms for transform, shadow and most state changes, 400ms for slow reveals (`--transition-fast`, `--transition-base`, `--transition-slow`).
- **Hover:** cards lift 4px and buttons 2px, with a border-colour step. Dimmed elements rise in opacity on hover. Press has no separate style.
- **MUST NOT** use bounce, spring or scale-in. Two recorded exceptions. The status pill and the [Heads up](../surfaces/heads-up.md) bar and cards on it overshoot, as the owner's boards draw them ([0054](../decisions/0054-heads-up-replaces-the-side-panel.md)). On a phone, the first phone on the Android page zooms and turns into its place once, as the page opens ([0082](../decisions/0082-the-android-page-opens-on-the-phone.md)). The only decorative loops on the site are the hero glow, a soft orange radial that breathes on a 12–14s cycle, and the phones on the Android page, which float by about a pixel.
- **README loops:** the repository README's rotating screens, install picker and two phone clips loop because they show content: the product's screens, its install commands and the Android app at work. For reduced motion the screens and the picker hold their first frame, and each phone clip holds one telling moment. See [0038](../decisions/0038-readme-languages-rotating-screens-and-live-badges.md) and [0076](../decisions/0076-the-readme-presents-the-android-app.md).
- **MUST** honour `prefers-reduced-motion`. With it on, transitions and loops stop or drop to a single resting frame; shapes and colours may still change.
- **MUST** plan motion toward the end state. When someone describes a motion by naming its parts ("everything zooms out and then readjusts"), every part they name is unwanted. Remove them rather than smoothing the jank between them.
- **MUST** keep pointer-driven motion a hint. Parallax and tilt that follow the pointer stay within about 10px and 1.5° (the showcase's closing plane: `.35px` per unit of `--d`, tilt 1° / 1.5°). A hover that dims its neighbours keeps them readable: opacity .7 or higher, never blur.
- **MUST NOT** shrink or zoom a section to make room for content that opens inside it. Keep its size and scroll inside it. See [0007](../decisions/0007-depth-pages-on-phones.md).
- **Angular showcase:**
  - **MUST** give keyframe names a per-page prefix (`psPktFly`, `dashWakePulse`, `capMarq`).
  - **MUST NOT** put an `animation` in an inline `style` attribute. Angular renames component keyframes but cannot rewrite inline styles, so the animation silently does nothing. Put the animation on a class in the component stylesheet.
  - **MUST NOT** put an `animation` first, or an `animation-name` last, in a rule inside `@media`. In the built site Angular leaves such a one without the new name of its keyframes, and the animation silently does nothing, although it runs on the development server. Set it outside `@media` and take it away inside with `animation: none`.
- **Overlays** keep their own timings (glow laps, text pacing, the done hold, the silence timers). They are listed in [../surfaces/overlays.md](../surfaces/overlays.md).

## Tokens

| Name | Value | Where it ships |
|---|---|---|
| `--transition-fast` | 150ms ease | styles.scss, onboarding.css |
| `--transition-base` | 250ms ease | styles.scss, onboarding.css |
| `--transition-slow` | 400ms ease | styles.scss, onboarding.css |
| `--lift-card` / `--lift-button` (proposed) | -4px / -2px | literals |

## Specimens

[Transitions](../guidelines/motion-transitions.card.html), [signature patterns](../guidelines/motion-signature.card.html).

## Known gaps

- **Control panel timing differs.** options.css uses 150/200/300ms ease-in-out under the same token names.
- **Literal durations dominate.** The showcase has about 318 literal durations against 82 token uses.
- **No global reduced-motion guard on the site.** styles.scss gates only `scroll-behavior`; each page handles reduced motion itself.
- The design-system specimen pages do have a global guard in [../tokens/reset.css](../tokens/reset.css).
- **Onboarding's install fan overshoots** (`cubic-bezier(0.34, 1.56, 0.64, 1)` on `.install-fan.open` and `.install-fan-item`), and the fan and the pinned toolbar icon scale in. Under reduced motion the flag scramble, the client rotation and most transitions keep running ([onboarding](../surfaces/onboarding.md#known-issues)).

## Evidence

- [styles.scss](../../showcase/angular/src/styles.scss) `--transition-*`, the `prefers-reduced-motion` block
- [release-notes-page.component.scss](../../showcase/angular/src/app/pages/release-notes/release-notes-page.component.scss) the `rn-*` animation classes and reduced-motion block
- [options.css](../../extension/ui/options.css) `--transition-*`
