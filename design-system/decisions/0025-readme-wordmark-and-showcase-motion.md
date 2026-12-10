# 0025. Use the wordmark and showcase motion in the READMEs

- Status: Accepted
- Date: 2026-12-03

## Context and problem statement

Readers recognize FSB by its thin F, heavy S, and solid B. The showcase already has a client picker and a diagram of the connection to the browser.

## Considered options

The existing header combines the logo and decorative artwork. The standalone wordmark can carry the motion itself and leave space for the project badges and the install picker.

## Decision outcome

Center the monochrome FSB wordmark on a transparent background. Keep F and S still while B traces and fills once, using the home header’s stroke and fill timings. Version information lives in the release guide.

## Consequences

The install picker shares its pixel letters, timing, agent glyphs, and flags with the showcase. Readers open a client and copy its command as text. The architecture figure depicts the browser connection with outlined nodes, an orange core, and dashed connections. Both READMEs show a complete static view with reduced motion enabled.

## Evidence

[Brand rules](../foundations/brand.md) · [Showcase home](../../showcase/angular/src/app/pages/home/home-page.component.html) · [Home wordmark transition](../../showcase/angular/src/app/layout/brand-fold/brand-fold.component.scss)
