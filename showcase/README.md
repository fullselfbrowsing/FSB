# FSB Showcase

`showcase/` contains the public site for [full-selfbrowsing.com](https://full-selfbrowsing.com) plus the production Express server that hosts it.

## Layout

| Path | Purpose |
|------|---------|
| `angular/` | Angular 20 app with localized, prerendered marketing and research pages. |
| `server/` | Express + better-sqlite3 backend that serves the site, telemetry ingest, public stats, and the hosted Jev gateway, plus a temporary `ws` sink for pre-retirement extensions (see below). |
| `assets/` | Images, logos, provider artwork, OpenTabs art, and Lattice artwork copied into the Angular build. `android/` holds the clips of the Android page, with a folder per language. |
| `css/`, `js/`, `*.html` | Legacy static surfaces plus shared runtime visualizations still kept beside the Angular app. |
| `dist/` | Build output, populated as `showcase/dist/showcase-angular/`. |

## Develop

```bash
cd showcase/angular
npm install
npm start
```

The dev server runs at `http://localhost:4200`.

## Build

```bash
npm --prefix showcase/angular run build
```

The Angular build prerenders the static routes and runs `scripts/build-crawler-files.mjs` first, generating:

- `/robots.txt`
- `/sitemap.xml`
- `/llms.txt`
- `/llms-full.txt`

Production assets are emitted under `showcase/dist/showcase-angular/`.

The Angular build copies the assets into the folder of every language. The Android page's clips already exist in each language, so the build leaves them out and `scripts/copy-android-clips.mjs` adds them once afterwards. To record them again after a change to the app's words, run `node scripts/build-android-clips.mjs` at the repository root.

The Angular build copies the shared graph renderer from `showcase/js/knowledge-graph.js` into `/assets`. The About page imports `showcase/js/tested-sites.json` for its prerendered counts, legend and interactive graph. Run `node scripts/build-tested-sites.mjs` at the repository root to regenerate the showcase and extension snapshots from reviewed results.

## Routes

Static prerender currently covers:

- `/` (supported agents and one-command setup)
- `/about` (the demo trailer and its watch URL)
- `/release-notes`
- `/sitemaps`
- `/privacy`
- `/support`
- `/blog`
- `/blog/fsb-is-mit`
- `/blog/claude-code-real-chrome`
- `/blog/action-receipts`
- `/blog/webwright-real-sessions`
- `/blog/why-fsb-runs-in-chrome`
- `/blog/grok-bot-benchmark`

Research product pages also prerender:

- `/lattice`
- `/concierge`
- `/phantom-stream`
- `/prometheus`

The `/stats` route is a deliberately low key stats for nerds page. It shows live GitHub activity plus FSB telemetry charts for active users, tokens, running agents, average agents per user, and popular MCP clients.

The crawler build reads `angular/scripts/llms.source.md` and `angular/scripts/llms-full.source.md`, then adds the localized page summaries.

## Deploy And Smoke

The root `Dockerfile` and `fly.toml` deploy `showcase/server/server.js` on fly.io. Pushes to `main` trigger `.github/workflows/deploy.yml`.

The production container supplies these settings.

- `PORT=3847`
- `DB_PATH=/data/fsb-data.db`
- `NODE_ENV=production`

Production should also provide `GITHUB_TOKEN` as a Fly secret. Use a
fine-grained token owned by an FSB collaborator, restricted to the FSB
repository with Metadata read and Contents read. The value is consumed only by
the server-side Stats poller and is never sent to browsers.

The FSB free trial stays off until two Fly secrets are set:
`TRIAL_ENABLED=true` and `TRIAL_API_KEY`. The key is a dedicated OpenRouter key.
Give it a credit limit that resets daily: OpenRouter then stops it even if the
server's own ceilings were wrong, and the server takes a spent limit for a pause
until the next UTC day. The website's assistant runs on the key too, so the limit
is `TRIAL_DAILY_USD_CAP` and `CONCIERGE_DAILY_USD_CAP` together.
The other `TRIAL_*` settings, with their defaults, are listed in
`server/.env.example`.

The website's assistant is off the same way, until `CONCIERGE_ENABLED=true` is set as a
Fly secret. It uses the free trial's model and key (`TRIAL_API_KEY`, whether or not the
trial is on) with a budget and limits of its own; `CONCIERGE_API_KEY` and
`CONCIERGE_MODEL` are only for giving it others. While it is off, or once
a limit is reached, the site simply shows no bar. Visitors can also talk to it, on the
trial's speech model; `CONCIERGE_SPEECH_MODEL=none` takes the microphone away. The other
`CONCIERGE_*` settings are in `server/.env.example`.

The assistant answers from an index that `npm run build` writes from the English pages
and the guides in this repository (`angular/scripts/build-concierge-index.mjs`), plus
hand-written answers in `server/src/concierge/facts.json`. A question carries only the
few passages that match it. Three commands show how it does:

```sh
npm --prefix showcase/angular run verify:concierge-index
node showcase/server/scripts/concierge-search.js "is there an iphone app"
node showcase/server/scripts/concierge-eval.js
```

The last one asks real models real questions, so it needs `TRIAL_API_KEY` in
`server/.env` and spends a few cents. Run it before changing the model.

The production container is built in two stages. The first stage builds the Angular static output. The final stage installs server dependencies, copies the Express source, copies the Angular browser output into `public/`, and creates `/data` for SQLite persistence.

## Server Responsibilities

To run the Express server locally after building the showcase, install its dependencies and start it from the repository root.

```sh
npm --prefix showcase/server ci
npm --prefix showcase/server start
```

It listens on port 3847 and creates `showcase/server/fsb-data.db` by default. Set `DB_PATH` to choose a different database. The server hosts the home page and the About page with the demo trailer. Browser tool calls travel through the MCP server on the agent’s own machine. [Local MCP connections](../mcp/docs/runtime.md)

The Express backend handles these requests.

- serving prerendered Angular assets in production, with locale routing, legacy `.html` redirects, and a localized 404
- anonymous telemetry ingest (`/api/telemetry`) with an hourly housekeeper for retention and rollups
- public aggregate stats for the `/stats` page (`/api/public-stats`), including cached GitHub stats from a server-side poller
- the hosted Jev decision gateway (`/api/jev`), off unless `JEV_ENABLED` is set and the upstream is configured
- the FSB free trial (`/api/trial`) for installs without an API key of their own: it forwards each task's model calls and each voice recording to OpenRouter on the server's key, to one chat model and one speech model, meters the cost against a random trial ID until an amount of use or a number of days is reached, and keeps no prompt, answer, audio or text; off unless `TRIAL_ENABLED` and `TRIAL_API_KEY` are set
- the website's assistant (`/api/concierge`): it answers questions from this site's own pages and turns a visitor's speech into text, both through OpenRouter, with limits per address and a spending cap, and keeps neither questions, recordings nor answers; on the free trial's models and key; off unless `CONCIERGE_ENABLED` and `TRIAL_API_KEY` are set
- SQLite persistence for all of the above

The Live Dashboard was retired after v0.9.95. Installs still on v0.9.95 or earlier keep opening its relay socket, so `server/src/ws/legacy-relay-sink.js` holds those sockets open, answers their pings, and discards everything else; `/api/auth` and `/api/pair` answer `410 Gone` (except `POST /api/auth/register`, which hands keyless old installs a throwaway key that is never stored), and `/dashboard` redirects to the home page. The sink logs an hourly count of open sockets and can be deleted once that count nears zero.

Local CI crawler smoke serves the built static output and runs the route checks against localhost:

```bash
npm run showcase:smoke
```

Production post-deploy crawler checks:

```bash
curl -A GPTBot -sI https://full-selfbrowsing.com/ | head -1
curl -A GPTBot -s  https://full-selfbrowsing.com/llms.txt | head -5
npm --prefix showcase/angular run smoke:crawler
```

The [first-task walkthrough](../mcp/README.md#try-your-first-task) reads the trailer title and watch link from the About page. English crawler sources live in `angular/scripts/llms*.source.md`. The build adds localized summaries and writes the public text files. See the [documentation index](../docs/README.md) for the rest of FSB.
