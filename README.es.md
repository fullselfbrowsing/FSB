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

**FSB da a tu agente de IA herramientas para trabajar en el navegador donde ya has iniciado sesión.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="Extensión de FSB para Chrome y Safari" width="216"></a>
  <a href="https://full-selfbrowsing.com/es/android"><img src="docs/assets/android-badge.svg" alt="FSB for Android" width="122"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="Licencia MIT" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="Puntuación de FSB en Online-Mind2Web" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/es/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="Usuarios de FSB, según la página de estadísticas públicas"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Descargas mensuales de fsb-mcp-server en npm"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Valoración en Chrome Web Store"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Estrellas de FSB en GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  La extensión, el sitio web y este README están disponibles en 14 idiomas.<br>
  <a href="README.md">English</a> |
  <strong>Español</strong> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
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

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="Pantallas de puesta en marcha, configuración del agente, panel, conocimiento de sitios, bóveda y ajustes de FSB, mostradas una tras otra." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/es/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="Mapa de nueve pestañas de FSB junto a un agente que busca plantillas en Brave" width="480"><br>
  <strong>Nueve agentes en nueve pestañas con FSB</strong> (1:30)
</a>
<!-- featured-video:end -->

<!-- android-screens:start -->
<p align="center">
  <br>
  <a href="https://full-selfbrowsing.com/es/android#setup"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-setup-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-setup-light.avif">
    <img src="docs/assets/android-setup-still-light.webp" alt="La configuración inicial de FSB: activa FSB en los ajustes de Android, escanea el código de tu agente, permite la vinculación y listo." width="220" hspace="8"></picture></a>
  <a href="https://full-selfbrowsing.com/es/android"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-demo-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-demo-light.avif">
    <img src="docs/assets/android-demo-still-light.webp" alt="Desde la pantalla de inicio, un agente abre el reloj, inicia un temporizador de diez minutos y vuelve al inicio. El brillo naranja y el indicador de estado de FSB muestran cada paso." width="220" hspace="8"></picture></a>
  <br>
  Tu agente toca y escribe en tus propias apps. Toca la pantalla y se detiene.<br>
  <a href="https://full-selfbrowsing.com/es/android"><strong>Obtener la app de Android</strong></a>
</p>
<!-- android-screens:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [¿Qué es FSB?](#what-is-fsb) · [Conecta tu agente](#connect-your-agent) · [Por qué FSB](#why-fsb) · [Primera tarea](#try-it-in-your-agent) · [FSB for Android](#fsb-for-android) · [Arquitectura](#architecture) · [Comparativa](#benchmark) · [Blog](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## ¿Qué es FSB?

**Si puedes hacerlo en tu navegador, tu agente puede hacerlo por ti.**

Los agentes de IA como Claude Code, Codex y Cursor pueden trabajar con tus archivos, tu código y los pocos servicios que tienen un conector. La mayor parte de la web no tiene ninguno: portales de proveedores, paneles de administración, sistemas de tickets, entornos de staging, la página de precios de un competidor. A todo eso llegas con un navegador y un inicio de sesión. FSB le da a tu agente ese navegador, tu propio Chrome con tu sesión iniciada, para que haga el trabajo ahí.

**Para qué lo usa la gente**

- **UAT y QA.** El agente recorre un entorno de staging como un usuario real: inicia sesión, sigue el flujo, rellena los formularios e informa de qué falló y dónde.
- **Análisis de la competencia.** Revisa los sitios, las páginas de precios y los registros de cambios de la competencia y vuelve con una sola comparación.
- **Tickets y pedidos.** Consulta tickets de soporte, pedidos y solicitudes en portales sin API, o espera en una página hasta que cambie un estado.
- **Bajas y limpieza.** Repasa boletines, pruebas gratuitas y suscripciones y cancela las que no quieres.
- **Compras.** Encuentra el artículo, compara vendedores y rellena el carrito y el formulario de envío. Tu tarjeta guardada solo se introduce después de que la apruebes, y rellenarla nunca confirma el pedido.
- **Tareas rutinarias del navegador.** Copia datos entre una hoja de cálculo y un formulario web, sube archivos y cambia el mismo ajuste en una docena de paneles.

**Por qué tu propio navegador**

- **Tus sesiones, seguras.** El agente usa los sitios en los que ya iniciaste sesión. Cuando un sitio pide credenciales, FSB las escribe desde tu bóveda, así que la contraseña nunca pasa por el chat.
- **Puedes mirar.** El agente trabaja en sus propias pestañas y muestra un indicador en la página mientras actúa.
- **Cualquier agente.** FSB funciona con Claude Code, Codex, Cursor, VS Code y cualquier app que hable MCP, el estándar abierto que usan las apps de IA para conectar herramientas.

**Cómo encaja todo:** la extensión FSB lee y hace clic en tu navegador. Un pequeño programa auxiliar en tu equipo, `fsb-mcp-server`, conecta la extensión con tu agente, y un solo comando lo configura. El mismo programa conecta también [tu teléfono Android](#fsb-for-android), así que una sola entrada en tu agente sirve para los dos.

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Funciona con todos ellos

Instala [FSB desde Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) en el perfil que quieres que use tu agente. Mantén abierta una ventana normal del navegador. En el mismo equipo, usa Node.js 18.20+ con `npx` y Chromium 116+ de escritorio.

<!-- install-picker:start -->
<details open>
<summary><strong>Un comando. Elige tu agente.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="El comando de instalación alterna entre Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode y Cline.">
  </picture>
</summary>

[Ver la configuración en 36 segundos](https://full-selfbrowsing.com/es/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Reinicia Claude Code, abre `/mcp` y busca `fsb`. O instala el [plugin Full Self Browsing](https://github.com/fullselfbrowsing/fsb-claude-plugin), que añade la skill de FSB con un servidor fijado: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Usa una opción u otra.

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
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

Cuando el cliente se recargue, busca `fsb` y `open_tab` entre sus herramientas MCP. El modelo que ya está conectado a tu cliente ahora puede leer y actuar en ese navegador. [Todas las configuraciones de clientes](mcp/docs/clients.md) · [Ver los agentes compatibles](https://full-selfbrowsing.com/es#works-with)

<a id="why-fsb"></a>

## Por qué FSB

Hay otras formas de darle un navegador a un agente: abrir un navegador nuevo sin ninguna de tus sesiones, o conectarse a Chrome por su puerto de depuración, lo que obliga a reiniciarlo en un modo especial. Así se comparan con FSB:

<!-- browser-access:start -->

| | Entorno aislado o sin interfaz | Conexión por CDP | **Extensión de FSB** |
| --- | --- | --- | --- |
| Sesiones iniciadas | Sesión nueva por defecto | Sesiones del perfil de depuración | **Sesiones de Chrome ya iniciadas** |
| Configuración | Iniciar un navegador o crear un contexto | Iniciar Chrome con la depuración remota activada | **Añadir la extensión a tu perfil** |
| Visibilidad | Capturas, trazas o una ventana visible | Ventana del navegador depurado o registros del cliente | **Indicador del cliente en la página** |
| Aislamiento entre agentes | Contextos de navegación separados | El cliente gestiona los contextos o las pestañas | **Pestañas asignadas a cada agente** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> El informe de cambios de FSB inspiró los comprobantes de acción de Gregory Shevchenko. Su experimento controlado con un servidor MCP para el navegador muestra cómo una salida estable puede ayudar a aprovechar la caché de prompts.
>
> [Qué aprendió un investigador independiente de los comprobantes de acción de FSB](https://full-selfbrowsing.com/es/blog/action-receipts)

<!-- research-callout:end -->

> I've used it for research, filling out forms, and a few repetitive tasks, and it's already saved me a lot of time.
>
> [Reseña en Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot comparó FSB con su propio navegador de capturas de pantalla en las mismas tareas y publicó los resultados. [Lee la comparativa](https://full-selfbrowsing.com/es/blog/grok-bot-benchmark) · [Por qué FSB funciona dentro de tu Chrome](https://full-selfbrowsing.com/es/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## Pruébalo en tu agente

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

El agente necesita dos datos de la página: un encabezado y el destino de un enlace. Abre cada llamada para ver de dónde salen.

<details>
<summary><strong>Abrir la pestaña de la tarea</strong> · <code>open_tab</code></summary>

El agente abre la [página «Acerca de» de FSB](https://full-selfbrowsing.com/about). El navegador devuelve un ID de pestaña que sirve para las dos lecturas. Este ejemplo usa Codex. Usa `Claude` para Claude Code o `Cursor` para Cursor.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>Leer el título del vídeo</strong> · <code>get_text</code></summary>

Usa `get_dom_snapshot` para localizar el artículo del vídeo en la página y luego lee su encabezado. En los dos ejemplos, sustituye `42` por el ID de pestaña que devuelve `open_tab`. El encabezado dice **Nine agents in nine tabs with FSB**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Mostrar el enlace del vídeo</strong> · <code>get_attribute</code></summary>

La página rotula su enlace como **Watch on YouTube**. Leer su `href` devuelve el mismo destino al que llegas si lo sigues en Chrome. [Mira el vídeo](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### ¿Qué más puedo pedirle a mi agente?

| Encarga una tarea al agente | Lo que aporta FSB |
| --- | --- |
| «Enumera las incidencias que tengo asignadas en este tablero, con sus enlaces.» | La estructura de la página, los destinos de los enlaces y el texto de la pestaña con sesión iniciada. |
| «Vigila esta compilación hasta que cambie su estado.» | Un vigilante en el elemento de estado. El agente puede esperar el evento o volver a comprobarlo más tarde. |
| «Busca las operaciones disponibles para esta aplicación.» | Las capacidades de la aplicación con nombre, sus parámetros y una comprobación de disponibilidad para el sitio actual. |
| «Muéstrame los pasos de esa ejecución en el navegador.» | El historial de acciones de la sesión y los datos de reproducción disponibles. |
| «Busca en Maps una cafetería cerca de mí.» | Una búsqueda ya preparada en Maps, en [tu teléfono Android](#fsb-for-android). El teléfono te pide que la apruebes antes. |

Los clientes MCP pueden leer la memoria guardada en `fsb://memory`. El recurso reservado `fsb://site-guides` devuelve actualmente una guía nula. [Herramientas, recursos y prompts del navegador](mcp/docs/browser-tools.md)

<a id="fsb-for-android"></a>

## FSB for Android

**Tu agente usa tu teléfono igual que tú: lee la pantalla, toca, escribe y se desplaza.**

Muchas cosas solo ocurren en una app del teléfono. [FSB for Android](android/README.es.md) le da a tu agente ese teléfono, el tuyo, con las apps en las que ya has iniciado sesión. Usa los mismos nombres de herramientas que en el navegador, y el teléfono es una entrada más en `list_browsers`.

**Qué puedes encargarle**

- **Probar una app.** El agente recorre tu versión en un teléfono real, rellena los formularios e informa de qué falló y dónde.
- **Gestiones que viven en una app.** Consulta un pedido, una incidencia o una entrega en una app que no tiene sitio web.
- **Esperar.** Vigila una línea de la pantalla y puede avisar cuando cambia.
- **Iniciar sesión.** Rellena un inicio de sesión guardado en la bóveda del teléfono y nunca ve la contraseña.

**Por qué tu propio teléfono**

- **Sin cable.** El teléfono se vincula por Wi-Fi, [sin depuración por USB ni inalámbrica](android/README.es.md#usb-debugging).
- **Puedes mirar y detenerlo.** El teléfono muestra un indicador y un resplandor mientras el agente trabaja. Toca la pantalla y se pausa.
- **Tus secretos no se mueven.** Las contraseñas y los números de tarjeta guardados nunca se envían a tu equipo ni a tu agente.

Con el teléfono ya vinculado, prueba esto:

```text
On my phone, open Settings and tell
me which Android version it runs.
```

<details>
<summary><strong>Pon FSB en tu teléfono</strong> · Android 11 o posterior</summary>

<!-- android-setup:start -->

1. **Instálalo** · [Obtener la app de Android](https://full-selfbrowsing.com/es/android#download)<br>Abre el archivo y permite la instalación. Puede que Google Play Protect te avise antes.
2. **Actívalo**<br>En FSB, toca <strong>Comenzar</strong> y luego <strong>Abrir ajustes</strong>. Activa <strong>Full Self Browsing</strong>.<br>**¿Android lo bloquea?** En FSB, abre <strong>Información de la aplicación</strong>, toca <strong>⋮</strong> y elige <strong>Permitir ajustes restringidos</strong>. Después vuelve a intentarlo. <a href="https://support.google.com/android/answer/12623953">Ayuda de Android</a>
3. **[Añade FSB a tu agente](#connect-your-agent)**
4. **Vincúlalos**<br>En la misma red Wi-Fi, dile a tu agente <strong>«Vincula el FSB de mi teléfono»</strong>. En FSB, toca <strong>Escanear código</strong> y luego <strong>Permitir vinculación</strong>.

<!-- android-setup:end -->

[Otras formas de instalar y vincular](android/README.es.md#put-fsb-on-your-phone)

</details>
<details>
<summary><strong>Tú decides</strong> · aprobaciones, reglas por app y Terminar</summary>

El teléfono es tuyo, así que las protecciones funcionan en el teléfono, donde un modelo engañado no puede aprobarlas.

- **Tú apruebas lo importante.** Los envíos, compras, eliminaciones, instalaciones, permisos y cambios de cuenta esperan a que toques en el teléfono.
- **Tú decides app por app.** En **Protección**, cada app está en Auto, Preguntar o Desactivado, y una app que no hayas configurado sigue el valor predeterminado que elijas. De entrada, todas las apps están en Auto salvo las de autenticación, así que pon primero tu banco, tu correo y tus mensajes en Desactivado o Preguntar si quieres dejarlos fuera. Una app en Desactivado o Preguntar aún puede mostrar sus notificaciones al agente en el panel de notificaciones.
- **Terminar.** Toca **Terminar** en la app o en su notificación, o pulsa bajar volumen tres veces seguidas. Eso acaba con la vinculación y desactiva el servicio.
- **Bloqueado significa bloqueado.** Una llamada que necesita el teléfono mientras está bloqueado se rechaza, y el agente sabe por qué. Puedes dejar que FSB active y desbloquee el teléfono para él: activa **Permitir al agente activar el teléfono** en Ajustes, que antes te pide el PIN de tu pantalla de bloqueo.

[Todas las reglas en detalle](android/docs/phone-capabilities.md#your-rules-for-each-app)

</details>

El teléfono también puede trabajar por sí solo, sin tu equipo. En los **Ajustes** de la app, activa **Activar el modo de voz continuo**, toca el botón con una onda de sonido en la notificación de FSB y di lo que quieres que haga. Mientras la voz está activa, lo que dices y el contenido de las pantallas en las que trabaja FSB se envían a OpenRouter: durante la prueba gratuita, a través del servidor de FSB, y con tu propia clave, directamente desde el teléfono.

[La guía completa de FSB for Android](android/README.es.md) · [Cómo funciona la voz](android/README.es.md#voice)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## Arquitectura

Tu agente elige la acción. El servidor MCP local la envía a la extensión FSB de tu navegador. El worker en segundo plano de la extensión envía las operaciones de página al script de contenido de la pestaña de la tarea. En un teléfono Android vinculado, al que el servidor llega por Wi-Fi o por el cable, el servicio de accesibilidad de FSB convierte la pantalla en texto o hace el gesto. El texto de la página, los enlaces y los resultados de las acciones vuelven a la misma conversación.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: Cómo conecta FSB tu agente con tu navegador y tu teléfono
    accDescr: Tu agente de IA llama al fsb-mcp-server local por stdio o Streamable HTTP. El servidor llega al worker en segundo plano de la extensión por un WebSocket en localhost. El worker envía las operaciones de página al script de contenido de la pestaña de la tarea, donde ya tienes tus sesiones iniciadas. El mismo servidor llega a la app FSB de un teléfono Android por Wi-Fi cifrado o por el cable USB, y el servicio de accesibilidad de la app lee y actúa en la app que está en pantalla.
    subgraph Agent["Tu agente de IA"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · cualquier cliente MCP"]
    end
    subgraph Phone["Tu teléfono Android"]
        App["FSB for Android<br/>servicio de accesibilidad"]
        Screen["La app en pantalla<br/>tus apps con sesión iniciada"]
        App <--> Screen
    end
    subgraph Computer["Tu equipo"]
        Server["fsb-mcp-server<br/>servidor MCP local"]
        subgraph Browser["Tu navegador"]
            Worker["Extensión FSB<br/>worker en segundo plano"]
            Script["Script de contenido"]
            Page["Pestaña de la tarea<br/>tus sitios con sesión iniciada"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio o Streamable HTTP"| Server
    Server <-->|"WebSocket en localhost"| Worker
    Server <-->|"Wi-Fi o USB"| App
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker,App fsb
```

[La arquitectura del puente en detalle](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>Dentro de la extensión</strong> · worker en segundo plano, scripts de página y proveedores de modelos</summary>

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

La barra en la página y el panel de control se comunican con el mismo worker. Las llamadas MCP directas usan el modelo de tu cliente. Para una tarea completa, `run_task` pide al proveedor configurado en la extensión que la planifique y la ejecute. En Chrome, el icono de la barra de herramientas abre una barra en la página para el piloto automático integrado, que funciona con un bucle de agente reescrito ([decisión 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)); está incluido desde la versión 1.1.0, y la versión 1.0.0 funciona solo con MCP en Chrome. Safari tiene la misma barra, con un proveedor de API como motor ([decisión 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)); `run_task` no está disponible allí. En Safari, `upload_file` todavía no está disponible y devuelve `no_granted_folders`, así que pide al usuario que adjunte el archivo o usa `drop_file` para contenido de texto ([limitación conocida](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). El panel de control mantiene disponibles el historial de sesiones, la memoria y el gráfico de sitios probados entre ejecuciones. [Guía de la extensión](extension/README.md)

</details>
<details>
<summary><strong>Seguir una llamada a través del puente</strong> · transportes, perfiles y pestañas</summary>

Un cliente stdio inicia `fsb-mcp-server` como proceso local. Un cliente Streamable HTTP accede al endpoint `/mcp` del servicio local. La extensión se conecta al puente WebSocket. `open_tab` devuelve el ID de pestaña para las lecturas y acciones posteriores, de modo que distintos agentes pueden trabajar en sus propias pestañas. En las versiones con enrutamiento de navegadores, `list_browsers` permite a un agente elegir un perfil conectado antes de abrir su pestaña.

Ejecuta `npx -y fsb-mcp-server@latest doctor` para ver qué navegador está conectado o `npx -y fsb-mcp-server@latest status --watch` para seguir las conexiones en directo. [Transportes y diagnóstico](mcp/docs/runtime.md) · [Propiedad de navegadores y pestañas](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Compatibilidad entre versiones](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## Comparativa

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Tasas de éxito en Online-Mind2Web. La barra naranja marca a FSB. Abre el informe para ver los resultados de las tareas y el método de revisión." width="100%">
  </picture>
</a>

<details>
<summary><strong>Comparar las puntuaciones en una tabla</strong></summary>

<!-- benchmark-table:start -->

FSB completó **277 de 300 tareas (92,3 %)** en la ejecución revisada por IA. Las demás puntuaciones proceden de la clasificación publicada.

| Agente | Tasa media de éxito |
| --- | ---: |
| Hark | 97,7 % |
| Navigator (n1.5) | 97,3 % |
| ACT-2 | 92,7 % |
| **FSB** | **92,3 %** |
| Navigator (n1-preview) | 78,7 % |
| Google Computer Use | 69,0 % |
| Operator | 61,3 % |
| ACT-1 (Aug 2025) | 57,3 % |
| Claude Computer Use | 56,3 % |
| ACT-1 (Jul 2025) | 45,7 % |

<!-- benchmark-table:end -->

</details>

[Lee cómo se puntuaron las tareas del navegador](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Guía y resultados de la comparativa](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## Del blog

<!-- blog-posts:start -->

- **[FSB tiene licencia MIT](https://full-selfbrowsing.com/es/blog/fsb-is-mit)**<br>La extensión de Chrome, el servidor MCP y este sitio vuelven a publicarse con licencia MIT. Descubre qué puedes hacer con el código y cómo actualizar referencias antiguas.
- **[Conecta Claude Code al Chrome que ya usas](https://full-selfbrowsing.com/es/blog/claude-code-real-chrome)**<br>Conecta Claude Code al perfil de Chrome que ya usas. Instala FSB, registra el servidor MCP para el navegador y prueba tu primer flujo de trabajo con sesión iniciada.
- **[Qué aprendió un investigador independiente de los comprobantes de acción de FSB](https://full-selfbrowsing.com/es/blog/action-receipts)**<br>El informe de cambios de FSB inspiró los comprobantes de acción de Gregory Shevchenko. Su experimento controlado con un servidor MCP para el navegador muestra cómo una salida estable puede ayudar a aprovechar la caché de prompts.
- **[Webwright y el valor de las sesiones reales](https://full-selfbrowsing.com/es/blog/webwright-real-sessions)**<br>Webwright, de Microsoft, convierte las tareas de navegación en scripts reutilizables. FSB conecta un cliente MCP al perfil de Chrome que ya usas. Cada enfoque conserva un tipo de estado distinto.
- **[Por qué FSB funciona dentro de tu Chrome](https://full-selfbrowsing.com/es/blog/why-fsb-runs-in-chrome)**<br>FSB funciona mediante una extensión de Chrome en el perfil que ya usas. Compárala con los navegadores sin interfaz gráfica y la conexión por CDP, y descubre para qué sirve cada permiso.
- **[Grok Bot comparó FSB con su propio navegador](https://full-selfbrowsing.com/es/blog/grok-bot-benchmark)**<br>Grok Bot comparó FSB con su navegador de capturas de pantalla en las mismas tareas. El resumen incluye los resultados globales, por categoría y de algunas tareas, junto con las limitaciones.

<!-- blog-posts:end -->

[Todos los artículos](https://full-selfbrowsing.com/es/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## Guías

- **Trabaja en un navegador.** Descubre las [capacidades de las aplicaciones](mcp/docs/browser-tools.md#capabilities-2), los [recursos MCP](mcp/docs/browser-tools.md#resources-and-prompts), la [bóveda](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) y la [reproducción de sesiones](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Trabaja en un teléfono.** [FSB for Android](android/README.es.md) · [Instalar, vincular y resolver problemas](android/docs/android-distribution.md) · [Bóveda, ajustes, reproducción y reglas](android/docs/phone-capabilities.md)
- **Míralo.** [Capturas de pantalla a tamaño completo](docs/assets/screenshots/) · [Tráiler de la demo](https://www.youtube.com/watch?v=osNHSquClo0) · [Estadísticas de uso en directo](https://full-selfbrowsing.com/es/stats)
- **Crea con FSB.** [Agent Skill](skills/fsb/USAGE.md) · [Índice de la documentación](docs/README.md) · [Cómo contribuir](CONTRIBUTING.md) · [Notas de versión](CHANGELOG.md) · [Licencia MIT](LICENSE)

---

**Únete a la comunidad:** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB no está afiliado a KeePassXC ni a KeePass.

The Android robot is reproduced or modified from work created and shared by Google and used according to terms described in the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).
