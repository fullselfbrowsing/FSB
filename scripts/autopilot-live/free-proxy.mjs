#!/usr/bin/env node

// A local stand-in for https://openrouter.ai/api/v1 that forwards only free
// models, unless paid ones are named with --allow-paid. The live autopilot runs
// (stages 2 and 3 of the harness rewrite) point a throwaway copy of the
// extension at it, so:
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
//
// Paid models, only on the account owner's say-so:
//
//   --allow-paid nvidia/nemotron-3.5-lightning --max-usd 4 [--provider-order coreweave/bf16]
//
// - --allow-paid lists the paid model ids that may pass. Each must be in
//   OpenRouter's model list with a price. --max-usd is then required: once
//   the paid calls since this proxy started cost that much, it refuses more.
// - Paid calls are not paced and do not count toward the free daily cap.
// - --provider-order is the one routing field the proxy itself adds, to paid
//   calls only: { order, allow_fallbacks: true }. A request that names its own
//   routing is still refused. Each call's log line names the provider that
//   served it.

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

// The listed prices of the paid models --allow-paid names, in US dollars per
// token. Throws for an id that is not listed or that is free.
export async function loadPaidModels(ids, fetchImpl = fetch) {
  const paid = new Map();
  if (!ids.length) return paid;
  const response = await fetchImpl(UPSTREAM + '/models');
  if (!response.ok) throw new Error('model list: HTTP ' + response.status);
  const { data } = await response.json();
  for (const id of ids) {
    const model = (data || []).find((m) => m && m.id === id);
    if (!model) throw new Error('--allow-paid: not in the model list: ' + id);
    const pricing = model.pricing || {};
    const price = { prompt: Number(pricing.prompt) || 0, completion: Number(pricing.completion) || 0, cacheRead: Number(pricing.input_cache_read) || 0 };
    if (id.endsWith(':free') || (price.prompt === 0 && price.completion === 0)) throw new Error('--allow-paid: a free model: ' + id);
    paid.set(id, price);
  }
  return paid;
}

// What a call cost: OpenRouter's own figure, else one worked out from the listed prices.
export function callCost(usage, price) {
  if (!usage) return 0;
  if (typeof usage.cost === 'number') return usage.cost;
  if (!price) return 0;
  const cached = Number(usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens) || 0;
  return ((Number(usage.prompt_tokens) || 0) - cached) * price.prompt + cached * price.cacheRead + (Number(usage.completion_tokens) || 0) * price.completion;
}

// Why a chat request must not be forwarded, or null when it may be.
export function refusal(body, freeModels, paidModels = new Map()) {
  if (!body || typeof body !== 'object') return 'the body is not JSON';
  if (typeof body.model !== 'string' || !(freeModels.has(body.model) || paidModels.has(body.model))) return 'not a free model: ' + String(body.model);
  if (body.models !== undefined) return 'fallback models are not allowed';
  if (body.provider !== undefined || body.route !== undefined) return 'provider routing is not allowed';
  return null;
}

function usageFromSse(text) {
  let usage = null;
  let finish = null;
  let provider = null;
  for (const line of text.split('\n')) {
    if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;
    try {
      const event = JSON.parse(line.slice(6));
      if (event.usage) usage = event.usage;
      if (event.provider) provider = event.provider;
      const reason = event.choices?.[0]?.finish_reason;
      if (reason) finish = reason;
    } catch (_error) { /* a partial line */ }
  }
  return { usage, finish, provider };
}

async function main() {
  const keyFile = expandHome(arg('key-file', '~/.config/fsb-harness/openrouter.key'));
  const logDir = resolve(arg('log-dir', '.context/live/proxy'));
  const perMinute = Number(arg('per-minute', 16));
  const dailyCap = Number(arg('daily-cap', 950));
  const allowPaid = arg('allow-paid', '') ? arg('allow-paid', '').split(',').map((id) => id.trim()).filter(Boolean) : [];
  const maxUsd = Number(arg('max-usd', NaN));
  if (allowPaid.length && !(maxUsd > 0)) throw new Error('--allow-paid needs --max-usd <dollars>');
  const providerOrder = arg('provider-order', '') ? arg('provider-order', '').split(',').map((p) => p.trim()).filter(Boolean) : [];
  const key = readFileSync(keyFile, 'utf8').trim();
  if (!key) throw new Error('empty key file');
  mkdirSync(join(logDir, 'bodies'), { recursive: true });
  const callLog = join(logDir, 'calls.jsonl');
  const countFile = join(logDir, 'daily-count.json');

  const freeModels = await loadFreeModels();
  writeFileSync(join(logDir, 'free-models.json'), JSON.stringify(Object.fromEntries(freeModels), null, 1));
  const paidModels = await loadPaidModels(allowPaid);
  let spentUsd = 0;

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
      res.end(JSON.stringify({ run: runTag, today: readCount(), dailyCap, freeModels: freeModels.size,
        paidModels: [...paidModels.keys()], spentUsd, maxUsd: paidModels.size ? maxUsd : null, providerOrder }));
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
    const why = refusal(body, freeModels, paidModels);
    if (why) {
      log({ id, blocked: why, model: body && body.model });
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'free-proxy refused the request: ' + why, code: 403 } }));
      return;
    }
    const paid = paidModels.has(body.model);
    if (paid && spentUsd >= maxUsd) {
      log({ id, blocked: 'spend cap', model: body.model, spentUsd });
      res.writeHead(402, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'free-proxy: the paid spend cap (--max-usd) is used up', code: 402 } }));
      return;
    }
    if (!paid && readCount() >= dailyCap) {
      log({ id, blocked: 'daily cap', model: body.model });
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'free-proxy: the daily free request budget is used up', code: 429 } }));
      return;
    }
    writeFileSync(join(logDir, 'bodies', `${String(id).padStart(5, '0')}-request.json.gz`), gzipSync(raw));
    const forward = paid && providerOrder.length
      ? Buffer.from(JSON.stringify(Object.assign({}, body, { provider: { order: providerOrder, allow_fallbacks: true } })))
      : raw;

    const started = Date.now();
    let upstream = null;
    let retries = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      if (!paid) {
        await pace();
        bumpCount();
      }
      upstream = await fetch(UPSTREAM + '/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + key,
          'http-referer': 'https://full-selfbrowsing.com',
          'x-title': 'FSB autopilot harness test'
        },
        body: forward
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
    let provider = null;
    let error = null;
    if (body.stream) ({ usage, finish, provider } = usageFromSse(text));
    else {
      try {
        const parsed = JSON.parse(text);
        usage = parsed.usage || null;
        finish = parsed.choices?.[0]?.finish_reason || null;
        provider = parsed.provider || null;
        error = parsed.error ? (parsed.error.message || JSON.stringify(parsed.error)).slice(0, 300) : null;
      } catch (_error) { error = text.slice(0, 300); }
    }
    const cost = paid ? callCost(usage, paidModels.get(body.model)) : 0;
    spentUsd += cost;
    log({
      id, model: body.model, provider, paid, cost, status: upstream.status, retries, ms: Date.now() - started,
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
    console.log(JSON.stringify({ ready: true, port: address.port, freeModels: freeModels.size, today: readCount(),
      paidModels: [...paidModels.keys()], maxUsd: paidModels.size ? maxUsd : null, providerOrder }));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => { console.error(error); process.exit(1); });
}
