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

**O FSB for Android dá ao seu agente de IA ferramentas para usar o celular Android que está ao seu lado.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 ou mais recente"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Pareie por Wi-Fi ou USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="O pacote fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Downloads mensais do fsb-mcp-server no npm"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Estrelas no GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  O app e este README estão disponíveis em 15 idiomas.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <strong>Português (Brasil)</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, três celulares por vez: o agente trabalhando nas Configurações, a aba Visão geral e uma aprovação; depois Sessões, o reprodutor e Proteção; depois o pareamento, o Cofre e as Configurações." width="100%">
  </picture>
</a>

[O que é?](#what-is-fsb-for-android) · [Conecte seu agente](#connect-your-agent) · [Instale no celular](#put-fsb-on-your-phone) · [Preciso da depuração USB?](#usb-debugging) · [Primeira tarefa](#try-it-in-your-agent) · [Arquitetura](#architecture) · [Segurança](#safety) · [Situação](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## O que é o FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/pt-BR/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/pt-BR/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/pt-BR/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/pt-BR/android-demo-light.avif">
    <img src="../docs/assets/pt-BR/android-demo-still-light.webp" alt="Na tela inicial, um agente abre o relógio, inicia um timer de dez minutos e volta para o início. O brilho laranja e o indicador de status do FSB mostram cada etapa." width="220">
  </picture>
</p>

**Seu agente usa o celular do mesmo jeito que você: lê a tela, toca, digita e rola.**

Agentes de IA como Claude Code, Codex e Cursor trabalham com seus arquivos e seu código e, com o [Full Self Browsing](https://github.com/fullselfbrowsing/FSB), também no seu navegador. Mas muita coisa só acontece em um app de celular. O FSB for Android dá ao seu agente esse celular, o seu, com os apps em que você já está conectado. Ele usa os mesmos nomes de ferramentas do navegador, e o celular é mais uma entrada em `list_browsers`.

**O que você pode passar para ele**

- **Testar um app.** O agente percorre sua versão em um celular de verdade, preenche os formulários e informa o que quebrou e onde.
- **Tarefas que só existem em um app.** Ele consulta um pedido, um chamado ou uma entrega em um app que não tem site.
- **Esperar.** Ele observa uma linha da tela e pode avisar quando ela muda.
- **Fazer login.** Ele preenche um login salvo no cofre do celular e nunca vê a senha.

**Por que o seu próprio celular**

- **Sem cabo.** O celular é pareado por Wi-Fi, [sem depuração USB nem por Wi-Fi](#usb-debugging).
- **Você pode acompanhar e parar.** O celular mostra um indicador e um brilho enquanto o agente trabalha. Toque na tela e ele pausa.
- **Seus segredos ficam onde estão.** Senhas e números de cartão salvos nunca são enviados ao seu computador nem ao seu agente.
- **Qualquer agente.** Funciona com qualquer app que fale MCP, o padrão aberto que os apps de IA usam para conectar ferramentas.

**Como tudo se encaixa:** o app no celular lê e toca. Um pequeno programa no seu computador, o `fsb-mcp-server`, liga o app ao seu agente. É o mesmo que o FSB usa para o navegador, então uma única entrada no seu agente atende os dois.

<a id="connect-your-agent"></a>

## Conecte seu agente

Você precisa do Node.js 18.20 ou mais recente no computador em que seu agente roda. Se o seu agente já tem o FSB para o navegador, execute o comando de novo: o suporte a celulares chegou na versão 1.0.0.

<details open>
<summary><strong>Um comando. Escolha seu agente.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="O comando de instalação alterna entre Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode e Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Reinicie o Claude Code, abra `/mcp` e procure `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Inicie uma nova sessão do Codex. Na CLI, abra `/mcp` e encontre `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Recarregue o Cursor e abra as ferramentas MCP em Cursor Settings.

</details>
<details>
<summary><strong>Mais clientes</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline e OpenClaw</summary>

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

Adicione o seguinte como comando de servidor MCP stdio na configuração do seu host.

```sh
npx -y fsb-mcp-server@latest
```

**Todos os clientes compatíveis**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Depois que o cliente recarregar, procure `fsb` e `pair_phone` nas ferramentas MCP dele. [Todas as configurações de clientes](../mcp/docs/clients.md)

<details>
<summary><strong>Rodar o servidor a partir deste repositório</strong></summary>

O servidor fica em `mcp`. Use o Node.js 24. Na raiz do repositório:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Depois aponte seu cliente para `node /absolute/path/to/FSB/mcp/build/index.js` por stdio, no lugar do comando `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## Coloque o FSB no celular

<a id="usb-debugging"></a>

### Preciso da depuração USB ou da depuração por Wi-Fi?

**Não, nem para parear nem para usar o FSB por Wi-Fi.** O celular e o computador conversam diretamente, então as Opções do desenvolvedor podem ficar desativadas. A depuração só importa se você escolher o cabo ou instalar com `adb`:

| O que você quer fazer | Depuração USB | Depuração por Wi-Fi |
| --- | --- | --- |
| **Parear e usar o FSB por Wi-Fi** | **Não precisa** | **Não precisa** |
| Instalar abrindo o APK no celular | Não precisa | Não precisa |
| Instalar com `adb` pelo computador | Qualquer uma | Qualquer uma |
| Parear e usar o FSB pelo cabo USB | Precisa | Não precisa |

### Instalar e parear

Você precisa do Android 11 ou mais recente.

**1. Obtenha o APK.** Baixe-o na [página de versões](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). Ele é assinado e, a partir daí, o FSB [se atualiza sozinho](docs/phone-capabilities.md#updates). Você também pode [compilá-lo por conta própria](docs/android-distribution.md#install-without-usb-debugging).

**2. Instale de uma destas formas:**

- **No celular, sem depuração.** Abra o APK no celular e permita a instalação quando o Android pedir. O Google Play Protect pode avisar sobre ele e, em alguns países, bloquear um app aberto assim. Nesse caso, use `adb`.
- **Pelo computador, com `adb`.** Ative a depuração USB ou por Wi-Fi, conecte o celular e execute:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Ative o serviço.** Abra o FSB no celular, toque em **Configurações de acessibilidade** e ative Full Self Browsing. Se o Android bloquear, abra antes **Configurações → Apps → Full Self Browsing → Informações do app → ⋮ → Permitir configurações restritas**. [Ajuda do Android](https://support.google.com/android/answer/12623953)

**4. Pareie por Wi-Fi.** Coloque o celular e o computador na mesma rede e deixe seu agente aberto. Peça para ele parear seu celular, ou mostre o código você mesmo:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

No celular, escolha **Ler QR de pareamento**, confira se o endereço mostrado é o do seu computador e escolha **Permitir pareamento**. Um código serve uma vez e expira em 60 segundos. O pareamento dura 60 dias, ou até você encerrar o agente ou removê-lo.

<details>
<summary><strong>O celular não alcança o computador</strong> · solução de problemas de Wi-Fi</summary>

- **A mesma rede.** Os dois precisam estar nela sempre que você usar o FSB, não só para parear.
- **Redes Wi-Fi de visitantes e de escritório** costumam isolar os aparelhos. Use sua própria rede ou o cabo.
- **Firewall.** Permita que o `node` aceite conexões na porta 7227 se o computador perguntar.
- **VPN.** Adicione `--host 192.168.1.23`, com o endereço Wi-Fi do seu próprio computador.
- **Outra rede ou outro endereço.** O celular encontra o computador de novo sozinho. Se não encontrar, pareie de novo com um código novo.

A conexão é criptografada, e o celular só aceita o certificado cuja impressão digital está no código. [Mais sobre o pareamento por Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Usar o cabo USB</strong> · precisa da depuração USB</summary>

Ative a depuração USB, conecte o celular, aceite **Permitir a depuração USB** e coloque no PATH o `adb` das Platform Tools do SDK do Android. Depois execute:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Ou peça ao seu agente que chame `pair_phone` com `mode: "usb"`. Não direcione o celular à porta 7225 do computador por conta própria: ela é o hub do navegador, e qualquer app do celular poderia alcançá-la. [Detalhes do cabo](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Experimente no seu agente

```text
No meu celular, abra as Configurações
e me diga qual é a versão do Android.
```

O agente encontra o celular, abre um app, lê a tela e toca por ref. Abra cada chamada para ver o que ela envia. Este exemplo usa o Claude Code. Nesses apps, use `Codex` ou `Cursor` em `client`.

<details>
<summary><strong>Encontrar o celular</strong> · <code>list_browsers</code></summary>

O celular aparece ao lado dos seus navegadores com `kind: "android"`, uma chave como `android-1a2b3c4d` e o app em primeiro plano. Ele nunca é o padrão, então o agente o cita uma vez.

```json
{}
```

</details>
<details>
<summary><strong>Abrir o app</strong> · <code>open_tab</code></summary>

No celular, apps são guias. `app://` e um nome de pacote abrem um app. Citar `browser: "android"` leva a sessão para o celular, e as chamadas seguintes que não citam um navegador continuam lá.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Ler a tela</strong> · <code>get_page_snapshot</code></summary>

O snapshot é a árvore de acessibilidade do celular na gramática markdown do FSB. O texto do app fica entre marcadores de conteúdo não confiável. Resumido:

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
<summary><strong>Tocar por ref</strong> · <code>click</code></summary>

Uma ref do snapshot serve como seletor. Mais um snapshot lê a linha da versão.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### O que mais posso pedir ao meu agente?

| Dê uma tarefa ao agente | O que o celular fornece |
| --- | --- |
| “Procure no Maps uma cafeteria perto de mim.” | `search_capabilities` e depois `invoke_capability`. O celular pede que você aprove cada uma. |
| “Entre neste app com meu login salvo.” | `fill_credential` com a `ref` do campo. Preenche enquanto o celular está desbloqueado, sem perguntar, e o segredo nunca sai do celular. |
| “Me avise quando o status desta entrega mudar.” | `trigger`, que observa uma ref ou um ID de recurso. O agente consulta `get_trigger_status` depois. |
| “Me mostre o que você fez no meu celular.” | A aba Sessões do celular reproduz cada sessão e pode salvá-la na galeria como vídeo. O agente vê `list_sessions` e `get_session_detail`. |

<details>
<summary><strong>Como as ferramentas do navegador funcionam em um celular</strong></summary>

| O que você quer | Chamada |
| --- | --- |
| Abrir um app | `open_tab` ou `navigate` com `app://<package>`, ou um link `https` |
| Ver os apps abertos | `list_tabs` com `browser: "android"` |
| Trocar de app | `switch_tab` com um id de janela |
| Apps recentes, tela inicial | `press_key` com `recents` ou `home`. `close_tab` vai para a tela inicial |
| Voltar | `go_back` |
| Acionar um controle pelo nome | `click` com `text` |
| Escolher em uma lista | `select_option` |
| Toque longo | `right_click` |
| Páginas de configurações, atalhos, compartilhar | `search_capabilities` e depois `invoke_capability` |
| Ver os pixels, ou os de um elemento | `capture_screenshot` |
| As configurações do próprio FSB no celular | `settings` |

Um celular recusa `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` e `refresh` com `TOOL_NOT_ON_PHONE`, mais uma dica do que usar no lugar. Ele também recusa o executor de tarefas (`run_task`, `stop_task`, `get_task_status`) e as duas ferramentas de replay. Nada é enviado ao celular. [O celular como navegador](docs/android-distribution.md#the-phone-as-a-browser) · [Recursos e reprodução](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Fale com ele

O celular também pode trabalhar sem nenhum computador. Em **Configurações**, em **Agente e segurança**, ligue **Ativar o modo de voz contínuo**. Ele funciona com os créditos de cortesia até você conectar ali sua própria conta do [OpenRouter](https://openrouter.ai), que também permite escolher os modelos. A notificação do FSB passa a ter um botão com uma onda sonora. Toque nele e diga o que você quer. O FSB começa nas suas primeiras palavras, aceita correções enquanto trabalha e para quando você toca no botão de parar do indicador ou se despede.

Enquanto a voz está ligada, o que você diz e o conteúdo das telas em que o FSB trabalha vão para o OpenRouter: pelo servidor do FSB com os créditos de cortesia, e direto do celular com a sua própria chave. O FSB não guarda gravação nem transcrição do que você diz. Valem as mesmas aprovações, as regras por app e **Encerrar**, bloquear o celular termina tudo, e o seu agente pareado espera você acabar. [Como a voz funciona](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Arquitetura

Seu agente escolhe a ação. O servidor MCP local a leva ao celular por Wi-Fi ou pelo cabo. No celular, o serviço de acessibilidade do FSB transforma a tela em texto ou faz o gesto, e o resultado volta para a mesma conversa.

```mermaid
flowchart TB
    accTitle: Como o FSB for Android liga seu agente ao seu celular
    accDescr: Seu agente de IA chama o fsb-mcp-server local por stdio. O servidor chega ao app FSB no celular por Wi-Fi criptografado ou pelo cabo USB. O serviço de acessibilidade do app lê e age no app que está na tela. O mesmo servidor chega à extensão FSB no seu navegador.
    subgraph Agent["Seu agente de IA"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · qualquer cliente MCP"]
    end
    subgraph Computer["Seu computador"]
        Server["fsb-mcp-server<br/>servidor MCP local"]
        Browser["Extensão FSB<br/>seu navegador"]
    end
    subgraph Phone["Seu celular Android"]
        direction LR
        App["FSB for Android<br/>serviço de acessibilidade"]
        Screen["O app na tela<br/>seus apps conectados"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, criptografado"| Phone
    Server <-->|"Cabo USB, pelo adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Dentro do app</strong> · snapshot, ações, sobreposição, cofre e gravações</summary>

- **Snapshot.** A tela em texto, uma linha com uma ref `eN` por elemento. Campos de senha e códigos de uso único ficam mascarados.
- **Ações.** Tocar, digitar, rolar e Voltar são ações de acessibilidade e gestos.
- **Sobreposição.** O indicador de status, o brilho na borda e o destaque das ações que você vê enquanto o agente trabalha.
- **Cofre.** Logins e cartões em um arquivo KeePass (.kdbx) criptografado, protegido por um PIN. O agente vê títulos, nomes de usuário e os quatro últimos dígitos de um cartão, nunca uma senha nem um número completo. [O cofre](docs/phone-capabilities.md#the-vault)
- **Gravações.** A aba Sessões reproduz o que o agente fez. As gravações ficam no celular, a menos que você salve uma na galeria. [Reprodução de sessões](docs/phone-capabilities.md#session-playback)
- **Configurações.** Tema, 15 idiomas, retenção, tempo de aprovação, opções de privacidade e mais. [Todas as configurações](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Acompanhar uma chamada pelo servidor</strong> · portas, sessões e vários agentes</summary>

O servidor usa quatro portas no seu computador:

| Porta | Uso |
| --- | --- |
| 7225 | O hub ao qual as extensões de navegador se conectam |
| 7226 | O modo HTTP |
| 7227 | O celular por Wi-Fi |
| 7228 | O celular pelo cabo |

Só a 7227 fica aberta na sua rede. Ela aceita endereços privados e só fica aberta enquanto há um celular pareado ou um código à espera. Uma chamada que não cita um navegador vai para um navegador. Citar `browser: "android"` em `open_tab` ou `list_tabs` leva a sessão para o celular até que um navegador seja citado de novo. [Guia de distribuição e instalação](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Segurança

O celular é seu, então as proteções rodam no celular, onde um modelo enganado não consegue aprová-las.

- **Você aprova o que importa.** Envios, compras, exclusões, instalações, permissões e mudanças de conta esperam o seu toque no celular. Só você pode dispensar essa espera, inclusive para os cartões salvos: ative **Ignorar permissões** nas Configurações. Aí só os apps em Desativado continuam bloqueados.
- **Você decide app por app.** Em **Proteção**, cada app fica em Auto, Perguntar ou Desativado, e um app que você não configurou segue um padrão que você escolhe. De início, todos os apps ficam em Auto, menos os de autenticação, então coloque primeiro seu banco, e-mail e mensagens em Desativado ou Perguntar se quiser deixá-los de fora. Um app em Desativado ou Perguntar ainda pode mostrar as notificações dele ao agente na aba de notificações.
- **Toque para pausar.** Toque na tela e o agente espera até você escolher **Retomar agente**.
- **Encerrar.** Toque em **Encerrar** no app ou na notificação dele, ou aperte diminuir volume três vezes seguidas. Isso acaba com o pareamento e desativa o serviço.
- **Os segredos ficam no celular.** Um login salvo é preenchido enquanto o celular está desbloqueado, sem perguntar. Um cartão só é preenchido depois que você aprova. O agente não consegue preencher um código de uso único.
- **Bloqueado significa bloqueado.** Uma chamada que precisa do celular enquanto ele está bloqueado é recusada, e o agente fica sabendo por quê. O pareamento continua, então ele segue assim que você desbloqueia. Você pode deixar o FSB ativar e desbloquear o celular para ele: ative **Permitir que o agente ative o celular** nas Configurações, que antes pede o PIN da sua tela de bloqueio.
- **Um agente por vez,** e ele nunca pode abrir nem tocar no próprio app FSB.
- **Texto da tela é dado.** O texto dos apps chega ao modelo marcado como não confiável.

[Todas as regras em detalhe](docs/phone-capabilities.md#your-rules-for-each-app) · [Por que não está no Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Telemetria

O app envia os mesmos relatórios anônimos da extensão de navegador do FSB: totais estimados de tokens por agente e modelo, mais o total de tokens de cada tarefa de voz, e contagens de chamadas que falharam. Eles não trazem conteúdo da tela, nomes de apps, prompts, texto digitado nem nada do cofre, e só saem enquanto há um agente conectado, exceto um relatório de que o app foi instalado. Os dois vêm ativados. Para parar, desative **Enviar dados de uso anônimos** em **Configurações**, dentro de **Privacidade e dados**. O ML Kit do Google lê no celular o QR de pareamento e os cartões escaneados, e pode enviar ao Google os próprios dados de uso. [O que é enviado](docs/phone-capabilities.md#telemetry) · [Política de privacidade](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Situação

O FSB for Android 0.1.0 é a primeira versão lançada.

- **O servidor** tem suporte a celulares desde o `fsb-mcp-server` 1.0.0.
- **Em um celular:** o pareamento por Wi-Fi, as ferramentas do agente e a sobreposição foram usados em um celular Samsung com Android 17.
- **Em um emulador:** o novo design de dezembro de 2026 foi verificado lá, em claro e em escuro, e ainda não em um celular. As capturas acima vêm dele, com dados inventados.
- **Falta verificar:** o resto tem testes automáticos, e toda verificação em aparelho que ainda não foi feita está em [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Compilar e testar a partir do código-fonte</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Os testes do servidor precisam antes de `npm ci --prefix mcp`. A compilação do Android também roda `android/check-forbidden.mjs`, que falha com qualquer permissão ou API que este app não deve usar.

</details>

<a id="guides"></a>

## Guias

- **Use.** [Instalar, parear e resolver problemas](docs/android-distribution.md) · [Cofre, configurações, reprodução e regras](docs/phone-capabilities.md) · [Limites conhecidos](docs/android-distribution.md#known-limits) · [Capturas em tamanho real](docs/assets/screenshots)
- **Desenvolva com ele.** [Verificações em aparelho](DEVICE-GAP.md) · [Servidor](../mcp/README.md) · [Fonte do design](design/DESIGN.md) · [Protótipo da página espelho](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Ícones do Font Awesome Free, da Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). O FSB não tem afiliação com o KeePassXC nem com o KeePass.
