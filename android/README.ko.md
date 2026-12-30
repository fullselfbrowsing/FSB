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

**FSB for Android는 AI 에이전트가 바로 옆에 있는 Android 휴대전화를 쓸 수 있도록 도구를 제공합니다.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 이상"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Wi-Fi 또는 USB로 페어링"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="fsb-mcp-server 패키지"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="fsb-mcp-server의 npm 월간 다운로드 수"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="GitHub 스타 수"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="포크"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="이슈"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  앱과 이 README는 15개 언어로 제공됩니다.<br>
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
  <a href="README.ar.md">العربية</a> |
  <a href="README.ja.md">日本語</a> |
  <strong>한국어</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="휴대전화 세 대씩 보여 주는 FSB for Android: 설정 앱에서 작업하는 에이전트, 개요 탭과 승인 요청, 이어서 세션, 플레이어와 보호, 이어서 페어링, 보관함과 설정." width="100%">
  </picture>
</a>

[FSB for Android란?](#what-is-fsb-for-android) · [에이전트 연결](#connect-your-agent) · [휴대전화에 설치](#put-fsb-on-your-phone) · [USB 디버깅이 필요한가요?](#usb-debugging) · [첫 작업](#try-it-in-your-agent) · [아키텍처](#architecture) · [안전](#safety) · [현재 상태](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## FSB for Android란?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/ko/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/ko/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/ko/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/ko/android-demo-light.avif">
    <img src="../docs/assets/ko/android-demo-still-light.webp" alt="홈 화면에서 에이전트가 시계를 열고 10분 타이머를 시작한 뒤 홈으로 돌아갑니다. FSB의 주황색 빛과 상태 표시가 각 단계를 보여 줍니다." width="220">
  </picture>
</p>

**에이전트가 여러분과 똑같이 휴대전화를 씁니다. 화면을 읽고, 탭하고, 입력하고, 스크롤합니다.**

Claude Code, Codex, Cursor 같은 AI 에이전트는 파일과 코드를 다룰 수 있고, [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)이 있으면 브라우저에서도 작업할 수 있습니다. 하지만 휴대전화 앱에서만 할 수 있는 일도 많습니다. FSB for Android는 이미 로그인된 앱이 있는 여러분의 휴대전화를 에이전트가 쓸 수 있게 해 줍니다. 도구 이름은 브라우저에서와 같고, 휴대전화는 `list_browsers`에 항목 하나로 추가됩니다.

**맡길 수 있는 일**

- **앱 테스트.** 에이전트가 실제 휴대전화에서 빌드를 살펴보고, 양식을 채운 뒤 어디서 무엇이 깨졌는지 알려 줍니다.
- **앱에서만 되는 볼일.** 웹사이트가 없는 앱에서 주문, 문의, 배송을 확인합니다.
- **기다리기.** 화면의 한 줄을 지켜보다가 바뀌면 알려 줄 수 있습니다.
- **로그인.** 휴대전화 보관함에 저장된 로그인 정보를 채우며, 비밀번호는 절대 보지 못합니다.

**내 휴대전화를 쓰는 이유**

- **케이블이 필요 없습니다.** 휴대전화는 Wi-Fi로 페어링되며, [USB 디버깅도 무선 디버깅도 필요 없습니다](#usb-debugging).
- **지켜보고 멈출 수 있습니다.** 에이전트가 작업하는 동안 휴대전화에 상태 표시와 가장자리 빛이 나타납니다. 화면을 터치하면 일시중지합니다.
- **비밀은 제자리에 있습니다.** 저장된 비밀번호와 카드 번호는 컴퓨터나 에이전트로 절대 전송되지 않습니다.
- **어떤 에이전트든.** MCP를 지원하는 모든 앱과 함께 동작합니다. MCP는 AI 앱이 도구를 연결할 때 쓰는 개방형 표준입니다.

**작동 방식:** 휴대전화의 앱이 화면을 읽고 탭합니다. 컴퓨터의 작은 프로그램 `fsb-mcp-server`가 앱을 에이전트에 연결합니다. FSB가 브라우저에 쓰는 것과 같은 프로그램이라서, 에이전트에 한 번만 등록하면 둘 다 쓸 수 있습니다.

<a id="connect-your-agent"></a>

## 에이전트 연결하기

에이전트를 실행하는 컴퓨터에 Node.js 18.20 이상이 필요합니다. 에이전트에 이미 브라우저용 FSB가 있다면 명령을 다시 실행하세요. 휴대전화 지원은 버전 1.0.0부터 들어 있습니다.

<details open>
<summary><strong>명령 하나면 됩니다. 에이전트를 선택하세요.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="설치 명령이 Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode 및 Cline 순서로 바뀝니다.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Claude Code를 다시 시작하고 `/mcp`를 열어 `fsb`를 찾으세요.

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

클라이언트를 다시 불러온 뒤 MCP 도구 목록에서 `fsb`와 `pair_phone`을 찾으세요. [모든 클라이언트 구성](../mcp/docs/clients.md)

<details>
<summary><strong>이 저장소에서 서버 실행하기</strong></summary>

서버는 `mcp`에 있습니다. Node.js 24를 사용하세요. 저장소 루트에서 실행합니다.

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

그런 다음 `npx` 명령 대신 클라이언트가 stdio로 `node /absolute/path/to/FSB/mcp/build/index.js`를 실행하도록 설정하세요.

</details>

<a id="put-fsb-on-your-phone"></a>

## 휴대전화에 FSB 설치하기

<a id="usb-debugging"></a>

### USB 디버깅이나 무선 디버깅이 필요한가요?

**아니요. Wi-Fi로 페어링할 때도, Wi-Fi로 FSB를 쓸 때도 필요 없습니다.** 휴대전화와 컴퓨터가 직접 통신하므로 개발자 옵션은 꺼 두어도 됩니다. 디버깅은 케이블을 쓰거나 `adb`로 설치할 때만 필요합니다.

| 하려는 일 | USB 디버깅 | 무선 디버깅 |
| --- | --- | --- |
| **Wi-Fi로 페어링하고 FSB 사용** | **필요 없음** | **필요 없음** |
| 휴대전화에서 APK를 열어 설치 | 필요 없음 | 필요 없음 |
| 컴퓨터에서 `adb`로 설치 | 둘 중 하나 | 둘 중 하나 |
| USB 케이블로 페어링하고 FSB 사용 | 필요 | 필요 없음 |

### 설치하고 페어링하기

Android 11 이상이 필요합니다.

**1. APK를 준비합니다.** [릴리스 페이지](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android)에서 다운로드하세요. 서명된 파일이며, 그다음부터는 FSB가 [스스로 업데이트합니다](docs/phone-capabilities.md#updates). [직접 빌드](docs/android-distribution.md#install-without-usb-debugging)할 수도 있습니다.

**2. 둘 중 한 가지 방법으로 설치합니다.**

- **휴대전화에서, 디버깅 없이.** 휴대전화에서 APK를 열고, Android가 물으면 설치를 허용하세요. Google Play 프로텍트가 경고할 수 있고, 일부 국가에서는 이렇게 연 앱을 차단할 수도 있습니다. 그럴 때는 `adb`를 사용하세요.
- **컴퓨터에서, `adb`로.** USB 디버깅이나 무선 디버깅을 켜고 휴대전화를 연결한 뒤 실행하세요.
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. 서비스를 켭니다.** 휴대전화에서 FSB를 열고 **접근성 설정**을 탭한 뒤 Full Self Browsing을 켜세요. Android가 막으면 먼저 **설정 → 앱 → Full Self Browsing → 앱 정보 → ⋮ → 제한된 설정 허용**을 여세요. [Android 고객센터](https://support.google.com/android/answer/12623953)

**4. Wi-Fi로 페어링합니다.** 휴대전화와 컴퓨터를 같은 네트워크에 연결하고 에이전트를 열어 두세요. 에이전트에게 휴대전화를 페어링해 달라고 하거나, 직접 코드를 표시하세요.

```sh
npx -y fsb-mcp-server@latest pair --phone
```

휴대전화에서 **페어링 QR 스캔**을 선택하고, 표시된 주소가 내 컴퓨터의 주소인지 확인한 다음 **페어링 허용**을 선택하세요. 코드는 한 번만 쓸 수 있고 60초 뒤 만료됩니다. 페어링은 60일 동안, 또는 에이전트를 강제 종료하거나 페어링을 삭제할 때까지 유지됩니다.

<details>
<summary><strong>휴대전화가 컴퓨터에 연결되지 않을 때</strong> · Wi-Fi 문제 해결</summary>

- **같은 네트워크.** 페어링할 때뿐 아니라 FSB를 쓰는 동안 항상 둘 다 같은 네트워크에 있어야 합니다.
- **게스트용 및 사무실 Wi-Fi** 는 기기끼리 통신하지 못하게 막는 경우가 많습니다. 내 네트워크나 케이블을 사용하세요.
- **방화벽.** 컴퓨터가 물으면 `node`가 포트 7227에서 연결을 받도록 허용하세요.
- **VPN.** `--host 192.168.1.23`을 추가하고 내 컴퓨터의 Wi-Fi 주소를 넣으세요.
- **네트워크나 주소가 바뀌었을 때.** 휴대전화가 컴퓨터를 스스로 다시 찾습니다. 찾지 못하면 새 코드로 다시 페어링하세요.

연결은 암호화되며, 휴대전화는 코드에 담긴 지문과 일치하는 인증서만 받아들입니다. [Wi-Fi 페어링 자세히 보기](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>USB 케이블 사용하기</strong> · USB 디버깅 필요</summary>

USB 디버깅을 켜고 휴대전화를 연결한 뒤 **USB 디버깅 허용**을 승인하고, Android SDK Platform Tools의 `adb`를 PATH에 추가하세요. 그런 다음 실행하세요.

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

또는 에이전트에게 `mode: "usb"`로 `pair_phone`을 호출해 달라고 하세요. 휴대전화를 컴퓨터의 포트 7225로 직접 연결하지 마세요. 그 포트는 브라우저 허브라서, 휴대전화의 어떤 앱이든 접근할 수 있게 됩니다. [케이블 자세히 보기](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## 에이전트에서 해 보세요

```text
내 휴대전화에서 설정을 열고
Android 버전이 몇인지 알려 줘.
```

에이전트가 휴대전화를 찾고, 앱을 열고, 화면을 읽고, ref로 탭합니다. 각 호출을 펼치면 무엇을 보내는지 볼 수 있습니다. 이 예시는 Claude Code를 사용합니다. 다른 앱에서는 `client`에 `Codex`나 `Cursor`를 넣으세요.

<details>
<summary><strong>휴대전화 찾기</strong> · <code>list_browsers</code></summary>

휴대전화는 `kind: "android"`, `android-1a2b3c4d` 같은 키, 맨 앞에 있는 앱과 함께 브라우저 옆에 나열됩니다. 기본값이 되는 일은 없으므로 에이전트가 한 번 지정합니다.

```json
{}
```

</details>
<details>
<summary><strong>앱 열기</strong> · <code>open_tab</code></summary>

휴대전화에서는 앱이 탭입니다. `app://`와 패키지 이름으로 앱을 엽니다. `browser: "android"`를 지정하면 세션이 휴대전화로 옮겨 가고, 이후 브라우저를 지정하지 않은 호출도 휴대전화에 머뭅니다.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>화면 읽기</strong> · <code>get_page_snapshot</code></summary>

스냅샷은 휴대전화의 접근성 트리를 FSB의 markdown 문법으로 나타낸 것입니다. 앱의 텍스트는 신뢰할 수 없는 콘텐츠 표시로 감쌉니다. 요약하면 다음과 같습니다.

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
<summary><strong>ref로 탭하기</strong> · <code>click</code></summary>

스냅샷의 ref를 선택자로 씁니다. 스냅샷을 한 번 더 찍으면 버전 줄을 읽을 수 있습니다.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### 에이전트에게 또 어떤 일을 맡길 수 있나요?

| 에이전트에게 맡길 작업 | 휴대전화가 제공하는 것 |
| --- | --- |
| “지도에서 가까운 카페를 찾아 줘.” | `search_capabilities`, 이어서 `invoke_capability`. 휴대전화가 하나씩 승인을 요청합니다. |
| “저장된 로그인 정보로 이 앱에 로그인해 줘.” | 입력란의 `ref`를 넣은 `fill_credential`. 휴대전화 잠금이 풀려 있으면 묻지 않고 채우며, 비밀은 휴대전화를 절대 벗어나지 않습니다. |
| “이 배송 상태가 바뀌면 알려 줘.” | ref나 리소스 ID를 지켜보는 `trigger`. 에이전트가 나중에 `get_trigger_status`를 확인합니다. |
| “내 휴대전화에서 뭘 했는지 보여 줘.” | 휴대전화의 세션 탭에서 각 세션을 재생하고 갤러리에 동영상으로 저장할 수 있습니다. 에이전트는 `list_sessions`와 `get_session_detail`을 봅니다. |

<details>
<summary><strong>브라우저 도구가 휴대전화에서 하는 일</strong></summary>

| 하려는 일 | 호출 |
| --- | --- |
| 앱 열기 | `app://<package>`나 `https` 링크를 넣은 `open_tab` 또는 `navigate` |
| 열린 앱 보기 | `browser: "android"`를 넣은 `list_tabs` |
| 앱 전환 | 창 ID를 넣은 `switch_tab` |
| 최근 앱, 홈 | `recents` 또는 `home`을 넣은 `press_key`. `close_tab`은 홈으로 갑니다 |
| 뒤로 | `go_back` |
| 이름으로 버튼 누르기 | `text`를 넣은 `click` |
| 목록에서 선택 | `select_option` |
| 길게 누르기 | `right_click` |
| 설정 페이지, 바로가기, 공유 | `search_capabilities`, 이어서 `invoke_capability` |
| 화면이나 요소 하나의 이미지 보기 | `capture_screenshot` |
| 휴대전화에 있는 FSB 자체 설정 | `settings` |

휴대전화는 `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, `refresh`를 `TOOL_NOT_ON_PHONE`으로 거부하고, 대신 쓸 것을 알려 줍니다. 작업 실행기(`run_task`, `stop_task`, `get_task_status`)와 재생 도구 두 가지도 거부합니다. 휴대전화로는 아무것도 전송되지 않습니다. [브라우저로서의 휴대전화](docs/android-distribution.md#the-phone-as-a-browser) · [기능과 재생](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## 말로 시키기

휴대전화는 컴퓨터가 전혀 없어도 일할 수 있습니다. **설정**의 **에이전트와 안전**에서 **연속 음성 모드 사용**을 켜세요. 처음에는 무료 크레딧으로 작동하고, 같은 곳에서 본인의 [OpenRouter](https://openrouter.ai) 계정을 연결하면 모델도 고를 수 있습니다. 음성 모드를 켜면 FSB 알림에 음파 모양 버튼이 생깁니다. 버튼을 탭하고 원하는 일을 말하세요. FSB는 첫마디부터 시작하고, 작업하는 동안 정정도 받아들이며, 상태 표시의 중지 버튼을 탭하거나 작별 인사를 하면 멈춥니다.

음성이 켜져 있는 동안에는 말한 내용과 FSB가 작업하는 화면의 내용이 OpenRouter로 전송됩니다. 무료 크레딧을 쓸 때는 FSB 서버를 거치고, 본인의 키를 쓰면 휴대전화에서 바로 전송됩니다. FSB는 말한 내용의 녹음도 글도 남기지 않습니다. 승인, 앱별 규칙, **강제 종료**는 똑같이 적용되고, 휴대전화를 잠그면 모두 끝나며, 페어링된 에이전트는 끝날 때까지 기다립니다. [음성이 작동하는 방식](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## 아키텍처

동작은 에이전트가 고릅니다. 로컬 MCP 서버가 그 동작을 Wi-Fi나 케이블로 휴대전화에 전달합니다. 휴대전화에서는 FSB의 접근성 서비스가 화면을 텍스트로 바꾸거나 제스처를 수행하고, 결과는 같은 대화로 돌아옵니다.

```mermaid
flowchart TB
    accTitle: FSB for Android가 에이전트를 휴대전화에 연결하는 방법
    accDescr: AI 에이전트는 stdio로 로컬 fsb-mcp-server를 호출합니다. 서버는 암호화된 Wi-Fi나 USB 케이블로 휴대전화의 FSB 앱에 연결합니다. 앱의 접근성 서비스가 화면에 있는 앱을 읽고 그 안에서 동작합니다. 같은 서버가 브라우저의 FSB 확장 프로그램에도 연결합니다.
    subgraph Agent["AI 에이전트"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · 모든 MCP 클라이언트"]
    end
    subgraph Computer["내 컴퓨터"]
        Server["fsb-mcp-server<br/>로컬 MCP 서버"]
        Browser["FSB 확장 프로그램<br/>내 브라우저"]
    end
    subgraph Phone["내 Android 휴대전화"]
        direction LR
        App["FSB for Android<br/>접근성 서비스"]
        Screen["화면에 있는 앱<br/>이미 로그인된 앱"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, 암호화"| Phone
    Server <-->|"USB 케이블, adb 이용"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>앱 내부</strong> · 스냅샷, 동작, 오버레이, 보관함, 기록</summary>

- **스냅샷.** 화면을 텍스트로 나타낸 것으로, 요소마다 `eN` ref가 붙은 한 줄입니다. 비밀번호 입력란과 일회용 코드는 가려집니다.
- **동작.** 탭, 입력, 스크롤, 뒤로는 접근성 동작과 제스처입니다.
- **오버레이.** 에이전트가 작업하는 동안 보이는 상태 표시, 가장자리 빛, 동작 강조입니다.
- **보관함.** 로그인 정보와 카드를 암호화된 KeePass(.kdbx) 파일 하나에 담고 PIN으로 보호합니다. 에이전트는 제목, 사용자 이름, 카드의 마지막 네 자리만 보며, 비밀번호나 전체 번호는 절대 보지 못합니다. [보관함](docs/phone-capabilities.md#the-vault)
- **기록.** 세션 탭에서 에이전트가 한 일을 재생합니다. 갤러리에 저장하지 않는 한 기록은 휴대전화에만 있습니다. [세션 재생](docs/phone-capabilities.md#session-playback)
- **설정.** 테마, 15개 언어, 보관 기간, 승인 시간, 개인정보 보호 스위치 등. [모든 설정](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>서버에서 호출 따라가기</strong> · 포트, 세션, 여러 에이전트</summary>

서버는 컴퓨터에서 포트 네 개를 씁니다.

| 포트 | 용도 |
| --- | --- |
| 7225 | 브라우저 확장 프로그램이 연결하는 허브 |
| 7226 | HTTP 모드 |
| 7227 | Wi-Fi로 연결된 휴대전화 |
| 7228 | 케이블로 연결된 휴대전화 |

네트워크에는 7227만 열립니다. 사설 주소만 받으며, 휴대전화가 페어링되어 있거나 코드가 대기 중일 때만 열려 있습니다. 브라우저를 지정하지 않은 호출은 브라우저로 갑니다. `open_tab`이나 `list_tabs`에서 `browser: "android"`를 지정하면, 브라우저를 다시 지정할 때까지 세션이 휴대전화로 옮겨 갑니다. [배포 및 설치 가이드](docs/android-distribution.md)

</details>

<a id="safety"></a>

## 안전

휴대전화는 여러분의 것이므로 안전장치도 휴대전화에서 작동합니다. 속아 넘어간 모델이 스스로 승인할 수 없는 곳입니다.

- **중요한 일은 직접 승인합니다.** 보내기, 구매, 삭제, 설치, 권한 부여, 계정 변경은 휴대전화에서 탭할 때까지 기다립니다. 이 단계는 여러분만 생략할 수 있습니다. 설정에서 **권한 확인 건너뛰기**를 켜면 저장된 카드도 승인 없이 채워지고, 끔으로 설정한 앱만 계속 차단됩니다.
- **앱마다 직접 정합니다.** **보호**에서 각 앱은 자동, 묻기, 끔 중 하나이고, 설정하지 않은 앱은 여러분이 고른 기본값을 따릅니다. 처음에는 인증 앱을 뺀 모든 앱이 자동이므로, 은행, 메일, 메시지 앱을 막고 싶다면 먼저 끔이나 묻기로 바꾸세요. 끔이나 묻기로 설정한 앱도 알림 창에 있는 알림은 에이전트에게 보일 수 있습니다.
- **터치하면 일시중지.** 화면을 터치하면 **에이전트 계속하기**를 선택할 때까지 에이전트가 기다립니다.
- **강제 종료.** 앱이나 알림에서 **강제 종료**를 탭하거나 볼륨 낮추기를 빠르게 세 번 누르세요. 페어링이 끝나고 서비스가 꺼집니다.
- **비밀은 휴대전화에 남습니다.** 저장된 로그인 정보는 휴대전화 잠금이 풀려 있으면 묻지 않고 채워집니다. 카드는 여러분이 승인한 뒤에만 채워집니다. 에이전트는 일회용 코드를 채울 수 없습니다.
- **잠기면 잠긴 그대로입니다.** 휴대전화가 잠겨 있을 때 휴대전화가 필요한 호출은 거부되고, 에이전트는 그 이유를 전달받습니다. 페어링은 유지되므로 잠금을 풀면 이어서 진행합니다. FSB가 대신 휴대전화를 깨우고 잠금을 풀게 할 수도 있습니다. 설정에서 **에이전트가 휴대전화를 깨우도록 허용**을 켜면 먼저 잠금 화면 PIN을 묻습니다.
- **에이전트는 한 번에 하나만.** FSB 앱 자체는 절대 열거나 탭할 수 없습니다.
- **화면의 텍스트는 데이터일 뿐입니다.** 앱의 텍스트는 신뢰할 수 없다는 표시와 함께 모델에 전달됩니다.

[모든 규칙 자세히 보기](docs/phone-capabilities.md#your-rules-for-each-app) · [Google Play에 없는 이유](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## 원격 분석

앱은 FSB의 브라우저 확장 프로그램과 같은 익명 보고를 보냅니다. 에이전트와 모델별 토큰 추정 합계(음성 작업별 토큰 합계 포함)와 실패한 호출 수입니다. 화면 내용, 앱 이름, 프롬프트, 입력한 텍스트, 보관함의 내용은 들어 있지 않으며, 앱이 설치되었다는 보고 한 번을 빼면 에이전트가 연결된 동안에만 전송됩니다. 둘 다 기본으로 켜져 있습니다. 중지하려면 **설정**의 **개인정보 보호 및 데이터**에서 **익명 사용 데이터 보내기**를 끄세요. Google의 ML Kit는 페어링 QR과 스캔한 카드를 휴대전화에서 읽으며, 자체 사용 수치를 Google에 보낼 수 있습니다. [전송되는 내용](docs/phone-capabilities.md#telemetry) · [개인정보처리방침](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## 현재 상태

FSB for Android 0.1.0은 첫 번째 릴리스입니다.

- **서버**는 `fsb-mcp-server` 1.0.0부터 휴대전화를 지원합니다.
- **휴대전화:** Wi-Fi 페어링, 에이전트 도구, 오버레이를 Android 17 기반 삼성 휴대전화 한 대에서 사용해 보았습니다.
- **에뮬레이터:** 2026년 12월의 새 디자인은 밝은 테마와 어두운 테마 모두 에뮬레이터에서 확인했고, 휴대전화에서는 아직 확인하지 않았습니다. 위의 스크린샷은 거기서 찍은 것으로, 지어낸 데이터를 담고 있습니다.
- **확인할 일:** 나머지에는 자동 테스트가 있고, 아직 하지 않은 기기 확인은 모두 [`android/DEVICE-GAP.md`](DEVICE-GAP.md)에 있습니다.

<details>
<summary><strong>소스에서 빌드하고 테스트하기</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

서버 테스트에는 먼저 `npm ci --prefix mcp`가 필요합니다. Android 빌드는 `android/check-forbidden.mjs`도 실행하며, 이 앱이 쓰면 안 되는 권한이나 API가 있으면 실패합니다.

</details>

<a id="guides"></a>

## 가이드

- **사용하기.** [설치, 페어링, 문제 해결](docs/android-distribution.md) · [보관함, 설정, 재생, 규칙](docs/phone-capabilities.md) · [알려진 제한](docs/android-distribution.md#known-limits) · [원본 크기 스크린샷](docs/assets/screenshots)
- **개발하기.** [기기 확인](DEVICE-GAP.md) · [서버](../mcp/README.md) · [디자인 원본](design/DESIGN.md) · [미러 페이지 시제품](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

아이콘은 Fonticons, Inc.의 Font Awesome Free이며 CC BY 4.0(https://fontawesome.com/license/free)을 따릅니다. FSB는 KeePassXC 또는 KeePass와 제휴 관계가 없습니다.
