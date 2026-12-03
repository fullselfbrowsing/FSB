# Research behind FSB

FSB brings page structure, browser actions, and session evidence into one harness. These projects describe how individual parts work and where to find their implementation.

| Project | What to explore |
| --- | --- |
| [Lattice](https://full-selfbrowsing.com/lattice) | The runtime for plans, steps, and replay. The [extension adapter](../extension/ai/lattice-runtime-adapter.js) connects it to FSB. |
| [PhantomStream](https://full-selfbrowsing.com/phantom-stream) | Browser session recording and playback. See the [recording host](../extension/utils/page-recorder-host.js) and the [recording player](../extension/ui/recording-player.js). |
| [Concierge](https://full-selfbrowsing.com/concierge) | Typed app actions, live catalogs, and per-site consent. Explore FSB’s [capability router](../extension/utils/capability-router.js). |
| [Prometheus](https://full-selfbrowsing.com/prometheus) | The native-browser project, including its MCP bridge and per-agent tabs. |
| [Online-Mind2Web](../mind2web/README.md) | Evaluation methodology, results, and the benchmark harness. |

[FSB’s MCP runtime and transports](../mcp/docs/runtime.md) · [Design decisions](../design-system/README.md) · [All guides](../docs/README.md)
