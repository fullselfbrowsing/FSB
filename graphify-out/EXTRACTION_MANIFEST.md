# Graphify semantic-extraction manifest

File lists for each subagent in the 2026-12-26 refresh (built at commit 0272d80d3). Each chunk went to one general-purpose subagent with the prompt template in the graphify skill's references/extraction-spec.md.

Left out of this pass: `.planning` and `android/.planning` (planning notes), `android/design` mock pages, design-system specimen pages, translated READMEs, licence texts, test fixtures, dark duplicates of screenshots, and plain icons. Where these are Markdown, their headings are still in the graph from the code pass.

## Chunk 1/18 (15 files)
```
.github/pull_request_template.md
AGENTS.md
CHANGELOG.md
CODE_OF_CONDUCT.md
CONTRIBUTING.md
DESIGN.md
GEMINI.md
README.md
Research/README.md
docs/LEGAL.md
docs/README.md
docs/claude-plugin-submission.md
docs/google-sheets-api.md
docs/mcp-custom-icons.md
docs/vault-login-types.md
```

## Chunk 2/18 (24 files)
```
design-system/decisions/0000-decision-record-template.md
design-system/decisions/0001-record-design-decisions-here.md
design-system/decisions/0002-three-palettes-one-brand-orange.md
design-system/decisions/0003-overlay-accent-ff8c00.md
design-system/decisions/0004-type-system-font-poppins-wordmark-space-mono.md
design-system/decisions/0005-font-awesome-icons-no-emoji.md
design-system/decisions/0006-overlays-in-shadow-dom-top-layer.md
design-system/decisions/0007-depth-pages-on-phones.md
design-system/decisions/0008-status-pill-replaces-progress-card.md
design-system/decisions/0009-secret-input-in-extension-frame.md
design-system/decisions/0010-mirror-tokens-until-generated.md
design-system/decisions/0011-product-dark-is-near-black.md
design-system/decisions/0012-platform-mono-for-technical-text.md
design-system/decisions/0013-name-values-before-changing-them.md
design-system/decisions/0014-product-status-colours-one-per-role.md
design-system/decisions/0015-status-colours-soften-in-dark-mode.md
design-system/decisions/0016-indigo-folds-into-brand-orange.md
design-system/decisions/0017-side-panel-uses-core-dark-surfaces.md
design-system/decisions/0018-brand-orange-transparencies-four-steps.md
design-system/decisions/0019-name-keepass-as-a-format.md
design-system/decisions/0020-vault-page-show-after-pin.md
design-system/decisions/0021-filled-secrets-hidden-by-value.md
design-system/decisions/0022-pin-digit-boxes-and-set-up-vault.md
design-system/decisions/0023-home-brand-fold-and-agents-merge.md
```

## Chunk 3/18 (24 files)
```
design-system/decisions/0024-browser-harness-copy.md
design-system/decisions/0025-readme-wordmark-and-showcase-motion.md
design-system/decisions/0026-plugin-directory-icon.md
design-system/decisions/0027-session-recordings-show-overlays.md
design-system/decisions/0028-control-panel-site-knowledge-graph.md
design-system/decisions/0029-chrome-mcp-only-until-autopilot-returns.md
design-system/decisions/0030-pill-placement.md
design-system/decisions/0031-login-fields-beyond-the-password.md
design-system/decisions/0032-brazilian-portuguese-and-indonesian.md
design-system/decisions/0033-plugin-directory-icon-is-the-rounded-app-icon.md
design-system/decisions/0034-french.md
design-system/decisions/0035-arabic.md
design-system/decisions/0036-vietnamese.md
design-system/decisions/0037-hebrew-and-right-to-left-layout.md
design-system/decisions/0038-readme-languages-rotating-screens-and-live-badges.md
design-system/decisions/0039-tested-sites.md
design-system/decisions/0040-tested-site-names.md
design-system/decisions/0041-depth-navigation-brand-fold.md
design-system/decisions/0042-readme-logo-fold.md
design-system/decisions/0043-toolbar-icon-follows-the-effective-theme.md
design-system/decisions/0044-safari-lifts-the-black-tile-where-fsb-cannot-act.md
design-system/decisions/0045-mac-app-icon-is-the-dark-logo-on-apples-tile.md
design-system/decisions/0046-safari-toolbar-icon-carries-its-colour-in-a-rim.md
design-system/decisions/0047-safari-settings-icon-uses-the-coloured-rim.md
```

## Chunk 4/18 (22 files)
```
design-system/decisions/0048-release-notes-give-rough-speed-ups.md
design-system/decisions/0049-release-notes-give-measured-times.md
design-system/decisions/0050-pill-starts-at-the-bottom-center.md
design-system/decisions/0051-autopilot-back-on-in-chrome.md
design-system/decisions/0052-composer-stays-live-during-a-pi-run.md
design-system/decisions/0053-fsb-hosted-voice-transcription.md
design-system/decisions/0054-heads-up-replaces-the-side-panel.md
design-system/decisions/0055-icon-opens-the-search-homepage.md
design-system/decisions/0056-the-autopilots-tab-comes-forward-and-glows.md
design-system/decisions/0057-the-mic-comes-back-inside-heads-up.md
design-system/decisions/0058-voice-mode-keeps-listening.md
design-system/decisions/0059-a-spoken-task-that-only-does-something-shows-no-card.md
design-system/decisions/0060-the-autopilot-closes-tabs-signs-in-and-changes-settings.md
design-system/decisions/0061-a-spoken-task-answers-in-a-few-words.md
design-system/decisions/0062-the-autopilot-waits-when-the-browser-asks.md
design-system/decisions/0063-safari-gets-the-autopilot.md
design-system/decisions/0064-the-tab-glow-is-the-sites-icon-in-orange.md
design-system/decisions/0065-an-outside-agents-tab-glows-too.md
design-system/decisions/0066-safaris-bar-gets-the-mic.md
design-system/decisions/0067-the-website-answers-questions.md
design-system/decisions/0068-the-android-app-has-a-page-and-phones-start-there.md
design-system/decisions/0069-enterprise-mode-turns-the-autopilot-off.md
```

## Chunk 5/18 (36 files)
```
design-system/README.md
design-system/components/README.md
design-system/components/brand/FsbMark.prompt.md
design-system/components/brand/VersionTag.prompt.md
design-system/components/core/Badge.prompt.md
design-system/components/core/Button.prompt.md
design-system/components/core/Card.prompt.md
design-system/components/core/SectionHeader.prompt.md
design-system/components/core/StatBlock.prompt.md
design-system/components/feedback/Toast.prompt.md
design-system/components/forms/Checkbox.prompt.md
design-system/components/forms/Field.prompt.md
design-system/components/forms/Input.prompt.md
design-system/components/forms/SearchField.prompt.md
design-system/components/forms/Select.prompt.md
design-system/components/forms/Textarea.prompt.md
design-system/components/forms/Toggle.prompt.md
design-system/components/navigation/Footer.prompt.md
design-system/components/navigation/NavBar.prompt.md
design-system/foundations/accessibility.md
design-system/foundations/brand.md
design-system/foundations/color.md
design-system/foundations/elevation.md
design-system/foundations/iconography.md
design-system/foundations/motion.md
design-system/foundations/spacing-layout.md
design-system/foundations/typography.md
design-system/foundations/voice-and-copy.md
design-system/sources.md
design-system/surfaces/control-panel.md
design-system/surfaces/heads-up.md
design-system/surfaces/onboarding.md
design-system/surfaces/overlays.md
design-system/surfaces/showcase.md
design-system/surfaces/vault.md
design-system/ui_kits/showcase/README.md
```

## Chunk 6/18 (18 files)
```
android/AGENTS.md
android/README.md
android/design/DESIGN.md
android/design/PROVENANCE.md
android/design/decisions/0002-three-palettes-one-brand-orange.md
android/design/decisions/0003-overlay-accent-ff8c00.md
android/design/decisions/0008-status-pill-replaces-progress-card.md
android/design/decisions/0011-product-dark-is-near-black.md
android/design/decisions/0012-platform-mono-for-technical-text.md
android/design/decisions/0014-product-status-colours-one-per-role.md
android/design/decisions/0015-status-colours-soften-in-dark-mode.md
android/design/decisions/0018-brand-orange-transparencies-four-steps.md
android/design/decisions/0023-home-brand-fold-and-agents-merge.md
android/docs/android-distribution.md
android/docs/phone-capabilities.md
android/docs/releasing.md
android/spike/MEASUREMENTS.md
android/spike/README.md
```

## Chunk 7/18 (1 files)
```
android/DEVICE-GAP.md
```

## Chunk 8/18 (7 files)
```
mcp/CHANGELOG.md
mcp/README.md
mcp/docs/android.md
mcp/docs/browser-tools.md
mcp/docs/clients.md
mcp/docs/releases.md
mcp/docs/runtime.md
```

## Chunk 9/18 (18 files)
```
.claude/rules/ui-styling.md
.claude/skills/fsb-design/SKILL.md
plugins/claude/README.md
plugins/claude/SECURITY.md
plugins/grok-bot/README.md
plugins/grok-bot/skills/fsb/SKILL.md
scripts/session-tokens/README.md
skills/fsb/SKILL.md
skills/fsb/USAGE.md
skills/fsb/references/capabilities-and-watchers.md
skills/fsb/references/errors.md
skills/fsb/references/multi-agent-contract.md
skills/fsb/references/setup.md
skills/fsb/references/site-traps.md
skills/fsb/references/tools.md
skills/fsb/references/vault-boundary.md
store-assets/chrome-web-store/listing-copy.md
store-assets/chrome-web-store/privacy-practices-evidence.md
```

## Chunk 10/18 (18 files)
```
mind2web/BENCHMARK-REPORT.md
mind2web/BROWSER-MANUAL-V2.md
mind2web/FINAL-REPORT.md
mind2web/FINAL-REVIEWED-REPORT.md
mind2web/PUBLIC-RELEASE.md
mind2web/README.md
mind2web/VALIDATION.md
mind2web/calibration/RESULTS.md
mind2web/config/agent-prompt.md
mind2web/config/browser-manual-v2-prompt.md
mind2web/judge/README.md
mind2web/judge/upstream/VENDORED.md
mind2web/results/benchmark-publication-20261022/METHODOLOGY.md
mind2web/results/benchmark-publication-20261022/REPORT.md
mind2web/results/final-review-20261022/REPORT.md
mind2web/results/final-reviewed-20261022/REPORT.md
mind2web/schema/README.md
mind2web/schema/VENDORED.md
```

## Chunk 11/18 (1 files)
```
extension/ui/control_panel.html
```

## Chunk 12/18 (8 files)
```
extension/README.md
extension/offscreen/lattice-host.html
extension/ui/heads-up.html
extension/ui/microphone-permission.html
extension/ui/onboarding.html
extension/ui/recording-player.html
safari/FSB/FSB/Resources/Base.lproj/Main.html
safari/README.md
```

## Chunk 13/18 (1 files)
```
showcase/angular/src/app/pages/release-notes/release-notes-page.component.html
```

## Chunk 14/18 (7 files)
```
showcase/angular/src/app/pages/privacy/privacy-history-archive.component.html
showcase/angular/src/app/pages/legal/legal-page.component.html
showcase/angular/src/app/pages/privacy/privacy-page.component.html
showcase/angular/src/app/pages/sitemaps/sitemaps-page.component.html
showcase/angular/src/app/pages/stats/stats-page.component.html
showcase/angular/src/app/pages/support/support-page.component.html
showcase/server/data/README.md
```

## Chunk 15/18 (14 files)
```
showcase/angular/src/app/pages/about/about-page.component.html
showcase/angular/src/app/pages/android/android-page.component.html
showcase/angular/src/app/pages/blog-action-receipts/blog-action-receipts-page.component.html
showcase/angular/src/app/pages/blog-claude-code-real-chrome/blog-claude-code-real-chrome-page.component.html
showcase/angular/src/app/pages/blog-fsb-is-mit/blog-fsb-is-mit-page.component.html
showcase/angular/src/app/pages/blog-grok-bot-benchmark/blog-grok-bot-benchmark-page.component.html
showcase/angular/src/app/pages/blog-webwright-real-sessions/blog-webwright-real-sessions-page.component.html
showcase/angular/src/app/pages/blog-why-fsb-runs-in-chrome/blog-why-fsb-runs-in-chrome-page.component.html
showcase/angular/src/app/pages/blog/blog-index-page.component.html
showcase/angular/src/app/pages/concierge/concierge-page.component.html
showcase/angular/src/app/pages/home/home-page.component.html
showcase/angular/src/app/pages/lattice/lattice-page.component.html
showcase/angular/src/app/pages/phantom-stream/phantom-stream-page.component.html
showcase/angular/src/app/pages/prometheus/prometheus-page.component.html
```

## Chunk 16/18 (18 files)
```
showcase/README.md
showcase/about.html
showcase/angular/prerender-routes.txt
showcase/angular/public/llms-full.txt
showcase/angular/public/llms.txt
showcase/angular/public/robots.txt
showcase/angular/scripts/llms-full.source.md
showcase/angular/scripts/llms.source.md
showcase/angular/scripts/schemas/README.md
showcase/angular/src/app/core/assistant/assistant-bar.component.html
showcase/angular/src/app/layout/brand-fold/brand-fold.component.html
showcase/angular/src/app/layout/depth/depth-end.component.html
showcase/angular/src/app/layout/depth/depth-rail.component.html
showcase/angular/src/app/layout/language-picker/language-picker.component.html
showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.html
showcase/angular/src/index.html
showcase/angular/src/locale/DO-NOT-TRANSLATE.md
showcase/angular/src/locale/I18N-BOUNDARIES.md
```

## Chunk 17/18 (14 files)
```
android/docs/assets/screenshots/acting.webp
android/docs/assets/screenshots/approval.webp
android/docs/assets/screenshots/overview.webp
android/docs/assets/screenshots/pairing.webp
android/docs/assets/screenshots/player.webp
android/docs/assets/screenshots/safeguard.webp
android/docs/assets/screenshots/sessions.webp
android/docs/assets/screenshots/settings.webp
android/docs/assets/screenshots/vault.webp
docs/assets/install-picker-light.svg
docs/assets/local-connection-light.svg
docs/assets/online-mind2web-light.svg
docs/assets/screenshots/advanced-settings.webp
docs/assets/screenshots/connect-agent.webp
```

## Chunk 18/18 (14 files)
```
docs/assets/screenshots/dashboard.webp
docs/assets/screenshots/onboarding.webp
docs/assets/screenshots/site-knowledge.webp
docs/assets/screenshots/vault.webp
extension/assets/icon128.png
extension/assets/icon16.png
extension/assets/icon48.png
extension/assets/onboarding/icon48.png
mind2web/results/benchmark-publication-20261022/charts/fsb-top-10.png
showcase/assets/android/home-light.webp
showcase/assets/android/onboarding-light.webp
showcase/assets/icon128.png
showcase/assets/icon48.png
showcase/assets/og/online-mind2web.png
```
