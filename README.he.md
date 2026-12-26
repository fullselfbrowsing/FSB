<div dir="rtl" lang="he">

<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

<h1 align="center">
  <a href="https://full-selfbrowsing.com/he">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="360" height="100">
    </picture>
  </a>
</h1>

**FSB נותן לסוכן הבינה המלאכותית שלך כלים לעבודה בדפדפן שכבר מחובר לחשבונות שלך.**

<p align="center">
  <a href="https://full-selfbrowsing.com/he"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="התוסף FSB ל־Chrome ול־Safari" width="216"></a>
  <a href="https://full-selfbrowsing.com/he/android"><img src="docs/assets/android-badge.svg" alt="FSB for Android" width="122"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="רישיון MIT" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="הציון של FSB במבחן Online-Mind2Web" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/he/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="מספר המשתמשים ב־FSB לפי דף הנתונים הציבורי"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="הורדות חודשיות של fsb-mcp-server מ־npm"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="דירוג בחנות Chrome"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="כוכבים ל־FSB ב־GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="פיצולים של המאגר FSB"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="סוגיות במאגר FSB"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  התוסף, האתר וקובץ ה־README זמינים ב־14 שפות.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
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

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com/he">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="מבט על מסכי ההיכרות, הגדרת הסוכן, לוח הבקרה, הידע על אתרים, הכספת וההגדרות של FSB." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/he/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="מפת תשע הכרטיסיות של FSB לצד סוכן שמעיין בתבניות ב־Brave" width="480"><br>
  <strong>תשעה סוכנים בתשע כרטיסיות עם FSB</strong> (1:30)
</a>
<!-- featured-video:end -->

<!-- android-screens:start -->
<p align="center">
  <br>
  <a href="https://full-selfbrowsing.com/he/android#setup"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-setup-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-setup-light.avif">
    <img src="docs/assets/android-setup-still-light.webp" alt="ההגדרה הראשונית של FSB: מפעילים את FSB בהגדרות Android, סורקים את הקוד מהסוכן, מאשרים את ההתאמה, וזהו." width="220" hspace="8"></picture></a>
  <a href="https://full-selfbrowsing.com/he/android"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-demo-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-demo-light.avif">
    <img src="docs/assets/android-demo-still-light.webp" alt="ממסך הבית, סוכן פותח את השעון, מפעיל טיימר של עשר דקות וחוזר למסך הבית. הזוהר הכתום ותווית הסטטוס של FSB מראים כל שלב." width="220" hspace="8"></picture></a>
  <br>
  הסוכן שלכם מקיש ומקליד באפליקציות שלכם. געו במסך והוא עוצר.<br>
  <a href="https://full-selfbrowsing.com/he/android"><strong>הורדת אפליקציית Android</strong></a>
</p>
<!-- android-screens:end -->

[חנות Chrome](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [מהו FSB?](#what-is-fsb) · [חיבור הסוכן](#connect-your-agent) · [למה FSB?](#why-fsb) · [משימה ראשונה](#try-it-in-your-agent) · [FSB for Android](#fsb-for-android) · [ארכיטקטורה](#architecture) · [מבחן ביצועים](#benchmark) · [בלוג](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## מהו FSB?

**פעולה שאפשר לבצע בדפדפן שלך, גם הסוכן יכול לבצע עבורך.**

סוכנים כמו Claude Code, Codex ו־Cursor יודעים לעבוד עם קבצים, קוד ושירותים שיש להם מחבר מתאים. לרוב האתרים אין מחבר כזה. לפורטלים של ספקים, לממשקי ניהול, למערכות פניות, לסביבות בדיקה ולמחירון של המתחרה מגיעים בדרך כלל בעזרת דפדפן וחשבון משתמש. FSB מאפשר לסוכן לעבוד בחלון Chrome שלך, עם החשבונות שכבר התחברת אליהם.

**מה אפשר לעשות עם FSB?**

- **בדיקות קבלה ואבטחת איכות.** הסוכן עובר בסביבת הבדיקה את אותו מסלול שעובר משתמש. הוא נכנס לחשבון, ממלא טפסים ומדווח מה השתבש ובאיזה שלב.
- **מחקר מתחרים.** הסוכן עובר על אתרי המתחרים, המחירונים ויומני השינויים שלהם ומרכז את הממצאים בהשוואה אחת.
- **פניות והזמנות.** הסוכן בודק פניות תמיכה, הזמנות ובקשות בפורטלים שאין להם API, או ממתין בדף עד לשינוי הסטטוס.
- **ביטול הרשמות.** הסוכן עובר על דיוורים, תקופות ניסיון ומינויים ומבטל את אלה שבחרת להפסיק.
- **קניות.** הסוכן מוצא את המוצר, משווה בין מוכרים, ממלא את הסל ומזין פרטי משלוח. הזנת פרטי הכרטיס השמור מחייבת אישור שלך. ביצוע ההזמנה הוא פעולה נפרדת.
- **משימות שגרתיות בדפדפן.** הסוכן מעתיק נתונים בין גיליון אלקטרוני לטופס מקוון, מעלה קבצים ומעדכן אותה הגדרה בכמה לוחות בקרה.

**למה להשתמש בדפדפן שלך?**

- **פרטי הכניסה נשארים מוגנים.** הסוכן עובד באתרים שכבר התחברת אליהם. כשאתר מבקש להזדהות, FSB מזין את הפרטים מהכספת והסיסמה נשארת מחוץ לשיחה.
- **אפשר לראות מה קורה.** הסוכן עובד בלשוניות משלו. בזמן פעולה מופיע תג על הדף.
- **בחירת הסוכן בידיך.** FSB עובד עם Claude Code, Codex, Cursor, VS Code וכל יישום שתומך ב־MCP, התקן הפתוח שמאפשר ליישומי בינה מלאכותית להתחבר לכלים.

**איך זה עובד יחד.** התוסף FSB קורא את הדף ומבצע לחיצות בדפדפן. תוכנית מקומית בשם `fsb-mcp-server` מחברת את התוסף לסוכן. פקודה אחת מספיקה להגדרה. אותה תוכנית מחברת גם את [טלפון ה־Android שלכם](#fsb-for-android), ולכן רשומה אחת בסוכן משרתת את שניהם.

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## חיבור הסוכן שלך

יש להתקין את [FSB מחנות Chrome](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) בפרופיל שבו הסוכן אמור לעבוד ולהשאיר חלון דפדפן רגיל פתוח. באותו מחשב דרושים Node.js 18.20+ עם `npx` וגרסת שולחן העבודה של Chromium 116+.

<!-- install-picker:start -->
<details open>
<summary><strong>פקודה אחת לחיבור הסוכן שלך</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="ההנפשה מציגה בזו אחר זו את פקודות ההתקנה עבור Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode ו-Cline.">
  </picture>
</summary>

[צפייה בהדרכת הגדרה של 36 שניות](https://full-selfbrowsing.com/he/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

הפעילו מחדש את Claude Code, פתחו את `/mcp` וחפשו את `fsb`. אפשר גם להתקין את [התוסף Full Self Browsing](https://github.com/fullselfbrowsing/fsb-claude-plugin) באמצעות `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. הוא מוסיף את המיומנות של FSB עם גרסה קבועה של השרת. יש לבחור באחת משתי שיטות ההתקנה.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

פתחו הפעלה חדשה של Codex. בממשק שורת הפקודה, פתחו את `/mcp` וחפשו את `fsb`.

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
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

לאחר טעינה מחדש של הלקוח, חפשו את `fsb` ואת `open_tab` בכלי ה־MCP שלו. המודל שכבר מחובר ללקוח יכול עכשיו לקרוא דפים ולפעול בדפדפן. [הגדרות לכל הלקוחות](mcp/docs/clients.md) · [הסוכנים הנתמכים](https://full-selfbrowsing.com/he/#works-with)

<a id="why-fsb"></a>

## למה FSB?

פתרונות אחרים מפעילים דפדפן חדש בלי החשבונות הפתוחים שלך, או מתחברים ל־Chrome דרך יציאת ניפוי השגיאות שלו ולשם כך דורשים להפעיל אותו מחדש במצב מיוחד. בטבלה אפשר להשוות בין השיטות.

<!-- browser-access:start -->

| | ארגז חול או headless | חיבור דרך CDP | **תוסף FSB** |
| --- | --- | --- | --- |
| התחברויות | נקי כברירת מחדל | סשנים בפרופיל ניפוי הבאגים | **ההתחברויות הקיימות ב-Chrome** |
| הגדרה | הפעלת דפדפן או הקשר | הפעלת Chrome עם ניפוי באגים מרחוק | **הוספת התוסף לפרופיל שלך** |
| נראות | צילומי מסך, עקבות ריצה או חלון גלוי | חלון הדפדפן של ניפוי הבאגים או יומני הלקוח | **תג לקוח בדף** |
| בידוד סוכנים | הקשרי דפדפן נפרדים | הלקוח מנהל הקשרים או כרטיסיות | **כרטיסיות נפרדות לכל סוכן** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> דוח השינויים של FSB היווה השראה לקבלות הפעולה של Gregory Shevchenko. הניסוי המבוקר שלו ב-MCP לדפדפן מראה איך פלט יציב יכול לעזור לשמירת הנחיות במטמון.
>
> [מה חוקר עצמאי למד מקבלות הפעולה של FSB](https://full-selfbrowsing.com/he/blog/action-receipts)

<!-- research-callout:end -->

> השתמשתי בו למחקר, למילוי טפסים ולכמה משימות שחוזרות על עצמן, והוא כבר חסך לי הרבה זמן.
>
> [ביקורת בחנות Chrome](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot השווה את FSB לדפדפן שלו, הפועל לפי צילומי מסך, על אותן משימות ופרסם את התוצאות. [לקריאת ההשוואה](https://full-selfbrowsing.com/he/blog/grok-bot-benchmark) · [למה FSB פועל בתוך Chrome שלך](https://full-selfbrowsing.com/he/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## משימה ראשונה עם הסוכן

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

הסוכן צריך לקרוא מהדף כותרת וכתובת יעד של קישור. אפשר להרחיב כל קריאה כדי לראות מאיפה מגיע כל פרט.

<details>
<summary><strong>פתיחת לשונית למשימה</strong> · <code>open_tab</code></summary>

הסוכן פותח את [דף המידע של FSB](https://full-selfbrowsing.com/he/about). הדפדפן מחזיר מזהה לשונית שישמש לשתי הקריאות. בדוגמה מופיע Codex. עבור Claude Code יש לציין `Claude`, ועבור Cursor יש לציין `Cursor`.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>קריאת כותרת הסרטון</strong> · <code>get_text</code></summary>

השתמשו ב־`get_dom_snapshot` כדי לאתר בדף את הכתבה עם סרטון ההדגמה ואז קראו את הכותרת שלה. בשתי הדוגמאות יש להחליף את `42` במזהה הלשונית שהחזירה `open_tab`. הכותרת היא **Nine agents in nine tabs with FSB**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>הצגת הקישור לצפייה</strong> · <code>get_attribute</code></summary>

בדף מופיע הקישור **Watch on YouTube**. קריאת המאפיין `href` מחזירה את אותה כתובת שהייתה נפתחת בלחיצה על הקישור ב־Chrome. [לצפייה בסרטון](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### מה עוד אפשר לבקש מהסוכן?

| משימה לסוכן | מה FSB מספק |
| --- | --- |
| ״הצג את הסוגיות שהוקצו לי בלוח הזה ואת הקישורים אליהן.״ | מבנה הדף בלשונית המחוברת לחשבון, יעדי הקישורים והטקסט. |
| ״עקוב אחרי הבנייה הזו עד שהמצב שלה ישתנה.״ | מעקב אחר רכיב המצב. הסוכן יכול להמתין לאירוע או לחזור לבדוק בהמשך. |
| ״מצא את הפעולות שזמינות ביישום הזה.״ | שמות הפעולות, הפרמטרים שלהן ובדיקה אם אפשר להפעיל אותן באתר הנוכחי. |
| ״הצג את השלבים בהרצה ההיא בדפדפן.״ | היסטוריית הפעולות ונתוני ההפעלה החוזרת הזמינים להפעלה הזו. |
| ״מצא במפות בית קפה קרוב אליי.״ | חיפוש מוכן במפות, ב[טלפון ה־Android שלכם](#fsb-for-android). הטלפון מבקש קודם את אישורכם. |

לקוחות MCP יכולים לקרוא את הזיכרון השמור דרך `fsb://memory`. המשאב השמור `fsb://site-guides` מחזיר כעת ערך null בשדה המדריך. [כלי דפדפן, משאבים והנחיות](mcp/docs/browser-tools.md)

<a id="fsb-for-android"></a>

## FSB for Android

**הסוכן משתמש בטלפון כמו שאתם משתמשים בו: קורא את המסך, מקיש, מקליד וגולל.**

הרבה דברים קורים רק באפליקציה בטלפון. [FSB for Android](android/README.he.md) נותן לסוכן את הטלפון הזה, הטלפון שלכם, עם האפליקציות שכבר התחברתם אליהן. שמות הכלים זהים לאלה שבדפדפן, והטלפון הוא עוד רשומה ב־`list_browsers`.

**מה אפשר למסור לו**

- **בדיקת אפליקציה.** הסוכן עובר על הגרסה שלכם בטלפון אמיתי, ממלא את הטפסים ומדווח מה נשבר והיכן.
- **סידורים שקיימים רק באפליקציה.** הוא בודק הזמנה, פנייה או משלוח באפליקציה שאין לה אתר.
- **המתנה.** הוא עוקב אחרי שורה אחת במסך ויכול לדווח כשהיא משתנה.
- **התחברות.** הוא ממלא פרטי כניסה שמורים מהכספת שבטלפון, ואף פעם לא רואה את הסיסמה.

**למה דווקא הטלפון שלכם**

- **אין צורך בכבל.** ההתאמה נעשית דרך Wi-Fi, [בלי ניפוי באגים ב־USB ובלי ניפוי באגים אלחוטי](android/README.he.md#usb-debugging).
- **אפשר לראות ולעצור.** הטלפון מציג תווית מצב וזוהר בשוליים בזמן שהסוכן עובד. נגיעה במסך משהה אותו.
- **הסודות נשארים במקומם.** סיסמאות ומספרי כרטיסים שמורים אף פעם לא נשלחים למחשב או לסוכן.

אחרי שהטלפון מותאם, נסו את זה:

```text
On my phone, open Settings and tell
me which Android version it runs.
```

<details>
<summary><strong>התקנת FSB בטלפון</strong> · Android 11 ומעלה</summary>

<!-- android-setup:start -->

1. **התקנה** · [הורדת אפליקציית Android](https://full-selfbrowsing.com/he/android#download)<br>פתחו את הקובץ ואשרו את ההתקנה. ייתכן ש-Google Play Protect תציג אזהרה קודם.
2. **הפעלה**<br>ב-FSB, הקישו על <strong>בואו נתחיל</strong> ואז על <strong>פתיחת ההגדרות</strong>. הפעילו את <strong>Full Self Browsing</strong>.<br>**‏Android חוסמת?** ב-FSB, פתחו את <strong>פרטי האפליקציה</strong>, הקישו על <strong>⋮</strong> ובחרו <strong>אישור הגדרות מוגבלות</strong>. אחר כך נסו שוב. <a href="https://support.google.com/android/answer/12623953">העזרה של Android</a>
3. **[הוספת FSB לסוכן שלכם](#connect-your-agent)**
4. **התאמה**<br>באותה רשת Wi-Fi, אמרו לסוכן <strong>"תתאים את FSB בטלפון שלי"</strong>. ב-FSB, הקישו על <strong>סריקת קוד</strong> ואז על <strong>אישור ההתאמה</strong>.

<!-- android-setup:end -->

[דרכים נוספות להתקנה ולהתאמה](android/README.he.md#put-fsb-on-your-phone)

</details>
<details>
<summary><strong>אתם מחליטים</strong> · אישורים, כללים לאפליקציות ועצירה</summary>

הטלפון שלכם, ולכן ההגנות פועלות בטלפון, במקום שבו מודל שהוטעה לא יכול לאשר אותן.

- **אתם מאשרים את מה שחשוב.** שליחות, רכישות, מחיקות, התקנות, מתן הרשאות ושינויים בחשבון מחכים להקשה שלכם בטלפון.
- **אתם מחליטים לכל אפליקציה.** תחת **הגנה**, כל אפליקציה מוגדרת אוטומטי, לשאול או כבוי, ואפליקציה שלא הגדרתם פועלת לפי ברירת המחדל שבחרתם. בהתחלה כל האפליקציות מוגדרות אוטומטי חוץ מאפליקציות אימות, לכן אם אתם רוצים להשאיר את הבנק, הדואר וההודעות מחוץ לתחום, הגדירו אותם קודם ככבוי או לשאול. אפליקציה שהוגדרה כבוי או לשאול עדיין יכולה להציג לסוכן את ההתראות שלה בלוח ההתראות.
- **עצירה.** הקישו על **עצירה** באפליקציה או בהתראה שלה, או לחצו שלוש פעמים מהר על החלשת עוצמת הקול. הפעולה מסיימת את ההתאמה ומכבה את השירות.
- **נעול זה נעול.** קריאה שצריכה את הטלפון בזמן שהוא נעול נדחית, והסוכן מקבל את הסיבה. אפשר לתת ל־FSB להעיר את הטלפון ולבטל את הנעילה עבורו: הפעילו את **לאפשר לסוכן להעיר את הטלפון** בהגדרות, ותתבקשו קודם להזין את קוד ה־PIN של מסך הנעילה.

[כל הכללים בפירוט](android/docs/phone-capabilities.md#your-rules-for-each-app)

</details>

הטלפון יכול לעבוד גם בלי שום מחשב. ב**הגדרות** האפליקציה, הפעילו את **הפעלת מצב קולי רציף**, הקישו על כפתור גל הקול בהתראה של FSB ואמרו מה אתם רוצים שייעשה. כל עוד הקול פועל, מה שאתם אומרים ותוכן המסכים ש־FSB עובד בהם נשלחים אל OpenRouter: בתקופת הניסיון החינמית דרך השרת של FSB, ועם המפתח שלכם ישירות מהטלפון.

[המדריך המלא ל־FSB for Android](android/README.he.md) · [איך הקול עובד](android/README.he.md#voice)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## ארכיטקטורה

הסוכן בוחר פעולה. שרת ה־MCP המקומי מעביר אותה לתוסף FSB בדפדפן. תהליך הרקע של התוסף שולח פעולות בדף לסקריפט התוכן בלשונית המשימה. בטלפון Android מותאם, שהשרת מגיע אליו דרך Wi-Fi או הכבל, שירות הנגישות של FSB הופך את המסך לטקסט או מבצע את המחווה. טקסט מהדף, קישורים ותוצאות הפעולות חוזרים לאותה שיחה.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: איך FSB מחבר את הסוכן לדפדפן ולטלפון שלך
    accDescr: סוכן הבינה המלאכותית פונה לשרת fsb-mcp-server המקומי באמצעות stdio או Streamable HTTP. השרת מתקשר עם תהליך הרקע של התוסף דרך WebSocket ב־localhost. התהליך מעביר פעולות בדף לסקריפט התוכן בלשונית המשימה, שבה החשבונות שלך כבר מחוברים. אותו שרת מגיע לאפליקציית FSB בטלפון Android דרך Wi-Fi מוצפן או כבל USB, ושירות הנגישות של האפליקציה קורא ופועל באפליקציה שעל המסך.
    subgraph Agent["סוכן הבינה המלאכותית שלך"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · כל לקוח MCP"]
    end
    subgraph Phone["הטלפון שלך"]
        App["FSB for Android<br/>שירות נגישות"]
        Screen["האפליקציה שעל המסך<br/>שכבר התחברת אליה"]
        App <--> Screen
    end
    subgraph Computer["המחשב שלך"]
        Server["fsb-mcp-server<br/>שרת MCP מקומי"]
        subgraph Browser["הדפדפן שלך"]
            Worker["תוסף FSB<br/>תהליך רקע"]
            Script["סקריפט תוכן"]
            Page["לשונית המשימה<br/>האתרים שכבר התחברת אליהם"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio או Streamable HTTP"| Server
    Server <-->|"WebSocket ב־localhost"| Worker
    Server <-->|"Wi-Fi או USB"| App
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker,App fsb
```

[פירוט מבנה הגשר](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>בתוך התוסף</strong> · תהליך הרקע, סקריפטים בדפים וספקי מודלים</summary>

```mermaid
flowchart TB
    accTitle: FSB runtime architecture
    accDescr: The bar on the page and the control panel share the background worker. It connects to the model provider, content scripts, memory and MCP bridge. Content scripts reach the page DOM and AI clients use the bridge.
    UI["Bar on the page / Control panel"] --> BG["MV3 background worker"]
    BG --> AI["Universal provider"]
    BG <--> CS["Content scripts"]
    BG <--> MEM[("Memory + analytics")]
    BG <--> MCP["MCP bridge"]
    AI --> APIs["xAI / Gemini / OpenAI<br/>Anthropic / OpenRouter / Local"]
    CS <--> PAGE["Web page DOM"]
    MCP <--> CLIENTS["Claude Code / Codex / Cursor<br/>VS Code / Other clients"]
    classDef worker fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class BG worker
```

הסרגל בדף ולוח הבקרה מתקשרים עם אותו תהליך רקע. קריאות MCP ישירות משתמשות במודל של הלקוח. למשימה שלמה, `run_task` מבקש מספק המודל שהוגדר בתוסף לתכנן ולבצע אותה. ב־Chrome, הסמל בסרגל הכלים פותח סרגל בדף עבור הטייס האוטומטי המובנה, שפועל על לולאת סוכן שנכתבה מחדש ([החלטה 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)). הטייס האוטומטי כלול החל מגרסה 1.1.0, וגרסה 1.0.0 פועלת ב־Chrome באמצעות MCP בלבד. ב־Safari יש אותו סרגל, עם ספק API כמנוע ([החלטה 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)); `run_task` אינו זמין שם. ב־Safari הכלי `upload_file` עדיין לא זמין ומחזיר `no_granted_folders`, לכן בקש מהמשתמש לצרף את הקובץ, או השתמש ב־`drop_file` לתוכן טקסט ([מגבלה ידועה](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). לוח הבקרה שומר בין הרצות את היסטוריית ההפעלות, הזיכרון ותרשים האתרים שנבדקו. [מדריך התוסף](extension/README.md)

</details>
<details>
<summary><strong>מעקב אחר קריאה דרך הגשר</strong> · תקשורת, פרופילים ולשוניות</summary>

לקוח stdio מפעיל את `fsb-mcp-server` כתהליך מקומי. לקוח Streamable HTTP פונה לנקודת הקצה `/mcp` של השירות המקומי. התוסף מתחבר לגשר WebSocket. הכלי `open_tab` מחזיר מזהה לשונית לקריאות ולפעולות הבאות, כך שכל סוכן יכול לעבוד בלשונית משלו. כדי לסגור את הלשונית הפעילה באמצעות `close_tab` יש להעביר `allow_active: true`. בגרסאות שתומכות בניתוב בין דפדפנים, `list_browsers` מאפשר לבחור פרופיל מחובר לפני פתיחת הלשונית.

הריצו `npx -y fsb-mcp-server@latest doctor` כדי לראות איזה דפדפן מחובר, או `npx -y fsb-mcp-server@latest status --watch` כדי לעקוב אחר חיבורים בזמן אמת. [תקשורת ואבחון](mcp/docs/runtime.md) · [ניהול דפדפנים ולשוניות](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [תאימות בין גרסאות](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## מבחן ביצועים

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="שיעורי הצלחה במבחן Online-Mind2Web. העמודה הכתומה מייצגת את FSB. בדוח מופיעות תוצאות המשימות ושיטת ההערכה." width="100%">
  </picture>
</a>

<details>
<summary><strong>השוואת ציונים בטבלה</strong></summary>

<!-- benchmark-table:start -->

בהרצה שנבדקה באמצעות בינה מלאכותית השלים FSB בהצלחה **277 מתוך 300 משימות (92.3%)**. שאר הציונים לקוחים מטבלת הדירוג שפורסמה.

| סוכן | שיעור הצלחה ממוצע |
| --- | ---: |
| Hark | 97.7% |
| Navigator (n1.5) | 97.3% |
| ACT-2 | 92.7% |
| **FSB** | **92.3%** |
| Navigator (n1-preview) | 78.7% |
| Google Computer Use | 69.0% |
| Operator | 61.3% |
| ACT-1 (Aug 2025) | 57.3% |
| Claude Computer Use | 56.3% |
| ACT-1 (Jul 2025) | 45.7% |

<!-- benchmark-table:end -->

</details>

[איך ניתן הציון למשימות הדפדפן](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [מדריך למבחן והתוצאות](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## מהבלוג

<!-- blog-posts:start -->

- **[FSB ברישיון MIT](https://full-selfbrowsing.com/he/blog/fsb-is-mit)**<br>תוסף ה-Chrome, שרת ה-MCP ואתר התצוגה חזרו לרישיון MIT. הנה מה שאפשר לעשות עם הקוד ואיך לעדכן הפניות ישנות.
- **[תנו ל-Claude Code את ה-Chrome האמיתי שלכם](https://full-selfbrowsing.com/he/blog/claude-code-real-chrome)**<br>חברו את Claude Code לפרופיל ה-Chrome שכבר משמש אתכם. התקינו את FSB, רשמו את שרת ה-MCP לדפדפן ונסו את תהליך העבודה הראשון שלכם בחשבון מחובר.
- **[מה חוקר עצמאי למד מקבלות הפעולה של FSB](https://full-selfbrowsing.com/he/blog/action-receipts)**<br>דוח השינויים של FSB היווה השראה לקבלות הפעולה של Gregory Shevchenko. הניסוי המבוקר שלו ב-MCP לדפדפן מראה איך פלט יציב יכול לעזור לשמירת הנחיות במטמון.
- **[Webwright והטיעון בעד סשנים אמיתיים](https://full-selfbrowsing.com/he/blog/webwright-real-sessions)**<br>Webwright של Microsoft הופך עבודה בדפדפן לסקריפטים לשימוש חוזר. FSB מחבר לקוח MCP לפרופיל ה-Chrome הקיים שלך. כל גישה שומרת סוג אחר של מצב.
- **[למה FSB רץ בתוך ה-Chrome שלך](https://full-selfbrowsing.com/he/blog/why-fsb-runs-in-chrome)**<br>FSB עובד דרך תוסף Chrome בפרופיל הדפדפן הקיים שלך. ראו איך זה בהשוואה לדפדפני headless ולחיבור דרך CDP, ומה עושה כל הרשאה של התוסף.
- **[Grok Bot השווה את FSB לדפדפן שלו במבחן ביצועים](https://full-selfbrowsing.com/he/blog/grok-bot-benchmark)**<br>Grok Bot השווה את FSB לדפדפן מבוסס צילומי המסך שלו על אותן משימות. הסיכום שפורסם מציג תוצאות כוללות ותוצאות לפי קטגוריה, תוצאות של משימות נבחרות והסתייגויות.

<!-- blog-posts:end -->

[כל הרשומות](https://full-selfbrowsing.com/he/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## מדריכים

- **עבודה בדפדפן.** הכירו את [יכולות היישומים](mcp/docs/browser-tools.md#capabilities-2), [משאבי MCP](mcp/docs/browser-tools.md#resources-and-prompts), [הכספת](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) ואפשרות [הצפייה החוזרת בהפעלה](mcp/docs/browser-tools.md#observability-and-replay-7).
- **עבודה בטלפון.** [FSB for Android](android/README.he.md) · [התקנה, התאמה ופתרון בעיות](android/docs/android-distribution.md) · [כספת, הגדרות, ניגון וכללים](android/docs/phone-capabilities.md)
- **צפייה בהדגמה.** [צילומי מסך בגודל מלא](docs/assets/screenshots/) · [סרטון הדגמה](https://www.youtube.com/watch?v=osNHSquClo0) · [נתוני שימוש בזמן אמת](https://full-selfbrowsing.com/he/stats)
- **פיתוח עם FSB.** [מיומנות לסוכן](skills/fsb/USAGE.md) · [מפתח התיעוד](docs/README.md) · [הנחיות לתורמים](CONTRIBUTING.md) · [הערות גרסה](CHANGELOG.md) · [רישיון MIT](LICENSE)

---

**הצטרפות לקהילה** · [דיונים ב־GitHub](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

ל־FSB אין זיקה רשמית ל־KeePassXC או ל־KeePass.

<p dir="ltr" lang="en">The Android robot is reproduced or modified from work created and shared by Google and used according to terms described in the <a href="https://creativecommons.org/licenses/by/3.0/">Creative Commons 3.0 Attribution License</a>.</p>

</div>
