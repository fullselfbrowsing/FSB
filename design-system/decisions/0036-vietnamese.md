# 0036. Vietnamese on both surfaces

- Status: Accepted
- Date: 2026-12-09

## Context and problem statement

The Chrome extension and the showcase share one language list. Vietnamese was added for its large audience: most of its readers run Chrome in Vietnamese rather than English. It reads left to right in Latin script, so it needs no layout work. Four things still need a rule:

- **Tone placement.** Vietnamese spells some syllables two ways: hoá or hóa, tuỳ or tùy. Mixing them reads as careless, and makes search and the consistency checks see two words.
- **Normal form.** The same letter can arrive as one code point or as a base letter plus combining marks.
- **Numbers.** Vietnamese uses a decimal comma and a thousands dot.
- **Matching.** Sign-in labels have to match whether or not a site writes the marks, and đ does not decompose.

## Considered options

1. Add Vietnamese on both surfaces with Chrome's own terms and Chrome's majority tone placement, composed to NFC, with Vietnamese number format in prose.
2. Use the other tone placement (hóa, tùy), which some newer style guides prefer.
3. Keep English number format so figures match the English pages exactly.

## Decision outcome

Option 1. Use fourteen public codes, in this order, on both surfaces: `en`, `es`, `de`, `fr`, `pt-BR`, `id`, `vi`, `ru`, `he`, `ar`, `ja`, `ko`, `zh-CN`, `zh-TW`. Vietnamese follows Indonesian, so the Latin-script languages sit together.

| Public code, hreflang and HTML language | Showcase path | Chrome catalog folder | Open Graph locale | Picker label | Direction |
| --- | --- | --- | --- | --- | --- |
| `vi` | `/vi/` | `vi` | `vi_VN` | Tiếng Việt | ltr |

The in-extension and showcase resolvers route `vi` and `vi-VN` to `vi`. The server's 404 page has Vietnamese copy.

## Consequences

- **Copy.** It follows Chrome's own Vietnamese:
  - the reader is **bạn**, and labels, buttons and headings use sentence case;
  - Chrome's terms: **thẻ** (tab), **bảng điều khiển bên** (side panel), **Tiện ích**, **Cài đặt**, **ghim**, **Yêu cầu** for the Ask consent mode, and "Cho phép mỗi khi truy cập trang web" for Chrome's own permission button.
- **Tone placement.** Open oa, oe and uy syllables carry the mark on the second vowel: hoá, xoá, khoá, khoẻ, tuỳ, huỷ. Chrome's Vietnamese strings use this placement about twice as often as the other (1,070 against 526 in Chrome 148). The translation checker rejects the other placement.
- **Normal form.** Catalog text is composed to NFC when it is assembled, so search, hashes and the vault matcher all see the same bytes. Curly quotes become straight quotes, as in Chrome's Vietnamese.
- **Numbers and dates.** Prose figures use a decimal comma and a thousands dot (92,3%, 1.285). Versions, ids, code and protected tokens keep their own form. Dates read "30 tháng 11, 2026".
- **Line breaks.** Vietnamese words are syllables separated by spaces, so a display-size headline can break inside a two-syllable word. Where that happens, the catalog joins the word with a no-break space, as in "tự chủ" at the end of the onboarding headline.
- **Counts.** Vietnamese has no plural agreement, so the `count === 1` choice in the code needs no special wording: "$COUNT$ trang web" reads correctly for any number.
- **Allowlists.** A string that stays in English (FSB, "$MS$ ms", the tool calls drawn as code in [decision 0034](0034-french.md)) needs an allowlist entry, as for any language.
- **Vault.** Login-field matching already strips combining marks after NFKD, which removes every Vietnamese tone and vowel mark. It now also folds đ and Đ to d, the one Vietnamese letter that does not decompose. So "Tên đăng nhập", "TÊN ĐĂNG NHẬP" and "ten dang nhap" all match. Patterns are written in that folded form.

## Evidence

[Extension locale resolver](../../extension/utils/ui-locale.js) · [Showcase locale registry](../../showcase/angular/src/app/core/i18n/locale-constants.ts) · [Login-field labels](../../extension/content/login-fields.js) · [Login-field tests](../../tests/vault-login-fields.test.js) · [Extension locale tests](../../tests/extension-ui-locale.test.js) · [Decision 0034](0034-french.md) · [Decision 0035](0035-arabic.md).
