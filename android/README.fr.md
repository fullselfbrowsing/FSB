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

**FSB for Android donne à votre agent IA des outils pour utiliser le téléphone Android posé à côté de vous.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 ou version ultérieure"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Association par Wi-Fi ou USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="Le paquet fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Téléchargements npm mensuels de fsb-mcp-server"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Étoiles sur GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Tickets"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  L’appli et ce README sont disponibles en 15 langues.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <strong>Français</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, trois téléphones à la fois : l’agent au travail dans les Paramètres, l’onglet Aperçu et une approbation, puis Sessions, le lecteur et Protection, puis l’association, le Coffre-fort et les Paramètres." width="100%">
  </picture>
</a>

[Présentation](#what-is-fsb-for-android) · [Connecter votre agent](#connect-your-agent) · [Installer sur le téléphone](#put-fsb-on-your-phone) · [Faut-il le débogage USB ?](#usb-debugging) · [Première tâche](#try-it-in-your-agent) · [Architecture](#architecture) · [Sécurité](#safety) · [État](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## Qu’est-ce que FSB for Android ?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/fr/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/fr/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/fr/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/fr/android-demo-light.avif">
    <img src="../docs/assets/fr/android-demo-still-light.webp" alt="Depuis l’écran d’accueil, un agent ouvre l’horloge, lance un minuteur de dix minutes et revient à l’accueil. La lueur orange et la pastille d’état de FSB montrent chaque étape." width="220">
  </picture>
</p>

**Votre agent utilise votre téléphone comme vous : il lit l’écran, touche, écrit et fait défiler.**

Les agents IA comme Claude Code, Codex et Cursor savent travailler avec vos fichiers et votre code et, avec [Full Self Browsing](https://github.com/fullselfbrowsing/FSB), dans votre navigateur. Mais bien des choses ne se passent que dans une appli de téléphone. FSB for Android donne à votre agent ce téléphone, le vôtre, avec les applis où vous êtes déjà connecté. Les noms d’outils sont les mêmes que dans le navigateur, et le téléphone est une entrée de plus dans `list_browsers`.

**Ce que vous pouvez lui confier**

- **Tester une appli.** L’agent parcourt votre version sur un vrai téléphone, remplit les formulaires et signale ce qui a cassé, et où.
- **Les démarches qui passent par une appli.** Il vérifie une commande, un ticket ou une livraison dans une appli qui n’a pas de site web.
- **Attendre.** Il surveille une ligne à l’écran et peut signaler quand elle change.
- **Se connecter.** Il remplit un identifiant enregistré dans le coffre-fort du téléphone et ne voit jamais le mot de passe.

**Pourquoi votre propre téléphone**

- **Aucun câble nécessaire.** Le téléphone s’associe par Wi-Fi, [sans débogage USB ni sans fil](#usb-debugging).
- **Vous pouvez regarder, et l’arrêter.** Le téléphone affiche une pastille et une lueur pendant que l’agent travaille. Touchez l’écran et il se met en pause.
- **Vos secrets restent en place.** Les mots de passe et numéros de carte enregistrés ne sont jamais envoyés à votre ordinateur ni à votre agent.
- **L’agent de votre choix.** FSB fonctionne avec toute application compatible avec MCP, le standard ouvert qui permet aux applications d’IA d’utiliser des outils.

**Comment tout s’assemble :** l’appli du téléphone lit l’écran et touche. Un petit programme sur votre ordinateur, `fsb-mcp-server`, la relie à votre agent. C’est le même que FSB utilise pour votre navigateur : une seule entrée dans votre agent sert aux deux.

<a id="connect-your-agent"></a>

## Connecter votre agent

Il vous faut Node.js 18.20 ou une version ultérieure sur l’ordinateur où tourne votre agent. Si votre agent a déjà FSB pour le navigateur, relancez la commande : la prise en charge du téléphone est arrivée avec la version 1.0.0.

<details open>
<summary><strong>Une commande pour connecter votre agent</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="La commande d’installation défile pour Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode et Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Redémarrez Claude Code, ouvrez `/mcp` et cherchez `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Ouvrez une nouvelle session Codex. Dans l’interface en ligne de commande, ouvrez `/mcp` et cherchez `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Rechargez Cursor et ouvrez les outils MCP dans les réglages de Cursor.

</details>
<details>
<summary><strong>Autres clients</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline et OpenClaw</summary>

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

Dans la configuration de votre application, ajoutez la commande suivante pour lancer un serveur MCP via stdio.

```sh
npx -y fsb-mcp-server@latest
```

**Tous les clients compatibles**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Une fois le client rechargé, cherchez `fsb` et `pair_phone` parmi ses outils MCP. [Configurations des clients](../mcp/docs/clients.md)

<details>
<summary><strong>Lancer le serveur depuis ce dépôt</strong></summary>

Le serveur se trouve dans `mcp`. Utilisez Node.js 24. Depuis la racine du dépôt :

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Faites ensuite pointer votre client vers `node /absolute/path/to/FSB/mcp/build/index.js` via stdio, à la place de la commande `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## Installer FSB sur votre téléphone

<a id="usb-debugging"></a>

### Faut-il le débogage USB ou le débogage sans fil ?

**Non, ni pour associer ni pour utiliser FSB en Wi-Fi.** Le téléphone et l’ordinateur communiquent directement : les Options pour les développeurs peuvent rester désactivées. Le débogage ne sert que si vous choisissez le câble ou installez avec `adb` :

| Ce que vous voulez faire | Débogage USB | Débogage sans fil |
| --- | --- | --- |
| **Associer et utiliser FSB en Wi-Fi** | **Inutile** | **Inutile** |
| Installer en ouvrant l’APK sur le téléphone | Inutile | Inutile |
| Installer avec `adb` depuis l’ordinateur | L’un ou l’autre | L’un ou l’autre |
| Associer et utiliser FSB par le câble USB | Nécessaire | Inutile |

### Installer et associer

Il vous faut Android 11 ou une version ultérieure.

**1. Obtenez l’APK.** Téléchargez-le depuis la [page des versions](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). Il est signé, et FSB [se met ensuite à jour tout seul](docs/phone-capabilities.md#updates). Vous pouvez aussi [le compiler vous-même](docs/android-distribution.md#install-without-usb-debugging).

**2. Installez-le, d’une façon ou de l’autre :**

- **Sur le téléphone, sans débogage.** Ouvrez l’APK sur le téléphone et autorisez l’installation quand Android le demande. Google Play Protect peut afficher un avertissement et, dans certains pays, bloquer une appli ouverte ainsi. Utilisez alors `adb`.
- **Depuis l’ordinateur, avec `adb`.** Activez le débogage USB ou sans fil, connectez le téléphone et lancez :
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Activez le service.** Ouvrez FSB sur le téléphone, touchez **Paramètres d’accessibilité** et activez Full Self Browsing. Si Android le bloque, ouvrez d’abord **Paramètres → Applis → Full Self Browsing → Infos sur l’appli → ⋮ → Autoriser les paramètres restreints**. [Aide Android](https://support.google.com/android/answer/12623953)

**4. Associez en Wi-Fi.** Mettez le téléphone et l’ordinateur sur le même réseau et gardez votre agent ouvert. Demandez-lui d’associer votre téléphone, ou affichez le code vous-même :

```sh
npx -y fsb-mcp-server@latest pair --phone
```

Sur le téléphone, choisissez **Scanner le QR d’association**, vérifiez que l’adresse affichée est celle de votre ordinateur, puis choisissez **Autoriser l’association**. Un code sert une seule fois et expire au bout de 60 secondes. Une association dure 60 jours, ou jusqu’à ce que vous coupiez l’agent ou la supprimiez.

<details>
<summary><strong>Le téléphone n’atteint pas l’ordinateur</strong> · dépannage Wi-Fi</summary>

- **Le même réseau.** Les deux doivent s’y trouver chaque fois que vous utilisez FSB, pas seulement pour associer.
- **Les réseaux Wi-Fi d’invités et de bureau** isolent souvent les appareils. Utilisez votre propre réseau, ou le câble.
- **Pare-feu.** Autorisez `node` à accepter des connexions sur le port 7227 si votre ordinateur le demande.
- **VPN.** Ajoutez `--host 192.168.1.23`, avec l’adresse Wi-Fi de votre propre ordinateur.
- **Nouveau réseau ou nouvelle adresse.** Le téléphone retrouve l’ordinateur tout seul. Sinon, associez de nouveau avec un code neuf.

La connexion est chiffrée, et le téléphone n’accepte que le certificat dont l’empreinte figure dans le code. [En savoir plus sur l’association en Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Utiliser plutôt le câble USB</strong> · nécessite le débogage USB</summary>

Activez le débogage USB, branchez le téléphone, acceptez **Autoriser le débogage USB** et ajoutez à votre PATH le `adb` des Platform Tools du SDK Android. Lancez ensuite :

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Ou demandez à votre agent d’appeler `pair_phone` avec `mode: "usb"`. Ne redirigez pas vous-même le téléphone vers le port 7225 de l’ordinateur : c’est le hub du navigateur, et n’importe quelle appli du téléphone pourrait l’atteindre. [Détails sur le câble](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Essayer avec votre agent

```text
Sur mon téléphone, ouvre les Paramètres
et dis-moi quelle version d’Android il a.
```

L’agent trouve le téléphone, ouvre une appli, lit l’écran et touche par ref. Ouvrez chaque appel pour voir ce qu’il envoie. Cet exemple utilise Claude Code. Dans ces applis, mettez `Codex` ou `Cursor` pour `client`.

<details>
<summary><strong>Trouver le téléphone</strong> · <code>list_browsers</code></summary>

Le téléphone figure à côté de vos navigateurs avec `kind: "android"`, une clé comme `android-1a2b3c4d` et l’appli au premier plan. Il n’est jamais le choix par défaut : l’agent le nomme une fois.

```json
{}
```

</details>
<details>
<summary><strong>Ouvrir l’appli</strong> · <code>open_tab</code></summary>

Sur un téléphone, les applis sont des onglets. `app://` suivi d’un nom de paquet ouvre une appli. Nommer `browser: "android"` fait passer la session sur le téléphone, et les appels suivants qui ne nomment pas de navigateur y restent.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Lire l’écran</strong> · <code>get_page_snapshot</code></summary>

L’instantané est l’arbre d’accessibilité du téléphone dans la grammaire markdown de FSB. Le texte de l’appli est placé entre des marqueurs de contenu non fiable. Version abrégée :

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
<summary><strong>Toucher par ref</strong> · <code>click</code></summary>

Une ref de l’instantané sert de sélecteur. Un autre instantané lit la ligne de la version.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Que puis-je demander d’autre à mon agent ?

| Tâche à confier à l’agent | Ce que fournit le téléphone |
| --- | --- |
| « Cherche un café près de moi dans Maps. » | `search_capabilities`, puis `invoke_capability`. Le téléphone vous demande d’approuver chacune. |
| « Connecte-moi à cette appli avec mon identifiant enregistré. » | `fill_credential` avec la `ref` du champ. Le remplissage se fait sans demande tant que le téléphone est déverrouillé, et le secret ne quitte jamais le téléphone. |
| « Préviens-moi quand l’état de cette livraison change. » | `trigger`, qui surveille une ref ou un ID de ressource. L’agent consulte `get_trigger_status` plus tard. |
| « Montre-moi ce que tu as fait sur mon téléphone. » | L’onglet Sessions du téléphone rejoue chaque session et peut l’enregistrer en vidéo dans votre galerie. L’agent voit `list_sessions` et `get_session_detail`. |

<details>
<summary><strong>Correspondance des outils du navigateur sur un téléphone</strong></summary>

| Objectif | Appel |
| --- | --- |
| Ouvrir une appli | `open_tab` ou `navigate` avec `app://<package>`, ou un lien `https` |
| Voir les applis ouvertes | `list_tabs` avec `browser: "android"` |
| Changer d’appli | `switch_tab` avec un identifiant de fenêtre |
| Applis récentes, accueil | `press_key` avec `recents` ou `home`. `close_tab` revient à l’accueil |
| Retour | `go_back` |
| Actionner une commande par son nom | `click` avec `text` |
| Choisir dans une liste | `select_option` |
| Appui long | `right_click` |
| Pages de paramètres, raccourcis, partage | `search_capabilities`, puis `invoke_capability` |
| Voir les pixels, ou ceux d’un élément | `capture_screenshot` |
| Les réglages de FSB lui-même sur le téléphone | `settings` |

Un téléphone refuse `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` et `refresh` avec `TOOL_NOT_ON_PHONE`, et indique quoi utiliser à la place. Il refuse aussi l’exécuteur de tâches (`run_task`, `stop_task`, `get_task_status`) et les deux outils de relecture. Rien n’est envoyé au téléphone. [Le téléphone comme navigateur](docs/android-distribution.md#the-phone-as-a-browser) · [Capacités et lecture](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Parlez-lui

Le téléphone peut aussi travailler sans aucun ordinateur. Dans **Paramètres**, sous **Agent et sécurité**, activez **Activer le mode vocal continu**. Il fonctionne avec les crédits offerts jusqu’à ce que vous y connectiez votre propre compte [OpenRouter](https://openrouter.ai), qui vous laisse aussi choisir les modèles. La notification de FSB affiche alors un bouton en forme d’onde. Touchez-le et dites ce que vous voulez. FSB commence dès vos premiers mots, accepte les corrections pendant qu’il travaille, et s’arrête quand vous touchez le bouton d’arrêt de la pastille ou dites au revoir.

Tant que la voix est active, ce que vous dites et le contenu des écrans sur lesquels FSB travaille sont envoyés à OpenRouter : par le serveur de FSB avec les crédits offerts, et directement depuis le téléphone avec votre propre clé. FSB ne garde ni enregistrement ni transcription de vos paroles. Les mêmes approbations, les règles par appli et **Couper** s’appliquent, verrouiller le téléphone met fin à tout, et votre agent associé attend que vous ayez terminé. [Comment fonctionne la voix](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Architecture

Votre agent choisit l’action. Le serveur MCP local la transmet au téléphone par Wi-Fi ou par le câble. Sur le téléphone, le service d’accessibilité de FSB transforme l’écran en texte ou effectue le geste, et le résultat revient dans la même conversation.

```mermaid
flowchart TB
    accTitle: Comment FSB for Android relie votre agent à votre téléphone
    accDescr: Votre agent IA appelle le serveur local fsb-mcp-server via stdio. Le serveur atteint l’appli FSB du téléphone par Wi-Fi chiffré ou par le câble USB. Le service d’accessibilité de l’appli lit l’appli à l’écran et y agit. Le même serveur atteint l’extension FSB de votre navigateur.
    subgraph Agent["Votre agent IA"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · tout client MCP"]
    end
    subgraph Computer["Votre ordinateur"]
        Server["fsb-mcp-server<br/>serveur MCP local"]
        Browser["Extension FSB<br/>votre navigateur"]
    end
    subgraph Phone["Votre téléphone Android"]
        direction LR
        App["FSB for Android<br/>service d’accessibilité"]
        Screen["L’appli à l’écran<br/>vos applis déjà connectées"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, chiffré"| Phone
    Server <-->|"Câble USB, via adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Dans l’appli</strong> · instantané, actions, surimpression, coffre-fort et enregistrements</summary>

- **Instantané.** L’écran sous forme de texte, une ligne avec une ref `eN` par élément. Les champs de mot de passe et les codes à usage unique sont masqués.
- **Actions.** Toucher, écrire, faire défiler et Retour sont des actions d’accessibilité et des gestes.
- **Surimpression.** La pastille d’état, la lueur des bords et la mise en évidence des actions que vous voyez pendant que l’agent travaille.
- **Coffre-fort.** Identifiants et cartes dans un fichier KeePass (.kdbx) chiffré, protégé par un code PIN. L’agent voit les titres, les noms d’utilisateur et les quatre derniers chiffres d’une carte, jamais un mot de passe ni un numéro complet. [Le coffre-fort](docs/phone-capabilities.md#the-vault)
- **Enregistrements.** L’onglet Sessions rejoue ce que l’agent a fait. Les enregistrements restent sur le téléphone, sauf si vous en enregistrez un dans votre galerie. [Lecture des sessions](docs/phone-capabilities.md#session-playback)
- **Paramètres.** Thème, 15 langues, conservation, délai d’approbation, options de confidentialité et plus encore. [Tous les paramètres](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Suivre un appel dans le serveur</strong> · ports, sessions et plusieurs agents</summary>

Le serveur utilise quatre ports sur votre ordinateur :

| Port | Usage |
| --- | --- |
| 7225 | Le hub auquel se connectent les extensions de navigateur |
| 7226 | Le mode HTTP |
| 7227 | Le téléphone en Wi-Fi |
| 7228 | Le téléphone par le câble |

Seul le port 7227 est ouvert à votre réseau. Il accepte les adresses privées et n’est ouvert que tant qu’un téléphone est associé ou qu’un code attend. Un appel qui ne nomme pas de navigateur va à un navigateur. Nommer `browser: "android"` dans `open_tab` ou `list_tabs` fait passer la session sur le téléphone jusqu’à ce qu’un navigateur soit de nouveau nommé. [Guide de distribution et d’installation](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Sécurité

Le téléphone est à vous : les garde-fous fonctionnent donc sur le téléphone, là où un modèle trompé ne peut pas les approuver.

- **Vous approuvez ce qui compte.** Les envois, achats, suppressions, installations, autorisations et changements de compte attendent que vous touchiez l’écran du téléphone. Personne d’autre que vous ne peut lever cette attente, y compris pour les cartes enregistrées : activez **Ignorer les autorisations** dans les Paramètres. Seules les applis sur Désactivé restent alors bloquées.
- **Vous décidez appli par appli.** Dans **Protection**, chaque appli est sur Auto, Demander ou Désactivé, et une appli que vous n’avez pas réglée suit le choix par défaut que vous avez fait. Au départ, toutes les applis sont sur Auto sauf les applis d’authentification : réglez d’abord votre banque, vos e-mails et vos messages sur Désactivé ou Demander si vous voulez les tenir à l’écart. Une appli sur Désactivé ou Demander peut encore montrer ses notifications à l’agent dans le volet des notifications.
- **Touchez pour mettre en pause.** Touchez l’écran et l’agent attend que vous choisissiez **Reprendre l’agent**.
- **Couper.** Touchez **Couper** dans l’appli ou sa notification, ou appuyez trois fois rapidement sur volume bas. Cela met fin à l’association et désactive le service.
- **Les secrets restent sur le téléphone.** Un identifiant enregistré se remplit sans demande tant que le téléphone est déverrouillé. Une carte ne se remplit qu’après votre approbation. L’agent ne peut pas remplir un code à usage unique.
- **Verrouillé veut dire verrouillé.** Un appel qui a besoin du téléphone pendant qu’il est verrouillé est refusé, et l’agent sait pourquoi. L’association reste, il reprend donc dès que vous déverrouillez. Vous pouvez laisser FSB réveiller et déverrouiller le téléphone pour lui : activez **Autoriser l’agent à réveiller le téléphone** dans les Paramètres, qui demande d’abord le code PIN de votre écran de verrouillage.
- **Un seul agent à la fois,** et il ne peut jamais ouvrir l’appli FSB elle-même ni y toucher.
- **Le texte à l’écran est une donnée.** Le texte des applis arrive au modèle marqué comme non fiable.

[Toutes les règles en détail](docs/phone-capabilities.md#your-rules-for-each-app) · [Pourquoi l’appli n’est pas sur Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Télémétrie

L’appli envoie les mêmes rapports anonymes que l’extension de navigateur de FSB : des totaux estimés de tokens par agent et par modèle, plus le total de tokens de chaque tâche vocale, et le nombre d’appels échoués. Ils ne contiennent ni contenu d’écran, ni nom d’appli, ni prompt, ni texte saisi, ni rien du coffre-fort, et ne partent que lorsqu’un agent est connecté, à part un rapport indiquant que l’appli a été installée. Les deux sont activés par défaut. Pour les arrêter, désactivez **Envoyer des données d’utilisation anonymes** dans **Paramètres**, sous **Confidentialité et données**. ML Kit de Google lit le QR d’association et les cartes scannées sur le téléphone, et peut envoyer à Google ses propres données d’utilisation. [Ce qui est envoyé](docs/phone-capabilities.md#telemetry) · [Politique de confidentialité](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## État

FSB for Android 0.1.0 est la première version publiée.

- **Le serveur** prend en charge le téléphone depuis `fsb-mcp-server` 1.0.0.
- **Sur un téléphone :** l’association en Wi-Fi, les outils de l’agent et la surimpression ont été utilisés sur un téléphone Samsung sous Android 17.
- **Sur un émulateur :** la refonte de décembre 2026 y a été vérifiée, en clair et en sombre, et pas encore sur un téléphone. Les captures ci-dessus en viennent, avec des données inventées.
- **Reste à vérifier :** le reste a des tests automatisés, et chaque vérification sur appareil encore à faire est dans [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Compiler et tester depuis les sources</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Les tests du serveur demandent d’abord `npm ci --prefix mcp`. La compilation Android lance aussi `android/check-forbidden.mjs`, qui échoue à la moindre autorisation ou API que cette appli ne doit pas utiliser.

</details>

<a id="guides"></a>

## Guides

- **L’utiliser.** [Installer, associer et dépanner](docs/android-distribution.md) · [Coffre-fort, paramètres, lecture et règles](docs/phone-capabilities.md) · [Limites connues](docs/android-distribution.md#known-limits) · [Captures en taille réelle](docs/assets/screenshots)
- **Y contribuer.** [Vérifications sur appareil](DEVICE-GAP.md) · [Serveur](../mcp/README.md) · [Source du design](design/DESIGN.md) · [Prototype de page miroir](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Icônes de Font Awesome Free par Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB n’est affilié ni à KeePassXC ni à KeePass.
