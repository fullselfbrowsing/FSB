<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

<h1 align="center">
  <a href="https://full-selfbrowsing.com/vi">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="360" height="100">
    </picture>
  </a>
</h1>

**FSB cung cấp công cụ để tác nhân AI làm việc ngay trong trình duyệt mà bạn đã đăng nhập.**

<p align="center">
  <a href="https://full-selfbrowsing.com/vi"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="Tiện ích FSB cho Chrome và Safari" width="216"></a>
  <a href="https://full-selfbrowsing.com/vi/android"><img src="docs/assets/android-badge.svg" alt="FSB for Android" width="122"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="Giấy phép MIT" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="Điểm Online-Mind2Web của FSB" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/vi/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="Số người dùng FSB theo trang thống kê công khai"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Lượt tải fsb-mcp-server hằng tháng trên npm"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Điểm đánh giá trên Chrome Web Store"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Số sao của FSB trên GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Số bản fork của FSB"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Các vấn đề được báo cáo trên GitHub"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Tiện ích, trang web và README này có phiên bản bằng 14 ngôn ngữ.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <strong>Tiếng Việt</strong> |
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
<a href="https://full-selfbrowsing.com/vi">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="Lần lượt hiển thị các màn hình hướng dẫn ban đầu, thiết lập tác nhân, bảng điều khiển, kiến thức về trang web, kho bảo mật và cài đặt của FSB." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/vi/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="Sơ đồ chín thẻ của FSB bên cạnh một tác nhân đang duyệt mẫu trong Brave" width="480"><br>
  <strong>Chín tác nhân trong chín thẻ với FSB</strong> (1:30)
</a>
<!-- featured-video:end -->

<!-- android-screens:start -->
<p align="center">
  <br>
  <a href="https://full-selfbrowsing.com/vi/android#setup"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-setup-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-setup-light.avif">
    <img src="docs/assets/android-setup-still-light.webp" alt="Phần thiết lập của FSB: bật FSB trong cài đặt Android, quét mã từ tác nhân của bạn, cho phép ghép nối là xong." width="220" hspace="8"></picture></a>
  <a href="https://full-selfbrowsing.com/vi/android"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-demo-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-demo-light.avif">
    <img src="docs/assets/android-demo-still-light.webp" alt="Từ màn hình chính, một tác nhân mở đồng hồ, bắt đầu hẹn giờ mười phút rồi quay lại màn hình chính. Ánh sáng cam và nhãn trạng thái của FSB cho thấy từng bước." width="220" hspace="8"></picture></a>
  <br>
  Tác nhân của bạn chạm và gõ trong chính các ứng dụng của bạn. Chạm vào màn hình là nó tạm dừng.<br>
  <a href="https://full-selfbrowsing.com/vi/android"><strong>Tải ứng dụng Android</strong></a>
</p>
<!-- android-screens:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [FSB là gì?](#what-is-fsb) · [Kết nối tác nhân](#connect-your-agent) · [Vì sao chọn FSB?](#why-fsb) · [Tác vụ đầu tiên](#try-it-in-your-agent) · [FSB for Android](#fsb-for-android) · [Kiến trúc](#architecture) · [Đánh giá hiệu năng](#benchmark) · [Blog](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## FSB là gì?

**Những việc bạn làm được trong trình duyệt, tác nhân có thể làm thay bạn.**

Các tác nhân AI như Claude Code, Codex và Cursor có thể làm việc với tệp, mã nguồn và một số dịch vụ có sẵn trình kết nối. Nhưng cổng thông tin nhà cung cấp, bảng quản trị, hệ thống xử lý yêu cầu, bản thử nghiệm hay trang giá của đối thủ thường không có trình kết nối. Bạn truy cập chúng qua trình duyệt bằng tài khoản của mình. FSB cho phép tác nhân làm việc ngay trong phiên Chrome mà bạn đã đăng nhập.

**Một số cách sử dụng**

- **Kiểm thử nghiệm thu và đảm bảo chất lượng.** Tác nhân thao tác trên bản thử nghiệm như người dùng thực, từ đăng nhập đến điền biểu mẫu, rồi báo lỗi xảy ra ở bước nào.
- **Phân tích đối thủ.** Tác nhân xem trang web, bảng giá và nhật ký thay đổi của các đối thủ rồi tổng hợp thành một bản so sánh.
- **Yêu cầu hỗ trợ và đơn hàng.** Tác nhân kiểm tra phiếu hỗ trợ, đơn hàng và hồ sơ trên các cổng thông tin không có API, hoặc đợi trên trang cho đến khi trạng thái thay đổi.
- **Hủy đăng ký.** Tác nhân rà soát bản tin, gói dùng thử và gói thuê bao rồi hủy những mục bạn không muốn giữ.
- **Mua sắm.** Tác nhân tìm sản phẩm, so sánh người bán, thêm hàng vào giỏ và điền thông tin giao hàng. Tác nhân chỉ điền thông tin thẻ đã lưu khi bạn chấp thuận. Việc đặt hàng là một bước riêng.
- **Công việc thường ngày.** Tác nhân chép dữ liệu giữa bảng tính và biểu mẫu web, tải tệp lên và thay cùng một cài đặt trên nhiều bảng điều khiển.

**Vì sao dùng trình duyệt của chính bạn?**

- **Bảo vệ thông tin đăng nhập.** Tác nhân dùng các trang bạn đã đăng nhập. Khi một trang yêu cầu đăng nhập, FSB điền thông tin từ kho bảo mật để mật khẩu không đi qua cuộc trò chuyện.
- **Theo dõi trực tiếp.** Tác nhân làm việc trong các thẻ riêng và hiển thị dấu hiệu trên trang khi thao tác.
- **Tự chọn tác nhân.** FSB hoạt động với Claude Code, Codex, Cursor, VS Code và bất kỳ ứng dụng nào hỗ trợ MCP, chuẩn mở cho phép ứng dụng AI kết nối với công cụ.

**Cách các thành phần phối hợp.** Tiện ích FSB đọc nội dung và nhấp chuột trong trình duyệt. Một chương trình nhỏ trên máy tính, `fsb-mcp-server`, kết nối tiện ích với tác nhân. Bạn chỉ cần một lệnh để thiết lập. Chính chương trình đó cũng kết nối [điện thoại Android của bạn](#fsb-for-android), nên một mục trong tác nhân phục vụ cả hai.

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Kết nối tác nhân của bạn

Cài [FSB từ Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) vào hồ sơ trình duyệt bạn muốn tác nhân sử dụng. Giữ một cửa sổ trình duyệt thông thường đang mở. Trên cùng máy tính, hãy dùng Node.js 18.20+ với `npx` và Chromium 116+ bản máy tính.

<!-- install-picker:start -->
<details open>
<summary><strong>Kết nối tác nhân bằng một lệnh</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="Hình minh họa lần lượt hiển thị lệnh cài đặt cho Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode và Cline.">
  </picture>
</summary>

[Xem cách thiết lập trong 36 giây](https://full-selfbrowsing.com/vi/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Khởi động lại Claude Code, mở `/mcp` và tìm `fsb`. Bạn cũng có thể cài [plugin Full Self Browsing](https://github.com/fullselfbrowsing/fsb-claude-plugin) bằng lệnh `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin` để thêm kỹ năng FSB cùng một phiên bản máy chủ cố định. Chọn một trong hai cách.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Bắt đầu một phiên Codex mới. Trong giao diện dòng lệnh, mở `/mcp` và tìm `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Tải lại Cursor và mở các công cụ MCP trong phần cài đặt của Cursor.

</details>
<details>
<summary><strong>Ứng dụng khác</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline và OpenClaw</summary>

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

Trong cấu hình ứng dụng, thêm lệnh sau để chạy máy chủ MCP qua stdio.

```sh
npx -y fsb-mcp-server@latest
```

**Tất cả ứng dụng được hỗ trợ**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

Sau khi ứng dụng tải lại, tìm `fsb` và `open_tab` trong danh sách công cụ MCP. Mô hình đã kết nối với ứng dụng giờ có thể đọc trang và thao tác trong trình duyệt đó. [Cấu hình cho từng ứng dụng](mcp/docs/clients.md) · [Các tác nhân được hỗ trợ](https://full-selfbrowsing.com/vi/#works-with)

<a id="why-fsb"></a>

## Vì sao chọn FSB?

Một số giải pháp mở trình duyệt mới không có các phiên đăng nhập của bạn. Một số khác kết nối qua cổng gỡ lỗi của Chrome, nên bạn phải khởi động lại Chrome ở chế độ đặc biệt. Bảng dưới đây so sánh các cách tiếp cận đó với FSB.

<!-- browser-access:start -->

| | Hộp cát hoặc không giao diện | Gắn qua CDP | **Tiện ích FSB** |
| --- | --- | --- | --- |
| Trạng thái đăng nhập | Mặc định là trạng thái mới | Các phiên trong hồ sơ gỡ lỗi | **Trạng thái đăng nhập Chrome hiện có** |
| Thiết lập | Khởi chạy một trình duyệt hoặc ngữ cảnh | Khởi động Chrome và bật gỡ lỗi từ xa | **Thêm tiện ích vào hồ sơ của bạn** |
| Khả năng quan sát | Ảnh chụp màn hình, bản theo dõi hoặc cửa sổ có giao diện | Cửa sổ trình duyệt gỡ lỗi hoặc nhật ký ứng dụng khách | **Huy hiệu ứng dụng khách trên trang** |
| Cách ly tác nhân | Các ngữ cảnh trình duyệt riêng biệt | Ứng dụng khách quản lý ngữ cảnh hoặc thẻ | **Thẻ theo phạm vi từng tác nhân** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> Báo cáo thay đổi của FSB đã truyền cảm hứng cho biên nhận thao tác của Gregory Shevchenko. Thí nghiệm có kiểm soát của anh với MCP trình duyệt cho thấy đầu ra ổn định có thể hỗ trợ bộ nhớ đệm câu lệnh như thế nào.
>
> [Điều một nhà nghiên cứu độc lập học được từ biên nhận thao tác của FSB](https://full-selfbrowsing.com/vi/blog/action-receipts)

<!-- research-callout:end -->

> Tôi đã dùng công cụ này để nghiên cứu, điền biểu mẫu và làm vài việc lặp đi lặp lại. Nó đã giúp tôi tiết kiệm rất nhiều thời gian.
>
> [Đánh giá trên Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot đã cho FSB và trình duyệt dựa trên ảnh chụp màn hình của mình thực hiện cùng các tác vụ rồi công bố kết quả. [Đọc bài so sánh](https://full-selfbrowsing.com/vi/blog/grok-bot-benchmark) · [Vì sao FSB chạy trong Chrome của bạn](https://full-selfbrowsing.com/vi/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## Thử ngay với tác nhân của bạn

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

Tác nhân cần đọc hai thông tin trên trang, gồm một tiêu đề và địa chỉ đích của một liên kết. Mở từng lệnh gọi để xem cách lấy các thông tin này.

<details>
<summary><strong>Mở thẻ cho tác vụ</strong> · <code>open_tab</code></summary>

Tác nhân mở [trang giới thiệu FSB](https://full-selfbrowsing.com/vi/about). Trình duyệt trả về mã thẻ để dùng cho cả hai lần đọc. Ví dụ này dùng Codex. Hãy dùng `Claude` cho Claude Code hoặc `Cursor` cho Cursor.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>Đọc tiêu đề video giới thiệu</strong> · <code>get_text</code></summary>

Dùng `get_dom_snapshot` để tìm bài chứa video giới thiệu rồi đọc tiêu đề. Trong cả hai ví dụ, thay `42` bằng mã thẻ do `open_tab` trả về. Tiêu đề là **Nine agents in nine tabs with FSB**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Lấy liên kết xem video</strong> · <code>get_attribute</code></summary>

Liên kết trên trang có nhãn **Watch on YouTube**. Thuộc tính `href` trả về đúng địa chỉ mà Chrome sẽ mở khi bạn nhấp vào liên kết. [Xem video giới thiệu](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Tôi còn có thể giao việc gì cho tác nhân?

| Tác vụ giao cho tác nhân | Thông tin FSB cung cấp |
| --- | --- |
| “Liệt kê các vấn đề được giao cho tôi trên bảng này cùng với liên kết.” | Cấu trúc trang, địa chỉ đích của các liên kết và văn bản trong thẻ đã đăng nhập. |
| “Theo dõi bản dựng này cho đến khi trạng thái thay đổi.” | Công cụ theo dõi phần tử trạng thái. Tác nhân có thể đợi sự kiện hoặc quay lại kiểm tra sau. |
| “Tìm các thao tác có sẵn trong ứng dụng này.” | Tên các thao tác, tham số và kết quả kiểm tra khả năng thực hiện trên trang hiện tại. |
| “Cho tôi xem các bước trong lần chạy trình duyệt đó.” | Lịch sử thao tác của phiên và dữ liệu phát lại hiện có. |
| “Tìm quán cà phê gần tôi trên Maps.” | Thao tác tìm kiếm có sẵn trên Maps trong [điện thoại Android của bạn](#fsb-for-android). Điện thoại yêu cầu bạn phê duyệt trước. |

Ứng dụng MCP có thể đọc bộ nhớ đã lưu tại `fsb://memory`. Tài nguyên dành riêng `fsb://site-guides` hiện trả về giá trị null cho hướng dẫn. [Công cụ trình duyệt, tài nguyên và câu lệnh gợi ý](mcp/docs/browser-tools.md)

<a id="fsb-for-android"></a>

## FSB for Android

**Tác nhân dùng điện thoại giống như bạn: đọc màn hình, nhấn, gõ và cuộn.**

Nhiều việc chỉ làm được trong ứng dụng điện thoại. [FSB for Android](android/README.vi.md) trao cho tác nhân chính chiếc điện thoại của bạn, với các ứng dụng bạn đã đăng nhập sẵn. Tên công cụ giống hệt trong trình duyệt, và điện thoại là thêm một mục trong `list_browsers`.

**Những việc bạn có thể giao**

- **Kiểm thử ứng dụng.** Tác nhân đi qua bản dựng của bạn trên điện thoại thật, điền biểu mẫu và báo cáo chỗ nào hỏng.
- **Việc chỉ có trong ứng dụng.** Tác nhân kiểm tra đơn hàng, vé hoặc chuyến giao hàng trong ứng dụng không có trang web.
- **Chờ đợi.** Tác nhân theo dõi một dòng trên màn hình và có thể báo khi dòng đó thay đổi.
- **Đăng nhập.** Tác nhân điền thông tin đăng nhập đã lưu trong kho của điện thoại và không bao giờ thấy mật khẩu.

**Vì sao dùng chính điện thoại của bạn**

- **Không cần cáp.** Điện thoại ghép nối qua Wi-Fi, [không cần gỡ lỗi qua USB hay gỡ lỗi qua Wi-Fi](android/README.vi.md#usb-debugging).
- **Bạn có thể theo dõi và dừng lại.** Điện thoại hiện một nhãn trạng thái và viền sáng khi tác nhân làm việc. Chạm vào màn hình là tác nhân tạm dừng.
- **Bí mật của bạn ở yên tại chỗ.** Mật khẩu và số thẻ đã lưu không bao giờ được gửi đến máy tính hay tác nhân của bạn.

Khi điện thoại đã ghép nối, hãy thử câu này:

```text
On my phone, open Settings and tell
me which Android version it runs.
```

<details>
<summary><strong>Đưa FSB lên điện thoại</strong> · Android 11 trở lên</summary>

<!-- android-setup:start -->

1. **Cài đặt** · [Tải ứng dụng Android](https://full-selfbrowsing.com/vi/android#download)<br>Mở tệp và cho phép cài đặt. Google Play Protect có thể cảnh báo bạn trước.
2. **Bật lên**<br>Trong FSB, nhấn <strong>Bắt đầu</strong>, rồi <strong>Mở cài đặt</strong>. Bật <strong>Full Self Browsing</strong>.<br>**Android chặn?** Trong FSB, mở <strong>Thông tin ứng dụng</strong>, nhấn <strong>⋮</strong> và chọn <strong>Cho phép chế độ cài đặt bị hạn chế</strong>. Sau đó thử lại. <a href="https://support.google.com/android/answer/12623953">Trợ giúp Android</a>
3. **[Thêm FSB vào tác nhân của bạn](#connect-your-agent)**
4. **Ghép nối**<br>Trên cùng mạng Wi-Fi, nói với tác nhân của bạn <strong>“Ghép nối FSB trên điện thoại của tôi”</strong>. Trong FSB, nhấn <strong>Quét mã</strong>, rồi <strong>Cho phép ghép nối</strong>.

<!-- android-setup:end -->

[Các cách cài đặt và ghép nối khác](android/README.vi.md#put-fsb-on-your-phone)

</details>
<details>
<summary><strong>Bạn nắm quyền kiểm soát</strong> · phê duyệt, quy tắc cho từng ứng dụng và Tắt hẳn</summary>

Điện thoại là của bạn, nên các lớp bảo vệ chạy trên điện thoại, nơi một mô hình bị đánh lừa không thể tự phê duyệt.

- **Bạn phê duyệt những việc quan trọng.** Gửi, mua, xóa, cài đặt, cấp quyền và thay đổi tài khoản đều chờ bạn nhấn trên điện thoại.
- **Bạn quyết định cho từng ứng dụng.** Trong **Bảo vệ**, mỗi ứng dụng là Tự động, Hỏi hoặc Tắt, và ứng dụng bạn chưa đặt sẽ theo mặc định bạn chọn. Ban đầu mọi ứng dụng đều là Tự động trừ ứng dụng xác thực, nên hãy đặt ngân hàng, thư và tin nhắn thành Tắt hoặc Hỏi trước nếu bạn không muốn tác nhân chạm vào. Ứng dụng đặt là Tắt hoặc Hỏi vẫn có thể để lộ thông báo của mình cho tác nhân trong ngăn thông báo.
- **Tắt hẳn.** Nhấn **Tắt hẳn** trong ứng dụng hoặc trong thông báo, hoặc nhấn nhanh nút giảm âm lượng ba lần. Thao tác này kết thúc ghép nối và tắt dịch vụ.
- **Khóa nghĩa là khóa.** Lệnh gọi cần đến điện thoại khi máy đang khóa sẽ bị từ chối, và tác nhân được cho biết lý do. Bạn có thể để FSB đánh thức và mở khóa điện thoại cho tác nhân: bật **Cho phép tác nhân đánh thức điện thoại** trong Cài đặt, mục này sẽ hỏi mã PIN màn hình khóa trước.

[Chi tiết từng quy tắc](android/docs/phone-capabilities.md#your-rules-for-each-app)

</details>

Điện thoại cũng có thể làm việc mà không cần máy tính nào. Trong **Cài đặt** của ứng dụng, hãy bật **Bật chế độ giọng nói liên tục**, rồi chạm vào nút hình sóng âm trong thông báo của FSB và nói điều bạn muốn làm. Khi giọng nói đang bật, lời bạn nói và nội dung các màn hình mà FSB làm việc được gửi đến OpenRouter: qua máy chủ của FSB khi dùng thử miễn phí, và thẳng từ điện thoại khi dùng khóa của riêng bạn.

[Hướng dẫn đầy đủ về FSB for Android](android/README.vi.md) · [Giọng nói hoạt động thế nào](android/README.vi.md#voice)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## Kiến trúc

Tác nhân chọn thao tác. Máy chủ MCP cục bộ chuyển yêu cầu đến tiện ích FSB trong trình duyệt. Tiến trình nền của tiện ích gửi thao tác đến tập lệnh nội dung trong thẻ đang xử lý tác vụ. Trên điện thoại Android đã ghép nối, được máy chủ kết nối qua Wi-Fi hoặc cáp, dịch vụ hỗ trợ tiếp cận của FSB biến màn hình thành văn bản hoặc thực hiện cử chỉ. Văn bản, liên kết và kết quả được trả về cuộc trò chuyện ban đầu.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: Cách FSB kết nối tác nhân với trình duyệt và điện thoại
    accDescr: Tác nhân AI gọi fsb-mcp-server cục bộ qua stdio hoặc Streamable HTTP. Máy chủ kết nối với tiến trình nền của tiện ích qua WebSocket trên localhost. Tiến trình nền chuyển thao tác đến tập lệnh nội dung trong thẻ thực hiện tác vụ, nơi bạn đã đăng nhập. Cùng máy chủ đó kết nối với ứng dụng FSB trên điện thoại Android qua Wi-Fi được mã hóa hoặc cáp USB, và dịch vụ hỗ trợ tiếp cận của ứng dụng đọc và thao tác trong ứng dụng đang hiển thị.
    subgraph Agent["Tác nhân AI của bạn"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · mọi ứng dụng hỗ trợ MCP"]
    end
    subgraph Phone["Điện thoại của bạn"]
        App["FSB for Android<br/>dịch vụ hỗ trợ tiếp cận"]
        Screen["Ứng dụng trên màn hình<br/>bạn đã đăng nhập sẵn"]
        App <--> Screen
    end
    subgraph Computer["Máy tính của bạn"]
        Server["fsb-mcp-server<br/>Máy chủ MCP cục bộ"]
        subgraph Browser["Trình duyệt của bạn"]
            Worker["Tiện ích FSB<br/>Tiến trình nền"]
            Script["Tập lệnh nội dung"]
            Page["Thẻ thực hiện tác vụ<br/>Các trang bạn đã đăng nhập"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio hoặc Streamable HTTP"| Server
    Server <-->|"WebSocket trên localhost"| Worker
    Server <-->|"Wi-Fi hoặc USB"| App
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker,App fsb
```

[Chi tiết kiến trúc cầu nối](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>Bên trong tiện ích</strong> · tiến trình nền, tập lệnh trang và nhà cung cấp mô hình</summary>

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

Thanh trên trang và bảng điều khiển dùng chung tiến trình nền. Các lệnh gọi MCP trực tiếp dùng mô hình của ứng dụng. Với một tác vụ hoàn chỉnh, `run_task` yêu cầu nhà cung cấp đã cấu hình trong tiện ích lập kế hoạch và thực hiện. Trên Chrome, biểu tượng trên thanh công cụ mở một thanh ngay trên trang cho chế độ tự động tích hợp, chạy bằng vòng lặp tác nhân đã viết lại ([quyết định 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)). Chế độ này có từ bản 1.1.0; bản 1.0.0 chỉ chạy qua MCP trên Chrome. Safari có cùng thanh đó, với một nhà cung cấp API làm bộ máy ([quyết định 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)); `run_task` không dùng được ở đó. Trên Safari, `upload_file` chưa dùng được và trả về `no_granted_folders`, vì vậy hãy nhờ người dùng đính kèm tệp, hoặc dùng `drop_file` cho nội dung văn bản ([hạn chế đã biết](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). Bảng này giữ lại lịch sử phiên, bộ nhớ và sơ đồ các trang web đã thử nghiệm giữa các lần chạy. [Hướng dẫn tiện ích](extension/README.md)

</details>
<details>
<summary><strong>Theo dõi một lệnh gọi qua cầu nối</strong> · phương thức truyền, hồ sơ và thẻ</summary>

Ứng dụng stdio khởi chạy `fsb-mcp-server` dưới dạng tiến trình cục bộ. Ứng dụng dùng Streamable HTTP truy cập điểm cuối `/mcp` của dịch vụ cục bộ. Tiện ích kết nối với cầu nối WebSocket. `open_tab` trả về mã thẻ cho các lần đọc và thao tác tiếp theo, nên mỗi tác nhân có thể làm việc trong thẻ riêng. Để đóng thẻ đang hoạt động bằng `close_tab`, lệnh gọi phải có `allow_active: true`. Trên các phiên bản hỗ trợ chọn trình duyệt, tác nhân dùng `list_browsers` để chọn một hồ sơ đã kết nối trước khi mở thẻ.

Chạy `npx -y fsb-mcp-server@latest doctor` để xem trình duyệt nào đã kết nối hoặc `npx -y fsb-mcp-server@latest status --watch` để theo dõi kết nối trực tiếp. [Phương thức truyền và chẩn đoán](mcp/docs/runtime.md) · [Quản lý trình duyệt và thẻ](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Khả năng tương thích giữa các phiên bản](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## Đánh giá hiệu năng

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Tỷ lệ thành công trên Online-Mind2Web. Thanh màu cam biểu thị FSB. Mở báo cáo để xem kết quả từng tác vụ và phương pháp đánh giá." width="100%">
  </picture>
</a>

<details>
<summary><strong>So sánh điểm số trong bảng</strong></summary>

<!-- benchmark-table:start -->

FSB hoàn thành **277 trong số 300 tác vụ (92,3%)** ở lượt chạy do AI đánh giá. Các điểm số còn lại lấy từ bảng xếp hạng đã công bố.

| Tác nhân | Tỷ lệ thành công trung bình |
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

[Cách chấm điểm tác vụ trình duyệt](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Hướng dẫn đánh giá và kết quả](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## Bài viết trên blog

<!-- blog-posts:start -->

- **[FSB dùng giấy phép MIT](https://full-selfbrowsing.com/vi/blog/fsb-is-mit)**<br>Tiện ích Chrome, máy chủ MCP và trang giới thiệu đã quay lại giấy phép MIT. Dưới đây là những gì bạn có thể làm với mã và cách cập nhật các tham chiếu cũ.
- **[Cho Claude Code dùng Chrome thật của bạn](https://full-selfbrowsing.com/vi/blog/claude-code-real-chrome)**<br>Kết nối Claude Code với hồ sơ Chrome bạn đang dùng. Cài đặt FSB, đăng ký máy chủ MCP trình duyệt và thử quy trình đầu tiên khi đã đăng nhập.
- **[Điều một nhà nghiên cứu độc lập học được từ biên nhận thao tác của FSB](https://full-selfbrowsing.com/vi/blog/action-receipts)**<br>Báo cáo thay đổi của FSB đã truyền cảm hứng cho biên nhận thao tác của Gregory Shevchenko. Thí nghiệm có kiểm soát của anh với MCP trình duyệt cho thấy đầu ra ổn định có thể hỗ trợ bộ nhớ đệm câu lệnh như thế nào.
- **[Webwright và lý do nên dùng phiên thực](https://full-selfbrowsing.com/vi/blog/webwright-real-sessions)**<br>Webwright của Microsoft biến công việc trên trình duyệt thành tập lệnh tái sử dụng được. FSB kết nối ứng dụng khách MCP với hồ sơ Chrome hiện có của bạn. Mỗi cách tiếp cận lưu giữ một loại trạng thái khác nhau.
- **[Vì sao FSB chạy bên trong Chrome của bạn](https://full-selfbrowsing.com/vi/blog/why-fsb-runs-in-chrome)**<br>FSB hoạt động thông qua một tiện ích Chrome trong hồ sơ trình duyệt hiện có của bạn. Hãy xem cách này khác gì so với trình duyệt không giao diện và gắn qua CDP, cũng như tác dụng của từng quyền mà tiện ích yêu cầu.
- **[Grok Bot đã đánh giá FSB so với trình duyệt riêng của mình](https://full-selfbrowsing.com/vi/blog/grok-bot-benchmark)**<br>Grok Bot đã so sánh FSB với trình duyệt dựa trên ảnh chụp màn hình của mình trên cùng các tác vụ. Bản tóm tắt đã công bố nêu kết quả tổng thể và theo danh mục, kết quả của một số tác vụ chọn lọc và các lưu ý.

<!-- blog-posts:end -->

[Tất cả bài viết](https://full-selfbrowsing.com/vi/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## Hướng dẫn

- **Làm việc trong trình duyệt.** Khám phá [các chức năng của ứng dụng](mcp/docs/browser-tools.md#capabilities-2), [tài nguyên MCP](mcp/docs/browser-tools.md#resources-and-prompts), [kho bảo mật](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) và [chức năng phát lại phiên](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Làm việc trên điện thoại.** [FSB for Android](android/README.vi.md) · [Cài đặt, ghép nối và khắc phục sự cố](android/docs/android-distribution.md) · [Kho, cài đặt, phát lại và quy tắc](android/docs/phone-capabilities.md)
- **Xem FSB hoạt động.** [Ảnh chụp kích thước đầy đủ](docs/assets/screenshots/) · [Video giới thiệu](https://www.youtube.com/watch?v=osNHSquClo0) · [Thống kê sử dụng trực tiếp](https://full-selfbrowsing.com/vi/stats)
- **Phát triển cùng FSB.** [Kỹ năng cho tác nhân](skills/fsb/USAGE.md) · [Mục lục tài liệu](docs/README.md) · [Hướng dẫn đóng góp](CONTRIBUTING.md) · [Ghi chú phát hành](CHANGELOG.md) · [Giấy phép MIT](LICENSE)

---

**Tham gia cộng đồng** · [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB không có liên kết tổ chức với KeePassXC hay KeePass.

The Android robot is reproduced or modified from work created and shared by Google and used according to terms described in the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).
