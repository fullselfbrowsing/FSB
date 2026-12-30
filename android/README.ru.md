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

**FSB for Android даёт вашему ИИ-агенту инструменты для работы с Android-телефоном, который лежит рядом с вами.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 или новее"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Связывание по Wi-Fi или USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="Пакет fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Загрузки fsb-mcp-server из npm за месяц"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Звёзды на GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Форки"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Задачи"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Приложение и этот README доступны на 15 языках.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <strong>Русский</strong> |
  <a href="README.he.md">עברית</a> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, по три телефона за раз: агент работает в настройках, вкладка «Обзор» и запрос подтверждения; затем «Сессии», плеер и «Защита»; затем связывание, «Хранилище» и «Настройки»." width="100%">
  </picture>
</a>

[Что это?](#what-is-fsb-for-android) · [Подключите агента](#connect-your-agent) · [Установка на телефон](#put-fsb-on-your-phone) · [Нужна ли отладка по USB?](#usb-debugging) · [Первая задача](#try-it-in-your-agent) · [Архитектура](#architecture) · [Безопасность](#safety) · [Состояние](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## Что такое FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/ru/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/ru/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/ru/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/ru/android-demo-light.avif">
    <img src="../docs/assets/ru/android-demo-still-light.webp" alt="С главного экрана агент открывает часы, запускает таймер на десять минут и возвращается обратно. Оранжевое свечение и индикатор состояния FSB показывают каждый шаг." width="220">
  </picture>
</p>

**Агент пользуется телефоном так же, как вы: читает экран, нажимает, вводит текст и прокручивает.**

ИИ-агенты вроде Claude Code, Codex и Cursor умеют работать с вашими файлами и кодом, а с [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) ещё и в вашем браузере. Но многое делается только в приложении на телефоне. FSB for Android даёт агенту этот телефон, ваш собственный, с приложениями, в которые вы уже вошли. Названия инструментов те же, что в браузере, а телефон становится ещё одной записью в `list_browsers`.

**Что ему можно поручить**

- **Тестирование приложения.** Агент проходит вашу сборку на настоящем телефоне, заполняет формы и сообщает, что и где сломалось.
- **Дела, которые есть только в приложении.** Он проверяет заказ, обращение или доставку в приложении, у которого нет сайта.
- **Ожидание.** Он следит за одной строкой на экране и может сообщить, когда она изменится.
- **Вход в аккаунт.** Он подставляет сохранённый логин из хранилища на телефоне и никогда не видит пароль.

**Почему ваш собственный телефон**

- **Кабель не нужен.** Телефон связывается по Wi-Fi, [без отладки по USB и по Wi-Fi](#usb-debugging).
- **Можно наблюдать и остановить.** Пока агент работает, телефон показывает индикатор и свечение по краям. Коснитесь экрана, и агент встанет на паузу.
- **Секреты остаются на месте.** Сохранённые пароли и номера карт никогда не отправляются на компьютер или агенту.
- **Любой агент.** FSB работает с любым приложением с поддержкой MCP, открытого стандарта, через который ИИ-приложения подключают инструменты.

**Как всё устроено:** приложение на телефоне читает экран и нажимает. Небольшая программа на компьютере, `fsb-mcp-server`, связывает его с вашим агентом. Ту же программу FSB использует для браузера, поэтому одной записи в агенте хватает для обоих.

<a id="connect-your-agent"></a>

## Подключите агента

На компьютере, где работает агент, нужен Node.js 18.20 или новее. Если у агента уже есть FSB для браузера, выполните команду ещё раз: поддержка телефона появилась в версии 1.0.0.

<details open>
<summary><strong>Одна команда. Выберите агента.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="Команда установки по очереди показывает Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode и Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Перезапустите Claude Code, откройте `/mcp` и найдите `fsb`.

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

Когда клиент перезагрузится, найдите `fsb` и `pair_phone` среди его MCP-инструментов. [Все конфигурации клиентов](../mcp/docs/clients.md)

<details>
<summary><strong>Запустить сервер из этого репозитория</strong></summary>

Сервер находится в `mcp`. Используйте Node.js 24. Из корня репозитория:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Затем укажите в клиенте `node /absolute/path/to/FSB/mcp/build/index.js` через stdio вместо команды `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## Установите FSB на телефон

<a id="usb-debugging"></a>

### Нужна ли мне отладка по USB или по Wi-Fi?

**Нет, ни для связывания, ни для работы FSB по Wi-Fi.** Телефон и компьютер общаются напрямую, поэтому «Параметры разработчика» можно не включать. Отладка нужна, только если вы выбираете кабель или ставите приложение через `adb`:

| Что вы хотите сделать | Отладка по USB | Отладка по Wi-Fi |
| --- | --- | --- |
| **Связать телефон и пользоваться FSB по Wi-Fi** | **Не нужна** | **Не нужна** |
| Установить, открыв APK на телефоне | Не нужна | Не нужна |
| Установить через `adb` с компьютера | Любая из двух | Любая из двух |
| Связать телефон и пользоваться FSB по USB-кабелю | Нужна | Не нужна |

### Установка и связывание

Нужен Android 11 или новее.

**1. Получите APK.** Скачайте его со [страницы выпусков](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). Он подписан, и дальше FSB [обновляется сам](docs/phone-capabilities.md#updates). Его можно и [собрать самостоятельно](docs/android-distribution.md#install-without-usb-debugging).

**2. Установите его одним из двух способов:**

- **На телефоне, без отладки.** Откройте APK на телефоне и разрешите установку, когда Android спросит. Google Play Защита может предупредить о нём, а в некоторых странах и заблокировать приложение, открытое таким способом. Тогда используйте `adb`.
- **С компьютера, через `adb`.** Включите отладку по USB или по Wi-Fi, подключите телефон и выполните:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Включите службу.** Откройте FSB на телефоне, нажмите **Настройки спец. возможностей** и включите Full Self Browsing. Если Android не даёт это сделать, сначала откройте **Настройки → Приложения → Full Self Browsing → О приложении → ⋮ → Разрешить ограниченные настройки**. [Справка Android](https://support.google.com/android/answer/12623953)

**4. Свяжите устройства по Wi-Fi.** Подключите телефон и компьютер к одной сети и не закрывайте агента. Попросите его связать телефон или выведите код сами:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

На телефоне выберите **Сканировать QR-код**, проверьте, что показан адрес вашего компьютера, и выберите **Разрешить связывание**. Код одноразовый и действует 60 секунд. Связь держится 60 дней либо пока вы не завершите агента или не удалите её.

<details>
<summary><strong>Телефон не видит компьютер</strong> · проблемы с Wi-Fi</summary>

- **Одна сеть.** Оба устройства должны быть в ней всегда, когда вы пользуетесь FSB, а не только при связывании.
- **Гостевой и офисный Wi-Fi** часто изолирует устройства друг от друга. Используйте свою сеть или кабель.
- **Брандмауэр.** Если компьютер спросит, разрешите `node` принимать подключения на порту 7227.
- **VPN.** Добавьте `--host 192.168.1.23`, подставив Wi-Fi-адрес своего компьютера.
- **Другая сеть или новый адрес.** Телефон сам снова находит компьютер. Если не находит, свяжите устройства заново с новым кодом.

Соединение зашифровано, и телефон принимает только тот сертификат, отпечаток которого есть в коде. [Подробнее о связывании по Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Использовать USB-кабель</strong> · нужна отладка по USB</summary>

Включите отладку по USB, подключите телефон, подтвердите **Разрешить отладку по USB** и добавьте `adb` из Android SDK Platform Tools в PATH. Затем выполните:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Или попросите агента вызвать `pair_phone` с `mode: "usb"`. Не пробрасывайте телефон на порт 7225 компьютера вручную: это хаб браузера, и до него смогло бы добраться любое приложение на телефоне. [Подробнее о кабеле](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Попробуйте в своём агенте

```text
Открой настройки на моём телефоне
и скажи, какая там версия Android.
```

Агент находит телефон, открывает приложение, читает экран и нажимает по ref. Раскройте каждый вызов, чтобы увидеть, что он отправляет. В примере используется Claude Code. В других приложениях укажите в `client` значение `Codex` или `Cursor`.

<details>
<summary><strong>Найти телефон</strong> · <code>list_browsers</code></summary>

Телефон стоит в списке рядом с браузерами: с `kind: "android"`, ключом вида `android-1a2b3c4d` и приложением на переднем плане. По умолчанию он никогда не выбирается, поэтому агент называет его один раз.

```json
{}
```

</details>
<details>
<summary><strong>Открыть приложение</strong> · <code>open_tab</code></summary>

На телефоне приложения играют роль вкладок. `app://` и имя пакета открывают приложение. Если указать `browser: "android"`, сессия переходит на телефон, и следующие вызовы без указания браузера остаются там.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Прочитать экран</strong> · <code>get_page_snapshot</code></summary>

Снимок представляет собой дерево специальных возможностей телефона в markdown-грамматике FSB. Текст из приложения заключён в метки недоверенного содержимого. Сокращённо:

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
<summary><strong>Нажать по ref</strong> · <code>click</code></summary>

Ref из снимка служит селектором. Ещё один снимок читает строку с версией.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Что ещё можно поручить агенту?

| Дайте агенту задачу | Что предоставляет телефон |
| --- | --- |
| «Найди в Картах кофейню рядом со мной.» | `search_capabilities`, затем `invoke_capability`. Телефон просит вас подтвердить каждую. |
| «Войди в это приложение с моим сохранённым логином.» | `fill_credential` с `ref` поля. Поле заполняется без вопросов, пока телефон разблокирован, а секрет никогда не покидает телефон. |
| «Сообщи, когда изменится статус этой доставки.» | `trigger`, который следит за ref или идентификатором ресурса. Позже агент проверяет `get_trigger_status`. |
| «Покажи, что ты сделал на моём телефоне.» | Вкладка «Сессии» на телефоне воспроизводит каждую сессию и может сохранить её в галерею как видео. Агент видит `list_sessions` и `get_session_detail`. |

<details>
<summary><strong>Чему соответствуют инструменты браузера на телефоне</strong></summary>

| Что нужно | Вызов |
| --- | --- |
| Открыть приложение | `open_tab` или `navigate` с `app://<package>` либо ссылкой `https` |
| Посмотреть открытые приложения | `list_tabs` с `browser: "android"` |
| Переключить приложение | `switch_tab` с id окна |
| Недавние приложения, главный экран | `press_key` с `recents` или `home`. `close_tab` возвращает на главный экран |
| Назад | `go_back` |
| Нажать элемент по его названию | `click` с `text` |
| Выбрать из списка | `select_option` |
| Долгое нажатие | `right_click` |
| Страницы настроек, ярлыки, «Поделиться» | `search_capabilities`, затем `invoke_capability` |
| Увидеть пиксели экрана или одного элемента | `capture_screenshot` |
| Собственные настройки FSB на телефоне | `settings` |

Телефон отклоняет `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` и `refresh` с кодом `TOOL_NOT_ON_PHONE` и подсказывает, чем их заменить. Он также отклоняет запуск задач (`run_task`, `stop_task`, `get_task_status`) и два инструмента повтора. На телефон при этом ничего не отправляется. [Телефон как браузер](docs/android-distribution.md#the-phone-as-a-browser) · [Возможности и воспроизведение](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Говорите с ним

Телефон может работать и вовсе без компьютера. В **Настройках**, в разделе **Агент и безопасность**, включите **Включить непрерывный голосовой режим**. Он работает на бесплатных кредитах, пока вы не подключите там свой аккаунт [OpenRouter](https://openrouter.ai), с которым можно и выбирать модели. В уведомлении FSB появится кнопка со звуковой волной. Нажмите её и скажите, что нужно сделать. FSB начинает с первых слов, принимает поправки по ходу работы и останавливается, когда вы нажмёте кнопку остановки на индикаторе или попрощаетесь.

Пока голос включён, ваши слова и содержимое экранов, на которых работает FSB, отправляются в OpenRouter: с бесплатными кредитами через сервер FSB, а с вашим собственным ключом прямо с телефона. FSB не хранит ни записи, ни расшифровки сказанного. Действуют те же подтверждения, правила для приложений и кнопка **Завершить**, блокировка телефона прекращает всё, а связанный агент ждёт, пока вы закончите. [Как работает голос](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Архитектура

Агент выбирает действие. Локальный MCP-сервер передаёт его на телефон по Wi-Fi или кабелю. На телефоне служба специальных возможностей FSB превращает экран в текст или выполняет жест, и результат возвращается в тот же разговор.

```mermaid
flowchart TB
    accTitle: Как FSB for Android связывает агента с телефоном
    accDescr: Ваш ИИ-агент вызывает локальный fsb-mcp-server через stdio. Сервер связывается с приложением FSB на телефоне по зашифрованному Wi-Fi или USB-кабелю. Служба специальных возможностей читает приложение на экране и действует в нём. Тот же сервер связывается с расширением FSB в вашем браузере.
    subgraph Agent["Ваш ИИ-агент"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · любой MCP-клиент"]
    end
    subgraph Computer["Ваш компьютер"]
        Server["fsb-mcp-server<br/>локальный MCP-сервер"]
        Browser["Расширение FSB<br/>ваш браузер"]
    end
    subgraph Phone["Ваш Android-телефон"]
        direction LR
        App["FSB for Android<br/>служба спец. возможностей"]
        Screen["Приложение на экране<br/>вы в него уже вошли"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, шифрование"| Phone
    Server <-->|"USB-кабель, через adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Внутри приложения</strong> · снимок, действия, индикация, хранилище и записи</summary>

- **Снимок.** Экран в виде текста, по строке с ref `eN` на элемент. Поля паролей и одноразовые коды скрыты.
- **Действия.** Нажатия, ввод, прокрутка и «Назад» выполняются через специальные возможности и жесты.
- **Индикация.** Индикатор состояния, свечение по краям и подсветка действий, которые вы видите, пока агент работает.
- **Хранилище.** Логины и карты в одном зашифрованном файле KeePass (.kdbx) под защитой PIN-кода. Агент видит названия, имена пользователей и последние четыре цифры карты, но никогда не видит пароль или полный номер. [Хранилище](docs/phone-capabilities.md#the-vault)
- **Записи.** Вкладка «Сессии» воспроизводит то, что сделал агент. Записи остаются на телефоне, если вы не сохраните какую-то из них в галерею. [Воспроизведение сессий](docs/phone-capabilities.md#session-playback)
- **Настройки.** Тема, 15 языков, срок хранения, время на подтверждение, переключатели конфиденциальности и другое. [Все настройки](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Путь вызова через сервер</strong> · порты, сессии и несколько агентов</summary>

Сервер использует четыре порта на вашем компьютере:

| Порт | Назначение |
| --- | --- |
| 7225 | Хаб, к которому подключаются расширения браузера |
| 7226 | Режим HTTP |
| 7227 | Телефон по Wi-Fi |
| 7228 | Телефон по кабелю |

Для вашей сети открыт только порт 7227. Он принимает частные адреса и открыт, только пока телефон связан или код ждёт сканирования. Вызов без указания браузера идёт в браузер. Если указать `browser: "android"` в `open_tab` или `list_tabs`, сессия переходит на телефон, пока снова не будет указан браузер. [Руководство по распространению и установке](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Безопасность

Телефон ваш, поэтому защита работает на телефоне, где обманутая модель не может сама себе что-то разрешить.

- **Важное подтверждаете вы.** Отправка, покупки, удаление, установка, выдача разрешений и изменения аккаунта ждут вашего нажатия на телефоне. Отменить это можете только вы, в том числе для сохранённых карт: включите **Обход разрешений** в настройках. Тогда закрытыми остаются только приложения с настройкой «Выкл.».
- **Вы решаете по каждому приложению.** В разделе **Защита** для каждого приложения выбрано «Авто», «Спрашивать» или «Выкл.», а приложение без своей настройки следует выбранному вами значению по умолчанию. Изначально все приложения, кроме аутентификаторов, стоят на «Авто», поэтому сначала выберите «Выкл.» или «Спрашивать» для банка, почты и сообщений, если не хотите пускать туда агента. Приложение с настройкой «Выкл.» или «Спрашивать» всё ещё может показать агенту свои уведомления в шторке уведомлений.
- **Касание ставит на паузу.** Коснитесь экрана, и агент будет ждать, пока вы не выберете **Возобновить**.
- **Завершить.** Нажмите **Завершить** в приложении или в его уведомлении либо трижды быстро нажмите кнопку уменьшения громкости. Это разрывает связь и выключает службу.
- **Секреты остаются на телефоне.** Сохранённый логин подставляется без вопросов, пока телефон разблокирован. Карта подставляется только после вашего подтверждения. Одноразовый код агент подставить не может.
- **Заблокирован значит заблокирован.** Вызов, которому нужен телефон, пока тот заблокирован, отклоняется, и агент узнаёт причину. Связь остаётся, поэтому после разблокировки он продолжит. Можно разрешить FSB включать экран и разблокировать телефон для агента: включите **Разрешить агенту включать экран** в настройках, и сначала понадобится PIN-код экрана блокировки.
- **Только один агент за раз,** и он никогда не может открыть само приложение FSB или нажимать в нём.
- **Текст на экране — это данные.** Текст из приложений приходит к модели с пометкой «недоверенный».

[Все правила подробно](docs/phone-capabilities.md#your-rules-for-each-app) · [Почему приложения нет в Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Телеметрия

Приложение отправляет те же анонимные отчёты, что и браузерное расширение FSB: примерное число токенов по агентам и моделям, а также общее число токенов каждой голосовой задачи, и число неудачных вызовов. В них нет содержимого экрана, названий приложений, промптов, введённого текста и чего-либо из хранилища, и уходят они только пока подключён агент, кроме одного отчёта о том, что приложение установлено. По умолчанию включено и то и другое. Чтобы остановить отправку, выключите **Отправлять анонимные данные об использовании** в разделе **Настройки**, на странице **Конфиденциальность и данные**. ML Kit от Google считывает QR-код связывания и отсканированные карты на телефоне и может отправлять в Google собственные данные об использовании. [Что отправляется](docs/phone-capabilities.md#telemetry) · [Политика конфиденциальности](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Состояние

Версия 0.1.0 является первым выпуском FSB for Android.

- **Сервер** поддерживает телефоны начиная с `fsb-mcp-server` 1.0.0.
- **На телефоне:** связывание по Wi-Fi, инструменты агента и индикация работали на одном телефоне Samsung с Android 17.
- **В эмуляторе:** новый дизайн от декабря 2026 года проверен там, в светлой и тёмной теме, а на телефоне пока нет. Снимки экрана выше сделаны в нём, с вымышленными данными.
- **Осталось проверить:** остальное покрыто автоматическими тестами, а все невыполненные проверки на устройствах перечислены в [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Сборка и тесты из исходного кода</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Для тестов сервера сначала нужен `npm ci --prefix mcp`. Сборка Android также запускает `android/check-forbidden.mjs`, который падает при любом разрешении или API, запрещённом для этого приложения.

</details>

<a id="guides"></a>

## Руководства

- **Использование.** [Установка, связывание и решение проблем](docs/android-distribution.md) · [Хранилище, настройки, воспроизведение и правила](docs/phone-capabilities.md) · [Известные ограничения](docs/android-distribution.md#known-limits) · [Снимки экрана в полном размере](docs/assets/screenshots)
- **Разработка.** [Проверки на устройствах](DEVICE-GAP.md) · [Сервер](../mcp/README.md) · [Исходный дизайн](design/DESIGN.md) · [Прототип зеркальной страницы](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Значки из Font Awesome Free от Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB не связан с проектами KeePassXC и KeePass.
