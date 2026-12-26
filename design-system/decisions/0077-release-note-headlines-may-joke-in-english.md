# 0077. Release-note headlines may joke in English

- Status: Accepted
- Date: 2026-12-26

## Context and problem statement

The owner named version 1.1.0 "Autopilot Returns" and asked for release notes that are funny, puns included: "Your tabs finally get closure", "Faster, leaner, and that's no token gesture". The [copy rules](../foundations/voice-and-copy.md) ask for short, certain claims with something behind them, and say nothing about humour. The page comes in 14 languages, and a pun in one of them rarely has a twin in another.

## Considered options

1. Puns in the English headlines, plain headlines in the other 13 languages.
2. Plain headlines in every language, as on the 1.0.0 page.
3. A new pun for every language.

## Decision outcome

Option 1. The release gets the voice the owner asked for, and nobody has to read a joke that got lost in translation.

- **Only the release notes joke.** Every other page, the extension and the store texts keep their tone.
- **The joke is the headline.** The lines below it say what changed, so whoever skips the joke misses nothing.
- **A translated headline gives the point, not the words.** "Your tabs finally get closure" is "Autopilot closes tabs for you" everywhere else.
- **Names stay in English in every language:** the release's own, and those of products such as Heads up, Pi and Skydive.
- **Figures follow [0049](0049-release-notes-give-measured-times.md)**, joke or no joke.

## Consequences

The English headlines and the translated ones differ on purpose, so comparing them word for word finds a difference that is not a mistake. A new release-notes headline needs two versions: the English one, and the plain sentence the translations start from.

## Evidence

- `showcase/angular/src/app/pages/release-notes/release-notes-page.component.html`: the 1.1.0 sections.
- `showcase/angular/src/locale/messages.*.xlf`: the units `releaseNotes.v110.*`.
- [DO-NOT-TRANSLATE.md](../../showcase/angular/src/locale/DO-NOT-TRANSLATE.md): the names that stay in English.
- Pull request [#228](https://github.com/fullselfbrowsing/FSB/pull/228), which ships 1.1.0.
