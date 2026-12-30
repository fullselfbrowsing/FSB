# 0083. Norwegian Bokmål on every surface

- Status: Accepted
- Date: 2026-12-28

## Context and problem statement

The extension, the website, the Android app and the READMEs share one language list. Norwegian joins it as the fifteenth language. It reads left to right in Latin script, so it needs no layout work. Five things need a rule:

- **Which Norwegian.** Norwegian has two written forms, Bokmål (`nb`) and Nynorsk (`nn`), and an older code for both (`no`). Browsers and phones send all three.
- **Which words.** Bokmål allows many spellings side by side: siden or sida, fram or frem, link or lenke. Mixing them reads as careless.
- **Letters.** `å` loses its ring when marks are stripped, but `ø` and `æ` do not decompose, so sign-in labels with them would not match.
- **Relative times.** The narrow style that Heads up uses for recent tasks prints "3 hours ago" as a bare "-3 t".
- **Numbers.** Norwegian uses a decimal comma and a space between thousands.

## Considered options

1. Bokmål on every surface at once, with Chrome's and Android's own terms, and `no` and `nn` sent to it.
2. Bokmål in the extension and on the website first, the Android app and the READMEs later, as Vietnamese landed ([0036](0036-vietnamese.md)).
3. Both written forms, each with a catalog of its own.

## Decision outcome

Option 1. Most Norwegians write Bokmål, and Chrome has no Nynorsk interface. The order on every surface is `en`, `es`, `de`, `fr`, `nb`, `pt-BR`, `id`, `vi`, `ru`, `he`, `ar`, `ja`, `ko`, `zh-CN`, `zh-TW`: Norwegian follows French, so the Latin-script languages stay together.

| Public code, hreflang and HTML language | Showcase path | Chrome catalog folder | Android folder | Open Graph locale | Picker label | Direction |
| --- | --- | --- | --- | --- | --- | --- |
| `nb` | `/nb/` | `nb` | `values-nb` | `nb_NO` | Norsk bokmål | ltr |

The catalog folder is `nb` and never `no`: Chrome looks up `nb`. The resolvers of the extension, the website's server and the Android app send `no` and `nn`, with or without a region, to `nb`. Danish and Swedish stay in English.

## Consequences

The copy rules come from Chrome's own Norwegian strings and from Språkrådet:

| Rule | Norwegian |
| --- | --- |
| Address and case | **du**, with the possessive after the noun ("nettleseren din"). Sentence case. Months and languages in lower case |
| Forms | The moderate ones, as in Chrome: siden, språket, frem, hvis, bare. **Link**, not lenke. **AI**, not KI. Imperatives without an accent |
| Compounds | One word. A hyphen after an abbreviation or a name: API-nøkkel, AI-agent, Heads up-linjen |
| Quotes and dashes | « » and a short dash. Never an em dash |
| Figures | 92,3 % and 13 328, both with a no-break space. Dates read "28. desember 2026". Dollar prices stay $0.18 in the extension and on the website; Android formats its own |
| Platform labels | Chrome's and Android's own words, such as «Tillat begrensede innstillinger» |

- **Terms.** Vault is **Hvelv**, a session an **økt**, a prompt an **instruks**, Safeguard **Beskyttelse** and Complimentary Credits **Gratiskreditt**. Off, Ask and Auto are **Av**, **Spør** and **Automatisk**. Playing a recording is **avspilling**; running its steps again is **ny kjøring**, so the two cannot be mistaken for each other. Heads up keeps its name.
- **Release notes.** The puns of 1.1.0 stay English only ([0077](0077-release-note-headlines-may-joke-in-english.md)). Norwegian says what each note is about. Notes on shipped releases keep the "fourteen languages" they shipped with.
- **Vault.** Login-field matching folds `ø` to `o` and `æ` to `ae`, beside the `đ` of [0036](0036-vietnamese.md), and patterns are written in that folded form. The date hint `ÅÅÅÅ` counts as a year. Two kinds of words are left out: `kodeord`, which is Danish for a password, and "siffer" with a number, which would break up a code box that is split into digits. `postnummer` skips labels that also offer an email address, because German parcel sites ask for "E-Mail oder Postnummer".
- **One-time codes.** `engangskode` and `engangspassord` are one-time codes, so a saved password is not offered to such a box.
- **Voice.** A thank-you or an okay in Norwegian does not start a task. "Nei", "stopp" and "ha det" do reach the agent, because they can be meant for it.
- **Recent tasks.** When the narrow style prints a bare minus, Heads up uses the short one: "for 3 t siden". French and Russian gain the same.
- **Android.** Android never matches a phone that is set to Nynorsk alone to `values-nb`. Such a phone shows English until its owner picks Norsk bokmål in FSB's settings.
- **Review.** Fresh readers read every text, and buttons, consent, vault, privacy and legal texts were translated back to English by readers who had not seen the source. No native speaker has read them.

## Evidence

[Extension locale resolver](../../extension/utils/ui-locale.js) · [Showcase locale registry](../../showcase/angular/src/app/core/i18n/locale-constants.ts) · [Server locale resolver](../../showcase/server/src/middleware/accept-language.js) · [Android languages](../../android/app/src/main/java/com/fullselfbrowsing/phone/shell/Languages.kt) · [Login-field labels](../../extension/content/login-fields.js) · [Login-field tests](../../tests/vault-login-fields.test.js) · [Heads up](../../extension/ui/heads-up.js) · [Decision 0036](0036-vietnamese.md).
