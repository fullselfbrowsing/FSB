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

**FSB for Android da a tu agente de IA herramientas para usar el teléfono Android que tienes al lado.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 o posterior"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Vincula por Wi-Fi o USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="El paquete fsb-mcp-server"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Descargas mensuales de fsb-mcp-server en npm"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Estrellas en GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Bifurcaciones"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Incidencias"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  La app y este README están disponibles en 15 idiomas.<br>
  <a href="README.md">English</a> |
  <strong>Español</strong> |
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
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, de tres en tres teléfonos: el agente trabajando en Ajustes, la pestaña Resumen y una aprobación; después Sesiones, el reproductor y Protección; después la vinculación, la Bóveda y Ajustes." width="100%">
  </picture>
</a>

[¿Qué es?](#what-is-fsb-for-android) · [Conecta tu agente](#connect-your-agent) · [Instálalo en tu teléfono](#put-fsb-on-your-phone) · [¿Necesito depuración por USB?](#usb-debugging) · [Primera tarea](#try-it-in-your-agent) · [Arquitectura](#architecture) · [Seguridad](#safety) · [Estado](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## ¿Qué es FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/es/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/es/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/es/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/es/android-demo-light.avif">
    <img src="../docs/assets/es/android-demo-still-light.webp" alt="Desde la pantalla de inicio, un agente abre el reloj, inicia un temporizador de diez minutos y vuelve al inicio. El brillo naranja y el indicador de estado de FSB muestran cada paso." width="220">
  </picture>
</p>

**Tu agente usa tu teléfono igual que tú: lee la pantalla, toca, escribe y se desplaza.**

Los agentes de IA como Claude Code, Codex y Cursor pueden trabajar con tus archivos y tu código, y con [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) también en tu navegador. Pero muchas cosas solo ocurren en una app del teléfono. FSB for Android le da a tu agente ese teléfono, el tuyo, con las apps en las que ya has iniciado sesión. Usa los mismos nombres de herramientas que en el navegador, y el teléfono es una entrada más en `list_browsers`.

**Qué puedes encargarle**

- **Probar una app.** El agente recorre tu versión en un teléfono real, rellena los formularios e informa de qué falló y dónde.
- **Gestiones que viven en una app.** Consulta un pedido, una incidencia o una entrega en una app que no tiene sitio web.
- **Esperar.** Vigila una línea de la pantalla y puede avisar cuando cambia.
- **Iniciar sesión.** Rellena un inicio de sesión guardado en la bóveda del teléfono y nunca ve la contraseña.

**Por qué tu propio teléfono**

- **Sin cable.** El teléfono se vincula por Wi-Fi, [sin depuración por USB ni inalámbrica](#usb-debugging).
- **Puedes mirar y detenerlo.** El teléfono muestra un indicador y un resplandor mientras el agente trabaja. Toca la pantalla y se pausa.
- **Tus secretos no se mueven.** Las contraseñas y los números de tarjeta guardados nunca se envían a tu ordenador ni a tu agente.
- **Cualquier agente.** Funciona con cualquier app que hable MCP, el estándar abierto que usan las apps de IA para conectar herramientas.

**Cómo encaja todo:** la app de tu teléfono lee y toca. Un pequeño programa en tu ordenador, `fsb-mcp-server`, la conecta con tu agente. Es el mismo que FSB usa para tu navegador, así que una sola entrada en tu agente sirve para los dos.

<a id="connect-your-agent"></a>

## Conecta tu agente

Necesitas Node.js 18.20 o posterior en el ordenador donde se ejecuta tu agente. Si tu agente ya tiene FSB para el navegador, vuelve a ejecutar el comando: la compatibilidad con teléfonos llegó con la versión 1.0.0.

<details open>
<summary><strong>Un comando. Elige tu agente.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="El comando de instalación alterna entre Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode y Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Reinicia Claude Code, abre `/mcp` y busca `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Inicia una sesión nueva de Codex. En la CLI, abre `/mcp` y busca `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Recarga Cursor y abre las herramientas MCP en Cursor Settings.

</details>
<details>
<summary><strong>Más clientes</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline y OpenClaw</summary>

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

Añade lo siguiente como comando de servidor MCP stdio en la configuración de tu host.

```sh
npx -y fsb-mcp-server@latest
```

**Todos los clientes compatibles**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Cuando el cliente se recargue, busca `fsb` y `pair_phone` entre sus herramientas MCP. [Todas las configuraciones de clientes](../mcp/docs/clients.md)

<details>
<summary><strong>Ejecutar el servidor desde este repositorio</strong></summary>

El servidor está en `mcp`. Usa Node.js 24. Desde la raíz del repositorio:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Después apunta tu cliente a `node /absolute/path/to/FSB/mcp/build/index.js` por stdio, en lugar del comando `npx`.

</details>

<a id="put-fsb-on-your-phone"></a>

## Pon FSB en tu teléfono

<a id="usb-debugging"></a>

### ¿Necesito depuración por USB o depuración inalámbrica?

**No, ni para vincular ni para usar FSB por Wi-Fi.** El teléfono y el ordenador se comunican directamente, así que las Opciones de desarrollador pueden seguir desactivadas. La depuración solo importa si eliges el cable o instalas con `adb`:

| Qué quieres hacer | Depuración por USB | Depuración inalámbrica |
| --- | --- | --- |
| **Vincular y usar FSB por Wi-Fi** | **No hace falta** | **No hace falta** |
| Instalar abriendo el APK en el teléfono | No hace falta | No hace falta |
| Instalar con `adb` desde el ordenador | Cualquiera de las dos | Cualquiera de las dos |
| Vincular y usar FSB por el cable USB | Necesaria | No hace falta |

### Instalar y vincular

Necesitas Android 11 o posterior.

**1. Consigue el APK.** Descárgalo desde la [página de versiones](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). Está firmado y, a partir de ahí, FSB [se actualiza solo](docs/phone-capabilities.md#updates). También puedes [compilarlo tú](docs/android-distribution.md#install-without-usb-debugging).

**2. Instálalo de una de estas dos formas:**

- **En el teléfono, sin depuración.** Abre el APK en el teléfono y permite la instalación cuando Android te lo pida. Google Play Protect puede mostrar un aviso y, en algunos países, bloquear una app abierta así. En ese caso, usa `adb`.
- **Desde el ordenador, con `adb`.** Activa la depuración por USB o inalámbrica, conecta el teléfono y ejecuta:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Activa el servicio.** Abre FSB en el teléfono, toca **Ajustes de accesibilidad** y activa Full Self Browsing. Si Android lo bloquea, abre antes **Ajustes → Aplicaciones → Full Self Browsing → Información de la aplicación → ⋮ → Permitir ajustes restringidos**. [Ayuda de Android](https://support.google.com/android/answer/12623953)

**4. Vincula por Wi-Fi.** Conecta el teléfono y el ordenador a la misma red y deja tu agente abierto. Pídele que vincule tu teléfono, o muestra tú el código:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

En el teléfono, elige **Escanear QR de vinculación**, comprueba que la dirección mostrada es la de tu ordenador y elige **Permitir vinculación**. Cada código sirve una vez y caduca a los 60 segundos. La vinculación dura 60 días, o hasta que detengas el agente o la elimines.

<details>
<summary><strong>El teléfono no llega al ordenador</strong> · solución de problemas de Wi-Fi</summary>

- **La misma red.** Los dos tienen que estar en ella siempre que uses FSB, no solo al vincular.
- **Las redes de invitados y de oficina** suelen aislar los dispositivos. Usa tu propia red o el cable.
- **Cortafuegos.** Permite que `node` acepte conexiones en el puerto 7227 si tu ordenador lo pregunta.
- **VPN.** Añade `--host 192.168.1.23`, con la dirección Wi-Fi de tu propio ordenador.
- **Otra red u otra dirección.** El teléfono vuelve a encontrar el ordenador por sí solo. Si no lo encuentra, vincula otra vez con un código nuevo.

La conexión va cifrada y el teléfono solo acepta el certificado cuya huella lleva el código. [Más sobre la vinculación por Wi-Fi](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Usar el cable USB</strong> · necesita depuración por USB</summary>

Activa la depuración por USB, conecta el teléfono, acepta **Permitir depuración por USB** y añade a tu PATH el `adb` de las Platform Tools del SDK de Android. Después ejecuta:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

O pide a tu agente que llame a `pair_phone` con `mode: "usb"`. No dirijas a mano el teléfono al puerto 7225 del ordenador: es el hub del navegador, y cualquier app del teléfono podría alcanzarlo. [Detalles del cable](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## Pruébalo en tu agente

```text
En mi teléfono, abre Ajustes y dime
qué versión de Android tiene.
```

El agente encuentra el teléfono, abre una app, lee la pantalla y toca por ref. Abre cada llamada para ver qué envía. Este ejemplo usa Claude Code. En esas apps, usa `Codex` o `Cursor` como `client`.

<details>
<summary><strong>Encontrar el teléfono</strong> · <code>list_browsers</code></summary>

El teléfono aparece junto a tus navegadores con `kind: "android"`, una clave como `android-1a2b3c4d` y la app que está en primer plano. Nunca es el predeterminado, así que el agente lo nombra una vez.

```json
{}
```

</details>
<details>
<summary><strong>Abrir la app</strong> · <code>open_tab</code></summary>

En un teléfono, las apps son pestañas. `app://` y un nombre de paquete abren una app. Nombrar `browser: "android"` lleva la sesión al teléfono, y las llamadas siguientes que no nombran un navegador se quedan ahí.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Leer la pantalla</strong> · <code>get_page_snapshot</code></summary>

La instantánea es el árbol de accesibilidad del teléfono en la gramática markdown de FSB. El texto de la app va entre marcas de contenido no fiable. Abreviado:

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

Una ref de la instantánea sirve como selector. Otra instantánea lee la línea de la versión.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### ¿Qué más puedo pedirle a mi agente?

| Encarga una tarea al agente | Lo que aporta el teléfono |
| --- | --- |
| «Busca en Maps una cafetería cerca de mí.» | `search_capabilities` y después `invoke_capability`. El teléfono te pide aprobar cada una. |
| «Inicia sesión en esta app con mis datos guardados.» | `fill_credential` con la `ref` del campo. Rellena mientras el teléfono está desbloqueado, sin preguntar, y el secreto nunca sale del teléfono. |
| «Avísame cuando cambie el estado de esta entrega.» | `trigger`, que vigila una ref o un ID de recurso. El agente consulta `get_trigger_status` más tarde. |
| «Muéstrame lo que hiciste en mi teléfono.» | La pestaña Sesiones del teléfono reproduce cada sesión y puede guardarla como vídeo en tu galería. El agente ve `list_sessions` y `get_session_detail`. |

<details>
<summary><strong>Cómo se aplican las herramientas del navegador al teléfono</strong></summary>

| Qué quieres | Llamada |
| --- | --- |
| Abrir una app | `open_tab` o `navigate` con `app://<package>`, o un enlace `https` |
| Ver las apps abiertas | `list_tabs` con `browser: "android"` |
| Cambiar de app | `switch_tab` con un id de ventana |
| Apps recientes, inicio | `press_key` con `recents` o `home`. `close_tab` va a la pantalla de inicio |
| Atrás | `go_back` |
| Pulsar un control por su nombre | `click` con `text` |
| Elegir en una lista | `select_option` |
| Pulsación larga | `right_click` |
| Páginas de ajustes, accesos directos, compartir | `search_capabilities` y después `invoke_capability` |
| Ver los píxeles, o los de un elemento | `capture_screenshot` |
| Los ajustes del propio FSB en el teléfono | `settings` |

Un teléfono rechaza `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward` y `refresh` con `TOOL_NOT_ON_PHONE`, más una pista que dice qué usar en su lugar. También rechaza el ejecutor de tareas (`run_task`, `stop_task`, `get_task_status`) y las dos herramientas de repetición. No se envía nada al teléfono. [El teléfono como navegador](docs/android-distribution.md#the-phone-as-a-browser) · [Capacidades y reproducción](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## Háblale

El teléfono también puede trabajar sin ningún ordenador. En **Ajustes**, en **Agente y seguridad**, activa **Activar el modo de voz continuo**. Funciona con los créditos de cortesía hasta que conectes allí tu propia cuenta de [OpenRouter](https://openrouter.ai), con la que además eliges los modelos. La notificación de FSB muestra entonces un botón con una onda de sonido. Tócalo y di lo que quieres que haga. FSB empieza con tus primeras palabras, acepta correcciones mientras trabaja y se detiene cuando tocas el botón de parada del indicador o te despides.

Mientras la voz está activa, lo que dices y el contenido de las pantallas en las que trabaja FSB se envían a OpenRouter: con los créditos de cortesía, a través del servidor de FSB, y con tu propia clave, directamente desde el teléfono. FSB no guarda ninguna grabación ni transcripción de lo que dices. Se aplican las mismas aprobaciones, las reglas por app y **Terminar**, bloquear el teléfono lo termina todo, y tu agente vinculado espera a que acabes. [Cómo funciona la voz](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Arquitectura

Tu agente elige la acción. El servidor MCP local la lleva al teléfono por Wi-Fi o por el cable. En el teléfono, el servicio de accesibilidad de FSB convierte la pantalla en texto o hace el gesto, y el resultado vuelve a la misma conversación.

```mermaid
flowchart TB
    accTitle: Cómo conecta FSB for Android tu agente con tu teléfono
    accDescr: Tu agente de IA llama al fsb-mcp-server local por stdio. El servidor llega a la app FSB del teléfono por Wi-Fi cifrado o por el cable USB. El servicio de accesibilidad de la app lee y actúa en la app que está en pantalla. El mismo servidor llega a la extensión FSB de tu navegador.
    subgraph Agent["Tu agente de IA"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · cualquier cliente MCP"]
    end
    subgraph Computer["Tu ordenador"]
        Server["fsb-mcp-server<br/>servidor MCP local"]
        Browser["Extensión FSB<br/>tu navegador"]
    end
    subgraph Phone["Tu teléfono Android"]
        direction LR
        App["FSB for Android<br/>servicio de accesibilidad"]
        Screen["La app en pantalla<br/>tus apps con sesión iniciada"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, cifrado"| Phone
    Server <-->|"Cable USB, mediante adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Dentro de la app</strong> · instantánea, acciones, indicadores, bóveda y grabaciones</summary>

- **Instantánea.** La pantalla como texto, una línea con una ref `eN` por elemento. Los campos de contraseña y los códigos de un solo uso van ocultos.
- **Acciones.** Tocar, escribir, desplazarse y Atrás son acciones de accesibilidad y gestos.
- **Indicadores.** La píldora de estado, el resplandor del borde y el resaltado de cada acción que ves mientras el agente trabaja.
- **Bóveda.** Inicios de sesión y tarjetas en un archivo KeePass (.kdbx) cifrado, protegido por un PIN. El agente ve títulos, nombres de usuario y los cuatro últimos dígitos de una tarjeta, nunca una contraseña ni un número completo. [La bóveda](docs/phone-capabilities.md#the-vault)
- **Grabaciones.** La pestaña Sesiones reproduce lo que hizo el agente. Las grabaciones se quedan en el teléfono salvo que guardes una en tu galería. [Reproducción de sesiones](docs/phone-capabilities.md#session-playback)
- **Ajustes.** Tema, 15 idiomas, conservación, tiempo de aprobación, opciones de privacidad y más. [Todos los ajustes](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Seguir una llamada por el servidor</strong> · puertos, sesiones y varios agentes</summary>

El servidor usa cuatro puertos en tu ordenador:

| Puerto | Uso |
| --- | --- |
| 7225 | El hub al que se conectan las extensiones del navegador |
| 7226 | El modo HTTP |
| 7227 | El teléfono por Wi-Fi |
| 7228 | El teléfono por el cable |

Solo el 7227 está abierto a tu red. Acepta direcciones privadas y solo está abierto mientras hay un teléfono vinculado o un código en espera. Una llamada que no nombra un navegador va a un navegador. Nombrar `browser: "android"` en `open_tab` o `list_tabs` lleva la sesión al teléfono hasta que se nombre otra vez un navegador. [Guía de distribución e instalación](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Seguridad

El teléfono es tuyo, así que las protecciones funcionan en el teléfono, donde un modelo engañado no puede aprobarlas.

- **Tú apruebas lo importante.** Los envíos, compras, eliminaciones, instalaciones, permisos y cambios de cuenta esperan a que toques en el teléfono. Solo tú puedes quitar esa espera, también para las tarjetas guardadas: activa **Omitir permisos** en Ajustes. Entonces solo siguen bloqueadas las apps en Desactivado.
- **Tú decides app por app.** En **Protección**, cada app está en Auto, Preguntar o Desactivado, y una app que no hayas configurado sigue el valor predeterminado que elijas. De entrada, todas las apps están en Auto salvo las de autenticación, así que pon primero tu banco, tu correo y tus mensajes en Desactivado o Preguntar si quieres dejarlos fuera. Una app en Desactivado o Preguntar aún puede mostrar sus notificaciones al agente en el panel de notificaciones.
- **Toca para pausar.** Toca la pantalla y el agente espera hasta que elijas **Reanudar agente**.
- **Terminar.** Toca **Terminar** en la app o en su notificación, o pulsa bajar volumen tres veces seguidas. Eso acaba con la vinculación y desactiva el servicio.
- **Los secretos se quedan en el teléfono.** Un inicio de sesión guardado se rellena mientras el teléfono está desbloqueado, sin preguntar. Una tarjeta solo se rellena después de que la apruebes. El agente no puede rellenar un código de un solo uso.
- **Bloqueado significa bloqueado.** Una llamada que necesita el teléfono mientras está bloqueado se rechaza, y el agente sabe por qué. La vinculación se mantiene, así que sigue en cuanto lo desbloqueas. Puedes dejar que FSB active y desbloquee el teléfono para él: activa **Permitir al agente activar el teléfono** en Ajustes, que antes te pide el PIN de tu pantalla de bloqueo.
- **Un agente a la vez,** y nunca puede abrir la propia app FSB ni tocar en ella.
- **El texto de la pantalla son datos.** El texto de las apps llega al modelo marcado como no fiable.

[Todas las reglas en detalle](docs/phone-capabilities.md#your-rules-for-each-app) · [Por qué no está en Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Telemetría

La app envía los mismos informes anónimos que la extensión de navegador de FSB: totales estimados de tokens por agente y modelo, más el total de tokens de cada tarea de voz, y recuentos de llamadas fallidas. No contienen nada de la pantalla, nombres de apps, prompts, texto escrito ni nada de la bóveda, y solo salen mientras hay un agente conectado, salvo un informe de que la app se instaló. Ambos están activados de forma predeterminada. Para detenerlos, desactiva **Enviar datos de uso anónimos** en **Ajustes**, dentro de **Privacidad y datos**. ML Kit de Google lee en el teléfono el QR de vinculación y las tarjetas escaneadas, y puede enviar a Google sus propios datos de uso. [Qué se envía](docs/phone-capabilities.md#telemetry) · [Política de privacidad](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Estado

FSB for Android 0.1.0 es la primera versión publicada.

- **El servidor** es compatible con teléfonos desde `fsb-mcp-server` 1.0.0.
- **En un teléfono:** la vinculación por Wi-Fi, las herramientas del agente y los indicadores en pantalla se han usado en un teléfono Samsung con Android 17.
- **En un emulador:** el rediseño de diciembre de 2026 se ha comprobado ahí, en claro y en oscuro, y todavía no en un teléfono. Las capturas de arriba salen de él, con datos inventados.
- **Por comprobar:** el resto tiene pruebas automáticas, y todas las comprobaciones en dispositivo que faltan están en [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Compilar y probar desde el código fuente</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

Las pruebas del servidor necesitan antes `npm ci --prefix mcp`. La compilación de Android también ejecuta `android/check-forbidden.mjs`, que falla ante cualquier permiso o API que esta app no deba usar.

</details>

<a id="guides"></a>

## Guías

- **Úsalo.** [Instalar, vincular y resolver problemas](docs/android-distribution.md) · [Bóveda, ajustes, reproducción y reglas](docs/phone-capabilities.md) · [Límites conocidos](docs/android-distribution.md#known-limits) · [Capturas a tamaño completo](docs/assets/screenshots)
- **Desarrolla con él.** [Comprobaciones en dispositivo](DEVICE-GAP.md) · [Servidor](../mcp/README.md) · [Fuente del diseño](design/DESIGN.md) · [Prototipo de página espejo](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Iconos de Font Awesome Free, de Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB no está afiliado a KeePassXC ni a KeePass.
