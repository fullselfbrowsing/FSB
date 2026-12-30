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

**FSB for Android cung cấp cho tác nhân AI các công cụ để dùng chiếc điện thoại Android ngay cạnh bạn.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 trở lên"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Ghép nối qua Wi-Fi hoặc USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="Gói fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Lượt tải fsb-mcp-server hằng tháng trên npm"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Số sao trên GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Bản fork"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Vấn đề"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Ứng dụng và README này có 15 ngôn ngữ.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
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

<a id="screenshots"></a>
<a href="docs/assets/screenshots">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, mỗi lần ba điện thoại: tác nhân đang làm việc trong Cài đặt, thẻ Tổng quan và một yêu cầu phê duyệt; rồi Phiên, trình phát lại và Bảo vệ; rồi ghép nối, Kho và Cài đặt." width="100%">
  </picture>
</a>

[FSB là gì?](#what-is-fsb-for-android) · [Kết nối tác nhân](#connect-your-agent) · [Cài trên điện thoại](#put-fsb-on-your-phone) · [Có cần gỡ lỗi qua USB không?](#usb-debugging) · [Tác vụ đầu tiên](#try-it-in-your-agent) · [Kiến trúc](#architecture) · [An toàn](#safety) · [Tình trạng](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## FSB for Android là gì?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/vi/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/vi/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/vi/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/vi/android-demo-light.avif">
    <img src="../docs/assets/vi/android-demo-still-light.webp" alt="Từ màn hình chính, một tác nhân mở đồng hồ, bắt đầu hẹn giờ mười phút rồi quay lại màn hình chính. Ánh sáng cam và nhãn trạng thái của FSB cho thấy từng bước." width="220">
  </picture>
</p>

**Tác nhân dùng điện thoại giống như bạn: đọc màn hình, nhấn, gõ và cuộn.**

Các tác nhân AI như Claude Code, Codex và Cursor có thể làm việc với tệp và mã nguồn của bạn, và với [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) thì cả trong trình duyệt. Nhưng nhiều việc chỉ làm được trong ứng dụng điện thoại. FSB for Android trao cho tác nhân chính chiếc điện thoại của bạn, với các ứng dụng bạn đã đăng nhập sẵn. Tên công cụ giống hệt trong trình duyệt, và điện thoại là thêm một mục trong `list_browsers`.

**Những việc bạn có thể giao**

- **Kiểm thử ứng dụng.** Tác nhân đi qua bản dựng của bạn trên điện thoại thật, điền biểu mẫu và báo cáo chỗ nào hỏng.
- **Việc chỉ có trong ứng dụng.** Tác nhân kiểm tra đơn hàng, vé hoặc chuyến giao hàng trong ứng dụng không có trang web.
- **Chờ đợi.** Tác nhân theo dõi một dòng trên màn hình và có thể báo khi dòng đó thay đổi.
- **Đăng nhập.** Tác nhân điền thông tin đăng nhập đã lưu trong kho của điện thoại và không bao giờ thấy mật khẩu.

**Vì sao dùng chính điện thoại của bạn**

- **Không cần cáp.** Điện thoại ghép nối qua Wi-Fi, [không cần gỡ lỗi qua USB hay gỡ lỗi qua Wi-Fi](#usb-debugging).
- **Bạn có thể theo dõi và dừng lại.** Điện thoại hiện một nhãn trạng thái và viền sáng khi tác nhân làm việc. Chạm vào màn hình là tác nhân tạm dừng.
- **Bí mật của bạn ở yên tại chỗ.** Mật khẩu và số thẻ đã lưu không bao giờ được gửi đến máy tính hay tác nhân của bạn.
- **Tự chọn tác nhân.** FSB hoạt động với bất kỳ ứng dụng nào hỗ trợ MCP, chuẩn mở cho phép ứng dụng AI kết nối với công cụ.

**Mọi thứ khớp với nhau thế nào:** ứng dụng trên điện thoại đọc màn hình và nhấn. Một chương trình nhỏ trên máy tính, `fsb-mcp-server`, nối ứng dụng với tác nhân của bạn. Đây cũng là chương trình FSB dùng cho trình duyệt, nên một mục trong tác nhân phục vụ cả hai.

<a id="connect-your-agent"></a>

## Kết nối tác nhân của bạn

Bạn cần Node.js 18.20 trở lên trên máy tính chạy tác nhân. Nếu tác nhân đã có FSB cho trình duyệt, hãy chạy lại lệnh: tính năng hỗ trợ điện thoại có từ phiên bản 1.0.0.

<details open>
<summary><strong>Kết nối tác nhân bằng một lệnh</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="Hình minh họa lần lượt hiển thị lệnh cài đặt cho Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode và Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Khởi động lại Claude Code, mở `/mcp` và tìm `fsb`.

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

Sau khi ứng dụng tải lại, tìm `fsb` và `pair_phone` trong danh sách công cụ MCP. [Cấu hình cho từng ứng dụng](../mcp/docs/clients.md)

<details>
<summary><strong>Chạy máy chủ từ kho mã này</strong></summary>

Máy chủ nằm trong `mcp`. Dùng Node.js 24. Từ thư mục gốc của kho mã:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Sau đó trỏ ứng dụng của bạn đến `node /absolute/path/to/FSB/mcp/build/index.js` qua stdio, thay cho lệnh `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## Đưa FSB lên điện thoại

<a id="usb-debugging"></a>

### Tôi có cần gỡ lỗi qua USB hay gỡ lỗi qua Wi-Fi không?

**Không, cả khi ghép nối lẫn khi dùng FSB qua Wi-Fi.** Điện thoại và máy tính liên lạc trực tiếp với nhau, nên bạn cứ để tắt Tùy chọn cho nhà phát triển. Chỉ cần gỡ lỗi nếu bạn chọn dùng cáp, hoặc cài đặt bằng `adb`:

| Việc bạn muốn làm | Gỡ lỗi qua USB | Gỡ lỗi qua Wi-Fi |
| --- | --- | --- |
| **Ghép nối và dùng FSB qua Wi-Fi** | **Không cần** | **Không cần** |
| Cài đặt bằng cách mở APK trên điện thoại | Không cần | Không cần |
| Cài đặt bằng `adb` từ máy tính | Một trong hai | Một trong hai |
| Ghép nối và dùng FSB qua cáp USB | Cần | Không cần |

### Cài đặt và ghép nối

Bạn cần Android 11 trở lên.

**1. Lấy APK.** Tải xuống từ [trang phát hành](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). APK đã được ký, và từ đó FSB [tự cập nhật](docs/phone-capabilities.md#updates). Bạn cũng có thể [tự dựng APK](docs/android-distribution.md#install-without-usb-debugging).

**2. Cài đặt theo một trong hai cách:**

- **Trên điện thoại, không cần gỡ lỗi.** Mở APK trên điện thoại và cho phép cài đặt khi Android hỏi. Google Play Protect có thể cảnh báo, và ở một số quốc gia có thể chặn ứng dụng được mở theo cách này. Khi đó hãy dùng `adb`.
- **Từ máy tính, bằng `adb`.** Bật gỡ lỗi qua USB hoặc gỡ lỗi qua Wi-Fi, kết nối điện thoại rồi chạy:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Bật dịch vụ.** Mở FSB trên điện thoại, nhấn **Cài đặt hỗ trợ tiếp cận** rồi bật Full Self Browsing. Nếu Android chặn, trước tiên hãy mở **Cài đặt → Ứng dụng → Full Self Browsing → Thông tin ứng dụng → ⋮ → Cho phép chế độ cài đặt bị hạn chế**. [Trợ giúp Android](https://support.google.com/android/answer/12623953)

**4. Ghép nối qua Wi-Fi.** Cho điện thoại và máy tính vào cùng một mạng và giữ tác nhân mở. Bảo tác nhân ghép nối điện thoại của bạn, hoặc tự hiện mã:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

Trên điện thoại, chọn **Quét QR ghép nối**, kiểm tra xem địa chỉ hiển thị có đúng là của máy tính bạn không, rồi chọn **Cho phép ghép nối**. Mỗi mã dùng được một lần và hết hạn sau 60 giây. Ghép nối kéo dài 60 ngày, hoặc đến khi bạn tắt hẳn tác nhân hay xoá ghép nối.

<details>
<summary><strong>Điện thoại không kết nối được với máy tính</strong> · khắc phục sự cố Wi-Fi</summary>

- **Cùng một mạng.** Cả hai phải ở trong mạng đó mỗi khi bạn dùng FSB, không chỉ lúc ghép nối.
- **Wi-Fi khách và Wi-Fi văn phòng** thường tách các thiết bị khỏi nhau. Hãy dùng mạng của bạn, hoặc dùng cáp.
- **Tường lửa.** Cho phép `node` nhận kết nối ở cổng 7227 nếu máy tính hỏi.
- **VPN.** Thêm `--host 192.168.1.23`, với địa chỉ Wi-Fi của chính máy tính bạn.
- **Mạng mới hoặc địa chỉ mới.** Điện thoại tự tìm lại máy tính. Nếu không tìm thấy, hãy ghép nối lại bằng mã mới.

Kết nối được mã hóa, và điện thoại chỉ chấp nhận chứng chỉ có dấu vân tay nằm trong mã. [Tìm hiểu thêm về ghép nối qua Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Dùng cáp USB</strong> · cần gỡ lỗi qua USB</summary>

Bật gỡ lỗi qua USB, cắm điện thoại, chấp nhận **Cho phép gỡ lỗi qua USB** và thêm `adb` trong Android SDK Platform Tools vào PATH. Sau đó chạy:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Hoặc bảo tác nhân gọi `pair_phone` với `mode: "usb"`. Đừng tự chuyển điện thoại đến cổng 7225 của máy tính: đó là hub của trình duyệt, và mọi ứng dụng trên điện thoại đều có thể truy cập. [Chi tiết về cáp](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Thử ngay với tác nhân của bạn

```text
Trên điện thoại của tôi, mở Cài đặt và
cho tôi biết máy đang chạy Android bản nào.
```

Tác nhân tìm điện thoại, mở ứng dụng, đọc màn hình và nhấn theo ref. Mở từng lệnh gọi để xem nội dung được gửi. Ví dụ này dùng Claude Code. Với các ứng dụng kia, đặt `client` là `Codex` hoặc `Cursor`.

<details>
<summary><strong>Tìm điện thoại</strong> · <code>list_browsers</code></summary>

Điện thoại nằm cạnh các trình duyệt của bạn với `kind: "android"`, một khóa như `android-1a2b3c4d` và ứng dụng đang ở phía trước. Điện thoại không bao giờ là mặc định, nên tác nhân nêu tên một lần.

```json
{}
```

</details>
<details>
<summary><strong>Mở ứng dụng</strong> · <code>open_tab</code></summary>

Trên điện thoại, ứng dụng là thẻ. `app://` và tên gói sẽ mở một ứng dụng. Nêu `browser: "android"` sẽ chuyển phiên sang điện thoại, và các lệnh gọi sau không nêu trình duyệt vẫn ở lại đó.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Đọc màn hình</strong> · <code>get_page_snapshot</code></summary>

Ảnh chụp cấu trúc là cây hỗ trợ tiếp cận của điện thoại, viết theo ngữ pháp markdown của FSB. Văn bản từ ứng dụng nằm giữa các dấu nội dung không đáng tin cậy. Bản rút gọn:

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
<summary><strong>Nhấn theo ref</strong> · <code>click</code></summary>

Một ref trong ảnh chụp dùng được làm bộ chọn. Thêm một ảnh chụp nữa để đọc dòng phiên bản.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Tôi còn có thể giao việc gì cho tác nhân?

| Tác vụ giao cho tác nhân | Điện thoại cung cấp gì |
| --- | --- |
| “Tìm quán cà phê gần tôi trên Maps.” | `search_capabilities`, rồi `invoke_capability`. Điện thoại yêu cầu bạn phê duyệt từng thao tác. |
| “Đăng nhập cho tôi vào ứng dụng này bằng thông tin đã lưu.” | `fill_credential` với `ref` của ô. Thông tin được điền khi điện thoại đang mở khoá, không hỏi lại, và bí mật không bao giờ rời điện thoại. |
| “Báo cho tôi khi trạng thái giao hàng này thay đổi.” | `trigger`, theo dõi một ref hoặc ID tài nguyên. Tác nhân kiểm tra `get_trigger_status` sau đó. |
| “Cho tôi xem bạn đã làm gì trên điện thoại của tôi.” | Thẻ Phiên trên điện thoại phát lại từng phiên và có thể lưu vào thư viện dưới dạng video. Tác nhân thấy `list_sessions` và `get_session_detail`. |

<details>
<summary><strong>Công cụ trình duyệt tương ứng trên điện thoại</strong></summary>

| Mục đích | Lệnh gọi |
| --- | --- |
| Mở ứng dụng | `open_tab` hoặc `navigate` với `app://<package>`, hoặc một liên kết `https` |
| Xem các ứng dụng đang mở | `list_tabs` với `browser: "android"` |
| Chuyển ứng dụng | `switch_tab` với id cửa sổ |
| Ứng dụng gần đây, màn hình chính | `press_key` với `recents` hoặc `home`. `close_tab` về màn hình chính |
| Quay lại | `go_back` |
| Nhấn một nút theo tên | `click` với `text` |
| Chọn trong danh sách | `select_option` |
| Nhấn giữ | `right_click` |
| Trang cài đặt, lối tắt, chia sẻ | `search_capabilities`, rồi `invoke_capability` |
| Xem điểm ảnh của màn hình hoặc của một phần tử | `capture_screenshot` |
| Cài đặt của chính FSB trên điện thoại | `settings` |

Điện thoại từ chối `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` và `refresh` bằng `TOOL_NOT_ON_PHONE`, kèm gợi ý nên dùng gì thay thế. Điện thoại cũng từ chối trình chạy tác vụ (`run_task`, `stop_task`, `get_task_status`) và hai công cụ phát lại. Không có gì được gửi đến điện thoại. [Điện thoại như một trình duyệt](docs/android-distribution.md#the-phone-as-a-browser) · [Chức năng và phát lại](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Nói chuyện với điện thoại

Điện thoại cũng có thể làm việc mà không cần máy tính nào. Trong **Cài đặt**, ở mục **Tác nhân và an toàn**, hãy bật **Bật chế độ giọng nói liên tục**. Chế độ này chạy bằng tín dụng miễn phí cho đến khi bạn kết nối tài khoản [OpenRouter](https://openrouter.ai) của riêng mình ở đó, và khi ấy bạn cũng chọn được mô hình. Khi đó thông báo của FSB có một nút hình sóng âm. Chạm vào đó và nói điều bạn muốn làm. FSB bắt đầu ngay từ những lời đầu tiên, nhận chỉnh sửa trong lúc làm việc, và dừng khi bạn chạm nút dừng trên nhãn trạng thái hoặc nói tạm biệt.

Khi giọng nói đang bật, lời bạn nói và nội dung các màn hình mà FSB làm việc được gửi đến OpenRouter: qua máy chủ của FSB khi dùng tín dụng miễn phí, và thẳng từ điện thoại khi dùng khóa của riêng bạn. FSB không giữ bản ghi âm hay bản chép lời nào. Các bước phê duyệt, quy tắc cho từng ứng dụng và **Tắt hẳn** vẫn áp dụng như cũ, khóa điện thoại là kết thúc tất cả, và tác nhân đã ghép nối sẽ chờ đến khi bạn xong. [Giọng nói hoạt động thế nào](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Kiến trúc

Tác nhân của bạn chọn hành động. Máy chủ MCP cục bộ chuyển hành động đó đến điện thoại qua Wi-Fi hoặc cáp. Trên điện thoại, dịch vụ hỗ trợ tiếp cận của FSB biến màn hình thành văn bản hoặc thực hiện cử chỉ, và kết quả quay về cùng cuộc trò chuyện.

```mermaid
flowchart TB
    accTitle: Cách FSB for Android nối tác nhân với điện thoại của bạn
    accDescr: Tác nhân AI gọi fsb-mcp-server cục bộ qua stdio. Máy chủ kết nối với ứng dụng FSB trên điện thoại qua Wi-Fi được mã hóa hoặc cáp USB. Dịch vụ hỗ trợ tiếp cận của ứng dụng đọc và thao tác trong ứng dụng đang hiển thị. Cùng máy chủ đó kết nối với tiện ích FSB trong trình duyệt của bạn.
    subgraph Agent["Tác nhân AI của bạn"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · mọi ứng dụng MCP"]
    end
    subgraph Computer["Máy tính của bạn"]
        Server["fsb-mcp-server<br/>máy chủ MCP cục bộ"]
        Browser["Tiện ích FSB<br/>trình duyệt của bạn"]
    end
    subgraph Phone["Điện thoại Android của bạn"]
        direction LR
        App["FSB for Android<br/>dịch vụ hỗ trợ tiếp cận"]
        Screen["Ứng dụng trên màn hình<br/>bạn đã đăng nhập sẵn"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, được mã hóa"| Phone
    Server <-->|"Cáp USB, qua adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Bên trong ứng dụng</strong> · ảnh chụp cấu trúc, hành động, lớp phủ, kho và bản ghi</summary>

- **Ảnh chụp cấu trúc.** Màn hình dưới dạng văn bản, mỗi phần tử một dòng kèm một ref `eN`. Ô mật khẩu và mã dùng một lần được che đi.
- **Hành động.** Nhấn, gõ, cuộn và Quay lại là các hành động hỗ trợ tiếp cận và cử chỉ.
- **Lớp phủ.** Nhãn trạng thái, viền sáng và phần đánh dấu hành động mà bạn thấy khi tác nhân làm việc.
- **Kho.** Thông tin đăng nhập và thẻ trong một tệp KeePass (.kdbx) được mã hóa, sau mã PIN. Tác nhân thấy tiêu đề, tên người dùng và bốn số cuối của thẻ, không bao giờ thấy mật khẩu hay số thẻ đầy đủ. [Kho](docs/phone-capabilities.md#the-vault)
- **Bản ghi.** Thẻ Phiên phát lại những gì tác nhân đã làm. Bản ghi ở lại trên điện thoại trừ khi bạn lưu một bản vào thư viện. [Phát lại phiên](docs/phone-capabilities.md#session-playback)
- **Cài đặt.** Giao diện, 15 ngôn ngữ, thời gian lưu giữ, thời gian phê duyệt, các công tắc quyền riêng tư và nhiều nữa. [Mọi cài đặt](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Theo dõi một lệnh gọi qua máy chủ</strong> · cổng, phiên và nhiều tác nhân</summary>

Máy chủ dùng bốn cổng trên máy tính của bạn:

| Cổng | Công dụng |
| --- | --- |
| 7225 | Hub mà các tiện ích trình duyệt kết nối tới |
| 7226 | Chế độ HTTP |
| 7227 | Điện thoại qua Wi-Fi |
| 7228 | Điện thoại qua cáp |

Chỉ cổng 7227 mở ra mạng của bạn. Cổng này nhận các địa chỉ riêng, và chỉ mở khi có điện thoại đã ghép nối hoặc có mã đang chờ. Lệnh gọi không nêu trình duyệt sẽ đến trình duyệt. Nêu `browser: "android"` trong `open_tab` hoặc `list_tabs` sẽ chuyển phiên sang điện thoại cho đến khi một trình duyệt được nêu lại. [Hướng dẫn phân phối và cài đặt](docs/android-distribution.md)

</details>

<a id="safety"></a>

## An toàn

Điện thoại là của bạn, nên các lớp bảo vệ chạy trên điện thoại, nơi một mô hình bị đánh lừa không thể tự phê duyệt.

- **Bạn phê duyệt những việc quan trọng.** Gửi, mua, xoá, cài đặt, cấp quyền và thay đổi tài khoản đều chờ bạn nhấn trên điện thoại. Chỉ bạn mới có thể bỏ bước này, kể cả với thẻ đã lưu: bật **Bỏ qua xin phép** trong Cài đặt. Khi đó chỉ ứng dụng đặt là Tắt vẫn bị chặn.
- **Bạn quyết định cho từng ứng dụng.** Trong **Bảo vệ**, mỗi ứng dụng là Tự động, Hỏi hoặc Tắt, và ứng dụng bạn chưa đặt sẽ theo mặc định bạn chọn. Ban đầu mọi ứng dụng đều là Tự động trừ ứng dụng xác thực, nên hãy đặt ngân hàng, thư và tin nhắn thành Tắt hoặc Hỏi trước nếu bạn không muốn tác nhân chạm vào. Ứng dụng đặt là Tắt hoặc Hỏi vẫn có thể để lộ thông báo của mình cho tác nhân trong ngăn thông báo.
- **Chạm để tạm dừng.** Chạm vào màn hình và tác nhân sẽ chờ đến khi bạn chọn **Tiếp tục tác nhân**.
- **Tắt hẳn.** Nhấn **Tắt hẳn** trong ứng dụng hoặc trong thông báo, hoặc nhấn nhanh nút giảm âm lượng ba lần. Thao tác này kết thúc ghép nối và tắt dịch vụ.
- **Bí mật ở lại trên điện thoại.** Thông tin đăng nhập đã lưu được điền khi điện thoại đang mở khoá, không hỏi lại. Thẻ chỉ được điền sau khi bạn phê duyệt. Tác nhân không thể điền mã dùng một lần.
- **Khoá nghĩa là khoá.** Lệnh gọi cần đến điện thoại khi máy đang khoá sẽ bị từ chối, và tác nhân được cho biết lý do. Ghép nối vẫn còn, nên tác nhân tiếp tục khi bạn mở khoá. Bạn có thể để FSB đánh thức và mở khoá điện thoại cho tác nhân: bật **Cho phép tác nhân đánh thức điện thoại** trong Cài đặt, mục này sẽ hỏi mã PIN màn hình khoá trước.
- **Mỗi lần một tác nhân,** và tác nhân không bao giờ mở hay nhấn được trong chính ứng dụng FSB.
- **Văn bản trên màn hình là dữ liệu.** Văn bản từ ứng dụng đến mô hình kèm dấu không đáng tin cậy.

[Chi tiết từng quy tắc](docs/phone-capabilities.md#your-rules-for-each-app) · [Vì sao không có trên Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Dữ liệu đo lường

Ứng dụng gửi các báo cáo ẩn danh giống tiện ích trình duyệt của FSB: tổng số token ước tính theo tác nhân và mô hình, kèm tổng số token của từng tác vụ bằng giọng nói, cùng số lệnh gọi bị lỗi. Báo cáo không chứa nội dung màn hình, tên ứng dụng, câu lệnh, văn bản đã gõ hay bất cứ thứ gì trong kho, và chỉ được gửi khi có tác nhân kết nối, ngoài một báo cáo cho biết ứng dụng đã được cài đặt. Cả hai đều bật theo mặc định. Để ngừng, hãy tắt **Gửi dữ liệu sử dụng ẩn danh** trong **Cài đặt**, ở mục **Quyền riêng tư và dữ liệu**. ML Kit của Google đọc QR ghép nối và thẻ được quét ngay trên điện thoại, và có thể gửi số liệu sử dụng riêng cho Google. [Những gì được gửi](docs/phone-capabilities.md#telemetry) · [Chính sách quyền riêng tư](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Tình trạng

FSB for Android 0.1.0 là bản phát hành đầu tiên.

- **Máy chủ** hỗ trợ điện thoại từ `fsb-mcp-server` 1.0.0.
- **Trên điện thoại:** ghép nối qua Wi-Fi, các công cụ của tác nhân và lớp phủ đã được dùng trên một điện thoại Samsung chạy Android 17.
- **Trên trình giả lập:** thiết kế mới tháng 12 năm 2026 đã được kiểm tra ở đó, cả nền sáng và nền tối, và chưa được kiểm tra trên điện thoại. Các ảnh chụp màn hình ở trên lấy từ đó, với dữ liệu tự tạo.
- **Còn phải kiểm tra:** phần còn lại đã có kiểm thử tự động, và mọi mục kiểm tra trên thiết bị chưa làm đều nằm trong [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Dựng và kiểm thử từ mã nguồn</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Kiểm thử máy chủ cần chạy `npm ci --prefix mcp` trước. Bản dựng Android cũng chạy `android/check-forbidden.mjs`, lệnh này báo lỗi khi gặp quyền hoặc API mà ứng dụng không được dùng.

</details>

<a id="guides"></a>

## Hướng dẫn

- **Sử dụng.** [Cài đặt, ghép nối và khắc phục sự cố](docs/android-distribution.md) · [Kho, cài đặt, phát lại và quy tắc](docs/phone-capabilities.md) · [Giới hạn đã biết](docs/android-distribution.md#known-limits) · [Ảnh chụp màn hình cỡ đầy đủ](docs/assets/screenshots)
- **Phát triển.** [Kiểm tra trên thiết bị](DEVICE-GAP.md) · [Máy chủ](../mcp/README.md) · [Nguồn thiết kế](design/DESIGN.md) · [Thử nghiệm trang phản chiếu](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Biểu tượng từ Font Awesome Free của Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB không có liên kết tổ chức với KeePassXC hay KeePass.
