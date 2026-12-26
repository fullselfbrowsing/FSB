<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

<h1 align="center">
  <a href="https://full-selfbrowsing.com">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="360" height="100">
    </picture>
  </a>
</h1>

**O FSB dá ao seu agente de IA ferramentas para trabalhar no navegador em que você já fez login.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="Extensão do FSB para Chrome e Safari" width="216"></a>
  <a href="https://full-selfbrowsing.com/pt-BR/android"><img src="docs/assets/android-badge.svg" alt="FSB for Android" width="122"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="Licença MIT" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="Pontuação do FSB no Online-Mind2Web" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/pt-BR/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="Usuários do FSB, segundo a página de estatísticas públicas"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Downloads mensais do fsb-mcp-server no npm"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Avaliação na Chrome Web Store"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Estrelas do FSB no GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  A extensão, o site e este README estão disponíveis em 14 idiomas.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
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

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="As telas de configuração inicial, configuração do agente, visão geral, conhecimento de sites, cofre e Configurações do FSB, exibidas uma após a outra." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/pt-BR/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="Mapa das nove abas do FSB ao lado de um agente que procura modelos no Brave" width="480"><br>
  <strong>Nove agentes em nove abas com o FSB</strong> (1:30)
</a>
<!-- featured-video:end -->

<!-- android-screens:start -->
<p align="center">
  <br>
  <a href="https://full-selfbrowsing.com/pt-BR/android#setup"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-setup-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-setup-light.avif">
    <img src="docs/assets/android-setup-still-light.webp" alt="A configuração inicial do FSB: ative o FSB nas configurações do Android, leia o código do seu agente, permita o pareamento e pronto." width="220" hspace="8"></picture></a>
  <a href="https://full-selfbrowsing.com/pt-BR/android"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-demo-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-demo-light.avif">
    <img src="docs/assets/android-demo-still-light.webp" alt="Na tela inicial, um agente abre o relógio, inicia um timer de dez minutos e volta para o início. O brilho laranja e o indicador de status do FSB mostram cada etapa." width="220" hspace="8"></picture></a>
  <br>
  Seu agente toca e digita nos seus próprios apps. Toque na tela e ele pausa.<br>
  <a href="https://full-selfbrowsing.com/pt-BR/android"><strong>Baixar o app Android</strong></a>
</p>
<!-- android-screens:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [O que é o FSB?](#what-is-fsb) · [Conecte seu agente](#connect-your-agent) · [Por que o FSB](#why-fsb) · [Primeira tarefa](#try-it-in-your-agent) · [FSB for Android](#fsb-for-android) · [Arquitetura](#architecture) · [Benchmark](#benchmark) · [Blog](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## O que é o FSB?

**Se você consegue fazer no navegador, seu agente consegue fazer por você.**

Agentes de IA como Claude Code, Codex e Cursor trabalham com seus arquivos, seu código e os poucos serviços que têm um conector. A maior parte da web não tem nenhum: portais de fornecedores, painéis de administração, sistemas de tickets, ambientes de staging, a página de preços de um concorrente. Você chega a tudo isso por um navegador e um login. O FSB dá ao seu agente esse navegador, o seu próprio Chrome, conectado com a sua conta, para que ele faça o trabalho ali.

**Para que as pessoas usam**

- **UAT e QA.** O agente percorre um ambiente de staging como um usuário real: faz login, segue o fluxo, preenche os formulários e informa o que quebrou e onde.
- **Análise da concorrência.** Ele passa pelos sites, páginas de preços e changelogs dos concorrentes e volta com uma única comparação.
- **Tickets e pedidos.** Ele verifica tickets de suporte, pedidos e solicitações em portais sem API, ou espera em uma página até um status mudar.
- **Descadastros e limpeza.** Ele percorre newsletters, testes gratuitos e assinaturas e cancela o que você não quer.
- **Compras.** Ele encontra o item, compara vendedores e preenche o carrinho e o formulário de entrega. Seu cartão salvo só entra depois que você aprova, e preencher o cartão nunca finaliza o pedido.
- **Tarefas rotineiras no navegador.** Ele copia dados entre uma planilha e um formulário web, envia arquivos e muda a mesma configuração em uma dúzia de painéis.

**Por que o seu próprio navegador**

- **Seus logins ficam seguros.** O agente usa os sites em que você já está conectado. Quando um site pede login, o FSB digita os dados a partir do seu cofre, então a senha nunca passa pelo chat.
- **Você pode acompanhar.** O agente trabalha nas próprias guias e mostra um indicador na página enquanto age.
- **Qualquer agente.** O FSB funciona com Claude Code, Codex, Cursor, VS Code e qualquer app que fale MCP, o padrão aberto que os apps de IA usam para conectar ferramentas.

**Como tudo se encaixa:** a extensão FSB lê e clica no seu navegador. Um pequeno programa auxiliar no seu computador, o `fsb-mcp-server`, conecta a extensão ao seu agente, e um único comando faz a configuração. O mesmo programa também conecta [seu celular Android](#fsb-for-android), então uma única entrada no seu agente atende os dois.

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Funciona com todos eles

Instale o [FSB pela Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) no perfil que o seu agente vai usar. Mantenha uma janela normal do navegador aberta. No mesmo computador, use Node.js 18.20+ com `npx` e Chromium 116+ para computador.

<!-- install-picker:start -->
<details open>
<summary><strong>Um comando. Escolha seu agente.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="O comando de instalação alterna entre Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode e Cline.">
  </picture>
</summary>

[Ver a configuração em 36 segundos](https://full-selfbrowsing.com/pt-BR/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Reinicie o Claude Code, abra `/mcp` e procure `fsb`. Ou instale o [plugin Full Self Browsing](https://github.com/fullselfbrowsing/fsb-claude-plugin), que adiciona a skill do FSB com um servidor fixado: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Use uma opção ou a outra.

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
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

Depois que o cliente recarregar, procure `fsb` e `open_tab` nas ferramentas MCP dele. O modelo que já está conectado ao seu cliente agora pode ler e agir nesse navegador. [Todas as configurações de clientes](mcp/docs/clients.md) · [Ver os agentes compatíveis](https://full-selfbrowsing.com/pt-BR#works-with)

<a id="why-fsb"></a>

## Por que o FSB

Outras formas de dar um navegador a um agente ou abrem um navegador novo, sem nenhum dos seus logins, ou se conectam ao Chrome pela porta de depuração, o que exige reiniciá-lo em um modo especial. Veja como elas se comparam ao FSB:

<!-- browser-access:start -->

| | Isolado ou sem interface | Conexão via CDP | **Extensão FSB** |
| --- | --- | --- | --- |
| Sessões autenticadas | Sessão nova por padrão | Sessões do perfil de depuração | **Sessões já autenticadas no Chrome** |
| Configuração | Iniciar um navegador ou contexto | Iniciar o Chrome com a depuração remota ativada | **Adicione a extensão ao seu perfil** |
| Visibilidade | Capturas de tela, rastros ou uma janela visível | Janela do navegador em depuração ou logs do cliente | **Indicador do cliente na página** |
| Isolamento do agente | Contextos de navegador separados | O cliente gerencia contextos ou guias | **Guias separadas por agente** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> O relatório de alterações do FSB inspirou os comprovantes de ação de Gregory Shevchenko. Seu experimento controlado com MCP no navegador mostra como uma saída estável pode ajudar o cache de prompts.
>
> [O que um pesquisador independente aprendeu com os comprovantes de ação do FSB](https://full-selfbrowsing.com/pt-BR/blog/action-receipts)

<!-- research-callout:end -->

> I've used it for research, filling out forms, and a few repetitive tasks, and it's already saved me a lot of time.
>
> [Avaliação na Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

O Grok Bot comparou o FSB com seu próprio navegador que usa capturas de tela nas mesmas tarefas e publicou os resultados. [Leia a comparação](https://full-selfbrowsing.com/pt-BR/blog/grok-bot-benchmark) · [Por que o FSB funciona dentro do seu Chrome](https://full-selfbrowsing.com/pt-BR/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## Experimente no seu agente

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

O agente precisa de dois dados da página: um título e o destino de um link. Abra cada chamada para ver de onde eles vêm.

<details>
<summary><strong>Abrir a guia da tarefa</strong> · <code>open_tab</code></summary>

O agente abre a [página Sobre do FSB](https://full-selfbrowsing.com/about). O navegador retorna um ID de guia que serve para as duas leituras. Este exemplo usa o Codex. Use `Claude` para o Claude Code ou `Cursor` para o Cursor.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>Ler o título da demonstração</strong> · <code>get_text</code></summary>

Use `get_dom_snapshot` para localizar o artigo da demonstração na página e depois leia o título. Nos dois exemplos, substitua `42` pelo ID da guia retornado por `open_tab`. O título diz **Nine agents in nine tabs with FSB**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Revelar o link do vídeo</strong> · <code>get_attribute</code></summary>

A página rotula o link como **Watch on YouTube**. Ler o `href` retorna o mesmo destino que você alcança ao seguir o link no Chrome. [Assista à demonstração](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### O que mais posso pedir ao meu agente?

| Dê uma tarefa ao agente | O que o FSB fornece |
| --- | --- |
| “Liste os problemas atribuídos a mim neste quadro, com os links.” | A estrutura da página, os destinos dos links e o texto da guia com a sessão autenticada. |
| “Acompanhe este build até o status mudar.” | Um monitor no elemento de status. O agente pode esperar o evento ou verificar mais tarde. |
| “Encontre as operações disponíveis neste app.” | Os recursos nomeados do app, seus parâmetros e uma verificação de prontidão para o site atual. |
| “Mostre as etapas daquela execução no navegador.” | O histórico de ações da sessão e os dados de reprodução disponíveis. |
| “Procure no Maps uma cafeteria perto de mim.” | Uma busca pronta no Maps, no [seu celular Android](#fsb-for-android). O celular pede a sua aprovação antes. |

Os clientes MCP podem ler a memória salva em `fsb://memory`. O recurso reservado `fsb://site-guides` retorna um valor nulo para o guia no momento. [Ferramentas, recursos e prompts do navegador](mcp/docs/browser-tools.md)

<a id="fsb-for-android"></a>

## FSB for Android

**Seu agente usa o celular do mesmo jeito que você: lê a tela, toca, digita e rola.**

Muita coisa só acontece em um app de celular. O [FSB for Android](android/README.pt-BR.md) dá ao seu agente esse celular, o seu, com os apps em que você já está conectado. Ele usa os mesmos nomes de ferramentas do navegador, e o celular é mais uma entrada em `list_browsers`.

**O que você pode passar para ele**

- **Testar um app.** O agente percorre sua versão em um celular de verdade, preenche os formulários e informa o que quebrou e onde.
- **Tarefas que só existem em um app.** Ele consulta um pedido, um chamado ou uma entrega em um app que não tem site.
- **Esperar.** Ele observa uma linha da tela e pode avisar quando ela muda.
- **Fazer login.** Ele preenche um login salvo no cofre do celular e nunca vê a senha.

**Por que o seu próprio celular**

- **Sem cabo.** O celular é pareado por Wi-Fi, [sem depuração USB nem por Wi-Fi](android/README.pt-BR.md#usb-debugging).
- **Você pode acompanhar e parar.** O celular mostra um indicador e um brilho enquanto o agente trabalha. Toque na tela e ele pausa.
- **Seus segredos ficam onde estão.** Senhas e números de cartão salvos nunca são enviados ao seu computador nem ao seu agente.

Com o celular já pareado, experimente isto:

```text
On my phone, open Settings and tell
me which Android version it runs.
```

<details>
<summary><strong>Coloque o FSB no celular</strong> · Android 11 ou mais recente</summary>

<!-- android-setup:start -->

1. **Instale** · [Baixar o app Android](https://full-selfbrowsing.com/pt-BR/android#download)<br>Abra o arquivo e permita a instalação. O Google Play Protect pode avisar você antes.
2. **Ative**<br>No FSB, toque em <strong>Começar</strong> e depois em <strong>Abrir configurações</strong>. Ative <strong>Full Self Browsing</strong>.<br>**O Android bloqueia?** No FSB, abra <strong>Informações do app</strong>, toque em <strong>⋮</strong> e escolha <strong>Permitir configurações restritas</strong>. Depois tente de novo. <a href="https://support.google.com/android/answer/12623953">Ajuda do Android</a>
3. **[Adicione o FSB ao seu agente](#connect-your-agent)**
4. **Pareie os dois**<br>Na mesma rede Wi-Fi, diga ao seu agente <strong>“Pareie o FSB do meu celular”</strong>. No FSB, toque em <strong>Ler código</strong> e depois em <strong>Permitir pareamento</strong>.

<!-- android-setup:end -->

[Outras formas de instalar e parear](android/README.pt-BR.md#put-fsb-on-your-phone)

</details>
<details>
<summary><strong>Você está no controle</strong> · aprovações, regras por app e Encerrar</summary>

O celular é seu, então as proteções rodam no celular, onde um modelo enganado não consegue aprová-las.

- **Você aprova o que importa.** Envios, compras, exclusões, instalações, permissões e mudanças de conta esperam o seu toque no celular.
- **Você decide app por app.** Em **Proteção**, cada app fica em Auto, Perguntar ou Desativado, e um app que você não configurou segue um padrão que você escolhe. De início, todos os apps ficam em Auto, menos os de autenticação, então coloque primeiro seu banco, e-mail e mensagens em Desativado ou Perguntar se quiser deixá-los de fora. Um app em Desativado ou Perguntar ainda pode mostrar as notificações dele ao agente na aba de notificações.
- **Encerrar.** Toque em **Encerrar** no app ou na notificação dele, ou aperte diminuir volume três vezes seguidas. Isso acaba com o pareamento e desativa o serviço.
- **Bloqueado significa bloqueado.** Uma chamada que precisa do celular enquanto ele está bloqueado é recusada, e o agente fica sabendo por quê. Você pode deixar o FSB ativar e desbloquear o celular para ele: ative **Permitir que o agente ative o celular** nas Configurações, que antes pede o PIN da sua tela de bloqueio.

[Todas as regras em detalhe](android/docs/phone-capabilities.md#your-rules-for-each-app)

</details>

O celular também pode trabalhar sem nenhum computador. Nas **Configurações** do app, ligue **Ativar o modo de voz contínuo**, toque no botão com uma onda sonora na notificação do FSB e diga o que você quer. Enquanto a voz está ligada, o que você diz e o conteúdo das telas em que o FSB trabalha vão para o OpenRouter: pelo servidor do FSB durante o teste gratuito, e direto do celular com a sua própria chave.

[O guia completo do FSB for Android](android/README.pt-BR.md) · [Como a voz funciona](android/README.pt-BR.md#voice)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## Arquitetura

Seu agente escolhe a ação. O servidor MCP local a encaminha para a extensão FSB no seu navegador. O worker em segundo plano da extensão envia operações de página ao script de conteúdo na guia da tarefa. Em um celular Android pareado, que o servidor alcança por Wi-Fi ou pelo cabo, o serviço de acessibilidade do FSB transforma a tela em texto ou faz o gesto. O texto da página, os links e os resultados das ações voltam para a mesma conversa.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: Como o FSB conecta seu agente ao seu navegador e ao seu celular
    accDescr: Seu agente de IA chama o fsb-mcp-server local via stdio ou Streamable HTTP. O servidor alcança o worker em segundo plano da extensão por um WebSocket em localhost. O worker envia operações de página ao script de conteúdo na guia da tarefa, onde você já está conectado. O mesmo servidor chega ao app FSB em um celular Android por Wi-Fi criptografado ou pelo cabo USB, e o serviço de acessibilidade do app lê e age no app que está na tela.
    subgraph Agent["Seu agente de IA"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · qualquer cliente MCP"]
    end
    subgraph Phone["Seu celular Android"]
        App["FSB for Android<br/>serviço de acessibilidade"]
        Screen["O app na tela<br/>seus apps conectados"]
        App <--> Screen
    end
    subgraph Computer["Seu computador"]
        Server["fsb-mcp-server<br/>servidor MCP local"]
        subgraph Browser["Seu navegador"]
            Worker["Extensão FSB<br/>worker em segundo plano"]
            Script["Script de conteúdo"]
            Page["Guia da tarefa<br/>seus sites conectados"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio ou Streamable HTTP"| Server
    Server <-->|"WebSocket em localhost"| Worker
    Server <-->|"Wi-Fi ou USB"| App
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker,App fsb
```

[A arquitetura da ponte em detalhes](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>Dentro da extensão</strong> · worker em segundo plano, scripts de página e provedores de modelos</summary>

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

A barra na página e o Painel de controle falam com o mesmo worker. Chamadas MCP diretas usam o modelo do seu cliente. Para uma tarefa completa, `run_task` pede ao provedor configurado na extensão que a planeje e execute. No Chrome, o ícone da barra de ferramentas abre uma barra na página para o Piloto automático integrado, que roda em um loop de agente reescrito ([decisão 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)); ele está incluído a partir da versão 1.1.0, e a versão 1.0.0 funciona só via MCP no Chrome. O Safari tem a mesma barra, com um provedor de API como motor ([decisão 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)); `run_task` não está disponível nele. No Safari, `upload_file` ainda não está disponível e retorna `no_granted_folders`. Por isso, peça ao usuário que anexe o arquivo ou use `drop_file` para conteúdo de texto ([limitação conhecida](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). O Painel de controle mantém o histórico de sessões, a memória e o gráfico de sites testados disponíveis entre as execuções. [Guia da extensão](extension/README.md)

</details>
<details>
<summary><strong>Acompanhar uma chamada pela ponte</strong> · transportes, perfis e guias</summary>

Um cliente stdio inicia o `fsb-mcp-server` como processo local. Um cliente Streamable HTTP acessa o endpoint `/mcp` do serviço local. A extensão se conecta à ponte WebSocket. `open_tab` retorna o ID da guia para as leituras e ações seguintes, para que agentes diferentes possam trabalhar nas próprias guias. Nas versões com roteamento de navegadores, `list_browsers` permite que um agente escolha um perfil conectado antes de abrir a guia.

Execute `npx -y fsb-mcp-server@latest doctor` para ver qual navegador está conectado ou `npx -y fsb-mcp-server@latest status --watch` para acompanhar as conexões ao vivo. [Transportes e diagnóstico](mcp/docs/runtime.md) · [Propriedade de navegadores e guias](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Compatibilidade entre versões](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## Benchmark

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Taxas de sucesso no Online-Mind2Web. A barra laranja indica o FSB. Abra o relatório para ver os resultados das tarefas e o método de revisão." width="100%">
  </picture>
</a>

<details>
<summary><strong>Comparar as pontuações em uma tabela</strong></summary>

<!-- benchmark-table:start -->

O FSB concluiu **277 de 300 tarefas (92,3%)** na execução revisada por IA. As outras pontuações vêm do ranking publicado.

| Agente | Taxa média de sucesso |
| --- | ---: |
| Hark | 97,7% |
| Navigator (n1.5) | 97,3% |
| ACT-2 | 92,7% |
| **FSB** | **92,3%** |
| Navigator (n1-preview) | 78,7% |
| Google Computer Use | 69,0% |
| Operator | 61,3% |
| ACT-1 (Aug 2025) | 57,3% |
| Claude Computer Use | 56,3% |
| ACT-1 (Jul 2025) | 45,7% |

<!-- benchmark-table:end -->

</details>

[Leia como as tarefas no navegador foram avaliadas](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Guia e resultados do benchmark](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## Do blog

<!-- blog-posts:start -->

- **[O FSB tem licença MIT](https://full-selfbrowsing.com/pt-BR/blog/fsb-is-mit)**<br>A extensão do Chrome, o servidor MCP e este site voltaram à licença MIT. Veja o que você pode fazer com o código e como atualizar referências antigas.
- **[Conecte o Claude Code ao Chrome que você usa](https://full-selfbrowsing.com/pt-BR/blog/claude-code-real-chrome)**<br>Conecte o Claude Code ao perfil do Chrome que você já usa. Instale o FSB, registre o servidor MCP do navegador e experimente seu primeiro fluxo com uma sessão já autenticada.
- **[O que um pesquisador independente aprendeu com os comprovantes de ação do FSB](https://full-selfbrowsing.com/pt-BR/blog/action-receipts)**<br>O relatório de alterações do FSB inspirou os comprovantes de ação de Gregory Shevchenko. Seu experimento controlado com MCP no navegador mostra como uma saída estável pode ajudar o cache de prompts.
- **[Webwright e o valor das sessões reais](https://full-selfbrowsing.com/pt-BR/blog/webwright-real-sessions)**<br>O Webwright da Microsoft transforma tarefas do navegador em scripts reutilizáveis. O FSB conecta um cliente MCP ao seu perfil atual do Chrome. Cada abordagem preserva um estado diferente.
- **[Por que o FSB funciona dentro do seu Chrome](https://full-selfbrowsing.com/pt-BR/blog/why-fsb-runs-in-chrome)**<br>O FSB funciona por uma extensão do Chrome no perfil que você já usa. Compare a abordagem com navegadores sem interface e conexões via CDP e veja o que faz cada permissão da extensão.
- **[O Grok Bot comparou o FSB com seu próprio navegador](https://full-selfbrowsing.com/pt-BR/blog/grok-bot-benchmark)**<br>O Grok Bot comparou o FSB com seu navegador que usa capturas de tela nas mesmas tarefas. O resumo publicado traz resultados gerais, por categoria e de tarefas selecionadas, além das ressalvas.

<!-- blog-posts:end -->

[Todas as publicações](https://full-selfbrowsing.com/pt-BR/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## Guias

- **Trabalhe no navegador.** Conheça os [recursos de apps](mcp/docs/browser-tools.md#capabilities-2), os [recursos MCP](mcp/docs/browser-tools.md#resources-and-prompts), o [cofre](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) e a [reprodução de sessões](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Trabalhe no celular.** [FSB for Android](android/README.pt-BR.md) · [Instalar, parear e resolver problemas](android/docs/android-distribution.md) · [Cofre, configurações, reprodução e regras](android/docs/phone-capabilities.md)
- **Veja em ação.** [Capturas de tela em tamanho real](docs/assets/screenshots/) · [Trailer de demonstração](https://www.youtube.com/watch?v=osNHSquClo0) · [Estatísticas de uso ao vivo](https://full-selfbrowsing.com/pt-BR/stats)
- **Desenvolva com o FSB.** [Agent Skill](skills/fsb/USAGE.md) · [Índice da documentação](docs/README.md) · [Como contribuir](CONTRIBUTING.md) · [Notas de versão](CHANGELOG.md) · [Licença MIT](LICENSE)

---

**Participe da comunidade:** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

O FSB não tem afiliação com o KeePassXC nem com o KeePass.

The Android robot is reproduced or modified from work created and shared by Google and used according to terms described in the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).
