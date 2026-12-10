<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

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

**FSB даёт вашему AI-агенту инструменты для работы в браузере, где вы уже вошли в свои аккаунты.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="https://img.shields.io/badge/Web_Store-Install-0078D4?style=for-the-badge" alt="Установить из Chrome Web Store" width="136"></a>
  <a href="extension/manifest.json"><img src="https://img.shields.io/badge/Extension-Chrome-34A853?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="Манифест расширения Chrome" width="160"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="Лицензия MIT" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="Результат FSB в Online-Mind2Web" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/ru/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users%20(365d)&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="Пользователи FSB за последние 365 дней по данным страницы публичной статистики"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Загрузки fsb-mcp-server из npm за месяц"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Рейтинг в Chrome Web Store"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Звёзды FSB на GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Форки"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/commits"><img src="https://img.shields.io/github/last-commit/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Last%20Commit" alt="Последний коммит"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <strong>Русский</strong> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.zh-TW.md">繁體中文</a>
</p>
<!-- readme-languages:end -->

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="Экраны FSB по очереди: первоначальная настройка, подключение агента, дашборд, знания о сайтах, сейф и настройки." width="100%">
  </picture>
</a>

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [Подключите агента](#connect-your-agent) · [Почему FSB](#why-fsb) · [Первая задача](#try-it-in-your-agent) · [Архитектура](#architecture) · [Бенчмарк](#benchmark) · [Блог](#from-the-blog)

</div>

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Работает со всеми популярными агентами

Установите [FSB из Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) в тот профиль, с которым должен работать ваш агент. Держите открытым обычное окно браузера. На том же компьютере нужны Node.js 18.20+ с `npx` и настольный Chromium 116+.

<!-- install-picker:start -->
<details open>
<summary><strong>Выберите клиент</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="Команда установки по очереди показывает Claude Code, Codex и Cursor.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Перезапустите Claude Code, откройте `/mcp` и найдите `fsb`. Или установите [плагин Full Self Browsing](https://github.com/fullselfbrowsing/fsb-claude-plugin): он добавляет навык FSB с закреплённой версией сервера: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Используйте только один из вариантов.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Начните новую сессию Codex. В CLI откройте `/mcp` и найдите `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Перезагрузите Cursor и откройте инструменты MCP в Cursor Settings.

</details>
<details>
<summary><strong>Другие клиенты</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline и OpenClaw</summary>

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

Добавьте эту команду как команду MCP-сервера stdio в конфигурации своего хоста.

```sh
npx -y fsb-mcp-server@latest
```

**Все поддерживаемые клиенты**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>
<!-- install-picker:end -->

Когда клиент перезагрузится, найдите `fsb` и `open_tab` среди его MCP-инструментов. Теперь модель, уже подключённая к вашему клиенту, может читать страницы в этом браузере и действовать в нём. [Все конфигурации клиентов](mcp/docs/clients.md) · [Поддерживаемые агенты](https://full-selfbrowsing.com/ru#works-with)

<a id="why-fsb"></a>

## Почему FSB

Браузер в песочнице или в режиме без окна запускается с чистого профиля, без ваших входов на сайты. Для подключения по CDP нужно перезапустить Chrome с включённой удалённой отладкой. FSB работает как расширение в профиле Chrome, которым вы уже пользуетесь: агенту доступны сайты, где вы уже вошли в аккаунт, он работает в собственных вкладках и, пока действует, показывает на странице метку.

<!-- browser-access:start -->

| | Песочница или режим без окна | Подключение по CDP | **Расширение FSB** |
| --- | --- | --- | --- |
| Вход на сайты | Новый сеанс по умолчанию | Сеансы в отладочном профиле | **Действующие сеансы Chrome** |
| Настройка | Запустить браузер или создать контекст | Запустить Chrome с удалённой отладкой | **Добавить расширение в свой профиль** |
| Наблюдение | Снимки экрана, трассировки или видимое окно | Окно отлаживаемого браузера или журналы клиента | **Метка клиента на странице** |
| Изоляция агентов | Отдельные контексты браузера | Контекстами или вкладками управляет клиент | **Свои вкладки у каждого агента** |

<!-- browser-access:end -->

> this is genuinely good and very fast, … must have for claude.
>
> [Suraj Gaud в X](https://x.com/notsurajgaud/status/2112872943885980056)

> I've used it for research, filling out forms, and a few repetitive tasks, and it's already saved me a lot of time.
>
> [Отзыв в Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot сравнил FSB со своим браузером, работающим по снимкам экрана, на одних и тех же задачах и опубликовал результаты. [Читать сравнение](https://full-selfbrowsing.com/ru/blog/grok-bot-benchmark) · [Почему FSB работает в вашем Chrome](https://full-selfbrowsing.com/ru/blog/why-fsb-runs-in-chrome)

<div><a id="overview"></a><a id="what-it-does"></a><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## Попробуйте в своём агенте

```text
Open FSB’s About page in a new tab.
Find the demo trailer and give me
its title and YouTube link.
```

Агенту нужны два фрагмента данных со страницы: заголовок и адрес ссылки. Раскройте каждый вызов, чтобы увидеть, откуда они берутся.

<details>
<summary><strong>Открыть вкладку задачи</strong> · <code>open_tab</code></summary>

Агент открывает [страницу About на сайте FSB](https://full-selfbrowsing.com/about). Браузер возвращает ID вкладки для обоих чтений. В этом примере используется Codex. Для Claude Code укажите `Claude`, для Cursor укажите `Cursor`.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the FSB trailer"}
```

</details>
<details>
<summary><strong>Прочитать название трейлера</strong> · <code>get_text</code></summary>

С помощью `get_dom_snapshot` найдите на странице статью с трейлером, затем прочитайте её заголовок. В обоих примерах замените `42` на ID вкладки из `open_tab`. Заголовок гласит: **FSB Demo: AI Browser Automation in Chrome**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Получить ссылку на видео</strong> · <code>get_attribute</code></summary>

На странице ссылка подписана **Watch on YouTube**. Чтение её атрибута `href` возвращает тот же адрес, на который вы попадёте, если перейдёте по ссылке в Chrome. [Смотреть трейлер](https://www.youtube.com/watch?v=osNHSquClo0)

```json
{"tab_id":42,"selector":".video-demo-copy a","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Что ещё можно поручить агенту?

| Дайте агенту задачу | Что предоставляет FSB |
| --- | --- |
| «Перечисли задачи на этой доске, назначенные мне, со ссылками.» | Структуру страницы, адреса ссылок и текст из вкладки, где выполнен вход. |
| «Следи за этой сборкой, пока её статус не изменится.» | Наблюдатель за элементом статуса. Агент может дождаться события или проверить позже. |
| «Найди операции, доступные для этого приложения.» | Именованные возможности приложения, их параметры и проверку готовности для текущего сайта. |
| «Покажи шаги того запуска в браузере.» | Историю действий сессии и доступные данные для воспроизведения. |

Браузер также предоставляет руководства по сайтам и сохранённую память в виде ресурсов MCP. Клиент с поддержкой ресурсов может прочитать `fsb://site-guides` или `fsb://memory`, прежде чем выбрать следующий инструмент. [Инструменты, ресурсы и промпты браузера](mcp/docs/browser-tools.md)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## Архитектура

Действие выбирает ваш агент. Локальный MCP-сервер передаёт его расширению FSB в вашем браузере. Фоновый воркер расширения отправляет операции со страницей контент-скрипту во вкладке задачи. Текст страницы, ссылки и результаты действий возвращаются в тот же диалог.

<a href="mcp/docs/runtime.md#bridge-architecture">
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/local-connection-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/local-connection-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/local-connection-dark.svg">
    <img src="docs/assets/local-connection-light.svg" alt="Агент → локальный MCP-сервер через stdio → браузерное расширение через WebSocket. Вкладка задачи отправляет результат обратно агенту.">
  </picture>
</a>

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>Внутри расширения</strong> · фоновый воркер, скрипты страниц и провайдеры моделей</summary>

```mermaid
flowchart TB
    accTitle: FSB runtime architecture
    accDescr: The popup, side panel and options share the background worker. It connects to the model provider, content scripts, memory and MCP bridge. Content scripts reach the page DOM and AI clients use the bridge.
    UI["Popup / Side panel / Options"] --> BG["MV3 background worker"]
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

Всплывающее окно и боковая панель обращаются к одному и тому же воркеру. Прямые вызовы MCP используют модель вашего клиента. Для целой задачи `run_task` поручает провайдеру, настроенному в расширении, спланировать и выполнить её. Пока Chrome, как и Safari, работает только через MCP: всплывающее окно, боковая панель и встроенный автопилот, на котором работает `run_task`, отключены до выхода переписанного автопилота, а значок на панели инструментов открывает панель управления ([решение 0029](design-system/decisions/0029-chrome-mcp-only-until-autopilot-returns.md)). В панели управления история сессий, память и руководства по сайтам остаются доступны между запусками. [Руководство по расширению](extension/README.md)

</details>
<details>
<summary><strong>Путь вызова через мост</strong> · транспорты, профили и вкладки</summary>

Клиент stdio запускает `fsb-mcp-server` как локальный процесс. Клиент Streamable HTTP обращается к конечной точке `/mcp` локальной службы. Расширение подключается к мосту WebSocket. `open_tab` возвращает ID вкладки для последующих чтений и действий, поэтому разные агенты могут работать каждый в своих вкладках. В выпусках с маршрутизацией браузеров `list_browsers` позволяет агенту выбрать подключённый профиль перед открытием вкладки.

Выполните `npx -y fsb-mcp-server@latest doctor`, чтобы узнать, какой браузер подключён, или `npx -y fsb-mcp-server@latest status --watch`, чтобы следить за подключениями в реальном времени. [Транспорты и диагностика](mcp/docs/runtime.md) · [Браузеры и закрепление вкладок](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Совместимость выпусков](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## Бенчмарк

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Доля успешных задач в Online-Mind2Web. Оранжевый столбец обозначает FSB. Результаты по задачам и метод проверки приведены в отчёте." width="100%">
  </picture>
</a>

<details>
<summary><strong>Сравнить результаты в таблице</strong></summary>

<!-- benchmark-table:start -->

FSB выполнил **277 из 300 задач (92,3 %)** в прогоне с оценкой AI. Остальные результаты взяты из опубликованного рейтинга.

| Агент | Средняя доля успешных задач |
| --- | ---: |
| Hark | 97,7 % |
| Navigator (n1.5) | 97,3 % |
| ACT-2 | 92,7 % |
| **FSB** | **92,3 %** |
| Navigator (n1-preview) | 78,7 % |
| Google Computer Use | 69,0 % |
| Operator | 61,3 % |
| ACT-1 (Aug 2025) | 57,3 % |
| Claude Computer Use | 56,3 % |
| ACT-1 (Jul 2025) | 45,7 % |

<!-- benchmark-table:end -->

</details>

[Как оценивались задачи в браузере](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Руководство и результаты бенчмарка](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## Из блога

<!-- blog-posts:start -->

- **[FSB распространяется по лицензии MIT](https://full-selfbrowsing.com/ru/blog/fsb-is-mit)**<br>Расширение для Chrome, MCP-сервер и сайт снова распространяются по лицензии MIT. Разбираем, как можно использовать код и что исправить в старых публикациях.
- **[Как подключить Claude Code к вашему Chrome](https://full-selfbrowsing.com/ru/blog/claude-code-real-chrome)**<br>Подключите Claude Code к своему профилю Chrome. Установите FSB, зарегистрируйте MCP-сервер для браузера и попробуйте выполнить задачу на сайте, где уже вошли в аккаунт.
- **[Что независимый исследователь узнал из сводок действий FSB](https://full-selfbrowsing.com/ru/blog/action-receipts)**<br>Отчёт об изменениях FSB вдохновил Григория Шевченко на создание сводок действий. Его контролируемый эксперимент с браузерным MCP показывает, как стабильность ответов помогает кэшировать запросы к модели.
- **[Webwright и зачем агентам реальные сеансы](https://full-selfbrowsing.com/ru/blog/webwright-real-sessions)**<br>Webwright от Microsoft превращает работу в браузере в сценарии, которые можно запускать повторно. FSB подключает MCP-клиент к вашему профилю Chrome. Эти подходы сохраняют разные данные между запусками.
- **[Почему FSB работает в вашем Chrome](https://full-selfbrowsing.com/ru/blog/why-fsb-runs-in-chrome)**<br>FSB работает через расширение в вашем профиле Chrome. Разбираем, чем этот подход отличается от браузера без интерфейса и подключения по CDP, а также для чего нужно каждое разрешение.
- **[Grok Bot сравнил в бенчмарке FSB со своим браузером](https://full-selfbrowsing.com/ru/blog/grok-bot-benchmark)**<br>Grok Bot сравнил FSB со своим браузером, работающим по снимкам экрана, на одних и тех же задачах. В опубликованной сводке приведены общие результаты, разбивка по категориям, результаты отдельных задач и оговорки.

<!-- blog-posts:end -->

[Все записи](https://full-selfbrowsing.com/ru/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## Руководства

- **Работа в браузере.** Узнайте о [возможностях приложений](mcp/docs/browser-tools.md#capabilities-2), [руководствах по сайтам](mcp/docs/browser-tools.md#resources-and-prompts), [сейфе](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) и [воспроизведении сессий](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Посмотреть в деле.** [Скриншоты в полном размере](docs/assets/screenshots/) · [Демо-трейлер](https://www.youtube.com/watch?v=osNHSquClo0) · [Статистика использования в реальном времени](https://full-selfbrowsing.com/ru/stats)
- **Разработка с FSB.** [Agent Skill](skills/fsb/USAGE.md) · [Указатель документации](docs/README.md) · [Участие в разработке](CONTRIBUTING.md) · [Примечания к выпускам](CHANGELOG.md) · [Лицензия MIT](LICENSE)

---

**Присоединяйтесь к сообществу:** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB не связан с проектами KeePassXC и KeePass.
