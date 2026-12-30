<div dir="rtl" lang="ar">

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

**يمنح FSB for Android وكيل الذكاء الاصطناعي أدوات لاستخدام هاتف Android الموجود بجانبك.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="إصدار Android 11 أو أحدث"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="الاقتران عبر Wi-Fi أو USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="حزمة fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="التنزيلات الشهرية لحزمة fsb-mcp-server من npm"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="النجوم على GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="النسخ المتفرعة"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="المسائل"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  التطبيق وملف README هذا متوفران بـ 15 لغة.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.he.md">עברית</a> |
  <strong>العربية</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="شاشات FSB for Android، ثلاثة هواتف في كل مرة: الوكيل يعمل في الإعدادات، وعلامة التبويب «نظرة عامة»، وطلب موافقة؛ ثم «الجلسات» والمشغّل و«الحماية»؛ ثم الاقتران و«الخزنة» و«الإعدادات»." width="100%">
  </picture>
</a>

[ما هو؟](#what-is-fsb-for-android) · [ربط الوكيل](#connect-your-agent) · [التثبيت على الهاتف](#put-fsb-on-your-phone) · [هل أحتاج إلى تصحيح أخطاء USB؟](#usb-debugging) · [المهمة الأولى](#try-it-in-your-agent) · [البنية](#architecture) · [الأمان](#safety) · [الحالة](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## ما هو FSB for Android؟

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/ar/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/ar/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/ar/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/ar/android-demo-light.avif">
    <img src="../docs/assets/ar/android-demo-still-light.webp" alt="من الشاشة الرئيسية، يفتح وكيل الساعة ويبدأ مؤقتًا لعشر دقائق ثم يعود. يُظهر توهج FSB البرتقالي وشارة الحالة كل خطوة." width="220">
  </picture>
</p>

**يستخدم وكيلك هاتفك كما تستخدمه أنت: يقرأ الشاشة وينقر ويكتب ويمرّر.**

تستطيع وكلاء الذكاء الاصطناعي مثل Claude Code وCodex وCursor العمل على ملفاتك وشيفرتك، ومع [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) تعمل في متصفحك أيضًا. لكن أشياء كثيرة لا تحدث إلا في تطبيق على الهاتف. يمنح FSB for Android وكيلك هذا الهاتف، هاتفك أنت، بالتطبيقات التي سجّلت الدخول إليها. أسماء الأدوات هي نفسها كما في المتصفح، والهاتف إدخال إضافي في `list_browsers`.

**ما يمكنك إسناده إليه**

- **اختبار تطبيق.** يتنقّل الوكيل في إصدارك على هاتف حقيقي، ويملأ النماذج، ويخبرك بما تعطّل وأين.
- **أعمال لا تتم إلا في تطبيق.** يتحقق من طلب أو تذكرة أو شحنة في تطبيق ليس له موقع.
- **الانتظار.** يراقب سطرًا واحدًا على الشاشة ويمكنه إبلاغك عندما يتغيّر.
- **تسجيل الدخول.** يملأ بيانات دخول محفوظة من خزنة الهاتف ولا يرى كلمة المرور أبدًا.

**لماذا هاتفك أنت**

- **لا حاجة إلى كابل.** يقترن الهاتف عبر Wi-Fi، [بلا تصحيح أخطاء USB ولا تصحيح لاسلكي](#usb-debugging).
- **يمكنك المشاهدة والإيقاف.** يعرض الهاتف شارة حالة وتوهّجًا بينما يعمل الوكيل. المس الشاشة فيتوقف مؤقتًا.
- **أسرارك تبقى في مكانها.** لا تُرسل كلمات المرور وأرقام البطاقات المحفوظة إلى جهاز الكمبيوتر أو الوكيل أبدًا.
- **أي وكيل.** يعمل FSB مع أي تطبيق يدعم MCP، وهو معيار مفتوح تستخدمه تطبيقات الذكاء الاصطناعي للاتصال بالأدوات.

**كيف تعمل الأجزاء معًا:** التطبيق على هاتفك هو الذي يقرأ وينقر. وبرنامج صغير على جهاز الكمبيوتر، `fsb-mcp-server`، يصله بوكيلك. وهو البرنامج نفسه الذي يستخدمه FSB لمتصفحك، لذا يكفي إدخال واحد في وكيلك للاثنين.

<a id="connect-your-agent"></a>

## ربط الوكيل

تحتاج إلى Node.js 18.20 أو أحدث على جهاز الكمبيوتر الذي يعمل عليه وكيلك. إذا كان لدى وكيلك FSB للمتصفح مسبقًا، فشغّل الأمر مرة أخرى: جاء دعم الهاتف مع الإصدار 1.0.0.

<details open>
<summary><strong>اربط وكيلك بأمر واحد</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="يعرض الرسم بالتتابع أوامر التثبيت لكل من Claude Code وClaude Desktop وCursor وVS Code وAntigravity وCodex وOpenCode وCline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

أعد تشغيل Claude Code، وافتح <code dir="ltr">/mcp</code> وابحث عن `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

ابدأ جلسة Codex جديدة. افتح <code dir="ltr">/mcp</code> في واجهة سطر الأوامر وابحث عن `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

أعد تحميل Cursor وافتح أدوات MCP من إعدادات Cursor.

</details>
<details>
<summary><strong>تطبيقات أخرى</strong> · VS Code وClaude Desktop وAntigravity وOpenCode وCline وOpenClaw</summary>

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

أضف الأمر التالي إلى إعدادات التطبيق المضيف لتشغيل خادم MCP عبر stdio.

```sh
npx -y fsb-mcp-server@latest
```

**جميع التطبيقات المدعومة**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

بعد إعادة تحميل التطبيق، ابحث عن `fsb` و`pair_phone` بين أدوات MCP لديه. [إعدادات كل التطبيقات](../mcp/docs/clients.md)

<details>
<summary><strong>تشغيل الخادم من هذا المستودع</strong></summary>

الخادم موجود في `mcp`. استخدم Node.js 24. من جذر المستودع:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

ثم وجّه تطبيقك إلى `node /absolute/path/to/FSB/mcp/build/index.js` عبر stdio بدلًا من أمر `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## تثبيت FSB على هاتفك

<a id="usb-debugging"></a>

### هل أحتاج إلى تصحيح أخطاء USB أو تصحيح الأخطاء اللاسلكي؟

**لا، لا للاقتران ولا لاستخدام FSB عبر Wi-Fi.** يتواصل الهاتف وجهاز الكمبيوتر مباشرةً، لذا يمكن أن تبقى «خيارات المطوّرين» متوقفة. لا تحتاج إلى تصحيح الأخطاء إلا إذا اخترت الكابل أو ثبّتّ باستخدام `adb`:

| ما تريد فعله | تصحيح أخطاء USB | تصحيح الأخطاء اللاسلكي |
| --- | --- | --- |
| **الاقتران واستخدام FSB عبر Wi-Fi** | **غير مطلوب** | **غير مطلوب** |
| التثبيت بفتح ملف APK على الهاتف | غير مطلوب | غير مطلوب |
| التثبيت من الكمبيوتر باستخدام `adb` | أحدهما | أحدهما |
| الاقتران واستخدام FSB عبر كابل USB | مطلوب | غير مطلوب |

### التثبيت والاقتران

تحتاج إلى Android 11 أو أحدث.

**1. احصل على ملف APK.** نزّله من [صفحة الإصدارات](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). الملف موقَّع، وبعد ذلك [يحدّث FSB نفسه](docs/phone-capabilities.md#updates). ويمكنك أيضًا [بناؤه بنفسك](docs/android-distribution.md#install-without-usb-debugging).

**2. ثبّته بإحدى الطريقتين:**

- **على الهاتف، بلا تصحيح أخطاء.** افتح ملف APK على الهاتف واسمح بالتثبيت عندما يطلب Android ذلك. قد يحذّرك Google Play Protect منه، وقد يحظر في بعض البلدان تطبيقًا فُتح بهذه الطريقة. استخدم `adb` في هذه الحالة.
- **من جهاز الكمبيوتر، باستخدام `adb`.** فعّل تصحيح أخطاء USB أو تصحيح الأخطاء اللاسلكي، وصِل الهاتف، ثم شغّل:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. فعّل الخدمة.** افتح FSB على الهاتف، وانقر على **إعدادات إمكانية الوصول**، وفعّل Full Self Browsing. إذا حظر Android ذلك، فافتح أولًا **الإعدادات ← التطبيقات ← Full Self Browsing ← معلومات التطبيق ← ⋮ ← السماح بالإعدادات المقيدة**. [مساعدة Android](https://support.google.com/android/answer/12623953)

**4. اقرن الهاتف عبر Wi-Fi.** صِل الهاتف والكمبيوتر بالشبكة نفسها وأبقِ وكيلك مفتوحًا. اطلب منه إقران هاتفك، أو اعرض الرمز بنفسك:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

على الهاتف، اختر **مسح رمز QR للاقتران**، وتأكد من أن العنوان المعروض هو عنوان جهاز الكمبيوتر لديك، ثم اختر **السماح بالاقتران**. يعمل كل رمز مرة واحدة وتنتهي صلاحيته بعد 60 ثانية. يدوم الاقتران 60 يومًا، أو إلى أن تنهي الوكيل أو تزيل الاقتران.

<details>
<summary><strong>الهاتف لا يصل إلى الكمبيوتر</strong> · حل مشكلات Wi-Fi</summary>

- **الشبكة نفسها.** يجب أن يكون الجهازان عليها كلما استخدمت FSB، لا عند الاقتران فقط.
- **شبكات Wi-Fi للضيوف وللمكاتب** كثيرًا ما تعزل الأجهزة بعضها عن بعض. استخدم شبكتك الخاصة أو الكابل.
- **جدار الحماية.** اسمح لـ `node` بقبول الاتصالات على المنفذ 7227 إذا سألك جهاز الكمبيوتر.
- **VPN.** أضف <code dir="ltr">--host 192.168.1.23</code> مع عنوان Wi-Fi الخاص بجهاز الكمبيوتر لديك.
- **شبكة جديدة أو عنوان جديد.** يعثر الهاتف على الكمبيوتر من جديد بنفسه. إن لم يعثر عليه، أعد الاقتران برمز جديد.

الاتصال مشفّر، ولا يقبل الهاتف إلا الشهادة التي يحمل الرمز بصمتها. [المزيد عن الاقتران عبر Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>استخدام كابل USB</strong> · يتطلب تصحيح أخطاء USB</summary>

فعّل تصحيح أخطاء USB، وصِل الهاتف، ووافق على **السماح بتصحيح أخطاء USB**، وأضف `adb` من Android SDK Platform Tools إلى PATH. ثم شغّل:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

أو اطلب من وكيلك استدعاء `pair_phone` مع <code dir="ltr">mode: "usb"</code>. لا توجّه الهاتف بنفسك إلى المنفذ 7225 على الكمبيوتر: فهو موزّع المتصفح، ويمكن لأي تطبيق على الهاتف الوصول إليه. [تفاصيل الكابل](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## جرّبه مع وكيلك

```text
افتح الإعدادات على هاتفي وأخبرني
بإصدار Android الذي يعمل به.
```

يعثر الوكيل على الهاتف، ويفتح تطبيقًا، ويقرأ الشاشة، وينقر حسب ref. افتح كل استدعاء لترى ما يرسله. يستخدم هذا المثال Claude Code. في التطبيقين الآخرين، اجعل قيمة `client` هي `Codex` أو `Cursor`.

<details>
<summary><strong>العثور على الهاتف</strong> · <code>list_browsers</code></summary>

يظهر الهاتف بجانب متصفحاتك مع <code dir="ltr">kind: "android"</code> ومفتاح مثل `android-1a2b3c4d` والتطبيق المعروض حاليًا. لا يكون الهاتف الخيار التلقائي أبدًا، لذا يسمّيه الوكيل مرة واحدة.

```json
{}
```

</details>
<details>
<summary><strong>فتح التطبيق</strong> · <code>open_tab</code></summary>

على الهاتف، التطبيقات هي علامات التبويب. يفتح <code dir="ltr">app://</code> متبوعًا باسم حزمة تطبيقًا. ذكر <code dir="ltr">browser: "android"</code> ينقل الجلسة إلى الهاتف، وتبقى فيه الاستدعاءات اللاحقة التي لا تذكر متصفحًا.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>قراءة الشاشة</strong> · <code>get_page_snapshot</code></summary>

اللقطة هي شجرة إمكانية الوصول في الهاتف بصيغة markdown الخاصة بـ FSB. يوضع نص التطبيق بين علامات محتوى غير موثوق. باختصار:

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
<summary><strong>النقر حسب ref من اللقطة</strong> · <code>click</code></summary>

يعمل ref من اللقطة محدِّدًا للعنصر. ثم تقرأ لقطة أخرى سطر الإصدار.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### ما المهام الأخرى التي يمكن إسنادها إلى الوكيل؟

| المهمة المسندة إلى الوكيل | ما يوفّره الهاتف |
| --- | --- |
| «ابحث في الخرائط عن مقهى قريب مني.» | `search_capabilities` ثم `invoke_capability`. يطلب منك الهاتف الموافقة على كل واحدة. |
| «سجّل دخولي إلى هذا التطبيق ببياناتي المحفوظة.» | `fill_credential` مع `ref` الحقل. يملأ البيانات ما دام الهاتف غير مقفل، بلا سؤال، ولا يغادر السر الهاتف أبدًا. |
| «أخبرني عندما تتغيّر حالة هذا التوصيل.» | `trigger`، وهو مراقبة لـ ref أو معرّف مورد. يتحقق الوكيل من `get_trigger_status` لاحقًا. |
| «أرني ما فعلته على هاتفي.» | تعيد علامة التبويب «الجلسات» على الهاتف تشغيل كل جلسة، ويمكنها حفظها في معرض الصور كفيديو. يرى الوكيل `list_sessions` و`get_session_detail`. |

<details>
<summary><strong>ما يقابل أدوات المتصفح على الهاتف</strong></summary>

| المطلوب | الاستدعاء |
| --- | --- |
| فتح تطبيق | `open_tab` أو `navigate` مع <code dir="ltr">app://&lt;package&gt;</code>، أو رابط `https` |
| عرض التطبيقات المفتوحة | `list_tabs` مع <code dir="ltr">browser: "android"</code> |
| التبديل بين التطبيقات | `switch_tab` مع معرّف نافذة |
| التطبيقات الأخيرة، الشاشة الرئيسية | `press_key` مع `recents` أو `home`. يعود `close_tab` إلى الشاشة الرئيسية |
| رجوع | `go_back` |
| الضغط على عنصر تحكم باسمه | `click` مع `text` |
| الاختيار من قائمة | `select_option` |
| ضغطة مطوّلة | `right_click` |
| صفحات الإعدادات والاختصارات والمشاركة | `search_capabilities` ثم `invoke_capability` |
| رؤية بكسلات الشاشة أو عنصر واحد | `capture_screenshot` |
| إعدادات FSB نفسه على الهاتف | `settings` |

يرفض الهاتف `hover` و`execute_js` و`upload_file` و`drop_file` و`set_attribute` و`fill_sheet` و`read_sheet` و`search` و`go_forward` و`refresh` مع `TOOL_NOT_ON_PHONE`، ومعه تلميح بما يُستخدم بدلًا منها. ويرفض أيضًا مشغّل المهام (`run_task` و`stop_task` و`get_task_status`) وأداتي إعادة التشغيل. لا يُرسل أي شيء إلى الهاتف. [الهاتف كمتصفح](docs/android-distribution.md#the-phone-as-a-browser) · [الإمكانات والتشغيل](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## تحدّث إليه

يستطيع الهاتف أيضًا أن يعمل بلا أي كمبيوتر. في **الإعدادات**، ضمن **الوكيل والأمان**، شغّل **تفعيل وضع الصوت المستمر**. يعمل الصوت على الرصيد المجاني إلى أن تربط هناك حسابك الخاص على [OpenRouter](https://openrouter.ai)، وعندها يمكنك أيضًا اختيار النماذج. يظهر عندها في إشعار FSB زر على شكل موجة صوتية. اضغط عليه وقل ما تريد إنجازه. يبدأ FSB مع كلماتك الأولى، ويقبل التصحيح أثناء العمل، ويتوقف عندما تضغط زر الإيقاف في شارة الحالة أو تودّعه.

ما دام الصوت يعمل، يُرسَل ما تقوله ومحتوى الشاشات التي يعمل عليها FSB إلى OpenRouter: عبر خادم FSB مع الرصيد المجاني، ومن الهاتف مباشرة بمفتاحك الخاص. لا يحتفظ FSB بأي تسجيل أو نص لما تقوله. تسري الموافقات نفسها وقواعد التطبيقات وزر **إنهاء**، وقفل الهاتف ينهي كل شيء، وينتظر الوكيل المقترن حتى تفرغ. [كيف يعمل الصوت](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## البنية

يختار وكيلك الإجراء. ينقله خادم MCP المحلي إلى الهاتف عبر Wi-Fi أو الكابل. وعلى الهاتف، تحوّل خدمة إمكانية الوصول في FSB الشاشة إلى نص أو تنفّذ الإيماءة، وتعود النتيجة إلى المحادثة نفسها.

```mermaid
flowchart TB
    accTitle: كيف يصل FSB for Android وكيلك بهاتفك
    accDescr: يستدعي وكيل الذكاء الاصطناعي خادم fsb-mcp-server المحلي عبر stdio. يصل الخادم إلى تطبيق FSB على الهاتف عبر Wi-Fi مشفّر أو كابل USB. تقرأ خدمة إمكانية الوصول في التطبيق محتوى التطبيق المعروض على الشاشة وتعمل فيه. ويصل الخادم نفسه إلى إضافة FSB في متصفحك.
    subgraph Agent["وكيل الذكاء الاصطناعي"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · MCP"]
    end
    subgraph Computer["جهاز الكمبيوتر"]
        Server["fsb-mcp-server<br/>خادم محلي"]
        Browser["FSB<br/>الإضافة في متصفحك"]
    end
    subgraph Phone["هاتفك"]
        direction LR
        App["FSB for Android<br/>خدمة إمكانية الوصول"]
        Screen["التطبيق على الشاشة<br/>سجّلت الدخول إليه مسبقًا"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi، مشفّر"| Phone
    Server <-->|"USB · adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>داخل التطبيق</strong> · اللقطة والإجراءات والطبقة المرئية والخزنة والتسجيلات</summary>

- **اللقطة.** الشاشة كنص، سطر فيه ref من نوع `eN` لكل عنصر. تُخفى حقول كلمات المرور والرموز المستخدمة لمرة واحدة.
- **الإجراءات.** النقر والكتابة والتمرير والرجوع هي إجراءات إمكانية وصول وإيماءات.
- **الطبقة المرئية.** شارة الحالة وتوهّج الحواف وتمييز الإجراءات التي تراها بينما يعمل الوكيل.
- **الخزنة.** بيانات الدخول والبطاقات في ملف KeePass (.kdbx) واحد مشفّر، محمي برقم PIN. يرى الوكيل العناوين وأسماء المستخدمين وآخر أربعة أرقام من البطاقة، ولا يرى أبدًا كلمة مرور أو رقمًا كاملًا. [الخزنة](docs/phone-capabilities.md#the-vault)
- **التسجيلات.** تعيد علامة التبويب «الجلسات» تشغيل ما فعله الوكيل. تبقى التسجيلات على الهاتف ما لم تحفظ أحدها في معرض الصور. [تشغيل الجلسات](docs/phone-capabilities.md#session-playback)
- **الإعدادات.** المظهر، و15 لغة، ومدة الاحتفاظ، ومهلة الموافقة، ومفاتيح الخصوصية، والمزيد. [كل الإعدادات](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>تتبّع استدعاء عبر الخادم</strong> · المنافذ والجلسات وعدة وكلاء</summary>

يستخدم الخادم أربعة منافذ على جهاز الكمبيوتر:

| المنفذ | الاستخدام |
| --- | --- |
| 7225 | الموزّع الذي تتصل به إضافات المتصفح |
| 7226 | وضع HTTP |
| 7227 | الهاتف عبر Wi-Fi |
| 7228 | الهاتف عبر الكابل |

المنفذ 7227 وحده مفتوح لشبكتك. يقبل العناوين الخاصة، ولا يُفتح إلا ما دام هناك هاتف مقترن أو رمز في الانتظار. يذهب الاستدعاء الذي لا يذكر متصفحًا إلى متصفح. ذكر <code dir="ltr">browser: "android"</code> في `open_tab` أو `list_tabs` ينقل الجلسة إلى الهاتف إلى أن يُذكر متصفح من جديد. [دليل التوزيع والتثبيت](docs/android-distribution.md)

</details>

<a id="safety"></a>

## الأمان

الهاتف لك، لذا تعمل الضوابط على الهاتف، حيث لا يستطيع نموذج مخدوع أن يوافق عليها.

- **أنت توافق على ما يهم.** ينتظر الإرسال والشراء والحذف والتثبيت ومنح الأذونات وتغييرات الحساب نقرتك على الهاتف. أنت وحدك من يمكنه إلغاء ذلك، حتى للبطاقات المحفوظة: شغّل **تجاوز الأذونات** في الإعدادات. وعندها تبقى التطبيقات المضبوطة على «إيقاف» وحدها محظورة.
- **أنت تقرر لكل تطبيق.** ضمن **الحماية**، يكون كل تطبيق على «تلقائي» أو «سؤال» أو «إيقاف»، والتطبيق الذي لم تضبطه يتبع الإعداد التلقائي الذي تختاره. في البداية تكون كل التطبيقات على «تلقائي» ما عدا تطبيقات المصادقة، لذا اضبط أولًا تطبيقات البنك والبريد والرسائل على «إيقاف» أو «سؤال» إذا أردت إبعاد الوكيل عنها. وقد تظهر للوكيل إشعارات تطبيق مضبوط على «إيقاف» أو «سؤال» في لوحة الإشعارات.
- **المس لإيقافه مؤقتًا.** المس الشاشة فينتظر الوكيل إلى أن تختار **استئناف الوكيل**.
- **الإنهاء.** انقر على **إنهاء** في التطبيق أو في إشعاره، أو اضغط زر خفض الصوت ثلاث مرات بسرعة. ينهي ذلك الاقتران ويوقف الخدمة.
- **الأسرار تبقى على الهاتف.** تُملأ بيانات الدخول المحفوظة ما دام الهاتف غير مقفل، بلا سؤال. ولا تُملأ البطاقة إلا بعد موافقتك. لا يستطيع الوكيل ملء رمز يُستخدم لمرة واحدة.
- **المقفل يبقى مقفلًا.** يُرفض أي استدعاء يحتاج إلى الهاتف وهو مقفل، ويُخبَر الوكيل بالسبب. يبقى الاقتران، فيتابع الوكيل بعد أن تفتح القفل. يمكنك أن تدع FSB ينشّط الهاتف ويفتح قفله للوكيل: شغّل **السماح للوكيل بتنشيط الهاتف** في الإعدادات، وسيُطلب منك أولًا رمز PIN لشاشة القفل.
- **وكيل واحد في كل مرة،** ولا يمكنه أبدًا فتح تطبيق FSB نفسه أو النقر فيه.
- **نص الشاشة مجرد بيانات.** يصل نص التطبيقات إلى النموذج وعليه علامة تفيد بأنه غير موثوق.

[كل القواعد بالتفصيل](docs/phone-capabilities.md#your-rules-for-each-app) · [لماذا لا يتوفر على Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## بيانات الاستخدام

يرسل التطبيق التقارير المجهولة نفسها التي ترسلها إضافة FSB للمتصفح: إجمالي الرموز المميزة التقديري حسب الوكيل والنموذج، مع إجمالي الرموز المميزة لكل مهمة صوتية، وعدد الاستدعاءات الفاشلة. لا تتضمن محتوى الشاشة ولا أسماء التطبيقات ولا الطلبات ولا النص المكتوب ولا أي شيء من الخزنة، ولا تُرسل إلا أثناء اتصال وكيل، باستثناء تقرير واحد يفيد بتثبيت التطبيق. كلاهما مفعّل تلقائيًا. لإيقافهما، عطّل **إرسال بيانات استخدام مجهولة الهوية** في **الإعدادات** ضمن **الخصوصية والبيانات**. تقرأ ML Kit من Google رمز QR للاقتران والبطاقات الممسوحة على الهاتف، وقد ترسل إلى Google بيانات استخدام خاصة بها. [ما الذي يُرسل](docs/phone-capabilities.md#telemetry) · [سياسة الخصوصية](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## الحالة

الإصدار 0.1.0 هو أول إصدار من FSB for Android.

- **الخادم** يدعم الهاتف منذ `fsb-mcp-server` 1.0.0.
- **على هاتف:** استُخدم الاقتران عبر Wi-Fi وأدوات الوكيل والطبقة المرئية على هاتف Samsung واحد يعمل بنظام Android 17.
- **على محاكٍ:** فُحص هناك التصميم الجديد لشهر ديسمبر 2026 بالمظهرين الفاتح والداكن، ولم يُفحص على هاتف بعد. لقطات الشاشة أعلاه مأخوذة منه ببيانات مختلقة.
- **ما زال يحتاج إلى فحص:** للباقي اختبارات آلية، وكل فحص على جهاز لم يُجرَ بعد مدوّن في [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>البناء والاختبار من الشيفرة المصدرية</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

تحتاج اختبارات الخادم أولًا إلى `npm ci --prefix mcp`. ويشغّل بناء Android أيضًا `android/check-forbidden.mjs`، الذي يفشل عند أي إذن أو واجهة API يجب ألا يستخدمها هذا التطبيق.

</details>

<a id="guides"></a>

## الأدلة

- **الاستخدام.** [التثبيت والاقتران وحل المشكلات](docs/android-distribution.md) · [الخزنة والإعدادات والتشغيل والقواعد](docs/phone-capabilities.md) · [القيود المعروفة](docs/android-distribution.md#known-limits) · [لقطات الشاشة بالحجم الكامل](docs/assets/screenshots)
- **التطوير.** [فحوص الأجهزة](DEVICE-GAP.md) · [الخادم](../mcp/README.md) · [مصدر التصميم](design/DESIGN.md) · [نموذج صفحة المرآة](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

الأيقونات من Font Awesome Free من Fonticons, Inc.، CC BY 4.0 (https://fontawesome.com/license/free). لا يرتبط FSB رسميًا بـ KeePassXC أو KeePass.

</div>
