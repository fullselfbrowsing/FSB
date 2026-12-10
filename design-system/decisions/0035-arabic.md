# 0035. Arabic on both surfaces

- Status: Accepted
- Date: 2026-12-09

## Context and problem statement

The Chrome extension and the showcase share one language list. Arabic was the largest language still missing from it. It reads right to left like Hebrew, so it can reuse the right-to-left layout from [decision 0033](0033-hebrew-and-right-to-left-layout.md). Three things differ from Hebrew:

- Arabic has six plural forms.
- It has its own punctuation (، ؛ ؟) and two digit systems.
- On macOS, monospace fonts hand Arabic letters to a monospaced Arabic face. That face draws them stretched apart, and FSB sets eyebrows, chips and labels in monospace.

## Considered options

1. Add Modern Standard Arabic on both surfaces, resolve every regional Arabic tag to it, use Western digits, and give Arabic letters in monospace text a proportional system font.
2. Use a regional variety (Egyptian or Gulf) or Eastern Arabic digits (٠١٢٣).
3. Keep the platform mono stack unchanged for Arabic.

## Decision outcome

Use thirteen public codes, in this order, on both surfaces: `en`, `es`, `de`, `fr`, `pt-BR`, `id`, `ru`, `he`, `ar`, `ja`, `ko`, `zh-CN`, `zh-TW`. Arabic follows Hebrew, so the right-to-left languages sit together.

| Public code, hreflang and HTML language | Showcase path | Chrome catalog folder | Open Graph locale | Picker label | Direction |
| --- | --- | --- | --- | --- | --- |
| `ar` | `/ar/` | `ar` | `ar_AR` | العربية | rtl |

The in-extension and showcase resolvers route `ar` and every regional tag (`ar-EG`, `ar-SA`, `ar-AE`, `ar-MA` and so on) to `ar`. The extension's `RTL_LOCALES` and the server's 404 page now list `ar` beside `he`. Angular writes `<html lang="ar" dir="rtl">` from the locale data.

## Consequences

- **Copy.** It is Modern Standard Arabic and follows Chrome's own Arabic:
  - Buttons, menu items and headings use the verbal noun (حفظ, إلغاء), and instructions use the imperative (انقر, اختر).
  - Chrome's terms are used: **علامة التبويب**, **اللوحة الجانبية**, **الإضافات**, **الإعدادات**, **تثبيت** for pinning, and **الطلب** for the Ask consent mode.
  - Brand names never take ال. Before a Latin word or token, a one-letter prefix is written with a tatweel and a space (لـ FSB).
- **Punctuation and digits.**
  - Arabic sentences use ، ؛ ؟. The translation tooling converts a Latin `,` `;` `?` that ends an Arabic clause, but leaves code, URLs and placeholders alone.
  - Digits are Western (0–9) with a "." decimal point, which is what `Intl` gives for `ar` in Chrome and Node.
  - Quotes are straight double quotes, as in Chrome's Arabic.
  - Bidi control characters are banned. Chrome's own strings start with one, but FSB pages set `dir`.
- **Counts.** The code picks a message by `count === 1` alone, which cannot express six forms. Arabic count messages therefore use label wording that reads correctly for any number ("المواقع: 5").
- **Monospace text.**
  - Each surface defines a local-only face, `'FSB Arabic'`. Its sources are system Arabic fonts (Geeza Pro, Segoe UI, Noto Sans Arabic), it has a regular and a bold face, and its `unicode-range` is Arabic only.
  - Under `:root:lang(ar)` the face leads the mono token: `--font-mono` on the showcase and onboarding, `--fsb-font-mono` on the product surfaces. Arabic letters render proportionally while Latin code keeps the platform mono stack of [decision 0012](0012-platform-mono-for-technical-text.md).
  - The face downloads nothing, so the showcase's `font-src` policy is untouched. Other languages compute the same values as before.
  - The twins are in `design-system/tokens/fonts.css` and `product-surface.css`.
- **Overlays on other sites keep the plain mono stack.** A face declared inside a shadow root does not apply, and declaring one on the host page would reach into it. Short mono labels in the status pill and vault prompts may still render in the stretched Arabic face on macOS.
- **Allowlists.** Arabic shares almost no words with English. A string that stays in English (FSB, "$MS$ ms", CVC) needs an allowlist entry, as for any language. The tool calls drawn as code in the release-note illustrations (`click e7`, `tool_use · click`) keep FSB's tool names, as [decision 0034](0034-french.md) set out, so they carry `byLocale.ar` entries.
- **Vault.** Login-field matching folds Arabic before it compares:
  - it drops vowel and hamza marks and tatweel;
  - it reads ة as ه and ى as ي.

  So "البريد الإلكتروني", "البريد الالكتروني" and a vowelled "الرَّقم السِّرّي" all match. The patterns are written in that folded form.

## Evidence

[Extension locale resolver](../../extension/utils/ui-locale.js) · [Showcase locale registry](../../showcase/angular/src/app/core/i18n/locale-constants.ts) · [Showcase styles](../../showcase/angular/src/styles.scss) · [Product core tokens](../../extension/shared/fsb-ui-core.css) · [Login-field labels](../../extension/content/login-fields.js) · [Extension locale tests](../../tests/extension-ui-locale.test.js) · [Decision 0033](0033-hebrew-and-right-to-left-layout.md) · [Decision 0034](0034-french.md).
