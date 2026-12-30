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

**FSB for Android memberi agen AI Anda alat untuk memakai ponsel Android di sebelah Anda.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 atau lebih baru"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Sambungkan lewat Wi-Fi atau USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="Paket fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Unduhan npm bulanan fsb-mcp-server"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Bintang di GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Fork"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issue"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  Aplikasi dan README ini tersedia dalam 15 bahasa.<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <strong>Bahasa Indonesia</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, tiga ponsel sekaligus: agen bekerja di Setelan, tab Ringkasan, dan sebuah persetujuan; lalu Sesi, pemutar, dan Proteksi; lalu penyambungan, Brankas, dan Setelan." width="100%">
  </picture>
</a>

[Apa itu?](#what-is-fsb-for-android) · [Hubungkan agen Anda](#connect-your-agent) · [Instal di ponsel](#put-fsb-on-your-phone) · [Perlu debug USB?](#usb-debugging) · [Tugas pertama](#try-it-in-your-agent) · [Arsitektur](#architecture) · [Keamanan](#safety) · [Status](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## Apa itu FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/id/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/id/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/id/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/id/android-demo-light.avif">
    <img src="../docs/assets/id/android-demo-still-light.webp" alt="Dari layar utama, agen membuka jam, memulai timer sepuluh menit, lalu kembali ke layar utama. Cahaya oranye dan indikator status FSB menampilkan setiap langkah." width="220">
  </picture>
</p>

**Agen memakai ponsel Anda seperti Anda sendiri: membaca layar, mengetuk, mengetik, dan menggulir.**

Agen AI seperti Claude Code, Codex, dan Cursor bisa bekerja dengan file dan kode Anda, dan dengan [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) juga di browser Anda. Namun banyak hal hanya terjadi di aplikasi ponsel. FSB for Android memberi agen ponsel itu, ponsel Anda sendiri, dengan aplikasi yang sudah Anda masuki. Nama alatnya sama seperti di browser, dan ponsel menjadi satu entri lagi di `list_browsers`.

**Yang bisa Anda serahkan**

- **Menguji aplikasi.** Agen menelusuri build Anda di ponsel sungguhan, mengisi formulir, lalu melaporkan apa yang rusak dan di mana.
- **Urusan yang hanya ada di aplikasi.** Agen memeriksa pesanan, tiket, atau pengiriman di aplikasi yang tidak punya situs web.
- **Menunggu.** Agen memantau satu baris di layar dan bisa melapor saat baris itu berubah.
- **Login.** Agen mengisi login tersimpan dari brankas ponsel dan tidak pernah melihat kata sandinya.

**Mengapa ponsel Anda sendiri**

- **Tidak perlu kabel.** Ponsel tersambung lewat Wi-Fi, [tanpa debug USB maupun debug nirkabel](#usb-debugging).
- **Anda bisa melihat dan menghentikannya.** Ponsel menampilkan indikator dan cahaya selama agen bekerja. Sentuh layar dan agen berhenti sementara.
- **Rahasia Anda tetap di tempatnya.** Kata sandi dan nomor kartu yang tersimpan tidak pernah dikirim ke komputer atau agen Anda.
- **Agen apa pun.** FSB bekerja dengan aplikasi apa pun yang mendukung MCP, standar terbuka yang dipakai aplikasi AI untuk memasang alat.

**Cara semuanya terhubung:** aplikasi di ponsel yang membaca dan mengetuk. Program kecil di komputer Anda, `fsb-mcp-server`, menghubungkannya dengan agen Anda. Program ini sama dengan yang dipakai FSB untuk browser, jadi satu entri di agen melayani keduanya.

<a id="connect-your-agent"></a>

## Hubungkan agen Anda

Anda memerlukan Node.js 18.20 atau lebih baru di komputer tempat agen berjalan. Jika agen Anda sudah punya FSB untuk browser, jalankan lagi perintahnya: dukungan ponsel hadir di versi 1.0.0.

<details open>
<summary><strong>Satu perintah. Pilih agen Anda.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="Perintah pemasangan berganti antara Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode, dan Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Mulai ulang Claude Code, buka `/mcp`, lalu cari `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Mulai sesi Codex baru. Di CLI, buka `/mcp` dan temukan `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Muat ulang Cursor dan buka alat MCP di Cursor Settings.

</details>
<details>
<summary><strong>Klien lainnya</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline, dan OpenClaw</summary>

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

Tambahkan perintah berikut sebagai perintah server MCP stdio di konfigurasi host Anda.

```sh
npx -y fsb-mcp-server@latest
```

**Semua klien yang didukung**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Setelah klien dimuat ulang, cari `fsb` dan `pair_phone` di daftar alat MCP-nya. [Semua konfigurasi klien](../mcp/docs/clients.md)

<details>
<summary><strong>Menjalankan server dari repositori ini</strong></summary>

Server berada di `mcp`. Gunakan Node.js 24. Dari root repositori:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Lalu arahkan klien Anda ke `node /absolute/path/to/FSB/mcp/build/index.js` melalui stdio, sebagai ganti perintah `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## Pasang FSB di ponsel Anda

<a id="usb-debugging"></a>

### Apakah saya perlu debug USB atau debug nirkabel?

**Tidak, baik untuk menyambungkan maupun memakai FSB lewat Wi-Fi.** Ponsel dan komputer berkomunikasi langsung, jadi Opsi developer boleh tetap nonaktif. Debug hanya diperlukan jika Anda memilih kabel, atau menginstal dengan `adb`:

| Yang ingin Anda lakukan | Debug USB | Debug nirkabel |
| --- | --- | --- |
| **Menyambungkan dan memakai FSB lewat Wi-Fi** | **Tidak perlu** | **Tidak perlu** |
| Menginstal dengan membuka APK di ponsel | Tidak perlu | Tidak perlu |
| Menginstal dengan `adb` dari komputer | Salah satu | Salah satu |
| Menyambungkan dan memakai FSB lewat kabel USB | Perlu | Tidak perlu |

### Instal dan sambungkan

Anda memerlukan Android 11 atau lebih baru.

**1. Dapatkan APK-nya.** Unduh dari [halaman rilis](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). APK ini sudah ditandatangani, dan setelah itu FSB [memperbarui dirinya sendiri](docs/phone-capabilities.md#updates). Anda juga bisa [membuatnya sendiri](docs/android-distribution.md#install-without-usb-debugging).

**2. Instal dengan salah satu cara:**

- **Di ponsel, tanpa debug.** Buka APK di ponsel, dan izinkan penginstalan saat Android memintanya. Google Play Protect bisa memberi peringatan, dan di beberapa negara bisa memblokir aplikasi yang dibuka dengan cara ini. Di sana, gunakan `adb`.
- **Dari komputer, dengan `adb`.** Aktifkan debug USB atau debug nirkabel, hubungkan ponsel, lalu jalankan:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Aktifkan layanannya.** Buka FSB di ponsel, ketuk **Setelan aksesibilitas**, lalu aktifkan Full Self Browsing. Jika Android memblokirnya, buka dulu **Setelan → Aplikasi → Full Self Browsing → Info aplikasi → ⋮ → Izinkan setelan terbatas**. [Bantuan Android](https://support.google.com/android/answer/12623953)

**4. Sambungkan lewat Wi-Fi.** Hubungkan ponsel dan komputer ke jaringan yang sama dan biarkan agen tetap terbuka. Minta agen menyambungkan ponsel Anda, atau tampilkan sendiri kodenya:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

Di ponsel, pilih **Pindai QR penyambungan**, pastikan alamat yang ditampilkan adalah alamat komputer Anda, lalu pilih **Izinkan penyambungan**. Satu kode berlaku sekali dan kedaluwarsa setelah 60 detik. Penyambungan berlaku 60 hari, atau sampai Anda mematikan agen atau menghapusnya.

<details>
<summary><strong>Ponsel tidak bisa menjangkau komputer</strong> · pemecahan masalah Wi-Fi</summary>

- **Jaringan yang sama.** Keduanya harus berada di sana setiap kali Anda memakai FSB, bukan hanya saat menyambungkan.
- **Wi-Fi tamu dan kantor** sering memisahkan perangkat. Gunakan jaringan Anda sendiri, atau kabel.
- **Firewall.** Izinkan `node` menerima koneksi di port 7227 jika komputer Anda bertanya.
- **VPN.** Tambahkan `--host 192.168.1.23`, dengan alamat Wi-Fi komputer Anda sendiri.
- **Jaringan atau alamat baru.** Ponsel menemukan komputer lagi dengan sendirinya. Jika tidak, sambungkan lagi dengan kode baru.

Koneksinya terenkripsi, dan ponsel hanya menerima sertifikat yang sidik jarinya ada di dalam kode. [Selengkapnya tentang penyambungan Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Memakai kabel USB</strong> · memerlukan debug USB</summary>

Aktifkan debug USB, colokkan ponsel, setujui **Izinkan debug USB**, dan tambahkan `adb` dari Android SDK Platform Tools ke PATH. Lalu jalankan:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Atau minta agen memanggil `pair_phone` dengan `mode: "usb"`. Jangan arahkan sendiri ponsel ke port 7225 di komputer: itu hub browser, dan aplikasi apa pun di ponsel bisa menjangkaunya. [Detail kabel](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Coba di agen Anda

```text
Di ponsel saya, buka Setelan dan
beri tahu versi Android-nya.
```

Agen menemukan ponsel, membuka aplikasi, membaca layar, dan mengetuk lewat ref. Buka setiap panggilan untuk melihat apa yang dikirim. Contoh ini memakai Claude Code. Di aplikasi tersebut, isi `client` dengan `Codex` atau `Cursor`.

<details>
<summary><strong>Menemukan ponsel</strong> · <code>list_browsers</code></summary>

Ponsel tercantum di samping browser Anda dengan `kind: "android"`, kunci seperti `android-1a2b3c4d`, dan aplikasi yang sedang di depan. Ponsel tidak pernah menjadi default, jadi agen menyebutkannya sekali.

```json
{}
```

</details>
<details>
<summary><strong>Membuka aplikasi</strong> · <code>open_tab</code></summary>

Di ponsel, aplikasi adalah tab. `app://` dan nama paket membuka aplikasi. Menyebut `browser: "android"` memindahkan sesi ke ponsel, dan panggilan berikutnya yang tidak menyebut browser tetap di sana.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Membaca layar</strong> · <code>get_page_snapshot</code></summary>

Snapshot adalah pohon aksesibilitas ponsel dalam tata bahasa markdown FSB. Teks dari aplikasi diapit penanda konten tidak tepercaya. Diringkas:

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
<summary><strong>Mengetuk lewat ref</strong> · <code>click</code></summary>

Ref dari snapshot dipakai sebagai selektor. Satu snapshot lagi membaca baris versinya.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### Apa lagi yang dapat saya minta dari agen saya?

| Beri agen sebuah tugas | Yang disediakan ponsel |
| --- | --- |
| “Cari kedai kopi di dekat saya di Maps.” | `search_capabilities`, lalu `invoke_capability`. Ponsel meminta Anda menyetujui masing-masing. |
| “Masukkan saya ke aplikasi ini dengan login tersimpan saya.” | `fill_credential` dengan `ref` kolomnya. Login terisi selama ponsel tidak terkunci, tanpa bertanya, dan rahasianya tidak pernah keluar dari ponsel. |
| “Beri tahu saya kalau status pengiriman ini berubah.” | `trigger`, yang memantau ref atau ID resource. Agen memeriksa `get_trigger_status` nanti. |
| “Tunjukkan apa yang kamu lakukan di ponsel saya.” | Tab Sesi di ponsel memutar ulang setiap sesi dan bisa menyimpannya ke galeri sebagai video. Agen melihat `list_sessions` dan `get_session_detail`. |

<details>
<summary><strong>Padanan alat browser di ponsel</strong></summary>

| Keinginan | Panggilan |
| --- | --- |
| Membuka aplikasi | `open_tab` atau `navigate` dengan `app://<package>`, atau tautan `https` |
| Melihat aplikasi yang terbuka | `list_tabs` dengan `browser: "android"` |
| Berpindah aplikasi | `switch_tab` dengan id jendela |
| Aplikasi terbaru, layar utama | `press_key` dengan `recents` atau `home`. `close_tab` menuju layar utama |
| Kembali | `go_back` |
| Menekan kontrol berdasarkan namanya | `click` dengan `text` |
| Memilih dari daftar | `select_option` |
| Tekan lama | `right_click` |
| Halaman setelan, pintasan, bagikan | `search_capabilities`, lalu `invoke_capability` |
| Melihat piksel layar, atau satu elemen | `capture_screenshot` |
| Setelan FSB sendiri di ponsel | `settings` |

Ponsel menolak `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, dan `refresh` dengan `TOOL_NOT_ON_PHONE`, beserta petunjuk tentang penggantinya. Ponsel juga menolak pelaksana tugas (`run_task`, `stop_task`, `get_task_status`) dan dua alat pemutaran ulang. Tidak ada yang dikirim ke ponsel. [Ponsel sebagai browser](docs/android-distribution.md#the-phone-as-a-browser) · [Kemampuan dan pemutaran](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Bicara dengannya

Ponsel juga bisa bekerja tanpa komputer sama sekali. Di **Setelan**, di bagian **Agen dan keamanan**, nyalakan **Aktifkan mode suara berkelanjutan**. Mode ini berjalan dengan kredit gratis sampai Anda menghubungkan akun [OpenRouter](https://openrouter.ai) Anda sendiri di sana, yang juga memungkinkan Anda memilih modelnya. Notifikasi FSB lalu memiliki tombol gelombang suara. Ketuk dan katakan apa yang Anda inginkan. FSB mulai sejak kata-kata pertama Anda, menerima koreksi selagi bekerja, dan berhenti saat Anda mengetuk tombol berhenti pada indikator atau mengucapkan selamat tinggal.

Selama suara aktif, ucapan Anda dan isi layar tempat FSB bekerja dikirim ke OpenRouter: melalui server FSB dengan kredit gratis, dan langsung dari ponsel dengan kunci Anda sendiri. FSB tidak menyimpan rekaman maupun transkrip ucapan Anda. Persetujuan, aturan aplikasi, dan **Matikan** tetap berlaku, mengunci ponsel mengakhirinya, dan agen yang tersambung menunggu sampai Anda selesai. [Cara kerja suara](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Arsitektur

Agen Anda memilih tindakan. Server MCP lokal meneruskannya ke ponsel lewat Wi-Fi atau kabel. Di ponsel, layanan aksesibilitas FSB mengubah layar menjadi teks atau melakukan gestur, lalu hasilnya kembali ke percakapan yang sama.

```mermaid
flowchart TB
    accTitle: Cara FSB for Android menghubungkan agen dengan ponsel Anda
    accDescr: Agen AI Anda memanggil fsb-mcp-server lokal melalui stdio. Server menjangkau aplikasi FSB di ponsel lewat Wi-Fi terenkripsi atau kabel USB. Layanan aksesibilitas aplikasi membaca dan bertindak di aplikasi yang ada di layar. Server yang sama menjangkau ekstensi FSB di browser Anda.
    subgraph Agent["Agen AI Anda"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · klien MCP apa pun"]
    end
    subgraph Computer["Komputer Anda"]
        Server["fsb-mcp-server<br/>server MCP lokal"]
        Browser["Ekstensi FSB<br/>browser Anda"]
    end
    subgraph Phone["Ponsel Android Anda"]
        direction LR
        App["FSB for Android<br/>layanan aksesibilitas"]
        Screen["Aplikasi di layar<br/>yang sudah Anda masuki"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, terenkripsi"| Phone
    Server <-->|"Kabel USB, melalui adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Di dalam aplikasi</strong> · snapshot, tindakan, overlay, brankas, dan rekaman</summary>

- **Snapshot.** Layar sebagai teks, satu baris dengan ref `eN` per elemen. Kolom kata sandi dan kode sekali pakai disamarkan.
- **Tindakan.** Mengetuk, mengetik, menggulir, dan Kembali adalah tindakan aksesibilitas dan gestur.
- **Overlay.** Indikator status, cahaya di tepi, dan sorotan tindakan yang Anda lihat selama agen bekerja.
- **Brankas.** Login dan kartu dalam satu file KeePass (.kdbx) terenkripsi, di balik PIN. Agen melihat judul, nama pengguna, dan empat digit terakhir kartu, tidak pernah kata sandi atau nomor lengkap. [Brankas](docs/phone-capabilities.md#the-vault)
- **Rekaman.** Tab Sesi memutar ulang apa yang dilakukan agen. Rekaman tetap di ponsel kecuali Anda menyimpannya ke galeri. [Pemutaran sesi](docs/phone-capabilities.md#session-playback)
- **Setelan.** Tema, 15 bahasa, retensi, waktu persetujuan, tombol privasi, dan lainnya. [Semua setelan](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Mengikuti panggilan melalui server</strong> · port, sesi, dan beberapa agen</summary>

Server memakai empat port di komputer Anda:

| Port | Kegunaan |
| --- | --- |
| 7225 | Hub yang dihubungi ekstensi browser |
| 7226 | Mode HTTP |
| 7227 | Ponsel lewat Wi-Fi |
| 7228 | Ponsel lewat kabel |

Hanya 7227 yang terbuka ke jaringan Anda. Port ini menerima alamat privat, dan hanya terbuka selama ada ponsel yang tersambung atau kode yang menunggu. Panggilan yang tidak menyebut browser menuju browser. Menyebut `browser: "android"` pada `open_tab` atau `list_tabs` memindahkan sesi ke ponsel sampai sebuah browser disebut lagi. [Panduan distribusi dan penginstalan](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Keamanan

Ponsel itu milik Anda, jadi pengamannya berjalan di ponsel, di tempat model yang tertipu tidak bisa menyetujuinya.

- **Anda menyetujui hal yang penting.** Pengiriman, pembelian, penghapusan, penginstalan, pemberian izin, dan perubahan akun menunggu ketukan Anda di ponsel. Hanya Anda yang bisa meniadakannya, termasuk untuk kartu tersimpan: aktifkan **Lewati izin** di Setelan. Setelah itu hanya aplikasi yang Nonaktif yang tetap diblokir.
- **Anda memutuskan per aplikasi.** Di **Proteksi**, setiap aplikasi disetel ke Otomatis, Tanya, atau Nonaktif, dan aplikasi yang belum Anda setel mengikuti default pilihan Anda. Awalnya semua aplikasi Otomatis kecuali aplikasi autentikator, jadi setel dulu bank, email, dan pesan ke Nonaktif atau Tanya jika Anda ingin aplikasi itu tidak tersentuh. Aplikasi yang Nonaktif atau Tanya tetap bisa memperlihatkan notifikasinya kepada agen di panel notifikasi.
- **Sentuh untuk menjeda.** Sentuh layar dan agen menunggu sampai Anda memilih **Lanjutkan agen**.
- **Matikan.** Ketuk **Matikan** di aplikasi atau notifikasinya, atau tekan volume turun tiga kali dengan cepat. Penyambungan berakhir dan layanan dinonaktifkan.
- **Rahasia tetap di ponsel.** Login tersimpan terisi selama ponsel tidak terkunci, tanpa bertanya. Kartu hanya terisi setelah Anda menyetujuinya. Agen tidak bisa mengisi kode sekali pakai.
- **Terkunci berarti terkunci.** Panggilan yang memerlukan ponsel saat terkunci ditolak, dan agen diberi tahu alasannya. Penyambungan tetap ada, jadi agen lanjut setelah Anda membuka kunci. Anda bisa membiarkan FSB membangunkan dan membuka kunci ponsel untuknya: aktifkan **Izinkan agen membangunkan ponsel** di Setelan, yang lebih dulu meminta PIN layar kunci Anda.
- **Satu agen dalam satu waktu,** dan agen tidak pernah bisa membuka atau mengetuk aplikasi FSB itu sendiri.
- **Teks di layar adalah data.** Teks dari aplikasi sampai ke model dengan tanda tidak tepercaya.

[Semua aturan secara terperinci](docs/phone-capabilities.md#your-rules-for-each-app) · [Mengapa tidak ada di Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Telemetri

Aplikasi mengirim laporan anonim yang sama dengan ekstensi browser FSB: perkiraan total token per agen dan model, ditambah total token setiap tugas suara, serta jumlah panggilan yang gagal. Laporan itu tidak memuat isi layar, nama aplikasi, prompt, teks yang diketik, atau apa pun dari brankas, dan hanya dikirim selama ada agen yang terhubung, selain satu laporan bahwa aplikasi telah diinstal. Keduanya aktif secara default. Untuk menghentikannya, nonaktifkan **Kirim data penggunaan anonim** di **Setelan**, pada bagian **Privasi dan data**. ML Kit dari Google membaca QR penyambungan dan kartu yang dipindai di ponsel, dan dapat mengirim data penggunaannya sendiri ke Google. [Yang dikirim](docs/phone-capabilities.md#telemetry) · [Kebijakan privasi](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Status

FSB for Android 0.1.0 adalah rilis pertama.

- **Server** mendukung ponsel sejak `fsb-mcp-server` 1.0.0.
- **Di ponsel:** penyambungan Wi-Fi, alat agen, dan overlay sudah dipakai di satu ponsel Samsung dengan Android 17.
- **Di emulator:** desain baru Desember 2026 sudah diperiksa di sana, dalam tema terang dan gelap, dan belum di ponsel. Tangkapan layar di atas berasal dari sana, dengan data rekaan.
- **Masih perlu diperiksa:** sisanya punya pengujian otomatis, dan setiap pemeriksaan perangkat yang belum dijalankan tercatat di [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Membangun dan menguji dari kode sumber</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Pengujian server memerlukan `npm ci --prefix mcp` terlebih dahulu. Build Android juga menjalankan `android/check-forbidden.mjs`, yang gagal jika ada izin atau API yang tidak boleh dipakai aplikasi ini.

</details>

<a id="guides"></a>

## Panduan

- **Memakainya.** [Instal, sambungkan, dan atasi masalah](docs/android-distribution.md) · [Brankas, setelan, pemutaran, dan aturan](docs/phone-capabilities.md) · [Batasan yang diketahui](docs/android-distribution.md#known-limits) · [Tangkapan layar ukuran penuh](docs/assets/screenshots)
- **Mengembangkannya.** [Pemeriksaan perangkat](DEVICE-GAP.md) · [Server](../mcp/README.md) · [Sumber desain](design/DESIGN.md) · [Purwarupa halaman cermin](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Ikon dari Font Awesome Free oleh Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB tidak berafiliasi dengan KeePassXC atau KeePass.
