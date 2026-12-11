#!/usr/bin/env node

// A local stand-in for https://openrouter.ai/api/v1 that forwards only free
// models. The live autopilot runs (stages 2 and 3 of the harness rewrite)
// point a throwaway copy of the extension at it, so:
//
// - the real key stays in this process: the extension holds a dummy key and
//   the proxy swaps in the one read from --key-file;
// - a request for any model that is not free (an id ending in ":free" whose
//   listed prompt and completion prices are both zero) is refused with a 403
//   and never reaches OpenRouter, and so is one that names fallback models
//   or provider routing;
// - requests are paced under the free tier's per-minute limit, a 429 from
//   OpenRouter is retried after a wait, and a daily count stops sending once
//   the free allowance is nearly used;
// - every call is logged as one JSON line (model, sizes, status, usage, time)
//   with the run tag the driver sets through POST /__run.
//
// Not part of `npm test`. Used by scripts/autopilot-live/run.mjs.
//
//   node scripts/autopilot-live/free-proxy.mjs --key-file ~/.config/fsb-harness/openrouter.key \
//     --log-dir .context/live/proxy [--port 0] [--per-minute 16] [--daily-cap 950]

import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const UPSTREAM = 'https://openrouter.ai/api/v1';

function arg(name, fallback) {
  const at = process.argv.indexOf('--' + name);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

function expandHome(path) {
  return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
}

export async function loadFreeModels(fetchImpl = fetch) {
  const response = await fetchImpl(UPSTREAM + '/models');
  if (!response.ok) throw new Error('model list: HTTP ' + response.status);
  const { data } = await response.json();
  const free = new Map();
  for (const model of data || []) {
    const pricing = model.pricing || {};
    if (typeof model.id === 'string' && model.id.endsWith(':free')
        && Number(pricing.prompt) === 0 && Number(pricing.completion) === 0
        && (pricing.request === undefined || Number(pricing.request) === 0)) {
      free.set(model.id, {
        context: model.context_length || null,
        tools: Array.isArray(model.supported_parameters) && model.supported_parameters.includes('tools'),
        images: Array.isArray(model.architecture?.input_modalities) && model.architecture.input_modalities.includes('image')
      });
    }
  }
  return free;
}

// Why a chat request must not be forwarded, or null when it may be.
export function refusal(body, freeModels) {
  if (!body || typeof body !== 'object') return 'the body is not JSON';
  if (typeof body.model !== 'string' || !freeModels.has(body.model)) return 'not a free model: ' + String(body.model);
  if (body.models !== undefined) return 'fallback models are not allowed';
  if (body.provider !== undefined || body.route !== undefined) return 'provider routing is not allowed';
  return null;
}

function usageFromSse(text) {
  let usage = null;
  let finish = null;
  for (const line of text.split('\n')) {
    if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;
    try {
      const event = JSON.parse(line.slice(6));
      if (event.usage) usage = event.usage;
      const reason = event.choices?.[0]?.finish_reason;
      if (reason) finish = reason;
    } catch (_error) { /* a partial line */ }
  }
  return { usage, finish };
}

async function main() {
  const keyFile = expandHome(arg('key-file', '~/.config/fsb-harness/openrouter.key'));
  const logDir = resolve(arg('log-dir', '.context/live/proxy'));
  const perMinute = Number(arg('per-minute', 16));
  const dailyCap = Number(arg('daily-cap', 950));
  const key = readFileSync(keyFile, 'utf8').trim();
  if (!key) throw new Error('empty key file');
  mkdirSync(join(logDir, 'bodies'), { recursive: true });
  const callLog = join(logDir, 'calls.jsonl');
  const countFile = join(logDir, 'daily-count.json');

  const freeModels = await loadFreeModels();
  writeFileSync(join(logDir, 'free-models.json'), JSON.stringify(Object.fromEntries(freeModels), null, 1));

  let runTag = null;
  let seq = 0;
  const sentAt = [];
  const today = () => new Date().toISOString().slice(0, 10);
  const readCount = () => {
    try {
      const saved = JSON.parse(readFileSync(countFile, 'utf8'));
      return saved.day === today() ? saved.count : 0;
    } catch (_error) { return 0; }
  };
  const bumpCount = () => writeFileSync(countFile, JSON.stringify({ day: today(), count: readCount() + 1 }));

  async function pace() {
    for (;;) {
      const now = Date.now();
      while (sentAt.length && now - sentAt[0] > 60000) sentAt.shift();
      if (sentAt.length < perMinute) { sentAt.push(now); return; }
      await new Promise((r) => setTimeout(r, 60000 - (now - sentAt[0]) + 50));
    }
  }

  const log = (entry) => appendFileSync(callLog, JSON.stringify({ at: new Date().toISOString(), run: runTag, ...entry }) + '\n');

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const path = req.url.replace(/^\/api\/v1/, '');

    if (req.method === 'POST' && req.url === '/__run') {
      try { runTag = JSON.parse(raw.toString() || '{}').tag || null; } catch (_error) { runTag = null; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, run: runTag, today: readCount() }));
      return;
    }
    if (req.method === 'GET' && req.url === '/__status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ run: runTag, today: readCount(), dailyCap, freeModels: freeModels.size }));
      return;
    }
    if (req.method === 'GET' && path.startsWith('/models')) {
      const upstream = await fetch(UPSTREAM + path);
      res.writeHead(upstream.status, { 'content-type': 'application/json' });
      res.end(Buffer.from(await upstream.arrayBuffer()));
      return;
    }
    if (req.method !== 'POST' || path !== '/chat/completions') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'free-proxy serves only /chat/completions and /models' } }));
      return;
    }

    const id = ++seq;
    let body = null;
    try { body = JSON.parse(raw.toString()); } catch (_error) { body = null; }
    const why = refusal(body, freeModels);
    if (why) {
      log({ id, blocked: why, model: body && body.model });
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'free-proxy refused the request: ' + why, code: 403 } }));
      return;
    }
    if (readCount() >= dailyCap) {
      log({ id, blocked: 'daily cap', model: body.model });
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'free-proxy: the daily free request budget is used up', code: 429 } }));
      return;
    }
    writeFileSync(join(logDir, 'bodies', `${String(id).padStart(5, '0')}-request.json.gz`), gzipSync(raw));

    const started = Date.now();
    let upstream = null;
    let retries = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      await pace();
      bumpCount();
      upstream = await fetch(UPSTREAM + '/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + key,
          'http-referer': 'https://full-selfbrowsing.com',
          'x-title': 'FSB autopilot harness test'
        },
        body: raw
      }).catch((error) => ({ ok: false, status: 599, headers: new Headers(), text: async () => String(error && error.message) }));
      if (upstream.status !== 429) break;
      retries += 1;
      const wait = Math.min(60000, (Number(upstream.headers.get('retry-after')) || 0) * 1000 || 10000 * (attempt + 1));
      await new Promise((r) => setTimeout(r, wait));
    }

    const text = typeof upstream.text === 'function' ? await upstream.text() : '';
    writeFileSync(join(logDir, 'bodies', `${String(id).padStart(5, '0')}-response.txt.gz`), gzipSync(Buffer.from(text)));
    let usage = null;
    let finish = null;
    let error = null;
    if (body.stream) ({ usage, finish } = usageFromSse(text));
    else {
      try {
        const parsed = JSON.parse(text);
        usage = parsed.usage || null;
        finish = parsed.choices?.[0]?.finish_reason || null;
        error = parsed.error ? (parsed.error.message || JSON.stringify(parsed.error)).slice(0, 300) : null;
      } catch (_error) { error = text.slice(0, 300); }
    }
    log({
      id, model: body.model, status: upstream.status, retries, ms: Date.now() - started,
      messages: Array.isArray(body.messages) ? body.messages.length : null,
      tools: Array.isArray(body.tools) ? body.tools.length : 0,
      requestBytes: raw.length, stream: !!body.stream, finish, usage, error
    });
    res.writeHead(upstream.status, { 'content-type': body.stream ? 'text/event-stream' : 'application/json' });
    res.end(text);
  });

  const port = Number(arg('port', 0));
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    console.log(JSON.stringify({ ready: true, port: address.port, freeModels: freeModels.size, today: readCount() }));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => { console.error(error); process.exit(1); });
}
