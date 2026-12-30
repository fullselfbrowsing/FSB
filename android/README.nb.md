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

**FSB for Android gir AI-agenten din verktøy til å bruke Android-telefonen ved siden av deg.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 eller nyere"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Koble sammen via Wi-Fi eller USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="Pakken fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Månedlige npm-nedlastinger av fsb-mcp-server"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Stjerner på GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forker"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Saker"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Appen og denne README-filen finnes på 15 språk.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <strong>Norsk bokmål</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, tre telefoner om gangen: agenten i arbeid i Innstillinger, Oversikt-fanen og en godkjenning, deretter Økter, avspilleren og Beskyttelse, og til slutt sammenkobling, hvelvet og Innstillinger." width="100%">
  </picture>
</a>

[Hva er det?](#what-is-fsb-for-android) · [Koble til agenten din](#connect-your-agent) · [Installer på telefonen](#put-fsb-on-your-phone) · [Trenger jeg USB-feilsøking?](#usb-debugging) · [Første oppgave](#try-it-in-your-agent) · [Arkitektur](#architecture) · [Sikkerhet](#safety) · [Status](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## Hva er FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/nb/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/nb/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/nb/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/nb/android-demo-light.avif">
    <img src="../docs/assets/nb/android-demo-still-light.webp" alt="Fra startskjermen åpner en agent klokken, starter en nedtelling på ti minutter og går tilbake til startskjermen. Den oransje gløden og statusindikatoren fra FSB viser hvert trinn." width="220">
  </picture>
</p>

**Agenten bruker telefonen slik du gjør: Den leser skjermen, trykker, skriver og ruller.**

AI-agenter som Claude Code, Codex og Cursor kan jobbe med filene og koden din, og med [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) kan de jobbe i nettleseren din. Mye skjer likevel bare i en app på telefonen. FSB for Android gir agenten den telefonen, din egen, med appene du allerede er pålogget. Verktøynavnene er de samme som i nettleseren, og telefonen er bare enda en oppføring i `list_browsers`.

**Hva du kan overlate til den**

- **Testing av en app.** Agenten går gjennom versjonen din på en ekte telefon, fyller ut skjemaene og melder fra om hva som gikk galt, og hvor.
- **Gjøremål som bare finnes i en app.** Den sjekker en bestilling, en billett eller en levering i en app som ikke har noe nettsted.
- **Venting.** Den følger med på én linje på en skjerm og kan melde fra når den endres.
- **Pålogging.** Den fyller ut en lagret pålogging fra hvelvet på telefonen og ser aldri passordet.

**Hvorfor din egen telefon**

- **Ingen kabel nødvendig.** Telefonen kobles sammen via Wi-Fi, [uten USB-feilsøking eller trådløs feilsøking](#usb-debugging).
- **Du kan følge med og stoppe den.** Telefonen viser en statusindikator og en glød mens agenten jobber. Ta på skjermen, så tar den pause.
- **Hemmelighetene dine blir der de er.** Lagrede passord og kortnumre sendes aldri til datamaskinen eller agenten din.
- **Alle agenter.** FSB fungerer med alle apper som støtter MCP, den åpne standarden AI-apper bruker for å koble til verktøy.

**Slik henger det sammen:** Appen på telefonen leser og trykker. Et lite hjelpeprogram på datamaskinen, `fsb-mcp-server`, kobler den til agenten din. Det er det samme hjelpeprogrammet FSB bruker for nettleseren, så én oppføring i agenten dekker begge.

<a id="connect-your-agent"></a>

## Koble til agenten din

Du trenger Node.js 18.20 eller nyere på datamaskinen agenten kjører på. Hvis agenten allerede har FSB for nettleseren, kjører du kommandoen på nytt: Støtte for telefon kom med versjon 1.0.0.

<details open>
<summary><strong>Én kommando. Velg agenten din.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="Installasjonskommandoen veksler mellom Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode og Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Start Claude Code på nytt, åpne `/mcp`, og se etter `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Start en ny Codex-økt. Åpne `/mcp` i CLI-et, og finn `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Last inn Cursor på nytt, og åpne MCP-verktøyene i Cursor Settings.

</details>
<details>
<summary><strong>Flere klienter</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline og OpenClaw</summary>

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

Legg til følgende som en stdio-kommando for MCP-serveren i konfigurasjonen til verten din.

```sh
npx -y fsb-mcp-server@latest
```

**Alle støttede klienter**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Når klienten er lastet inn på nytt, ser du etter `fsb` og `pair_phone` blant MCP-verktøyene. [Alle klientkonfigurasjoner](../mcp/docs/clients.md)

<details>
<summary><strong>Kjør serveren fra dette repoet i stedet</strong></summary>

Serveren ligger i `mcp`. Bruk Node.js 24. Fra rotmappen i repoet:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Pek deretter klienten din til `node /absolute/path/to/FSB/mcp/build/index.js` via stdio, i stedet for `npx`-kommandoen.

</details>

<a id="put-fsb-on-your-phone"></a>

## Få FSB på telefonen

<a id="usb-debugging"></a>

### Trenger jeg USB-feilsøking eller trådløs feilsøking?

**Nei, ikke for å koble sammen eller bruke FSB via Wi-Fi.** Telefonen og datamaskinen snakker direkte med hverandre, så utvikleralternativene kan være av. Feilsøking har bare noe å si hvis du velger kabelen eller installerer med `adb`:

| Hva du vil gjøre | USB-feilsøking | Trådløs feilsøking |
| --- | --- | --- |
| **Koble sammen og bruke FSB via Wi-Fi** | **Ikke nødvendig** | **Ikke nødvendig** |
| Installere ved å åpne APK-en på telefonen | Ikke nødvendig | Ikke nødvendig |
| Installere med `adb` fra datamaskinen | En av de to | En av de to |
| Koble sammen og bruke FSB via USB-kabelen | Nødvendig | Ikke nødvendig |

### Installer og koble sammen

Du trenger Android 11 eller nyere.

**1. Skaff APK-en.** Last den ned fra [siden med utgivelser](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). Den er signert, og når den først er installert, [oppdaterer FSB seg selv](docs/phone-capabilities.md#updates). Du kan også [bygge den selv](docs/android-distribution.md#install-without-usb-debugging).

**2. Installer den, på én av disse måtene:**

- **På telefonen, uten feilsøking.** Åpne APK-en på telefonen, og tillat installasjonen når Android spør. Google Play Protect kan advare mot den, og i noen land kan den blokkere en app som åpnes slik. Bruk `adb` der.
- **Fra datamaskinen, med `adb`.** Slå på USB-feilsøking eller trådløs feilsøking, koble til telefonen, og kjør:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Slå på tjenesten.** Åpne FSB på telefonen, trykk på **Åpne tilgjengelighetsinnstillingene**, og slå på Full Self Browsing. Hvis Android blokkerer det, åpner du **Innstillinger → Apper → Full Self Browsing → Info om appen → ⋮ → Tillat begrensede innstillinger** først. [Android Hjelp](https://support.google.com/android/answer/12623953)

**4. Koble sammen via Wi-Fi.** La telefonen og datamaskinen være på det samme nettverket, og hold agenten åpen. Be den koble sammen telefonen din, eller hent koden selv:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

På telefonen velger du **Skann QR-kode for sammenkobling**, sjekker at adressen som vises, er datamaskinens, og velger så **Tillat sammenkobling**. En kode virker én gang og utløper etter 60 sekunder. En sammenkobling varer i 60 dager, eller til du stopper agenten eller fjerner sammenkoblingen.

<details>
<summary><strong>Telefonen får ikke kontakt med datamaskinen</strong> · feilsøking av Wi-Fi</summary>

- **Samme nettverk.** Begge må være på det hver gang du bruker FSB, ikke bare når du kobler sammen.
- **Gjestenett og kontornett** holder ofte enhetene atskilt. Bruk ditt eget nettverk, eller kabelen.
- **Brannmur.** Tillat at `node` tar imot tilkoblinger på port 7227 hvis datamaskinen spør.
- **VPN.** Legg til `--host 192.168.1.23`, med datamaskinens egen Wi-Fi-adresse.
- **Nytt nettverk eller ny adresse.** Telefonen finner datamaskinen igjen av seg selv. Hvis den ikke gjør det, kobler du sammen på nytt med en ny kode.

Tilkoblingen er kryptert, og telefonen godtar bare sertifikatet med fingeravtrykket som ligger i koden. [Mer om sammenkobling via Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Bruk USB-kabelen i stedet</strong> · krever USB-feilsøking</summary>

Slå på USB-feilsøking, koble til telefonen med kabelen, godta **Vil du tillate USB-feilsøking?**, og legg `adb` fra Android SDK Platform Tools i PATH. Kjør deretter:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Eller be agenten kalle `pair_phone` med `mode: "usb"`. Ikke koble telefonen til port 7225 på datamaskinen for hånd: Det er huben for nettlesere, og da kan alle apper på telefonen nå den. [Detaljer om kabelen](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Prøv det i agenten din

```text
Åpne Innstillinger på telefonen min, og
si meg hvilken Android-versjon den kjører.
```

Agenten finner telefonen, åpner en app, leser skjermen og trykker ved hjelp av en ref. Åpne hvert kall for å se hva det sender. Dette eksempelet bruker Claude Code. Bruk `Codex` eller `Cursor` som `client` i de appene.

<details>
<summary><strong>Finn telefonen</strong> · <code>list_browsers</code></summary>

Telefonen står oppført ved siden av nettleserne dine med `kind: "android"`, en nøkkel som `android-1a2b3c4d` og appen som er i forgrunnen. Den er aldri standardvalget, så agenten navngir den én gang.

```json
{}
```

</details>
<details>
<summary><strong>Åpne appen</strong> · <code>open_tab</code></summary>

På en telefon er apper faner. `app://` og et pakkenavn åpner en app. Når agenten oppgir `browser: "android"`, flyttes økten til telefonen, og senere kall som ikke oppgir noen nettleser, blir der.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Les skjermen</strong> · <code>get_page_snapshot</code></summary>

Øyeblikksbildet er telefonens tilgjengelighetstre i FSBs markdown-format. Tekst fra appen er omgitt av markører for ikke-klarert innhold. Forkortet:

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
<summary><strong>Trykk med en ref</strong> · <code>click</code></summary>

En ref fra øyeblikksbildet fungerer som selektor. Ett øyeblikksbilde til leser linjen med versjonen.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Hva mer kan jeg be agenten om?

| Gi agenten en oppgave | Hva telefonen bidrar med |
| --- | --- |
| «Søk i Maps etter en kafé i nærheten av meg.» | `search_capabilities`, deretter `invoke_capability`. Telefonen ber deg godkjenne hver av dem. |
| «Logg meg på denne appen med den lagrede påloggingen min.» | `fill_credential` med `ref` for feltet. Den fyller ut mens telefonen er låst opp, uten å spørre, og hemmeligheten forlater aldri telefonen. |
| «Si fra når denne leveringsstatusen endres.» | `trigger`, en overvåking av en ref eller ressurs-ID. Agenten sjekker `get_trigger_status` senere. |
| «Vis meg hva du gjorde på telefonen min.» | Økter-fanen på telefonen spiller av hver økt og kan lagre den som video i galleriet. Agenten ser `list_sessions` og `get_session_detail`. |

<details>
<summary><strong>Slik svarer nettleserverktøyene til en telefon</strong></summary>

| Du vil | Kall |
| --- | --- |
| Åpne en app | `open_tab` eller `navigate` med `app://<package>`, eller en `https`-link |
| Se åpne apper | `list_tabs` med `browser: "android"` |
| Bytte app | `switch_tab` med en vindus-ID |
| Nylige apper, startskjermen | `press_key` med `recents` eller `home`. `close_tab` går til startskjermen |
| Tilbake | `go_back` |
| Trykke på et element etter navnet | `click` med `text` |
| Velge fra en liste | `select_option` |
| Trykke lenge | `right_click` |
| Innstillingssider, snarveier, deling | `search_capabilities`, deretter `invoke_capability` |
| Se pikslene, eller bare ett element | `capture_screenshot` |
| FSBs egne innstillinger på telefonen | `settings` |

En telefon avviser `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` og `refresh` med `TOOL_NOT_ON_PHONE`, pluss et hint om hva som kan brukes i stedet. Den avviser også verktøyene som kjører hele oppgaver (`run_task`, `stop_task`, `get_task_status`), og de to verktøyene for ny kjøring. Ingenting sendes til telefonen. [Telefonen som nettleser](docs/android-distribution.md#the-phone-as-a-browser) · [Funksjoner og avspilling](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Snakk med den

Telefonen kan også jobbe helt uten datamaskin. Bruk bryteren **Slå på kontinuerlig talemodus** i **Innstillinger**, under **Agent og sikkerhet**. Talemodusen går på Gratiskreditt til du kobler til din egen [OpenRouter](https://openrouter.ai)-konto der, og da kan du også velge modellene. Varselet fra FSB får da en lydbølgeknapp. Trykk på den, og si hva du vil ha gjort. FSB starter på de første ordene dine, tar imot rettelser mens den jobber, og stopper når du trykker på stoppknappen på statusindikatoren eller sier ha det.

Mens tale er på, går det du sier, og innholdet på skjermene FSB jobber med, til OpenRouter: gjennom FSBs server med Gratiskreditt og rett fra telefonen med din egen nøkkel. FSB beholder verken opptak eller utskrift av det du sier. De samme godkjenningene, appreglene og **Avslutt** gjelder, tale avsluttes når telefonen låses, og den sammenkoblede agenten venter til du er ferdig. [Slik fungerer tale](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Arkitektur

Agenten din velger handlingen. Den lokale MCP-serveren sender den videre til telefonen via Wi-Fi eller kabelen. På telefonen gjør FSBs tilgjengelighetstjeneste skjermen om til tekst eller utfører bevegelsen, og resultatet går tilbake til den samme samtalen.

```mermaid
flowchart TB
    accTitle: Slik kobler FSB for Android agenten din til telefonen
    accDescr: AI-agenten din kaller den lokale fsb-mcp-server via stdio. Serveren kobler seg til FSB-appen på telefonen via kryptert Wi-Fi eller USB-kabelen. Appens tilgjengelighetstjeneste leser og styrer appen på skjermen. Den samme serveren kobler seg til FSB-utvidelsen i nettleseren din.
    subgraph Agent["AI-agenten din"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · alle MCP-klienter"]
    end
    subgraph Computer["Datamaskinen din"]
        Server["fsb-mcp-server<br/>lokal MCP-server"]
        Browser["FSB-utvidelsen<br/>nettleseren din"]
    end
    subgraph Phone["Android-telefonen din"]
        direction LR
        App["FSB for Android<br/>tilgjengelighetstjeneste"]
        Screen["Appen på skjermen<br/>apper der du er pålogget"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, kryptert"| Phone
    Server <-->|"USB-kabel, gjennom adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Inne i appen</strong> · øyeblikksbilde, handlinger, overlegg, hvelv og opptak</summary>

- **Øyeblikksbilde.** Skjermen som tekst, én linje med en `eN`-ref per element. Passordfelt og engangskoder er maskert.
- **Handlinger.** Trykk, skriving, rulling og Tilbake er tilgjengelighetshandlinger og bevegelser.
- **Overlegg.** Statusindikatoren, gløden langs kanten og fremhevingen av handlinger som du ser mens agenten jobber.
- **Hvelv.** Pålogginger og kort i én kryptert KeePass-fil (.kdbx), bak en PIN-kode. Agenten ser titler, brukernavn og de fire siste sifrene på et kort, aldri et passord eller et fullstendig nummer. [Hvelvet](docs/phone-capabilities.md#the-vault)
- **Opptak.** Økter-fanen spiller av det agenten gjorde. Opptakene blir på telefonen med mindre du lagrer et av dem i galleriet. [Avspilling av økter](docs/phone-capabilities.md#session-playback)
- **Innstillinger.** Tema, 15 språk, oppbevaringstid, tidsgrense for godkjenning, personvernbrytere og mer. [Alle innstillinger](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Følg et kall gjennom serveren</strong> · porter, økter og flere agenter</summary>

Serveren bruker fire porter på datamaskinen din:

| Port | Bruk |
| --- | --- |
| 7225 | Huben nettleserutvidelsene kobler seg til |
| 7226 | HTTP-modusen |
| 7227 | Telefonen via Wi-Fi |
| 7228 | Telefonen via kabelen |

Bare 7227 er åpen mot nettverket ditt. Den godtar private adresser, og den er bare åpen mens en telefon er sammenkoblet eller en kode venter. Et kall som ikke oppgir noen nettleser, går til en nettleser. `browser: "android"` i `open_tab` eller `list_tabs` flytter økten til telefonen, der den blir til en nettleser oppgis igjen. [Veiledning for distribusjon og installasjon](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Sikkerhet

Telefonen er din, så sperrene kjører på telefonen, der en villedet modell ikke kan godkjenne dem.

- **Du godkjenner det som betyr noe.** Sending, kjøp, sletting, installasjon, nye tillatelser og kontoendringer venter på at du trykker på telefonen. Bare du kan oppheve dette, også for lagrede kort, ved å slå på **Hopp over godkjenninger** i Innstillinger i appen. Da er det bare apper som er satt til Av, som fortsatt er blokkert.
- **Du bestemmer for hver app.** Under **Beskyttelse** er hver app satt til Automatisk, Spør eller Av, og en app du ikke har valgt noe for, følger en standard du bestemmer. Til å begynne med er alle apper satt til Automatisk unntatt autentiseringsapper, så sett banken, e-posten og meldingene dine til Av eller Spør først hvis du vil holde dem utenfor. En app som er satt til Av eller Spør, kan fortsatt vise varslene sine til agenten i varselpanelet.
- **Ta på skjermen for pause.** Ta på skjermen, så venter agenten til du velger **La agenten fortsette**.
- **Avslutt.** Trykk på **Avslutt** i appen eller i varselet, eller trykk raskt på volum ned tre ganger. Det opphever sammenkoblingen og slår av tjenesten.
- **Hemmeligheter blir på telefonen.** En lagret pålogging fylles ut mens telefonen er låst opp, uten å spørre. Et kort fylles bare ut etter at du har godkjent det. Agenten kan ikke fylle ut en engangskode.
- **Låst betyr låst.** Et kall som trenger telefonen mens den er låst, avvises, og agenten får vite hvorfor. Sammenkoblingen består, så agenten fortsetter når du låser opp. Du kan la FSB vekke og låse opp telefonen for den: Slå på **La agenten vekke telefonen** i Innstillinger, som først ber om PIN-koden til låseskjermen.
- **Én agent om gangen,** og den kan aldri åpne eller trykke i selve FSB-appen.
- **Skjermtekst er data.** Tekst fra apper er merket som ikke-klarert når den når modellen.

[Alle reglene i detalj](docs/phone-capabilities.md#your-rules-for-each-app) · [Derfor er den ikke på Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Telemetri

Appen sender de samme anonyme rapportene som FSBs nettleserutvidelse: anslåtte tokensummer per agent og modell, tokensummen for hver taleoppgave og antall mislykkede kall. De inneholder verken skjerminnhold, appnavn, instrukser, tekst som er skrevet inn, eller noe fra hvelvet, og sendes bare mens en agent er tilkoblet, bortsett fra én rapport om at appen ble installert. Begge er på som standard. Vil du stoppe dem, slår du av **Send anonyme bruksdata** i **Innstillinger**, under **Personvern og data**. Googles ML Kit leser QR-koden for sammenkobling og skannede kort på telefonen og kan sende egne brukstall til Google. [Hva som sendes](docs/phone-capabilities.md#telemetry) · [Personvernerklæring](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Status

FSB for Android 0.1.0 er den første utgivelsen.

- **Serveren** har hatt støtte for telefon siden `fsb-mcp-server` 1.0.0.
- **På en telefon:** Sammenkobling via Wi-Fi, agentens verktøy og overlegget er brukt på én Samsung-telefon med Android 17.
- **På en emulator:** Det nye designet fra desember 2026 er kontrollert der, i lys og mørk drakt, og ennå ikke på en telefon. Skjermbildene over kommer derfra, med oppdiktede data.
- **Gjenstår å sjekke:** Resten har automatiske tester, og alle enhetskontroller som ikke er kjørt, står i [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Bygg og test fra kildekoden</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Servertestene krever `npm ci --prefix mcp` først. Android-bygget kjører også `android/check-forbidden.mjs`, som feiler ved enhver tillatelse eller ethvert API denne appen ikke skal bruke.

</details>

<a id="guides"></a>

## Veiledninger

- **Bruk den.** [Installer, koble sammen og feilsøk](docs/android-distribution.md) · [Hvelv, innstillinger, avspilling og regler](docs/phone-capabilities.md) · [Kjente begrensninger](docs/android-distribution.md#known-limits) · [Skjermbilder i full størrelse](docs/assets/screenshots)
- **Bygg med den.** [Enhetskontroller](DEVICE-GAP.md) · [Server](../mcp/README.md) · [Designkilde](design/DESIGN.md) · [Utforsking av speilsiden](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Ikoner fra Font Awesome Free av Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB er ikke tilknyttet KeePassXC eller KeePass.
