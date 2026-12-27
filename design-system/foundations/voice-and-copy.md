# Voice and copy

Confident, technical, specific. Make a claim, then back it.

## Rules

- Introduce FSB through the calling agent, the browser profile, and an observable result. Explain setup or consent at the step that uses it. [Decision 0024](../decisions/0024-browser-harness-copy.md).

- **Declarative confidence.** Short, certain claims. *"Better than all of them. Without vision."*
- **Benefit first, proof second.** Pair each claim with a mechanism or a number, and take the number from its source of truth:
  - the benchmark comes from `showcase/angular/src/app/core/seo/online-mind2web.json`;
  - versions come from `package.json`.

  **MUST NOT** type a version, a count of tools or a benchmark figure into a page by hand; tests pin several of them to their sources. The one exception: release notes may give measured times beside a rough speed-up over the previous build, rounded to a multiple of 5% ("0.47 seconds instead of 2.4, about 80% sooner"), with a note on how they were measured. Name what the user does, not the tool an agent calls. See [0049](../decisions/0049-release-notes-give-measured-times.md).
- **Staccato rhythm** for emphasis, sparingly. *"Faster. Cheaper. More accurate."*
- **Release notes may joke, in English.** A headline there may be a pun (*"Your tabs finally get closure"*). The lines below it say what changed, and the other languages get a plain headline that gives the point ("Autopilot closes tabs for you"). The name of the release stays in English everywhere. See [0077](../decisions/0077-release-note-headlines-may-joke-in-english.md).
- **Second person, active.** Speak to the user. *"Tell it what to do, and watch it browse for you."* Use **você** in Brazilian Portuguese and **Anda** in Indonesian.
- **Casing.** Sentence case for headings, buttons and labels. Uppercase is only for eyebrows, footer column titles and the `recommended` flag, always letter-spaced.
- **MUST** set product names, model names, selectors, tool calls and version strings in mono, and mark them `translate="no"`.
- **MUST NOT** use emoji.
- **Compatible apps.** On web-page surfaces the vault is the "FSB vault". **MUST** name KeePassXC and KeePass only in plain text, as the file format ("Encrypted on this device, in the KeePass format.") or as apps that open or make its files ("import a .kdbx file from KeePassXC or another KeePass app"), and let buttons name the file type ("Import .kdbx"). **MUST NOT** make either a brand of FSB's vault: no "KeePassXC vault", "powered by KeePass", "KeePass integration" or "Connect KeePassXC". See [0019](../decisions/0019-name-keepass-as-a-format.md).
- **Feedback:**
  - a toast confirms an action that leaves no visible trace (copied, saved);
  - failures go inline, next to the control that failed, and say what to do next.

Do: "It reads the actual DOM. No vision model needed." It names a concrete mechanism.
Don't: "Our innovative solution leverages cutting-edge synergies for blazing-fast performance." This is vague hype with nothing to check.

## Tokens

None. Copy rules are enforced by the i18n tooling:

- **Extension:**
  - Every UI string comes from `extension/_locales/*/messages.json` through `data-i18n` or a locale helper.
  - `scripts/verify-extension-copy.mjs` fails on uncatalogued English in the in-scope UI files.
  - Identifiers in content scripts must not look like sentences (use kebab-case), or the gate flags them.
- **Showcase:**
  - Templates carry Angular i18n markers, which `lint:i18n` checks in CI.
  - Terms that stay English are listed in [DO-NOT-TRANSLATE.md](../../showcase/angular/src/locale/DO-NOT-TRANSLATE.md).
  - Marker attributes must be valueless.

## Specimens

None. The components' usage notes carry copy examples, for example [Button](../components/core/Button.prompt.md) and [Toast](../components/feedback/Toast.prompt.md).

## Known gaps

- The control panel's `.status-toast` has error variants, against the "toasts never carry errors" rule.
- There is no written glossary for English UI terms beyond DO-NOT-TRANSLATE.md and the brand-term list in `verify-translation-quality.mjs`.

## Evidence

- [scripts/verify-extension-copy.mjs](../../scripts/verify-extension-copy.mjs) `SCOPE`
- [showcase/angular/src/locale/DO-NOT-TRANSLATE.md](../../showcase/angular/src/locale/DO-NOT-TRANSLATE.md), [I18N-BOUNDARIES.md](../../showcase/angular/src/locale/I18N-BOUNDARIES.md)
- [showcase/angular/scripts/verify-translation-quality.mjs](../../showcase/angular/scripts/verify-translation-quality.mjs) `INVARIANT_TECHNICAL_LITERALS`
- [tests/mcp-version-parity.test.js](../../tests/mcp-version-parity.test.js) (counts and versions pinned to their sources)
