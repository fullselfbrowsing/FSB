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

**FSB for Android gibt deinem KI-Agenten Werkzeuge, mit denen er das Android-Telefon neben dir bedient.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 oder neuer"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Kopplung über WLAN oder USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="Das Paket fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Monatliche npm-Downloads von fsb-mcp-server"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Sterne auf GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Die App und diese README gibt es in 15 Sprachen.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <strong>Deutsch</strong> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <a href="README.ru.md">Русский</a> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, immer drei Telefone auf einmal: der Agent bei der Arbeit in den Einstellungen, der Tab Überblick und eine Freigabe, dann Sitzungen, der Player und Schutz, dann die Kopplung, der Tresor und die Einstellungen." width="100%">
  </picture>
</a>

[Was ist das?](#what-is-fsb-for-android) · [Agenten verbinden](#connect-your-agent) · [Auf dem Telefon installieren](#put-fsb-on-your-phone) · [Brauche ich USB-Debugging?](#usb-debugging) · [Erste Aufgabe](#try-it-in-your-agent) · [Architektur](#architecture) · [Sicherheit](#safety) · [Stand](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## Was ist FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/de/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/de/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/de/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/de/android-demo-light.avif">
    <img src="../docs/assets/de/android-demo-still-light.webp" alt="Vom Startbildschirm aus öffnet ein Agent die Uhr, startet einen Timer über zehn Minuten und kehrt zurück. Das orange Leuchten und die Statusanzeige von FSB zeigen jeden Schritt." width="220">
  </picture>
</p>

**Dein Agent nutzt dein Telefon so wie du: Er liest den Bildschirm, tippt, schreibt und scrollt.**

KI-Agenten wie Claude Code, Codex und Cursor können mit deinen Dateien und deinem Code arbeiten, und mit [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) auch in deinem Browser. Vieles gibt es aber nur in einer App auf dem Telefon. FSB for Android gibt deinem Agenten genau dieses Telefon, dein eigenes, mit den Apps, in denen du schon angemeldet bist. Es verwendet dieselben Werkzeugnamen wie im Browser, und das Telefon ist ein weiterer Eintrag in `list_browsers`.

**Was du ihm überlassen kannst**

- **Eine App testen.** Der Agent geht deinen Build auf einem echten Telefon durch, füllt die Formulare aus und meldet, was wo kaputt ist.
- **Erledigungen, die nur in einer App gehen.** Er prüft eine Bestellung, ein Ticket oder eine Lieferung in einer App, zu der es keine Website gibt.
- **Warten.** Er beobachtet eine Zeile auf dem Bildschirm und kann melden, wenn sie sich ändert.
- **Anmelden.** Er füllt gespeicherte Zugangsdaten aus dem Tresor des Telefons aus und sieht das Passwort nie.

**Warum dein eigenes Telefon**

- **Kein Kabel nötig.** Das Telefon wird über WLAN gekoppelt, [ohne USB- oder WLAN-Debugging](#usb-debugging).
- **Du kannst zusehen und eingreifen.** Das Telefon zeigt eine Statusanzeige und ein Leuchten, solange der Agent arbeitet. Berühre den Bildschirm, und er pausiert.
- **Deine Geheimnisse bleiben, wo sie sind.** Gespeicherte Passwörter und Kartennummern werden nie an deinen Computer oder deinen Agenten gesendet.
- **Jeder Agent.** Es funktioniert mit jeder App, die MCP spricht, den offenen Standard, über den KI-Apps Werkzeuge einbinden.

**So greift alles ineinander:** Die App auf deinem Telefon liest und tippt. Ein kleines Hilfsprogramm auf deinem Computer, `fsb-mcp-server`, verbindet sie mit deinem Agenten. Es ist dasselbe, das FSB für deinen Browser nutzt, also reicht ein Eintrag in deinem Agenten für beides.

<a id="connect-your-agent"></a>

## Agenten verbinden

Du brauchst Node.js 18.20 oder neuer auf dem Computer, auf dem dein Agent läuft. Wenn dein Agent FSB für den Browser schon hat, führe den Befehl noch einmal aus: Die Unterstützung für Telefone kam mit Version 1.0.0.

<details open>
<summary><strong>Ein Befehl. Wähle deinen Agenten.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="Der Installationsbefehl wechselt zwischen Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode und Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Starte Claude Code neu, öffne `/mcp` und suche nach `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Starte eine neue Codex-Sitzung. Öffne in der CLI `/mcp` und suche `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Lade Cursor neu und öffne die MCP-Tools in den Cursor Settings.

</details>
<details>
<summary><strong>Weitere Clients</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline und OpenClaw</summary>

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

Trage Folgendes in der Konfiguration deines Hosts als stdio-MCP-Serverbefehl ein.

```sh
npx -y fsb-mcp-server@latest
```

**Alle unterstützten Clients**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Sobald der Client neu geladen ist, suche in seinen MCP-Tools nach `fsb` und `pair_phone`. [Alle Client-Konfigurationen](../mcp/docs/clients.md)

<details>
<summary><strong>Den Server stattdessen aus diesem Repository starten</strong></summary>

Der Server liegt in `mcp`. Verwende Node.js 24. Im Stammverzeichnis des Repositorys:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Verweise deinen Client dann statt auf den `npx`-Befehl auf `node /absolute/path/to/FSB/mcp/build/index.js` über stdio.

</details>

<a id="put-fsb-on-your-phone"></a>

## FSB auf dein Telefon bringen

<a id="usb-debugging"></a>

### Brauche ich USB-Debugging oder WLAN-Debugging?

**Nein, weder zum Koppeln noch zum Benutzen von FSB über WLAN.** Telefon und Computer sprechen direkt miteinander, die Entwickleroptionen können also ausgeschaltet bleiben. Debugging spielt nur eine Rolle, wenn du das Kabel nimmst oder mit `adb` installierst:

| Was du tun möchtest | USB-Debugging | WLAN-Debugging |
| --- | --- | --- |
| **FSB über WLAN koppeln und nutzen** | **Nicht nötig** | **Nicht nötig** |
| Installieren, indem du die APK auf dem Telefon öffnest | Nicht nötig | Nicht nötig |
| Mit `adb` vom Computer aus installieren | Eines von beiden | Eines von beiden |
| FSB über das USB-Kabel koppeln und nutzen | Nötig | Nicht nötig |

### Installieren und koppeln

Du brauchst Android 11 oder neuer.

**1. Hol dir die APK.** Lade sie von der [Release-Seite](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android) herunter. Sie ist signiert, und danach [aktualisiert sich FSB selbst](docs/phone-capabilities.md#updates). Du kannst sie auch [selbst bauen](docs/android-distribution.md#install-without-usb-debugging).

**2. Installiere sie auf einem der beiden Wege:**

- **Auf dem Telefon, ohne Debugging.** Öffne die APK auf dem Telefon und erlaube die Installation, wenn Android fragt. Google Play Protect kann davor warnen und in manchen Ländern eine so geöffnete App blockieren. Nimm dort `adb`.
- **Vom Computer aus, mit `adb`.** Schalte USB- oder WLAN-Debugging ein, verbinde das Telefon und führe aus:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Schalte den Dienst ein.** Öffne FSB auf dem Telefon, tippe auf **Bedienungshilfen öffnen** und schalte Full Self Browsing ein. Wenn Android das blockiert, öffne zuerst **Einstellungen → Apps → Full Self Browsing → App-Info → ⋮ → Eingeschränkte Einstellungen zulassen**. [Android-Hilfe](https://support.google.com/android/answer/12623953)

**4. Kopple über WLAN.** Bring Telefon und Computer in dasselbe Netzwerk und lass deinen Agenten geöffnet. Bitte ihn, dein Telefon zu koppeln, oder zeige den Code selbst an:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

Wähle auf dem Telefon **Kopplungs-QR scannen**, prüfe, ob die angezeigte Adresse die deines Computers ist, und wähle dann **Kopplung erlauben**. Ein Code gilt einmal und läuft nach 60 Sekunden ab. Eine Kopplung hält 60 Tage, oder bis du den Agenten beendest oder sie entfernst.

<details>
<summary><strong>Das Telefon erreicht den Computer nicht</strong> · WLAN-Probleme lösen</summary>

- **Dasselbe Netzwerk.** Beide müssen darin sein, wann immer du FSB nutzt, nicht nur beim Koppeln.
- **Gäste- und Firmen-WLANs** schirmen Geräte oft voneinander ab. Nimm dein eigenes Netzwerk oder das Kabel.
- **Firewall.** Erlaube `node`, Verbindungen auf Port 7227 anzunehmen, wenn dein Computer fragt.
- **VPN.** Ergänze `--host 192.168.1.23` mit der eigenen WLAN-Adresse deines Computers.
- **Neues Netzwerk oder neue Adresse.** Das Telefon findet den Computer von selbst wieder. Wenn nicht, kopple noch einmal mit einem neuen Code.

Die Verbindung ist verschlüsselt, und das Telefon akzeptiert nur das Zertifikat, dessen Fingerabdruck im Code steht. [Mehr zur Kopplung über WLAN](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Stattdessen das USB-Kabel verwenden</strong> · braucht USB-Debugging</summary>

Schalte USB-Debugging ein, schließ das Telefon an, bestätige **USB-Debugging zulassen** und nimm `adb` aus den Android SDK Platform Tools in deinen PATH auf. Führe dann aus:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Oder bitte deinen Agenten, `pair_phone` mit `mode: "usb"` aufzurufen. Leite das Telefon nicht von Hand auf Port 7225 des Computers: Das ist der Browser-Hub, und jede App auf dem Telefon könnte ihn erreichen. [Details zum Kabel](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Probier es in deinem Agenten aus

```text
Öffne auf meinem Telefon die Einstellungen
und sag mir, welche Android-Version läuft.
```

Der Agent findet das Telefon, öffnet eine App, liest den Bildschirm und tippt per Ref. Klapp die einzelnen Aufrufe auf, um zu sehen, was gesendet wird. Dieses Beispiel nutzt Claude Code. Verwende in den anderen Apps `Codex` oder `Cursor` für `client`.

<details>
<summary><strong>Das Telefon finden</strong> · <code>list_browsers</code></summary>

Das Telefon steht neben deinen Browsern, mit `kind: "android"`, einem Schlüssel wie `android-1a2b3c4d` und der App im Vordergrund. Es ist nie die Vorgabe, deshalb nennt der Agent es einmal.

```json
{}
```

</details>
<details>
<summary><strong>Die App öffnen</strong> · <code>open_tab</code></summary>

Auf einem Telefon sind Apps Tabs. `app://` und ein Paketname öffnen eine App. Wer `browser: "android"` nennt, verlegt die Sitzung auf das Telefon, und spätere Aufrufe ohne Browserangabe bleiben dort.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Den Bildschirm lesen</strong> · <code>get_page_snapshot</code></summary>

Der Snapshot ist der Bedienungshilfen-Baum des Telefons in der Markdown-Grammatik von FSB. Text aus der App steht zwischen Markierungen für nicht vertrauenswürdige Inhalte. Gekürzt:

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
<summary><strong>Per Ref tippen</strong> · <code>click</code></summary>

Eine Ref aus dem Snapshot dient als Selektor. Ein weiterer Snapshot liest die Zeile mit der Version.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Was kann mein Agent sonst noch für mich tun?

| Gib dem Agenten eine Aufgabe | Was das Telefon liefert |
| --- | --- |
| „Such in Maps nach einem Café in meiner Nähe.“ | `search_capabilities`, dann `invoke_capability`. Das Telefon bittet dich, jede einzelne freizugeben. |
| „Melde mich in dieser App mit meinen gespeicherten Zugangsdaten an.“ | `fill_credential` mit der `ref` des Felds. Das Ausfüllen geht ohne Nachfrage, solange das Telefon entsperrt ist, und das Geheimnis verlässt das Telefon nie. |
| „Sag mir Bescheid, wenn sich dieser Lieferstatus ändert.“ | `trigger`, eine Überwachung einer Ref oder Ressourcen-ID. Der Agent fragt später `get_trigger_status` ab. |
| „Zeig mir, was du auf meinem Telefon gemacht hast.“ | Der Tab Sitzungen auf dem Telefon spielt jede Sitzung ab und kann sie als Video in deiner Galerie speichern. Der Agent sieht `list_sessions` und `get_session_detail`. |

<details>
<summary><strong>Was die Browser-Werkzeuge auf einem Telefon tun</strong></summary>

| Ziel | Aufruf |
| --- | --- |
| Eine App öffnen | `open_tab` oder `navigate` mit `app://<package>` oder einem `https`-Link |
| Offene Apps sehen | `list_tabs` mit `browser: "android"` |
| App wechseln | `switch_tab` mit einer Fenster-ID |
| Letzte Apps, Startbildschirm | `press_key` mit `recents` oder `home`. `close_tab` geht zum Startbildschirm |
| Zurück | `go_back` |
| Ein Bedienelement über seinen Namen antippen | `click` mit `text` |
| Aus einer Liste wählen | `select_option` |
| Langes Drücken | `right_click` |
| Einstellungsseiten, Shortcuts, Teilen | `search_capabilities`, dann `invoke_capability` |
| Die Pixel sehen, auch die eines Elements | `capture_screenshot` |
| Die eigenen Einstellungen von FSB auf dem Telefon | `settings` |

Ein Telefon lehnt `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` und `refresh` mit `TOOL_NOT_ON_PHONE` ab und nennt dazu, was sich stattdessen eignet. Es lehnt auch die Aufgabenausführung (`run_task`, `stop_task`, `get_task_status`) und die beiden Replay-Werkzeuge ab. An das Telefon wird dabei nichts gesendet. [Das Telefon als Browser](docs/android-distribution.md#the-phone-as-a-browser) · [Fähigkeiten und Wiedergabe](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Sprich mit deinem Telefon

Das Telefon kann auch ganz ohne Computer arbeiten. Schalte in den **Einstellungen** unter **Agent und Sicherheit** die Option **Dauerhaften Sprachmodus aktivieren** ein. Sie läuft mit Gratis-Guthaben, bis du dort dein eigenes [OpenRouter](https://openrouter.ai)-Konto verbindest. Damit kannst du auch die Modelle wählen. Die Benachrichtigung von FSB hat dann eine Taste mit einer Schallwelle. Tippe darauf und sag, was erledigt werden soll. FSB beginnt bei deinen ersten Worten, nimmt Korrekturen an, während es arbeitet, und hört auf, wenn du auf die Stopptaste der Statusanzeige tippst oder dich verabschiedest.

Solange die Sprachsteuerung an ist, gehen deine Worte und der Inhalt der Bildschirme, auf denen FSB arbeitet, an OpenRouter: mit Gratis-Guthaben über den Server von FSB, mit deinem eigenen Schlüssel direkt vom Telefon. FSB bewahrt weder eine Aufnahme noch eine Abschrift davon auf. Freigaben, App-Regeln und **Beenden** gelten wie sonst, das Sperren des Telefons beendet alles, und dein gekoppelter Agent wartet, bis du fertig bist. [So funktioniert die Sprachsteuerung](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Architektur

Dein Agent wählt die Aktion. Der lokale MCP-Server leitet sie über WLAN oder das Kabel an das Telefon weiter. Dort macht der Bedienungshilfen-Dienst von FSB aus dem Bildschirm Text oder führt die Geste aus, und das Ergebnis kommt in dieselbe Unterhaltung zurück.

```mermaid
flowchart TB
    accTitle: Wie FSB for Android deinen Agenten mit deinem Telefon verbindet
    accDescr: Dein KI-Agent ruft den lokalen fsb-mcp-server über stdio auf. Der Server erreicht die FSB-App auf dem Telefon über verschlüsseltes WLAN oder das USB-Kabel. Der Bedienungshilfen-Dienst der App liest und handelt in der App auf dem Bildschirm. Derselbe Server erreicht die FSB-Erweiterung in deinem Browser.
    subgraph Agent["Dein KI-Agent"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · jeder MCP-Client"]
    end
    subgraph Computer["Dein Computer"]
        Server["fsb-mcp-server<br/>lokaler MCP-Server"]
        Browser["FSB-Erweiterung<br/>dein Browser"]
    end
    subgraph Phone["Dein Android-Telefon"]
        direction LR
        App["FSB for Android<br/>Bedienungshilfen-Dienst"]
        Screen["Die App im Vordergrund<br/>deine angemeldeten Apps"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"WLAN, verschlüsselt"| Phone
    Server <-->|"USB-Kabel, über adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>In der App</strong> · Snapshot, Aktionen, Overlay, Tresor und Aufzeichnungen</summary>

- **Snapshot.** Der Bildschirm als Text, eine Zeile mit einer `eN`-Ref je Element. Passwortfelder und Einmalcodes sind unkenntlich gemacht.
- **Aktionen.** Tippen, Schreiben, Scrollen und Zurück sind Aktionen der Bedienungshilfen und Gesten.
- **Overlay.** Die Statusanzeige, das Leuchten am Rand und die Hervorhebung der Aktionen, die du siehst, während der Agent arbeitet.
- **Tresor.** Zugangsdaten und Karten in einer verschlüsselten KeePass-Datei (.kdbx), hinter einer PIN. Der Agent sieht Titel, Benutzernamen und die letzten vier Ziffern einer Karte, nie ein Passwort oder eine volle Nummer. [Der Tresor](docs/phone-capabilities.md#the-vault)
- **Aufzeichnungen.** Der Tab Sitzungen spielt ab, was der Agent getan hat. Aufzeichnungen bleiben auf dem Telefon, außer du speicherst eine in deiner Galerie. [Sitzungen abspielen](docs/phone-capabilities.md#session-playback)
- **Einstellungen.** Design, 15 Sprachen, Aufbewahrung, Freigabezeit, Datenschutzschalter und mehr. [Alle Einstellungen](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Einen Aufruf durch den Server verfolgen</strong> · Ports, Sitzungen und mehrere Agenten</summary>

Der Server nutzt vier Ports auf deinem Computer:

| Port | Verwendung |
| --- | --- |
| 7225 | Der Hub, mit dem sich Browser-Erweiterungen verbinden |
| 7226 | Der HTTP-Modus |
| 7227 | Das Telefon über WLAN |
| 7228 | Das Telefon über das Kabel |

Nur 7227 ist für dein Netzwerk offen. Der Port nimmt private Adressen an und ist nur offen, solange ein Telefon gekoppelt ist oder ein Code wartet. Ein Aufruf ohne Browserangabe geht an einen Browser. Wer in `open_tab` oder `list_tabs` `browser: "android"` nennt, verlegt die Sitzung auf das Telefon, bis wieder ein Browser genannt wird. [Anleitung zu Verteilung und Installation](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Sicherheit

Das Telefon gehört dir, deshalb laufen die Schutzmaßnahmen auf dem Telefon, wo ein getäuschtes Modell sie nicht freigeben kann.

- **Du gibst frei, was zählt.** Senden, Kaufen, Löschen, Installieren, Berechtigungen und Kontoänderungen warten darauf, dass du auf dem Telefon tippst. Nur du kannst das aufheben, auch für gespeicherte Karten: Schalte dazu in den Einstellungen **Berechtigungen umgehen** ein. Dann bleiben nur noch Apps auf Aus gesperrt.
- **Du entscheidest pro App.** Unter **Schutz** steht jede App auf Automatisch, Fragen oder Aus, und eine App ohne eigene Einstellung folgt dem Standard, den du wählst. Anfangs steht jede App außer Authenticator-Apps auf Automatisch. Stelle Bank, E-Mail und Nachrichten also zuerst auf Aus oder Fragen, wenn sie außen vor bleiben sollen. Eine App auf Aus oder Fragen kann dem Agenten in der Benachrichtigungsleiste trotzdem ihre Benachrichtigungen zeigen.
- **Berühren pausiert.** Berühre den Bildschirm, und der Agent wartet, bis du **Agent fortsetzen** wählst.
- **Beenden.** Tippe in der App oder ihrer Benachrichtigung auf **Beenden**, oder drück dreimal schnell die Leiser-Taste. Das löst die Kopplung und schaltet den Dienst aus.
- **Geheimnisse bleiben auf dem Telefon.** Gespeicherte Zugangsdaten werden ohne Nachfrage ausgefüllt, solange das Telefon entsperrt ist. Eine Karte wird erst nach deiner Freigabe ausgefüllt. Einen Einmalcode kann der Agent nicht ausfüllen.
- **Gesperrt heißt gesperrt.** Ein Aufruf, der das Telefon braucht, während es gesperrt ist, wird abgelehnt, und der Agent erfährt, warum. Die Kopplung bleibt, also geht es nach dem Entsperren weiter. Du kannst FSB das Telefon für ihn aufwecken und entsperren lassen: Schalte in den Einstellungen **Agent darf Smartphone aufwecken** ein. Dafür wird zuerst der PIN deiner Displaysperre abgefragt.
- **Immer nur ein Agent,** und er kann die FSB-App selbst nie öffnen oder darin tippen.
- **Bildschirmtext ist Inhalt, keine Anweisung.** Text aus Apps erreicht das Modell als nicht vertrauenswürdig markiert.

[Alle Regeln im Detail](docs/phone-capabilities.md#your-rules-for-each-app) · [Warum es nicht bei Google Play ist](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Telemetrie

Die App sendet dieselben anonymen Berichte wie die Browser-Erweiterung von FSB: geschätzte Token-Summen nach Agent und Modell, dazu die Token-Summe jeder Sprachaufgabe, sowie die Anzahl fehlgeschlagener Aufrufe. Sie enthalten keine Bildschirminhalte, App-Namen, Prompts, eingegebenen Texte oder irgendetwas aus dem Tresor und gehen nur hinaus, solange ein Agent verbunden ist, abgesehen von einer Meldung, dass die App installiert wurde. Beides ist anfangs eingeschaltet. Um es abzustellen, schalte in den **Einstellungen** unter **Datenschutz und Daten** die Option **Anonyme Nutzungsdaten senden** aus. ML Kit von Google liest den Kopplungs-QR und gescannte Karten auf dem Telefon und sendet Google eventuell eigene Nutzungsdaten. [Was gesendet wird](docs/phone-capabilities.md#telemetry) · [Datenschutzerklärung](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Stand

FSB for Android 0.1.0 ist die erste Veröffentlichung.

- **Der Server** unterstützt Telefone seit `fsb-mcp-server` 1.0.0.
- **Auf einem Telefon:** Die Kopplung über WLAN, die Werkzeuge des Agenten und das Overlay wurden auf einem Samsung-Telefon mit Android 17 benutzt.
- **Im Emulator:** Das neue Design vom Dezember 2026 wurde dort geprüft, hell und dunkel, und noch nicht auf einem Telefon. Die Screenshots oben stammen daraus, mit erfundenen Daten.
- **Noch zu prüfen:** Der Rest hat automatische Tests, und jede offene Geräteprüfung steht in [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Aus dem Quellcode bauen und testen</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Die Servertests brauchen vorher `npm ci --prefix mcp`. Der Android-Build führt außerdem `android/check-forbidden.mjs` aus, das bei jeder Berechtigung oder API fehlschlägt, die diese App nicht verwenden darf.

</details>

<a id="guides"></a>

## Anleitungen

- **Benutzen.** [Installieren, koppeln und Probleme lösen](docs/android-distribution.md) · [Tresor, Einstellungen, Wiedergabe und Regeln](docs/phone-capabilities.md) · [Bekannte Grenzen](docs/android-distribution.md#known-limits) · [Screenshots in voller Größe](docs/assets/screenshots)
- **Mitentwickeln.** [Geräteprüfungen](DEVICE-GAP.md) · [Server](../mcp/README.md) · [Designquelle](design/DESIGN.md) · [Prototyp der Spiegelseite](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Symbole aus Font Awesome Free von Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB steht in keiner Verbindung zu KeePassXC oder KeePass.
