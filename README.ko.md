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

**FSB는 AI 에이전트가 이미 로그인한 브라우저에서 작업할 수 있도록 도구를 제공합니다.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="Chrome 및 Safari용 FSB 확장 프로그램" width="216"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="MIT 라이선스" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="FSB의 Online-Mind2Web 점수" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/ko/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="공개 통계 페이지 기준 FSB 사용자 수"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="fsb-mcp-server의 월간 npm 다운로드 수"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Chrome Web Store 평점"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="GitHub의 FSB 스타 수"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="포크 수"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="이슈"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  확장 프로그램, 웹사이트, README는 14개 언어를 지원합니다.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.he.md">עברית</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.ja.md">日本語</a> |
  <strong>한국어</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB의 시작 설정, 에이전트 설정, 대시보드, 사이트 지식, 보관함, 설정 화면을 차례로 보여 줍니다." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/ko/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="FSB의 탭 9개 배치도와 Brave에서 템플릿을 살펴보는 에이전트" width="480"><br>
  <strong>FSB로 탭 9개에서 작업하는 에이전트 9개</strong> (1:30)
</a>
<!-- featured-video:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [FSB란?](#what-is-fsb) · [에이전트 연결하기](#connect-your-agent) · [FSB를 쓰는 이유](#why-fsb) · [첫 작업](#try-it-in-your-agent) · [아키텍처](#architecture) · [벤치마크](#benchmark) · [블로그](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## FSB란?

**브라우저에서 할 수 있는 일이라면 에이전트가 대신할 수 있습니다.**

Claude Code, Codex, Cursor 같은 AI 에이전트는 파일과 코드, 그리고 커넥터가 있는 몇몇 서비스만 다룰 수 있습니다. 웹의 대부분에는 커넥터가 없습니다. 거래처 포털, 관리자 화면, 티켓 시스템, 스테이징 환경, 경쟁사의 가격 페이지가 그렇습니다. 이런 곳은 브라우저와 로그인으로만 들어갈 수 있습니다. FSB는 바로 그 브라우저, 즉 사용자로 로그인된 평소의 Chrome을 에이전트에게 넘겨 거기서 일하게 합니다.

**이렇게 사용합니다**

- **UAT와 QA.** 에이전트가 실제 사용자처럼 스테이징 빌드를 사용합니다. 로그인하고, 흐름을 따라가고, 양식을 채운 뒤 어디서 무엇이 깨졌는지 알려 줍니다.
- **경쟁사 분석.** 경쟁사의 사이트, 가격 페이지, 변경 기록을 둘러보고 하나의 비교로 정리해 옵니다.
- **티켓과 주문.** API가 없는 포털에서 지원 티켓, 주문, 신청 상태를 확인하거나, 상태가 바뀔 때까지 페이지를 지켜봅니다.
- **구독 해지와 정리.** 뉴스레터, 무료 체험, 구독을 하나씩 살펴보고 원하지 않는 것을 끕니다.
- **쇼핑과 결제.** 상품을 찾고, 판매자를 비교하고, 장바구니와 배송 양식을 채웁니다. 저장된 카드는 사용자가 승인한 뒤에만 입력되며, 카드를 입력해도 주문이 확정되지는 않습니다.
- **반복적인 브라우저 작업.** 스프레드시트와 웹 양식 사이에서 데이터를 옮기고, 파일을 올리고, 여러 대시보드에서 같은 설정을 바꿉니다.

**평소 쓰는 브라우저인 이유**

- **로그인 정보는 안전합니다.** 에이전트는 이미 로그인한 사이트를 사용합니다. 사이트가 로그인을 요구하면 FSB가 보관함에서 입력하므로 비밀번호가 채팅을 거치지 않습니다.
- **지켜볼 수 있습니다.** 에이전트는 전용 탭에서 작업하고, 동작하는 동안 페이지에 배지를 표시합니다.
- **어떤 에이전트든.** FSB는 Claude Code, Codex, Cursor, VS Code는 물론 MCP를 지원하는 모든 앱과 함께 동작합니다. MCP는 AI 앱이 도구를 연결할 때 쓰는 개방형 표준입니다.

**전체 구조:** FSB 확장 프로그램이 브라우저에서 읽고 클릭합니다. 컴퓨터에서 실행되는 작은 보조 프로그램 `fsb-mcp-server`가 확장 프로그램과 에이전트를 연결하며, 명령 하나로 설치할 수 있습니다.

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## 주요 에이전트와 모두 함께 동작합니다

에이전트가 사용할 프로필에 [Chrome Web Store의 FSB](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk)를 설치하세요. 일반 브라우저 창을 하나 열어 두세요. 같은 컴퓨터에서 `npx`가 포함된 Node.js 18.20+와 데스크톱 Chromium 116+를 사용하세요.

<!-- install-picker:start -->
<details open>
<summary><strong>명령 하나면 됩니다. 에이전트를 선택하세요.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="설치 명령이 Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode 및 Cline 순서로 바뀝니다.">
  </picture>
</summary>

[36초 설정 영상 보기](https://full-selfbrowsing.com/ko/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Claude Code를 다시 시작하고 `/mcp`를 열어 `fsb`를 찾으세요. 또는 [Full Self Browsing 플러그인](https://github.com/fullselfbrowsing/fsb-claude-plugin)을 설치하면 버전이 고정된 서버와 함께 FSB 스킬이 추가됩니다: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. 둘 중 하나만 사용하세요.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

새 Codex 세션을 시작하세요. CLI에서 `/mcp`를 열고 `fsb`를 찾으세요.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Cursor를 다시 불러온 뒤 Cursor Settings에서 MCP 도구를 여세요.

</details>
<details>
<summary><strong>다른 클라이언트</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline, OpenClaw</summary>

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

호스트 설정에서 다음 명령을 stdio MCP 서버 명령으로 추가하세요.

```sh
npx -y fsb-mcp-server@latest
```

**지원되는 모든 클라이언트**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

클라이언트를 다시 불러온 뒤 MCP 도구 목록에서 `fsb`와 `open_tab`을 찾으세요. 이제 클라이언트에 이미 연결된 모델이 그 브라우저에서 내용을 읽고 작업할 수 있습니다. [모든 클라이언트 구성](mcp/docs/clients.md) · [지원되는 에이전트 보기](https://full-selfbrowsing.com/ko#works-with)

<a id="why-fsb"></a>

## FSB를 쓰는 이유

에이전트에게 브라우저를 주는 다른 방법은 로그인 상태가 없는 새 브라우저를 띄우거나, 디버깅 포트로 Chrome에 연결하는 것입니다. 후자는 Chrome을 특별한 모드로 다시 시작해야 합니다. FSB와 비교하면 다음과 같습니다.

<!-- browser-access:start -->

| | 샌드박스 또는 헤드리스 | CDP 연결 | **FSB 확장 프로그램** |
| --- | --- | --- | --- |
| 로그인 상태 | 기본값은 새 세션 | 디버그 프로필의 세션 | **Chrome의 기존 로그인 상태** |
| 설정 | 브라우저 또는 컨텍스트 실행 | 원격 디버깅을 켠 상태로 Chrome 실행 | **사용 중인 프로필에 확장 프로그램 추가** |
| 진행 상황 확인 | 스크린샷, 트레이스 또는 브라우저 창 | 디버그용 브라우저 창이나 클라이언트 로그 | **페이지에 표시되는 클라이언트 배지** |
| 에이전트 격리 | 분리된 브라우저 컨텍스트 | 클라이언트가 컨텍스트 또는 탭 관리 | **에이전트별로 분리된 탭** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> FSB의 변경 보고서는 Gregory Shevchenko의 동작 확인 기록에 아이디어를 제공했습니다. 통제된 브라우저 MCP 실험을 통해 일관된 출력이 프롬프트 캐싱에 어떻게 도움이 되는지 살펴봅니다.
>
> [독립 연구자가 FSB의 동작 확인 방식에서 알아낸 것](https://full-selfbrowsing.com/ko/blog/action-receipts)

<!-- research-callout:end -->

> I've used it for research, filling out forms, and a few repetitive tasks, and it's already saved me a lot of time.
>
> [Chrome Web Store 리뷰](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot이 같은 작업에서 FSB와 자체 스크린샷 브라우저를 비교하고 결과를 공개했습니다. [비교 결과 읽기](https://full-selfbrowsing.com/ko/blog/grok-bot-benchmark) · [FSB가 평소 쓰는 Chrome 안에서 동작하는 이유](https://full-selfbrowsing.com/ko/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## 에이전트에서 해 보세요

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

에이전트에 필요한 페이지 데이터는 제목과 링크 대상, 두 가지입니다. 각 호출을 펼쳐 데이터가 어디서 오는지 확인하세요.

<details>
<summary><strong>작업 탭 열기</strong> · <code>open_tab</code></summary>

에이전트가 [FSB 소개 페이지](https://full-selfbrowsing.com/about)를 엽니다. 브라우저는 이후 두 번의 읽기에 쓸 탭 ID를 반환합니다. 이 예시는 Codex를 사용합니다. Claude Code에서는 `Claude`, Cursor에서는 `Cursor`를 사용하세요.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>데모 영상 제목 읽기</strong> · <code>get_text</code></summary>

`get_dom_snapshot`으로 페이지에서 데모 영상 항목을 찾은 다음 그 제목을 읽으세요. 두 예시의 `42`를 `open_tab`이 반환한 탭 ID로 바꾸세요. 제목은 **Nine agents in nine tabs with FSB**입니다.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>시청 링크 확인하기</strong> · <code>get_attribute</code></summary>

페이지에 표시된 이 링크의 이름은 **Watch on YouTube**입니다. 링크의 `href`를 읽으면 Chrome에서 링크를 따라갈 때와 같은 대상이 반환됩니다. [데모 영상 보기](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### 에이전트에게 또 어떤 일을 맡길 수 있나요?

| 에이전트에게 맡길 작업 | FSB가 제공하는 것 |
| --- | --- |
| “이 보드에서 나에게 배정된 이슈를 링크와 함께 나열해 주세요.” | 로그인된 탭의 페이지 구조, 링크 대상, 텍스트. |
| “이 빌드의 상태가 바뀔 때까지 지켜봐 주세요.” | 상태 요소를 지켜보는 감시자. 에이전트는 이벤트를 기다리거나 나중에 다시 확인할 수 있습니다. |
| “이 앱에서 사용할 수 있는 작업을 찾아 주세요.” | 이름이 붙은 앱 기능과 그 매개변수, 현재 사이트에 대한 준비 상태 확인. |
| “그 브라우저 실행의 단계를 보여 주세요.” | 세션의 작업 기록과 사용 가능한 재생 데이터. |

MCP 클라이언트는 `fsb://memory`에서 저장된 메모리를 읽을 수 있습니다. 예약된 리소스 `fsb://site-guides`는 현재 가이드 값으로 null을 반환합니다. [브라우저 도구, 리소스, 프롬프트](mcp/docs/browser-tools.md)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## 아키텍처

에이전트가 동작을 선택합니다. 로컬 MCP 서버는 그 동작을 브라우저의 FSB 확장 프로그램으로 전달합니다. 확장 프로그램의 백그라운드 워커는 페이지 작업을 작업 탭의 콘텐츠 스크립트로 보냅니다. 페이지 텍스트, 링크, 동작 결과는 같은 대화로 돌아옵니다.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: FSB가 에이전트와 브라우저를 연결하는 방식
    accDescr: AI 에이전트는 stdio 또는 Streamable HTTP로 로컬 fsb-mcp-server를 호출합니다. 서버는 localhost의 WebSocket으로 확장 프로그램의 백그라운드 워커에 연결합니다. 워커는 이미 로그인된 작업 탭의 콘텐츠 스크립트로 페이지 작업을 보냅니다.
    subgraph Agent["AI 에이전트"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · 모든 MCP 클라이언트"]
    end
    subgraph Computer["내 컴퓨터"]
        Server["fsb-mcp-server<br/>로컬 MCP 서버"]
        subgraph Browser["내 브라우저 · Chrome 또는 Safari"]
            direction LR
            Worker["FSB 확장 프로그램<br/>백그라운드 워커"]
            Script["콘텐츠 스크립트"]
            Page["작업 탭<br/>로그인된 사이트"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio 또는 Streamable HTTP"| Server
    Server <-->|"localhost의 WebSocket"| Browser
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker fsb
```

[브리지 아키텍처 자세히 보기](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>확장 프로그램 내부</strong> · 백그라운드 워커, 페이지 스크립트, 모델 공급자</summary>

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

페이지 위의 바와 제어판은 같은 워커와 통신합니다. MCP를 직접 호출하면 클라이언트의 모델을 사용합니다. 작업 전체를 맡기면 `run_task`가 확장 프로그램에 설정된 공급자에게 계획과 실행을 요청합니다. Chrome에서 도구 모음 아이콘을 누르면 기본 제공 오토파일럿의 바가 페이지 위에 열리며, 이 오토파일럿은 새로 작성한 에이전트 루프로 동작합니다([결정 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)). 오토파일럿은 1.1.0 릴리스부터 포함되며, 1.0.0 릴리스는 Chrome에서 MCP 전용으로 동작합니다. Safari에도 같은 바가 있으며, 엔진으로는 API 공급자를 사용합니다([결정 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)). Safari에서는 `run_task`를 사용할 수 없습니다. Safari에서는 `upload_file`을 아직 사용할 수 없으며 `no_granted_folders`를 반환합니다. 사용자에게 파일을 첨부해 달라고 요청하거나, 텍스트 내용에는 `drop_file`을 사용하세요([알려진 제한 사항](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). 제어판에서는 실행과 실행 사이에도 세션 기록, 메모리, 테스트한 사이트 그래프를 계속 사용할 수 있습니다. [확장 프로그램 가이드](extension/README.md)

</details>
<details>
<summary><strong>브리지를 거치는 호출 따라가기</strong> · 전송 방식, 프로필, 탭</summary>

stdio 클라이언트는 `fsb-mcp-server`를 로컬 프로세스로 시작합니다. Streamable HTTP 클라이언트는 로컬 서비스의 `/mcp` 엔드포인트에 접속합니다. 확장 프로그램은 WebSocket 브리지에 연결합니다. `open_tab`은 이후 읽기와 동작에 쓸 탭 ID를 반환하므로, 에이전트마다 각자의 탭에서 작업할 수 있습니다. 브라우저 라우팅을 지원하는 릴리스에서는 에이전트가 탭을 열기 전에 `list_browsers`로 연결된 프로필을 고를 수 있습니다.

어떤 브라우저가 연결되어 있는지 보려면 `npx -y fsb-mcp-server@latest doctor`를, 연결 상태를 실시간으로 따라가려면 `npx -y fsb-mcp-server@latest status --watch`를 실행하세요. [전송 방식과 진단](mcp/docs/runtime.md) · [브라우저와 탭 소유권](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [릴리스 호환성](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## 벤치마크

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Online-Mind2Web 성공률. 주황색 막대가 FSB입니다. 작업 결과와 검토 방법은 보고서에서 확인하세요." width="100%">
  </picture>
</a>

<details>
<summary><strong>점수를 표로 비교하기</strong></summary>

<!-- benchmark-table:start -->

FSB는 AI 검토 실행에서 **300개 작업 중 277개(92.3%)를** 완료했습니다. 다른 점수는 공개된 리더보드에서 가져왔습니다.

| 에이전트 | 평균 성공률 |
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

[브라우저 작업 채점 방식 읽기](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [벤치마크 가이드와 결과](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## 블로그 소식

<!-- blog-posts:start -->

- **[FSB는 MIT 라이선스를 따릅니다](https://full-selfbrowsing.com/ko/blog/fsb-is-mit)**<br>Chrome 확장 프로그램과 MCP 서버, 이 사이트가 다시 MIT 라이선스로 배포됩니다. 코드를 어떻게 활용할 수 있는지, 이전에 작성한 소개 글은 어떻게 고치면 되는지 알아보세요.
- **[Claude Code를 평소 쓰는 Chrome에 연결하기](https://full-selfbrowsing.com/ko/blog/claude-code-real-chrome)**<br>평소 쓰는 Chrome 프로필에 Claude Code를 연결하세요. FSB를 설치하고 브라우저 MCP 서버를 등록한 다음, 로그인된 상태에서 첫 작업을 실행해 보세요.
- **[독립 연구자가 FSB의 동작 확인 방식에서 알아낸 것](https://full-selfbrowsing.com/ko/blog/action-receipts)**<br>FSB의 변경 보고서는 Gregory Shevchenko의 동작 확인 기록에 아이디어를 제공했습니다. 통제된 브라우저 MCP 실험을 통해 일관된 출력이 프롬프트 캐싱에 어떻게 도움이 되는지 살펴봅니다.
- **[Webwright와 로그인된 세션의 활용](https://full-selfbrowsing.com/ko/blog/webwright-real-sessions)**<br>Microsoft의 Webwright는 브라우저 작업을 재사용할 수 있는 스크립트로 만듭니다. FSB는 MCP 클라이언트를 현재 Chrome 프로필에 연결합니다. 두 방식은 서로 다른 종류의 상태를 보존합니다.
- **[FSB가 평소 쓰는 Chrome 안에서 동작하는 이유](https://full-selfbrowsing.com/ko/blog/why-fsb-runs-in-chrome)**<br>FSB는 기존 브라우저 프로필에 설치된 Chrome 확장 프로그램으로 동작합니다. 헤드리스 브라우저 및 CDP 연결 방식과 어떻게 다른지, 확장 프로그램의 각 권한이 어떤 역할을 하는지 알아보세요.
- **[Grok Bot이 FSB를 자신의 브라우저와 비교한 벤치마크](https://full-selfbrowsing.com/ko/blog/grok-bot-benchmark)**<br>Grok Bot이 같은 작업에서 FSB와 자체 스크린샷 브라우저를 비교했습니다. 공개된 요약에는 전체 결과와 범주별 결과, 일부 작업의 결과, 유의 사항이 담겨 있습니다.

<!-- blog-posts:end -->

[모든 글](https://full-selfbrowsing.com/ko/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## 가이드

- **브라우저에서 작업하기.** [앱 기능](mcp/docs/browser-tools.md#capabilities-2), [MCP 리소스](mcp/docs/browser-tools.md#resources-and-prompts), [보관함](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards), [세션 재생](mcp/docs/browser-tools.md#observability-and-replay-7)을 살펴보세요.
- **직접 보기.** [원본 크기 스크린샷](docs/assets/screenshots/) · [데모 예고편](https://www.youtube.com/watch?v=osNHSquClo0) · [실시간 사용 통계](https://full-selfbrowsing.com/ko/stats)
- **FSB로 개발하기.** [에이전트 스킬](skills/fsb/USAGE.md) · [문서 색인](docs/README.md) · [기여 안내](CONTRIBUTING.md) · [릴리스 노트](CHANGELOG.md) · [MIT 라이선스](LICENSE)

---

**커뮤니티에 참여하세요:** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB는 KeePassXC 또는 KeePass와 제휴 관계가 없습니다.
