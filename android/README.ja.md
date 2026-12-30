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

**FSB for Android は、手元の Android スマートフォンを操作するツールを AI エージェントに提供します。**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 以降"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Wi-Fi または USB でペア設定"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="fsb-mcp-server パッケージ"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="fsb-mcp-server の npm 月間ダウンロード数"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="GitHub のスター数"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="フォーク"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issue"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  アプリとこの README は 15 言語で利用できます。<br>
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
  <strong>日本語</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android の画面を 3 台ずつ紹介。設定アプリで作業中のエージェント、「概要」タブ、承認の確認。続いて「セッション」、プレーヤー、「保護」。最後にペア設定、「保管庫」、「設定」。" width="100%">
  </picture>
</a>

[FSB for Android とは](#what-is-fsb-for-android) · [エージェントを接続](#connect-your-agent) · [スマートフォンに入れる](#put-fsb-on-your-phone) · [USB デバッグは必要？](#usb-debugging) · [最初のタスク](#try-it-in-your-agent) · [アーキテクチャ](#architecture) · [安全性](#safety) · [現在の状況](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## FSB for Android とは

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/ja/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/ja/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/ja/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/ja/android-demo-light.avif">
    <img src="../docs/assets/ja/android-demo-still-light.webp" alt="ホーム画面からエージェントが時計を開き、10 分のタイマーを開始してホームに戻ります。FSB のオレンジ色の光とステータス表示が、各ステップを示します。" width="220">
  </picture>
</p>

**エージェントは、あなたと同じようにスマートフォンを使います。画面を読み、タップし、入力し、スクロールします。**

Claude Code、Codex、Cursor のような AI エージェントは、ファイルやコードを扱えます。[Full Self Browsing](https://github.com/fullselfbrowsing/FSB) があれば、ブラウザでも作業できます。しかし、スマートフォンのアプリでしかできないことはたくさんあります。FSB for Android は、ログイン済みのアプリが入ったあなた自身のスマートフォンをエージェントが使えるようにします。ツール名はブラウザの場合と同じで、スマートフォンは `list_browsers` の項目の 1 つとして加わります。

**任せられること**

- **アプリのテスト。** エージェントが実機でビルドを一通り操作し、フォームを入力して、どこで何が壊れたかを報告します。
- **アプリでしかできない用事。** Web サイトのないアプリで、注文、問い合わせ、配達の状況を確認します。
- **待つこと。** 画面の 1 行を見張り、変化したら報告できます。
- **ログイン。** スマートフォンの保管庫に保存したログイン情報を入力します。パスワードを見ることはありません。

**自分のスマートフォンを使う理由**

- **ケーブルは不要。** Wi-Fi でペア設定します。[USB デバッグもワイヤレス デバッグも要りません](#usb-debugging)。
- **見ていられて、止められます。** エージェントの作業中は、ステータス表示と画面の縁の光が出ます。画面に触れると一時停止します。
- **秘密は動きません。** 保存したパスワードやカード番号が、パソコンやエージェントに送られることはありません。
- **どのエージェントでも。** MCP に対応したどのアプリでも使えます。MCP は、AI アプリがツールを接続するためのオープンな標準です。

**仕組み:** スマートフォンのアプリが画面を読み、タップします。パソコンで動く小さなプログラム `fsb-mcp-server` が、アプリとエージェントをつなぎます。FSB がブラウザ用に使うものと同じなので、エージェントに 1 つ登録すれば両方で使えます。

<a id="connect-your-agent"></a>

## エージェントを接続する

エージェントを動かすパソコンに Node.js 18.20 以降が必要です。すでにブラウザ用の FSB を入れている場合は、コマンドをもう一度実行してください。スマートフォンへの対応はバージョン 1.0.0 からです。

<details open>
<summary><strong>コマンドは 1 つ。エージェントを選ぶだけです。</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="インストールコマンドが Claude Code、Claude Desktop、Cursor、VS Code、Antigravity、Codex、OpenCode、Cline の順に切り替わります。">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Claude Code を再起動し、`/mcp` を開いて `fsb` を探します。

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Codex の新しいセッションを開始します。CLI で `/mcp` を開き、`fsb` を探します。

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Cursor を再読み込みし、Cursor Settings で MCP ツールを開きます。

</details>
<details>
<summary><strong>その他のクライアント</strong> · VS Code、Claude Desktop、Antigravity、OpenCode、Cline、OpenClaw</summary>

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

ホストの設定で、次のコマンドを stdio MCP サーバーのコマンドとして追加します。

```sh
npx -y fsb-mcp-server@latest
```

**対応するすべてのクライアント**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

クライアントを再読み込みしたら、MCP ツールの一覧で `fsb` と `pair_phone` を探します。[すべてのクライアント設定](../mcp/docs/clients.md)

<details>
<summary><strong>このリポジトリのサーバーを使う場合</strong></summary>

サーバーは `mcp` にあります。Node.js 24 を使います。リポジトリのルートで実行します。

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

次に、`npx` コマンドの代わりに、クライアントから stdio で `node /absolute/path/to/FSB/mcp/build/index.js` を呼び出すように設定します。

</details>

<a id="put-fsb-on-your-phone"></a>

## スマートフォンに FSB を入れる

<a id="usb-debugging"></a>

### USB デバッグやワイヤレス デバッグは必要ですか？

**いいえ。Wi-Fi でのペア設定にも、Wi-Fi での利用にも不要です。** スマートフォンとパソコンは直接通信するので、「開発者向けオプション」はオフのままで構いません。デバッグが必要なのは、ケーブルを使う場合と `adb` でインストールする場合だけです。

| やりたいこと | USB デバッグ | ワイヤレス デバッグ |
| --- | --- | --- |
| **Wi-Fi でペア設定して FSB を使う** | **不要** | **不要** |
| スマートフォンで APK を開いてインストールする | 不要 | 不要 |
| パソコンから `adb` でインストールする | どちらか一方 | どちらか一方 |
| USB ケーブルでペア設定して FSB を使う | 必要 | 不要 |

### インストールとペア設定

Android 11 以降が必要です。

**1. APK を用意します。** [リリースページ](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android)からダウンロードします。署名済みで、その後 FSB は[自動的に更新されます](docs/phone-capabilities.md#updates)。[自分でビルドする](docs/android-distribution.md#install-without-usb-debugging)こともできます。

**2. どちらかの方法でインストールします。**

- **スマートフォンで、デバッグなしで。** スマートフォンで APK を開き、Android に確認されたらインストールを許可します。Google Play プロテクトが警告することがあり、国によってはこの方法で開いたアプリをブロックすることもあります。その場合は `adb` を使ってください。
- **パソコンから `adb` で。** USB デバッグまたはワイヤレス デバッグをオンにし、スマートフォンを接続して実行します。
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. サービスをオンにします。** スマートフォンで FSB を開き、**ユーザー補助の設定** をタップして、Full Self Browsing をオンにします。Android にブロックされる場合は、先に **設定 → アプリ → Full Self Browsing → アプリ情報 → ⋮ → 制限付き設定を許可** を開きます。[Android ヘルプ](https://support.google.com/android/answer/12623953)

**4. Wi-Fi でペア設定します。** スマートフォンとパソコンを同じネットワークにつなぎ、エージェントを開いたままにします。エージェントにペア設定を頼むか、自分でコードを表示します。

```sh
npx -y fsb-mcp-server@latest pair --phone
```

スマートフォンで **ペア設定の QR をスキャン** を選び、表示されたアドレスが自分のパソコンのものか確かめてから **ペア設定を許可** を選びます。コードは 1 回だけ使え、60 秒で期限が切れます。ペア設定は 60 日間、またはエージェントを強制停止するかペア設定を削除するまで有効です。

<details>
<summary><strong>スマートフォンからパソコンに届かない場合</strong> · Wi-Fi のトラブルシューティング</summary>

- **同じネットワーク。** ペア設定のときだけでなく、FSB を使う間は常に両方が同じネットワークにある必要があります。
- **ゲスト用やオフィスの Wi-Fi** では、機器同士の通信が遮断されていることがよくあります。自分のネットワークかケーブルを使ってください。
- **ファイアウォール。** パソコンに確認されたら、`node` がポート 7227 で接続を受け付けることを許可します。
- **VPN。** `--host 192.168.1.23` を付け、自分のパソコンの Wi-Fi アドレスを指定します。
- **ネットワークやアドレスが変わった場合。** スマートフォンが自動でパソコンを見つけ直します。見つからないときは、新しいコードでもう一度ペア設定します。

接続は暗号化され、スマートフォンは、コードに含まれるフィンガープリントと一致する証明書だけを受け入れます。[Wi-Fi でのペア設定について詳しく](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>USB ケーブルを使う場合</strong> · USB デバッグが必要</summary>

USB デバッグをオンにしてスマートフォンをつなぎ、**USB デバッグを許可** を承認し、Android SDK Platform Tools の `adb` を PATH に加えます。次に実行します。

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

または、エージェントに `mode: "usb"` を付けて `pair_phone` を呼び出すよう頼みます。スマートフォンをパソコンのポート 7225 に手動で転送しないでください。これはブラウザ用のハブで、スマートフォン上のどのアプリからも届くようになってしまいます。[ケーブルの詳細](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## エージェントで試す

```text
私のスマートフォンで設定を開いて、
Android のバージョンを教えてください。
```

エージェントはスマートフォンを見つけ、アプリを開き、画面を読み、ref を指定してタップします。それぞれの呼び出しを開くと、送信内容を確認できます。この例は Claude Code のものです。ほかのアプリでは、`client` に `Codex` または `Cursor` を指定します。

<details>
<summary><strong>スマートフォンを見つける</strong> · <code>list_browsers</code></summary>

スマートフォンは、`kind: "android"`、`android-1a2b3c4d` のようなキー、前面にあるアプリとともに、ブラウザと並んで表示されます。既定になることはないため、エージェントが一度だけ指定します。

```json
{}
```

</details>
<details>
<summary><strong>アプリを開く</strong> · <code>open_tab</code></summary>

スマートフォンでは、アプリがタブに当たります。`app://` とパッケージ名でアプリを開きます。`browser: "android"` を指定するとセッションがスマートフォンに移り、以後ブラウザを指定しない呼び出しもそのままスマートフォンに届きます。

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>画面を読む</strong> · <code>get_page_snapshot</code></summary>

スナップショットは、スマートフォンのユーザー補助ツリーを FSB の markdown 文法で表したものです。アプリの文字列は、信頼できないコンテンツの印で囲まれます。以下は抜粋です。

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
<summary><strong>ref でタップする</strong> · <code>click</code></summary>

スナップショットの ref をセレクターとして使います。もう一度スナップショットを取ると、バージョンの行を読み取れます。

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### エージェントにほかに何を頼めますか？

| エージェントに頼むタスク | スマートフォンが提供するもの |
| --- | --- |
| 「マップで近くのカフェを探して。」 | `search_capabilities`、続いて `invoke_capability`。スマートフォンが 1 つずつ承認を求めます。 |
| 「保存したログイン情報でこのアプリにログインして。」 | 入力欄の `ref` を付けた `fill_credential`。スマートフォンのロックが解除されていれば確認なしで入力され、秘密がスマートフォンの外に出ることはありません。 |
| 「この配達の状況が変わったら教えて。」 | ref またはリソース ID を見張る `trigger`。エージェントは後で `get_trigger_status` を確認します。 |
| 「私のスマートフォンで何をしたか見せて。」 | スマートフォンの「セッション」タブで各セッションを再生でき、動画としてギャラリーに保存できます。エージェントからは `list_sessions` と `get_session_detail` が見えます。 |

<details>
<summary><strong>ブラウザのツールとスマートフォンの対応</strong></summary>

| やりたいこと | 呼び出し |
| --- | --- |
| アプリを開く | `app://<package>` または `https` リンクを付けた `open_tab` か `navigate` |
| 開いているアプリを見る | `browser: "android"` を付けた `list_tabs` |
| アプリを切り替える | ウィンドウ ID を付けた `switch_tab` |
| 最近使ったアプリ、ホーム画面 | `recents` または `home` を付けた `press_key`。`close_tab` はホーム画面に戻ります |
| 戻る | `go_back` |
| 名前を指定してボタンなどを押す | `text` を付けた `click` |
| リストから選ぶ | `select_option` |
| 長押し | `right_click` |
| 設定ページ、ショートカット、共有 | `search_capabilities`、続いて `invoke_capability` |
| 画面や 1 つの要素の画像を見る | `capture_screenshot` |
| スマートフォン上の FSB 自体の設定 | `settings` |

スマートフォンは `hover`、`execute_js`、`upload_file`、`drop_file`、`set_attribute`、`fill_sheet`、`read_sheet`、`search`、`go_forward`、`refresh` を `TOOL_NOT_ON_PHONE` で拒否し、代わりに使うものを示します。タスク実行 (`run_task`、`stop_task`、`get_task_status`) と 2 つのリプレイ用ツールも拒否します。スマートフォンには何も送信されません。[ブラウザとしてのスマートフォン](docs/android-distribution.md#the-phone-as-a-browser) · [ケイパビリティと再生](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## 話しかけて使う

パソコンがまったくなくても、スマートフォンは仕事ができます。**設定** の **エージェントと安全** で、**連続音声モードを有効にする** をオンにします。はじめは無料クレジットで動き、同じ場所でご自分の [OpenRouter](https://openrouter.ai) アカウントを接続すると、モデルも選べます。オンにすると、FSB の通知に波形のボタンが出ます。それをタップして、してほしいことを話してください。FSB は最初の言葉から動き始め、作業中の言い直しも受け付け、ステータス表示の停止ボタンをタップするか、さよならと言うと止まります。

音声がオンの間、話した内容と FSB が作業する画面の内容は、OpenRouter に送られます。無料クレジットでは FSB のサーバーを通り、ご自分のキーではスマートフォンから直接送られます。FSB は話した内容の録音も文字起こしも保存しません。承認、アプリごとのルール、**強制停止** はいつもどおり働き、スマートフォンをロックするとすべて終わります。ペア設定したエージェントは、終わるまで待ちます。[音声の仕組み](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## アーキテクチャ

操作を選ぶのはエージェントです。ローカルの MCP サーバーが、それを Wi-Fi またはケーブルでスマートフォンに届けます。スマートフォンでは FSB のユーザー補助サービスが画面をテキストに変換するか、ジェスチャーを実行し、結果が同じ会話に返ります。

```mermaid
flowchart TB
    accTitle: FSB for Android がエージェントとスマートフォンをつなぐ仕組み
    accDescr: AI エージェントは stdio でローカルの fsb-mcp-server を呼び出します。サーバーは、暗号化された Wi-Fi または USB ケーブルでスマートフォンの FSB アプリに接続します。アプリのユーザー補助サービスが、画面に表示中のアプリを読み取り、操作します。同じサーバーがブラウザの FSB 拡張機能にも接続します。
    subgraph Agent["AI エージェント"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · 任意の MCP クライアント"]
    end
    subgraph Computer["あなたのパソコン"]
        Server["fsb-mcp-server<br/>ローカル MCP サーバー"]
        Browser["FSB 拡張機能<br/>あなたのブラウザ"]
    end
    subgraph Phone["あなたの Android スマートフォン"]
        direction LR
        App["FSB for Android<br/>ユーザー補助サービス"]
        Screen["画面に表示中のアプリ<br/>ログイン済みのアプリ"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi、暗号化"| Phone
    Server <-->|"USB ケーブル、adb 経由"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>アプリの中身</strong> · スナップショット、操作、オーバーレイ、保管庫、記録</summary>

- **スナップショット。** 画面をテキストにしたもので、要素ごとに `eN` の ref が付いた 1 行になります。パスワード欄とワンタイムコードは伏せられます。
- **操作。** タップ、入力、スクロール、戻るは、ユーザー補助のアクションとジェスチャーです。
- **オーバーレイ。** エージェントの作業中に見える、ステータス表示、画面の縁の光、操作箇所のハイライトです。
- **保管庫。** ログイン情報とカードを、暗号化された 1 つの KeePass (.kdbx) ファイルに PIN 付きで保管します。エージェントに見えるのは、タイトル、ユーザー名、カードの下 4 桁です。パスワードや番号全体は見えません。[保管庫](docs/phone-capabilities.md#the-vault)
- **記録。** 「セッション」タブで、エージェントがしたことを再生します。ギャラリーに保存しない限り、記録はスマートフォンの中に残ります。[セッションの再生](docs/phone-capabilities.md#session-playback)
- **設定。** テーマ、15 言語、保存期間、承認の待ち時間、プライバシーの切り替えなど。[すべての設定](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>サーバー内での呼び出しの流れ</strong> · ポート、セッション、複数のエージェント</summary>

サーバーは、パソコンの 4 つのポートを使います。

| ポート | 用途 |
| --- | --- |
| 7225 | ブラウザ拡張機能が接続するハブ |
| 7226 | HTTP モード |
| 7227 | Wi-Fi 経由のスマートフォン |
| 7228 | ケーブル経由のスマートフォン |

ネットワークに開かれるのは 7227 だけです。プライベートアドレスからの接続を受け付け、スマートフォンがペア設定済みの間か、コードが待機中の間だけ開きます。ブラウザを指定しない呼び出しはブラウザに届きます。`open_tab` または `list_tabs` で `browser: "android"` を指定すると、再びブラウザを指定するまでセッションはスマートフォンに移ります。[配布とインストールのガイド](docs/android-distribution.md)

</details>

<a id="safety"></a>

## 安全性

スマートフォンはあなたのものです。だから安全のための仕組みは、だまされたモデルが承認できない、スマートフォン側で動きます。

- **大事なことはあなたが承認します。** 送信、購入、削除、インストール、権限の付与、アカウントの変更は、スマートフォンでのあなたのタップを待ちます。これを省けるのはあなただけです。設定の **許可の確認を省略** をオンにすると、保存したカードの入力も含めて承認なしで進み、使えないのは「オフ」のアプリだけになります。
- **アプリごとに決められます。** **保護** で、各アプリを「自動」「確認」「オフ」のどれかにします。設定していないアプリは、あなたが選んだ既定値に従います。最初は認証アプリを除くすべてのアプリが「自動」なので、銀行、メール、メッセージを触らせたくない場合は、先に「オフ」か「確認」にしてください。「オフ」や「確認」のアプリでも、通知シェードの通知はエージェントに見えることがあります。
- **触れると一時停止。** 画面に触れると、**エージェントを再開** を選ぶまでエージェントは待ちます。
- **強制停止。** アプリまたは通知の **強制停止** をタップするか、音量下げボタンをすばやく 3 回押します。ペア設定が終了し、サービスがオフになります。
- **秘密はスマートフォンの中だけ。** 保存したログイン情報は、ロックが解除されていれば確認なしで入力されます。カードは、あなたが承認した後にだけ入力されます。エージェントはワンタイムコードを入力できません。
- **ロック中はロックされたまま。** スマートフォンのロック中に画面が必要な呼び出しが届くと、拒否され、その理由がエージェントに伝わります。ペア設定は残るため、ロックを解除すれば続けられます。FSB に画面をオンにしてロックを解除させることもできます。設定の **エージェントが画面をオンにするのを許可** をオンにすると、先に画面ロックの PIN を求められます。
- **エージェントは一度に 1 つだけ。** FSB アプリ自体を開いたりタップしたりすることは決してできません。
- **画面の文字はデータです。** アプリの文字列は、信頼できないものとして印を付けてモデルに渡されます。

[すべてのルールの詳細](docs/phone-capabilities.md#your-rules-for-each-app) · [Google Play にない理由](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## テレメトリ

アプリは FSB のブラウザ拡張機能と同じ匿名のレポートを送ります。エージェントとモデルごとの推定トークン数（音声タスクごとの合計トークン数も含みます）と、失敗した呼び出しの回数です。画面の内容、アプリ名、プロンプト、入力した文字、保管庫の内容は含みません。アプリがインストールされたことを知らせる 1 回のレポートを除き、エージェントの接続中にだけ送られます。どちらも既定でオンです。止めるには、**設定** の **プライバシーとデータ** で **匿名の使用状況データを送る** をオフにします。Google の ML Kit は、ペア設定の QR とスキャンしたカードをスマートフォン上で読み取り、独自の使用状況データを Google に送ることがあります。[送信される内容](docs/phone-capabilities.md#telemetry) · [プライバシーポリシー](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## 現在の状況

FSB for Android 0.1.0 は最初のリリースです。

- **サーバー** は `fsb-mcp-server` 1.0.0 からスマートフォンに対応しています。
- **実機:** Wi-Fi でのペア設定、エージェントのツール、オーバーレイを、Android 17 の Samsung 製スマートフォン 1 台で使いました。
- **エミュレーター:** 2026 年 12 月の新しいデザインは、ライトとダークの両方をエミュレーターで確認しました。実機ではまだ確認していません。上のスクリーンショットはそこで撮ったもので、データは架空のものです。
- **これから確認すること:** 残りには自動テストがあり、まだ行っていない実機での確認はすべて [`android/DEVICE-GAP.md`](DEVICE-GAP.md) にあります。

<details>
<summary><strong>ソースからビルドしてテストする</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

サーバーのテストには、先に `npm ci --prefix mcp` が必要です。Android のビルドでは `android/check-forbidden.mjs` も実行され、このアプリが使ってはならない権限や API があると失敗します。

</details>

<a id="guides"></a>

## ガイド

- **使う。** [インストール、ペア設定、トラブルシューティング](docs/android-distribution.md) · [保管庫、設定、再生、ルール](docs/phone-capabilities.md) · [既知の制限](docs/android-distribution.md#known-limits) · [原寸のスクリーンショット](docs/assets/screenshots)
- **開発する。** [実機での確認](DEVICE-GAP.md) · [サーバー](../mcp/README.md) · [デザインの元資料](design/DESIGN.md) · [ミラーページの試作](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

アイコンは Fonticons, Inc. の Font Awesome Free、CC BY 4.0 (https://fontawesome.com/license/free)。FSB は KeePassXC および KeePass とは提携していません。
