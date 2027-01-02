<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

<h1 align="center">
  <a href="https://full-selfbrowsing.com/nb">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="360" height="100">
    </picture>
  </a>
</h1>

**FSB gir AI-agenten din verktøy til å jobbe i nettleseren og på telefonen der du allerede er pålogget.**

<p align="center">
  <a href="https://full-selfbrowsing.com/nb"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="FSB-utvidelsen for Chrome og Safari" width="216"></a>
  <a href="https://full-selfbrowsing.com/nb/android"><img src="docs/assets/android-badge.svg" alt="FSB for Android" width="122"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="MIT-lisens" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="FSBs resultat i Online-Mind2Web" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/nb/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="FSB-brukere, fra den offentlige statistikksiden"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Månedlige npm-nedlastinger av fsb-mcp-server"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Vurdering i Chrome Web Store"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Stjerner for FSB på GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forker"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Saker"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Utvidelsen, nettstedet og denne README-filen finnes på 15 språk.<br>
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

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com/nb">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="Skjermene for introduksjon, agentoppsett, dashbord, nettstedskunnskap, hvelv og innstillinger i FSB, vist etter tur." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/nb/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="FSBs kart over ni faner ved siden av en agent som blar gjennom maler i Brave" width="480"><br>
  <strong>Ni agenter i ni faner med FSB</strong> (1:30)
</a>
<!-- featured-video:end -->

<!-- android-screens:start -->
<p align="center">
  <br>
  <a href="https://full-selfbrowsing.com/nb/android#setup"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-setup-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-setup-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/nb/android-setup-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/nb/android-setup-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-setup-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-setup-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/nb/android-setup-dark.avif">
    <source type="image/avif" srcset="docs/assets/nb/android-setup-light.avif">
    <img src="docs/assets/nb/android-setup-still-light.webp" alt="Introduksjonen i FSB: Slå på FSB i Android-innstillingene, skann koden fra agenten din, tillat sammenkobling, og så er du klar." width="220" hspace="8"></picture></a>
  <a href="https://full-selfbrowsing.com/nb/android"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-demo-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-demo-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/nb/android-demo-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/nb/android-demo-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/nb/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/nb/android-demo-dark.avif">
    <source type="image/avif" srcset="docs/assets/nb/android-demo-light.avif">
    <img src="docs/assets/nb/android-demo-still-light.webp" alt="En agent åpner klokken fra startskjermen, starter en nedtelling på ti minutter og går tilbake til startskjermen. FSBs oransje glød og statusindikator viser hvert trinn." width="220" hspace="8"></picture></a>
  <br>
  Agenten din trykker og skriver i dine egne apper. Ta på skjermen, så tar den pause.<br>
  <a href="https://full-selfbrowsing.com/nb/android"><strong>Last ned Android-appen</strong></a>
</p>
<!-- android-screens:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [Hva er FSB?](#what-is-fsb) · [Koble til agenten din](#connect-your-agent) · [Legg til telefonen](#fsb-for-android) · [Hvorfor FSB](#why-fsb) · [Første oppgave](#try-it-in-your-agent) · [Arkitektur](#architecture) · [Benchmark](#benchmark) · [Blogg](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## Hva er FSB?

**Kan du gjøre det i nettleseren eller på telefonen, kan agenten din gjøre det for deg.**

AI-agenter som Claude Code, Codex og Cursor kan jobbe med filene dine, koden din og de få tjenestene som har en kobling. Det meste av nettet har ingen: leverandørportaler, administrasjonspaneler, sakssystemer, testmiljøer og prissiden til en konkurrent. Mye annet skjer bare i en app på telefonen. FSB gir agenten din begge deler, din egen Chrome og din egen Android-telefon, pålogget som deg, så den kan gjøre jobben der.

**Hva folk bruker det til**

- **Akseptansetesting og kvalitetssikring.** Agenten klikker seg gjennom et testmiljø som en ekte bruker, eller går gjennom appen din på en ekte telefon. Den logger på, kjører flyten, fyller ut skjemaene og melder fra om hva som gikk galt, og hvor.
- **Konkurrentanalyse.** Den går gjennom konkurrentenes nettsteder, prissider og endringslogger og kommer tilbake med én samlet sammenligning.
- **Saker og bestillinger.** Den sjekker saker, bestillinger og søknader i portaler uten API, og leveringer i apper uten nettsted. Den kan også vente til en status endres.
- **Avmelding og opprydding.** Den går gjennom nyhetsbrev, prøveperioder og abonnementer og slår av dem du ikke vil ha.
- **Kassen i nettbutikker.** Den finner varen, sammenligner selgere, fyller handlekurven og fyller ut leveringsskjemaet. I nettleseren fylles det lagrede kortet bare ut etter at du har godkjent det, og utfylling av kortet legger aldri inn bestillingen.
- **Daglige gjøremål.** Den kopierer data mellom et regneark og et nettskjema, laster opp filer og endrer den samme innstillingen i et dusin dashbord. På telefonen starter den en nedtelling eller finner en innstilling.

**Hvorfor din egen nettleser og telefon**

- **Påloggingene dine er trygge.** Agenten bruker nettsteder og apper du allerede er pålogget. Når ett av dem ber om pålogging, fyller FSB den ut fra hvelvet på den enheten, så passordet aldri går gjennom chatten.
- **Du kan følge med.** I nettleseren holder agenten seg i sine egne faner og viser et merke på siden mens den jobber. På telefonen viser en statusindikator og en glød hvert trinn, og når du tar på skjermen, tar agenten pause.
- **Du godkjenner det som betyr noe.** På telefonen venter sending, kjøp, sletting og installasjon på at du trykker, og du kan slå av FSB for en hvilken som helst app.
- **Alle agenter.** FSB fungerer med Claude Code, Codex, Cursor, VS Code og alle apper som støtter MCP, den åpne standarden AI-apper bruker for å koble til verktøy.

**Slik henger det sammen:** FSB-utvidelsen leser og klikker i nettleseren, og [Android-appen](android/README.nb.md) leser og trykker på telefonen. Et lite hjelpeprogram på datamaskinen, `fsb-mcp-server`, kobler begge til agenten din. Én kommando setter det opp, og telefonen kobles sammen via Wi-Fi, uten kabel og [uten USB-feilsøking](android/README.nb.md#usb-debugging).

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Fungerer med alle sammen

Installer [FSB fra Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) i profilen du vil at agenten skal bruke. Hold et vanlig nettleservindu åpent. På den samme datamaskinen trenger du Node.js 18.20+ med `npx` og Chromium 116+ for datamaskin.

<!-- install-picker:start -->
<details open>
<summary><strong>Én kommando. Velg agenten din.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="Installasjonskommandoen veksler mellom Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode og Cline.">
  </picture>
</summary>

[Se oppsettet på 36 sekunder](https://full-selfbrowsing.com/nb/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Start Claude Code på nytt, åpne `/mcp`, og se etter `fsb`. Eller installer [Full Self Browsing-tillegget](https://github.com/fullselfbrowsing/fsb-claude-plugin), som legger til FSB-ferdigheten med en låst serverversjon: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Bruk bare én av måtene.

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
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

Når klienten er lastet inn på nytt, ser du etter `fsb` og `open_tab` blant MCP-verktøyene. Modellen som allerede er koblet til klienten din, kan nå lese og utføre handlinger i den nettleseren. [Alle klientkonfigurasjoner](mcp/docs/clients.md) · [Se støttede agenter](https://full-selfbrowsing.com/nb/#works-with)

<a id="fsb-for-android"></a>

<details>
<summary><strong>Legg til Android-telefonen din</strong> · Android 11 eller nyere</summary>

<!-- android-setup:start -->

1. **Installer appen** · [Last ned Android-appen](https://full-selfbrowsing.com/nb/android#download)<br>Åpne filen, og tillat installasjonen. Google Play Protect kan vise en advarsel først.
2. **Slå den på**<br>I FSB trykker du på <strong>Kom i gang</strong> og deretter <strong>Åpne innstillingene</strong>. Slå på <strong>Full Self Browsing</strong>.<br>**Blokkerer Android den?** I FSB åpner du <strong>Info om appen</strong>, trykker på <strong>⋮</strong> og velger <strong>Tillat begrensede innstillinger</strong>. Prøv deretter på nytt. <a href="https://support.google.com/android/answer/12623953">Android-hjelp</a>
3. **[Legg til FSB i agenten din](#connect-your-agent)**
4. **Koble dem sammen**<br>Når begge er på samme Wi-Fi, sier du <strong>«Koble sammen med FSB på telefonen min»</strong> til agenten. I FSB trykker du på <strong>Skann kode</strong> og deretter <strong>Tillat sammenkobling</strong>.

<!-- android-setup:end -->

[Flere måter å installere og koble sammen på](android/README.nb.md#put-fsb-on-your-phone)

Telefonen kan også jobbe helt uten datamaskin. Bruk bryteren **Slå på kontinuerlig talemodus** under **Innstillinger** i appen, trykk på lydbølgeknappen i varselet fra FSB, og si hva du vil ha gjort. Mens tale er på, går det du sier, og innholdet på skjermene FSB jobber med, til OpenRouter: gjennom FSBs server med Gratiskreditt og rett fra telefonen med din egen nøkkel.

[Hele veiledningen for FSB for Android](android/README.nb.md) · [Slik fungerer tale](android/README.nb.md#voice)

</details>
<details>
<summary><strong>Du bestemmer</strong> · godkjenninger, regler for apper og Avslutt</summary>

Telefonen er din, så sperrene kjører på telefonen, der en villedet modell ikke kan godkjenne dem.

- **Du godkjenner det som betyr noe.** Sending, kjøp, sletting, installasjon, nye tillatelser og kontoendringer venter på at du trykker på telefonen. Bare du kan oppheve dette, også for lagrede kort, ved å slå på **Hopp over godkjenninger** i Innstillinger i appen. Da er det bare apper som er satt til Av, som fortsatt er blokkert.
- **Du bestemmer for hver app.** Under **Beskyttelse** er hver app satt til Automatisk, Spør eller Av, og en app du ikke har valgt noe for, følger en standard du bestemmer. Til å begynne med er alle apper satt til Automatisk unntatt autentiseringsapper, så sett banken, e-posten og meldingene dine til Av eller Spør først hvis du vil holde dem utenfor. En app som er satt til Av eller Spør, kan fortsatt vise varslene sine til agenten i varselpanelet.
- **Avslutt.** Trykk på **Avslutt** i appen eller i varselet, eller trykk raskt på volum ned tre ganger. Det opphever sammenkoblingen og slår av tjenesten.
- **Låst betyr låst.** Et kall som trenger telefonen mens den er låst, avvises, og agenten får vite hvorfor. Du kan la FSB vekke og låse opp telefonen for den: Slå på **La agenten vekke telefonen** i Innstillinger, som først ber om PIN-koden til låseskjermen.
- **Hemmelighetene dine blir der de er.** Lagrede passord og kortnumre sendes aldri til datamaskinen eller agenten din.

[Alle reglene i detalj](android/docs/phone-capabilities.md#your-rules-for-each-app)

</details>

<a id="why-fsb"></a>

## Hvorfor FSB

Andre måter å gi en agent en nettleser på starter enten en ny uten påloggingene dine, eller kobler seg til Chrome gjennom feilsøkingsporten, og da må Chrome startes på nytt i en egen modus. Slik er de sammenlignet med FSB:

<!-- browser-access:start -->

| | Sandkasse eller hodeløs | CDP-tilkobling | **FSB-utvidelsen** |
| --- | --- | --- | --- |
| Pålogginger | Ny økt som standard | Økter i feilsøkingsprofilen | **Påloggingene du allerede har i Chrome** |
| Oppsett | Start en nettleser eller kontekst | Start Chrome med ekstern feilsøking aktivert | **Legg til utvidelsen i profilen din** |
| Synlighet | Skjermbilder, spor eller et synlig vindu | Feilsøkingsvindu eller klientlogger | **Klientmerke på siden** |
| Isolering av agenter | Separate nettleserkontekster | Klienten administrerer kontekster eller faner | **Faner avgrenset per agent** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> FSBs endringsrapport inspirerte handlingskvitteringene til Gregory Shevchenko. Det kontrollerte eksperimentet hans med nettleser-MCP viser hvordan stabile svar kan hjelpe prompt caching.
>
> [Hva en uavhengig forsker lærte av FSBs handlingskvitteringer](https://full-selfbrowsing.com/nb/blog/action-receipts)

<!-- research-callout:end -->

> Jeg har brukt det til research, utfylling av skjemaer og noen gjentakende oppgaver, og det har allerede spart meg for mye tid.
>
> [Anmeldelse i Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot sammenlignet FSB med sin egen skjermbildebaserte nettleser på de samme oppgavene og publiserte resultatene. [Les sammenligningen](https://full-selfbrowsing.com/nb/blog/grok-bot-benchmark) · [Derfor kjører FSB inne i din egen Chrome](https://full-selfbrowsing.com/nb/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## Prøv det i agenten din

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

Agenten trenger to opplysninger fra siden, en overskrift og en linkadresse. Åpne hvert kall for å se hvor de kommer fra.

<details>
<summary><strong>Åpne oppgavefanen</strong> · <code>open_tab</code></summary>

Agenten åpner [Om FSB-siden](https://full-selfbrowsing.com/nb/about). Nettleseren returnerer en fane-ID som brukes i begge lesingene. Dette eksempelet bruker Codex. Bruk `Claude` for Claude Code eller `Cursor` for Cursor.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>Les tittelen på demoen</strong> · <code>get_text</code></summary>

Bruk `get_dom_snapshot` til å finne demoartikkelen på siden, og les deretter overskriften. Bytt ut `42` med fane-ID-en fra `open_tab` i begge eksemplene. Overskriften er **Nine agents in nine tabs with FSB**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Finn linken til videoen</strong> · <code>get_attribute</code></summary>

På siden heter linken **Watch on YouTube**. `href`-attributtet gir den samme adressen du kommer til når du følger linken i Chrome. [Se demoen](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Hva mer kan jeg be agenten om?

| Gi agenten en oppgave | Hva FSB bidrar med |
| --- | --- |
| «List opp sakene som er tildelt meg på denne tavlen, med linker.» | Sidestrukturen, linkadressene og teksten i den påloggede fanen. |
| «Følg med på dette bygget til statusen endres.» | En overvåking av statuselementet. Agenten kan vente på hendelsen eller sjekke igjen senere. |
| «Finn operasjonene som er tilgjengelige for denne appen.» | Navngitte appfunksjoner, parameterne deres og en kontroll av om nettstedet er klart. |
| «Vis meg trinnene fra den nettleserkjøringen.» | Handlingshistorikken for økten og dataene som finnes for ny kjøring. |
| «Søk i Maps etter en kafé i nærheten av meg.» | Et ferdig søk i Maps på [Android-telefonen din](#fsb-for-android). Telefonen ber deg godkjenne det først. |
| «Åpne Innstillinger på telefonen min, og si meg hvilken Android-versjon den kjører.» | De samme verktøynavnene som i nettleseren, med telefonen som enda en oppføring i `list_browsers`. |

MCP-klienter kan lese lagret minne på `fsb://memory`. Den reserverte ressursen `fsb://site-guides` returnerer for øyeblikket en tom veiledning. [Nettleserverktøy, ressurser og instrukser](mcp/docs/browser-tools.md)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## Arkitektur

Agenten din velger handlingen. Den lokale MCP-serveren sender den videre til FSB-utvidelsen i nettleseren din. Utvidelsens bakgrunnsarbeider sender sideoperasjoner til innholdsskriptet i oppgavefanen. På en sammenkoblet Android-telefon, som serveren når via Wi-Fi eller kabelen, gjør FSBs tilgjengelighetstjeneste skjermen om til tekst eller utfører bevegelsen. Sidetekst, linker og resultater av handlinger går tilbake til den samme samtalen.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: Slik kobler FSB agenten din til nettleseren og telefonen
    accDescr: AI-agenten din kaller den lokale fsb-mcp-server via stdio eller Streamable HTTP. Serveren kobler seg til utvidelsens bakgrunnsarbeider gjennom en WebSocket på localhost. Bakgrunnsarbeideren sender sideoperasjoner til innholdsskriptet i oppgavefanen, der du allerede er pålogget. Den samme serveren kobler seg til FSB-appen på en Android-telefon via kryptert Wi-Fi eller USB-kabelen, og appens tilgjengelighetstjeneste leser og styrer appen på skjermen.
    subgraph Agent["AI-agenten din"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · alle MCP-klienter"]
    end
    subgraph Phone["Android-telefonen din"]
        App["FSB for Android<br/>tilgjengelighetstjeneste"]
        Screen["Appen på skjermen<br/>apper der du er pålogget"]
        App <--> Screen
    end
    subgraph Computer["Datamaskinen din"]
        Server["fsb-mcp-server<br/>lokal MCP-server"]
        subgraph Browser["Nettleseren din"]
            Worker["FSB-utvidelsen<br/>bakgrunnsarbeider"]
            Script["Innholdsskript"]
            Page["Oppgavefane<br/>nettsteder der du er pålogget"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio eller Streamable HTTP"| Server
    Server <-->|"WebSocket på localhost"| Worker
    Server <-->|"Wi-Fi eller USB"| App
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker,App fsb
```

[Broens arkitektur i detalj](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>Inne i utvidelsen</strong> · bakgrunnsarbeider, sideskript og modelleverandører</summary>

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

Linjen på siden og kontrollpanelet snakker med den samme bakgrunnsarbeideren. Direkte MCP-kall bruker modellen i klienten din. For en hel oppgave ber `run_task` leverandøren som er konfigurert i utvidelsen, om å planlegge og utføre den. I Chrome åpner ikonet i verktøylinjen en linje på siden for den innebygde autopiloten, som kjører på en ny agentsløyfe ([beslutning 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)). Den krever utvidelse 1.1.0 eller nyere, og 1.0.0 kjører bare MCP i Chrome. Safari har den samme linjen, med en API-leverandør som motor ([beslutning 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)). `run_task` er ikke tilgjengelig der. I Safari er `upload_file` ikke tilgjengelig ennå og returnerer `no_granted_folders`, så be brukeren legge ved filen, eller bruk `drop_file` for tekstinnhold ([kjent begrensning](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). Kontrollpanelet beholder økthistorikk, minne og grafen over testede nettsteder mellom kjøringer. [Veiledning for utvidelsen](extension/README.md)

</details>
<details>
<summary><strong>Følg et kall gjennom broen</strong> · transport, profiler og faner</summary>

En stdio-klient starter `fsb-mcp-server` som en lokal prosess. En Streamable HTTP-klient kobler seg til serverens lokale `/mcp`-endepunkt. Utvidelsen kobler seg til WebSocket-broen. `open_tab` returnerer fane-ID-en som brukes i senere lesinger og handlinger, så ulike agenter kan jobbe i sine egne faner. `close_tab` nekter å lukke den aktive fanen med mindre kallet har `allow_active: true`. I utgivelser med valg av nettleser lar `list_browsers` en agent velge en tilkoblet profil før den åpner fanen sin.

Kjør `npx -y fsb-mcp-server@latest doctor` for å se hvilken nettleser som er tilkoblet, eller `npx -y fsb-mcp-server@latest status --watch` for å følge tilkoblingene direkte. [Transport og diagnostikk](mcp/docs/runtime.md) · [Eierskap til nettlesere og faner](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Kompatibilitet mellom utgivelser](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## Benchmark

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Andel fullførte oppgaver i Online-Mind2Web. Den oransje søylen er FSB. Åpne rapporten for å se utfallet av oppgavene og hvordan de ble vurdert." width="100%">
  </picture>
</a>

<details>
<summary><strong>Sammenlign resultatene i en tabell</strong></summary>

<!-- benchmark-table:start -->

FSB fullførte **277 av 300 oppgaver (92,3 %)** i kjøringen som ble vurdert av AI. De andre resultatene kommer fra den publiserte resultatlisten.

| Agent | Gjennomsnittlig andel fullførte oppgaver |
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

[Les hvordan nettleseroppgavene ble vurdert](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Veiledning og resultater for benchmarken](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## Fra bloggen

<!-- blog-posts:start -->

- **[FSB er MIT-lisensiert](https://full-selfbrowsing.com/nb/blog/fsb-is-mit)**<br>Chrome-utvidelsen, MCP-serveren og nettstedet er tilbake under MIT. Her ser du hva du kan gjøre med koden, og hvordan du oppdaterer eldre omtaler.
- **[Gi Claude Code den ekte Chrome-nettleseren din](https://full-selfbrowsing.com/nb/blog/claude-code-real-chrome)**<br>Koble Claude Code til Chrome-profilen du allerede bruker. Installer FSB, registrer MCP-serveren for nettleseren, og prøv den første arbeidsflyten der du er pålogget.
- **[Hva en uavhengig forsker lærte av FSBs handlingskvitteringer](https://full-selfbrowsing.com/nb/blog/action-receipts)**<br>FSBs endringsrapport inspirerte handlingskvitteringene til Gregory Shevchenko. Det kontrollerte eksperimentet hans med nettleser-MCP viser hvordan stabile svar kan hjelpe prompt caching.
- **[Webwright og hvorfor ekte økter er nyttige](https://full-selfbrowsing.com/nb/blog/webwright-real-sessions)**<br>Microsofts Webwright gjør nettleserarbeid om til skript som kan brukes på nytt. FSB kobler en MCP-klient til Chrome-profilen du allerede har. Hver tilnærming bevarer sin egen type tilstand.
- **[Derfor kjører FSB inne i din egen Chrome](https://full-selfbrowsing.com/nb/blog/why-fsb-runs-in-chrome)**<br>FSB jobber gjennom en Chrome-utvidelse i nettleserprofilen du allerede har. Se hvordan det er sammenlignet med hodeløse nettlesere og CDP-tilkobling, og hva hver tillatelse brukes til.
- **[Grok Bot testet FSB mot sin egen nettleser](https://full-selfbrowsing.com/nb/blog/grok-bot-benchmark)**<br>Grok Bot sammenlignet FSB med sin egen skjermbildebaserte nettleser på de samme oppgavene. Det publiserte sammendraget viser resultater totalt og per kategori, utvalgte oppgaveresultater og forbehold.

<!-- blog-posts:end -->

[Alle innlegg](https://full-selfbrowsing.com/nb/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## Veiledninger

- **Jobb i en nettleser.** Utforsk [appfunksjoner](mcp/docs/browser-tools.md#capabilities-2), [MCP-ressurser](mcp/docs/browser-tools.md#resources-and-prompts), [hvelvet](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) og [ny kjøring av økter](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Jobb på en telefon.** [FSB for Android](android/README.nb.md) · [Installer, koble sammen og feilsøk](android/docs/android-distribution.md) · [Hvelv, innstillinger, avspilling og regler](android/docs/phone-capabilities.md)
- **Se det i bruk.** [Skjermbilder i full størrelse](docs/assets/screenshots/) · [Demotrailer](https://www.youtube.com/watch?v=osNHSquClo0) · [Bruksstatistikk i sanntid](https://full-selfbrowsing.com/nb/stats)
- **Bygg med FSB.** [Agentferdighet](skills/fsb/USAGE.md) · [Dokumentasjonsoversikt](docs/README.md) · [Bidra](CONTRIBUTING.md) · [Versjonsnotater](CHANGELOG.md) · [MIT-lisens](LICENSE)

---

**Bli med i fellesskapet:** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB er ikke tilknyttet KeePassXC eller KeePass.

The Android robot is reproduced or modified from work created and shared by Google and used according to terms described in the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).
