<div dir="rtl" lang="he">

<div align="center">

<h1 align="center">
  <a href="https://full-selfbrowsing.com">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="200" height="100">
    </picture>
  </a>
</h1>

**עם FSB for Android, סוכן הבינה המלאכותית שלך מקבל כלים להפעלת טלפון ה־Android שלידך.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 ומעלה"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="התאמה דרך Wi-Fi או USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="החבילה fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="הורדות חודשיות של fsb-mcp-server מ־npm"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="כוכבים ב־GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="פיצולים"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="סוגיות"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  האפליקציה וקובץ ה־README זמינים ב־15 שפות.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <a href="README.ru.md">Русский</a> |
  <strong>עברית</strong> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.zh-TW.md">繁體中文</a>
</p>
<!-- readme-languages:end -->

<a id="screenshots"></a>
<a href="docs/assets/screenshots">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="מסכי FSB for Android, שלושה טלפונים בכל פעם: הסוכן עובד בהגדרות, הכרטיסייה סקירה ובקשת אישור; אחר כך סשנים, הנגן והגנה; אחר כך ההתאמה, הכספת וההגדרות." width="100%">
  </picture>
</a>

[מה זה?](#what-is-fsb-for-android) · [חיבור הסוכן](#connect-your-agent) · [התקנה בטלפון](#put-fsb-on-your-phone) · [צריך ניפוי באגים ב־USB?](#usb-debugging) · [משימה ראשונה](#try-it-in-your-agent) · [ארכיטקטורה](#architecture) · [בטיחות](#safety) · [מצב הפרויקט](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## מהו FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/he/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/he/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/he/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/he/android-demo-light.avif">
    <img src="../docs/assets/he/android-demo-still-light.webp" alt="ממסך הבית, סוכן פותח את השעון, מפעיל טיימר של עשר דקות וחוזר למסך הבית. הזוהר הכתום ותווית הסטטוס של FSB מראים כל שלב." width="220">
  </picture>
</p>

**הסוכן משתמש בטלפון כמו שאתם משתמשים בו: קורא את המסך, מקיש, מקליד וגולל.**

סוכני בינה מלאכותית כמו Claude Code, Codex ו־Cursor יודעים לעבוד עם הקבצים והקוד שלכם, ועם [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) גם בדפדפן. אבל הרבה דברים קורים רק באפליקציה בטלפון. FSB for Android נותן לסוכן את הטלפון הזה, הטלפון שלכם, עם האפליקציות שכבר התחברתם אליהן. שמות הכלים זהים לאלה שבדפדפן, והטלפון הוא עוד רשומה ב־`list_browsers`.

**מה אפשר למסור לו**

- **בדיקת אפליקציה.** הסוכן עובר על הגרסה שלכם בטלפון אמיתי, ממלא את הטפסים ומדווח מה נשבר והיכן.
- **סידורים שקיימים רק באפליקציה.** הוא בודק הזמנה, פנייה או משלוח באפליקציה שאין לה אתר.
- **המתנה.** הוא עוקב אחרי שורה אחת במסך ויכול לדווח כשהיא משתנה.
- **התחברות.** הוא ממלא פרטי כניסה שמורים מהכספת שבטלפון, ואף פעם לא רואה את הסיסמה.

**למה דווקא הטלפון שלכם**

- **אין צורך בכבל.** ההתאמה נעשית דרך Wi-Fi, [בלי ניפוי באגים ב־USB ובלי ניפוי באגים אלחוטי](#usb-debugging).
- **אפשר לראות ולעצור.** הטלפון מציג תווית מצב וזוהר בשוליים בזמן שהסוכן עובד. נגיעה במסך משהה אותו.
- **הסודות נשארים במקומם.** סיסמאות ומספרי כרטיסים שמורים אף פעם לא נשלחים למחשב או לסוכן.
- **כל סוכן.** FSB עובד עם כל יישום שתומך ב־MCP, התקן הפתוח שמאפשר ליישומי בינה מלאכותית להתחבר לכלים.

**איך הכול מתחבר:** האפליקציה בטלפון קוראת את המסך ומקישה. תוכנה קטנה במחשב, `fsb-mcp-server`, מחברת אותה לסוכן. זו אותה תוכנה ש־FSB משתמש בה עבור הדפדפן, ולכן רשומה אחת בסוכן משרתת את שניהם.

<a id="connect-your-agent"></a>

## חיבור הסוכן שלך

במחשב שבו הסוכן רץ צריך Node.js בגרסה 18.20 ומעלה. אם לסוכן כבר יש FSB עבור הדפדפן, הריצו את הפקודה שוב: התמיכה בטלפון הגיעה בגרסה 1.0.0.

<details open>
<summary><strong>פקודה אחת לחיבור הסוכן שלך</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="ההנפשה מציגה בזו אחר זו את פקודות ההתקנה עבור Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode ו-Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

הפעילו מחדש את Claude Code, פתחו את <code dir="ltr">/mcp</code> וחפשו את `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

פתחו הפעלה חדשה של Codex. בממשק שורת הפקודה, פתחו את <code dir="ltr">/mcp</code> וחפשו את `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

טענו מחדש את Cursor ופתחו את כלי ה־MCP בהגדרות של Cursor.

</details>
<details>
<summary><strong>לקוחות נוספים</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline ו־OpenClaw</summary>

**Claude Desktop**

```sh
npx -y fsb-mcp-server@latest install --claude-desktop
```

**VS Code**

```sh
npx -y fsb-mcp-server@latest install --vscode
```

**Antigravity**

```sh
npx -y fsb-mcp-server@latest install --antigravity
```

**OpenCode**

```sh
npx -y fsb-mcp-server@latest install --opencode
```

**Cline**

```sh
npx -y fsb-mcp-server@latest install --cline
```

**OpenClaw**

בהגדרות היישום המארח, הוסיפו את הפקודה הבאה להפעלת שרת MCP באמצעות stdio.

```sh
npx -y fsb-mcp-server@latest
```

**כל הלקוחות הנתמכים**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

אחרי שהלקוח נטען מחדש, חפשו את `fsb` ואת `pair_phone` בין כלי ה־MCP שלו. [הגדרות לכל הלקוחות](../mcp/docs/clients.md)

<details>
<summary><strong>הרצת השרת מהמאגר הזה</strong></summary>

השרת נמצא ב־`mcp`. השתמשו ב־Node.js 24. מתיקיית השורש של המאגר:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

אחר כך הפנו את הלקוח אל `node /absolute/path/to/FSB/mcp/build/index.js` דרך stdio, במקום הפקודה `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## התקנת FSB בטלפון

<a id="usb-debugging"></a>

### האם צריך ניפוי באגים ב־USB או ניפוי באגים אלחוטי?

**לא, לא להתאמה ולא לשימוש ב־FSB דרך Wi-Fi.** הטלפון והמחשב מתקשרים ישירות, ולכן אפשר להשאיר את האפשרויות למפתחים כבויות. ניפוי באגים נחוץ רק אם בחרתם בכבל, או אם מתקינים באמצעות `adb`:

| מה רוצים לעשות | ניפוי באגים ב־USB | ניפוי באגים אלחוטי |
| --- | --- | --- |
| **התאמה ושימוש ב־FSB דרך Wi-Fi** | **לא נדרש** | **לא נדרש** |
| התקנה בפתיחת קובץ ה־APK בטלפון | לא נדרש | לא נדרש |
| התקנה מהמחשב באמצעות `adb` | אחד מהשניים | אחד מהשניים |
| התאמה ושימוש ב־FSB דרך כבל USB | נדרש | לא נדרש |

### התקנה והתאמה

דרוש Android 11 ומעלה.

**1. השיגו את קובץ ה־APK.** הורידו אותו מ[דף הגרסאות](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). הוא חתום, ומכאן ואילך FSB [מתעדכן בעצמו](docs/phone-capabilities.md#updates). אפשר גם [לבנות אותו בעצמכם](docs/android-distribution.md#install-without-usb-debugging).

**2. התקינו באחת משתי הדרכים:**

- **בטלפון, בלי ניפוי באגים.** פתחו את קובץ ה־APK בטלפון ואשרו את ההתקנה כש־Android מבקש. Google Play Protect עשוי להציג אזהרה, ובמדינות מסוימות הוא עלול לחסום אפליקציה שנפתחה כך. במקרה כזה השתמשו ב־`adb`.
- **מהמחשב, באמצעות `adb`.** הפעילו ניפוי באגים ב־USB או ניפוי באגים אלחוטי, חברו את הטלפון והריצו:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. הפעילו את השירות.** פתחו את FSB בטלפון, הקישו על **הגדרות נגישות** והפעילו את Full Self Browsing. אם Android חוסם זאת, פתחו קודם **הגדרות ← אפליקציות ← Full Self Browsing ← פרטי האפליקציה ← ⋮ ← אישור הגדרות מוגבלות**. [עזרה של Android](https://support.google.com/android/answer/12623953)

**4. בצעו התאמה דרך Wi-Fi.** חברו את הטלפון והמחשב לאותה רשת והשאירו את הסוכן פתוח. בקשו ממנו להתאים את הטלפון, או הציגו את הקוד בעצמכם:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

בטלפון, בחרו **סריקת QR להתאמה**, ודאו שהכתובת המוצגת היא של המחשב שלכם, ואז בחרו **אישור ההתאמה**. כל קוד תקף לפעם אחת ופג אחרי 60 שניות. ההתאמה נשמרת 60 יום, או עד שתעצרו את הסוכן או תסירו אותה.

<details>
<summary><strong>הטלפון לא מגיע אל המחשב</strong> · פתרון בעיות Wi-Fi</summary>

- **אותה רשת.** שניהם צריכים להיות בה בכל פעם שמשתמשים ב־FSB, לא רק בזמן ההתאמה.
- **רשתות Wi-Fi של אורחים ושל משרדים** מפרידות לעיתים קרובות בין מכשירים. השתמשו ברשת שלכם או בכבל.
- **חומת אש.** אם המחשב שואל, אפשרו ל־`node` לקבל חיבורים ביציאה 7227.
- **VPN.** הוסיפו <code dir="ltr">--host 192.168.1.23</code>, עם כתובת ה־Wi-Fi של המחשב שלכם.
- **רשת חדשה או כתובת חדשה.** הטלפון מוצא את המחשב שוב בעצמו. אם לא, בצעו התאמה מחדש עם קוד חדש.

החיבור מוצפן, והטלפון מקבל רק את האישור שטביעת האצבע שלו נמצאת בקוד. [עוד על התאמה דרך Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>שימוש בכבל USB</strong> · דורש ניפוי באגים ב־USB</summary>

הפעילו ניפוי באגים ב־USB, חברו את הטלפון, אשרו את הבקשה **לאשר ניפוי באגים ב־USB**, והוסיפו ל־PATH את `adb` מתוך Android SDK Platform Tools. אחר כך הריצו:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

אפשר גם לבקש מהסוכן לקרוא ל־`pair_phone` עם <code dir="ltr">mode: "usb"</code>. אל תפנו את הטלפון ידנית ליציאה 7225 במחשב: זה הרכז של הדפדפן, וכל אפליקציה בטלפון תוכל להגיע אליו. [פרטים על הכבל](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## משימה ראשונה עם הסוכן

```text
פתח את ההגדרות בטלפון שלי ותגיד
לי איזו גרסת Android מותקנת בו.
```

הסוכן מוצא את הטלפון, פותח אפליקציה, קורא את המסך ומקיש לפי ref. פתחו כל קריאה כדי לראות מה היא שולחת. הדוגמה הזו משתמשת ב־Claude Code. ביישומים האחרים, הגדירו ב־`client` את `Codex` או `Cursor`.

<details>
<summary><strong>מציאת הטלפון</strong> · <code>list_browsers</code></summary>

הטלפון מופיע לצד הדפדפנים עם <code dir="ltr">kind: "android"</code>, מפתח כמו `android-1a2b3c4d` והאפליקציה שבחזית. הוא אף פעם לא ברירת המחדל, ולכן הסוכן מציין אותו פעם אחת.

```json
{}
```

</details>
<details>
<summary><strong>פתיחת האפליקציה</strong> · <code>open_tab</code></summary>

בטלפון, אפליקציות הן לשוניות. <code dir="ltr">app://</code> ושם חבילה פותחים אפליקציה. ציון <code dir="ltr">browser: "android"</code> מעביר את הסשן לטלפון, והקריאות הבאות שלא מציינות דפדפן נשארות שם.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>קריאת המסך</strong> · <code>get_page_snapshot</code></summary>

התמונה המבנית היא עץ הנגישות של הטלפון בתחביר ה־markdown של FSB. הטקסט מהאפליקציה עטוף בסימוני תוכן לא מהימן. בקיצור:

```markdown
<<untrusted-content>># Settings
> App: com.android.settings (Settings) | Activity: .FrameLayout | Scroll: scrollable | Keyboard: hidden | Viewport: unknown | Focus: none

## Main Content
`e4` button "Connections"
`e18` button "About phone"
<</untrusted-content>>
```

</details>
<details>
<summary><strong>הקשה לפי ref מהתמונה</strong> · <code>click</code></summary>

הערך ref מהתמונה המבנית משמש כסלקטור. תמונה נוספת קוראת את שורת הגרסה.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### מה עוד אפשר לבקש מהסוכן?

| המשימה לסוכן | מה הטלפון מספק |
| --- | --- |
| ״מצא במפות בית קפה קרוב אליי.״ | `search_capabilities`, ואז `invoke_capability`. הטלפון מבקש מכם לאשר כל אחת. |
| ״חבר אותי לאפליקציה הזו עם פרטי הכניסה השמורים שלי.״ | `fill_credential` עם ה־`ref` של השדה. המילוי נעשה כשהטלפון לא נעול, בלי לשאול, והסוד אף פעם לא יוצא מהטלפון. |
| ״עדכן אותי כשסטטוס המשלוח הזה משתנה.״ | `trigger`, מעקב אחרי ref או מזהה משאב. הסוכן בודק את `get_trigger_status` מאוחר יותר. |
| ״הראה לי מה עשית בטלפון שלי.״ | הכרטיסייה סשנים בטלפון מנגנת כל סשן ויכולה לשמור אותו בגלריה כסרטון. הסוכן רואה את `list_sessions` ואת `get_session_detail`. |

<details>
<summary><strong>מה עושים כלי הדפדפן בטלפון</strong></summary>

| מה רוצים | הקריאה |
| --- | --- |
| לפתוח אפליקציה | `open_tab` או `navigate` עם <code dir="ltr">app://&lt;package&gt;</code>, או קישור `https` |
| לראות אפליקציות פתוחות | `list_tabs` עם <code dir="ltr">browser: "android"</code> |
| לעבור בין אפליקציות | `switch_tab` עם מזהה חלון |
| אפליקציות אחרונות, מסך הבית | `press_key` עם `recents` או `home`. `close_tab` חוזר למסך הבית |
| חזרה | `go_back` |
| ללחוץ על פקד לפי שמו | `click` עם `text` |
| לבחור מתוך רשימה | `select_option` |
| לחיצה ארוכה | `right_click` |
| דפי הגדרות, קיצורי דרך, שיתוף | `search_capabilities`, ואז `invoke_capability` |
| לראות את הפיקסלים של המסך או של רכיב אחד | `capture_screenshot` |
| ההגדרות של FSB עצמו בטלפון | `settings` |

הטלפון דוחה את `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` ו־`refresh` עם `TOOL_NOT_ON_PHONE`, ועם רמז שאומר במה להשתמש במקום. הוא דוחה גם את מריץ המשימות (`run_task`, `stop_task`, `get_task_status`) ואת שני כלי ההפעלה החוזרת. שום דבר לא נשלח לטלפון. [הטלפון כדפדפן](docs/android-distribution.md#the-phone-as-a-browser) · [יכולות וניגון](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## מדברים איתו

הטלפון יכול לעבוד גם בלי שום מחשב. ב**הגדרות**, תחת **סוכן ובטיחות**, הפעילו את **הפעלת מצב קולי רציף**. הוא פועל עם הקרדיט החינמי עד שתחברו שם את חשבון [OpenRouter](https://openrouter.ai) שלכם, ואז תוכלו גם לבחור את המודלים. בהתראה של FSB יופיע כפתור של גל קול. הקישו עליו ואמרו מה אתם רוצים שייעשה. FSB מתחיל כבר במילים הראשונות, מקבל תיקונים תוך כדי עבודה, ומפסיק כשמקישים על כפתור העצירה שבתווית המצב או כשנפרדים ממנו לשלום.

כל עוד הקול פועל, מה שאתם אומרים ותוכן המסכים ש־FSB עובד בהם נשלחים אל OpenRouter: עם הקרדיט החינמי דרך השרת של FSB, ועם המפתח שלכם ישירות מהטלפון. FSB לא שומר הקלטה או תמלול של דבריכם. אותם אישורים, כללי האפליקציות וה**עצירה** חלים גם כאן, נעילת הטלפון מסיימת הכול, והסוכן המותאם ממתין עד שתסיימו. [איך הקול עובד](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## ארכיטקטורה

הסוכן בוחר את הפעולה. שרת ה־MCP המקומי מעביר אותה לטלפון דרך Wi-Fi או הכבל. בטלפון, שירות הנגישות של FSB הופך את המסך לטקסט או מבצע את המחווה, והתוצאה חוזרת לאותה שיחה.

```mermaid
flowchart TB
    accTitle: איך FSB for Android מחבר את הסוכן לטלפון
    accDescr: סוכן הבינה המלאכותית קורא ל־fsb-mcp-server המקומי דרך stdio. השרת מגיע לאפליקציית FSB בטלפון דרך Wi-Fi מוצפן או כבל USB. שירות הנגישות של האפליקציה קורא ופועל באפליקציה שעל המסך. אותו שרת מגיע לתוסף FSB בדפדפן.
    subgraph Agent["סוכן הבינה המלאכותית שלך"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · MCP"]
    end
    subgraph Computer["המחשב שלך"]
        Server["fsb-mcp-server<br/>שרת מקומי"]
        Browser["FSB<br/>התוסף בדפדפן שלך"]
    end
    subgraph Phone["הטלפון שלך"]
        direction LR
        App["FSB for Android<br/>שירות נגישות"]
        Screen["האפליקציה שעל המסך<br/>שכבר התחברת אליה"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, מוצפן"| Phone
    Server <-->|"USB · adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>בתוך האפליקציה</strong> · תמונה מבנית, פעולות, שכבת תצוגה, כספת והקלטות</summary>

- **תמונה מבנית.** המסך כטקסט, שורה עם ref מסוג `eN` לכל רכיב. שדות סיסמה וקודים חד־פעמיים מוסתרים.
- **פעולות.** הקשות, הקלדה, גלילה וחזרה הן פעולות נגישות ומחוות.
- **שכבת תצוגה.** תווית המצב, הזוהר בשוליים והדגשת הפעולות שרואים בזמן שהסוכן עובד.
- **כספת.** פרטי כניסה וכרטיסים בקובץ KeePass (.kdbx) מוצפן אחד, מאחורי קוד PIN. הסוכן רואה כותרות, שמות משתמש וארבע ספרות אחרונות של כרטיס, ואף פעם לא סיסמה או מספר מלא. [הכספת](docs/phone-capabilities.md#the-vault)
- **הקלטות.** הכרטיסייה סשנים מנגנת את מה שהסוכן עשה. ההקלטות נשארות בטלפון, אלא אם שומרים אחת מהן בגלריה. [ניגון סשנים](docs/phone-capabilities.md#session-playback)
- **הגדרות.** ערכת נושא, 15 שפות, משך שמירה, זמן לאישור, מתגי פרטיות ועוד. [כל ההגדרות](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>מעקב אחרי קריאה דרך השרת</strong> · יציאות, סשנים וכמה סוכנים</summary>

השרת משתמש בארבע יציאות במחשב:

| יציאה | שימוש |
| --- | --- |
| 7225 | הרכז שתוספי הדפדפן מתחברים אליו |
| 7226 | מצב HTTP |
| 7227 | הטלפון דרך Wi-Fi |
| 7228 | הטלפון דרך הכבל |

רק 7227 פתוחה לרשת שלכם. היא מקבלת כתובות פרטיות, ופתוחה רק כל עוד טלפון מותאם או קוד ממתין לסריקה. קריאה שלא מציינת דפדפן מגיעה לדפדפן. ציון <code dir="ltr">browser: "android"</code> ב־`open_tab` או ב־`list_tabs` מעביר את הסשן לטלפון עד שמציינים שוב דפדפן. [מדריך הפצה והתקנה](docs/android-distribution.md)

</details>

<a id="safety"></a>

## בטיחות

הטלפון שלכם, ולכן ההגנות פועלות בטלפון, במקום שבו מודל שהוטעה לא יכול לאשר אותן.

- **אתם מאשרים את מה שחשוב.** שליחות, רכישות, מחיקות, התקנות, מתן הרשאות ושינויים בחשבון מחכים להקשה שלכם בטלפון. רק אתם יכולים לוותר על זה, גם עבור כרטיסים שמורים: הפעילו את **עקיפת הרשאות** בהגדרות. אז רק אפליקציות שהוגדרו כבוי נשארות חסומות.
- **אתם מחליטים לכל אפליקציה.** תחת **הגנה**, כל אפליקציה מוגדרת אוטומטי, לשאול או כבוי, ואפליקציה שלא הגדרתם פועלת לפי ברירת המחדל שבחרתם. בהתחלה כל האפליקציות מוגדרות אוטומטי חוץ מאפליקציות אימות, לכן אם אתם רוצים להשאיר את הבנק, הדואר וההודעות מחוץ לתחום, הגדירו אותם קודם ככבוי או לשאול. אפליקציה שהוגדרה כבוי או לשאול עדיין יכולה להציג לסוכן את ההתראות שלה בלוח ההתראות.
- **נגיעה משהה.** געו במסך והסוכן ימתין עד שתבחרו **המשך הסוכן**.
- **עצירה.** הקישו על **עצירה** באפליקציה או בהתראה שלה, או לחצו שלוש פעמים מהר על החלשת עוצמת הקול. הפעולה מסיימת את ההתאמה ומכבה את השירות.
- **הסודות נשארים בטלפון.** פרטי כניסה שמורים מתמלאים כשהטלפון לא נעול, בלי לשאול. כרטיס מתמלא רק אחרי שאישרתם. הסוכן לא יכול למלא קוד חד־פעמי.
- **נעול זה נעול.** קריאה שצריכה את הטלפון בזמן שהוא נעול נדחית, והסוכן מקבל את הסיבה. ההתאמה נשארת, ולכן הוא ממשיך אחרי שתבטלו את הנעילה. אפשר לתת ל-FSB להעיר את הטלפון ולבטל את הנעילה עבורו: הפעילו את **לאפשר לסוכן להעיר את הטלפון** בהגדרות, ותתבקשו קודם להזין את קוד ה-PIN של מסך הנעילה.
- **סוכן אחד בכל פעם,** והוא אף פעם לא יכול לפתוח את אפליקציית FSB עצמה או להקיש בה.
- **הטקסט במסך הוא נתונים.** טקסט מאפליקציות מגיע למודל כשהוא מסומן כלא מהימן.

[כל הכללים בפירוט](docs/phone-capabilities.md#your-rules-for-each-app) · [למה האפליקציה לא ב־Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## טלמטריה

האפליקציה שולחת אותם דוחות אנונימיים כמו תוסף הדפדפן של FSB: סך הטוקנים המשוער לפי סוכן ומודל, בתוספת סך הטוקנים של כל משימה קולית, ומספר הקריאות שנכשלו. אין בהם תוכן מסך, שמות אפליקציות, הנחיות, טקסט שהוקלד או משהו מהכספת, והם נשלחים רק כשסוכן מחובר, מלבד דוח אחד על כך שהאפליקציה הותקנה. שניהם פועלים כברירת מחדל. כדי להפסיק, כבו את **שליחת נתוני שימוש אנונימיים** תחת **הגדרות**, בדף **פרטיות ונתונים**. ML Kit של Google קורא בטלפון את קוד ה־QR ואת הכרטיסים הסרוקים, ועשוי לשלוח ל־Google נתוני שימוש משלו. [מה נשלח](docs/phone-capabilities.md#telemetry) · [מדיניות הפרטיות](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## מצב הפרויקט

גרסה 0.1.0 היא הגרסה הראשונה של FSB for Android.

- **השרת** תומך בטלפונים מאז `fsb-mcp-server` 1.0.0.
- **בטלפון:** ההתאמה דרך Wi-Fi, הכלים של הסוכן ושכבת התצוגה היו בשימוש בטלפון Samsung אחד עם Android 17.
- **באמולטור:** העיצוב החדש מדצמבר 2026 נבדק שם, בבהיר ובכהה, ועדיין לא בטלפון. צילומי המסך למעלה נלקחו ממנו, עם נתונים בדויים.
- **מה עוד צריך לבדוק:** לשאר יש בדיקות אוטומטיות, וכל בדיקה במכשיר שעדיין לא נעשתה רשומה ב־[`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>בנייה ובדיקה מקוד המקור</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

בדיקות השרת דורשות קודם `npm ci --prefix mcp`. הבנייה ל־Android מריצה גם את `android/check-forbidden.mjs`, שנכשל על כל הרשאה או API שאסור לאפליקציה הזו להשתמש בהם.

</details>

<a id="guides"></a>

## מדריכים

- **שימוש.** [התקנה, התאמה ופתרון בעיות](docs/android-distribution.md) · [כספת, הגדרות, ניגון וכללים](docs/phone-capabilities.md) · [מגבלות ידועות](docs/android-distribution.md#known-limits) · [צילומי מסך בגודל מלא](docs/assets/screenshots)
- **פיתוח.** [בדיקות במכשיר](DEVICE-GAP.md) · [השרת](../mcp/README.md) · [מקור העיצוב](design/DESIGN.md) · [אב־טיפוס של דף המראה](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

הסמלים מתוך Font Awesome Free מאת Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). ל־FSB אין זיקה רשמית ל־KeePassXC או ל־KeePass.

</div>
