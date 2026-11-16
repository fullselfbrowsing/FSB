#!/usr/bin/env node

// Live check: does a provider serve an agent-loop-shaped request sequence from
// its prompt cache?
//
// Opt-in and key-gated. It runs only for providers whose key is in the
// environment and exits 0 with a skip notice when none is set:
//
//   XAI_API_KEY  OPENAI_API_KEY  ANTHROPIC_API_KEY  GEMINI_API_KEY  OPENROUTER_API_KEY
//
// Optional: FSB_CACHE_CHECK_MODEL_<PROVIDER> (for example FSB_CACHE_CHECK_MODEL_XAI)
// picks the model. The defaults are the extension's shipped model lists.
//   --dry-run   build the requests and print their sizes without sending
//   --steps N   number of requests per provider (default 4)
//
// Each provider gets one sequence that grows the way a run does: the same tools
// and system prompt every time, the task as the first user message, then one
// more tool call and tool result per request. Every request extends the one
// before it, so a prefix cache should cover all but the newest step. The
// requests are real and are billed to the key's account; the content is
// synthetic.
//
// Not part of `npm test`. Run with `npm run test:provider-cache:live`.

import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const quiet = (load) => { const log = console.log; console.log = () => {}; try { return load(); } finally { console.log = log; } };
const { buildSystemPrompt, getPublicTools } = quiet(() => require('../extension/ai/agent-loop.js'));
const { formatToolsForProvider } = require('../extension/ai/tool-use-adapter.js');
const { normalizeProviderChatRequest } = require('../extension/ai/universal-provider.js');
const { FALLBACK_MODELS } = require('../extension/ai/model-discovery.js');

const OUTPUT_CAP = 4096;
const TASK = 'This is a cache check, not a real task. Reply with the single word OK and do not call any tool.';
const PAGE = 'https://example.com/';

// Endpoints and headers mirror computeUrl and computeHeaders in
// extension/offscreen/lattice-host.js, which is what the extension sends.
const PROVIDERS = [
  { key: 'xai', env: 'XAI_API_KEY', wire: 'chat', url: () => 'https://api.x.ai/v1/chat/completions', headers: (k) => ({ Authorization: 'Bearer ' + k }) },
  { key: 'openai', env: 'OPENAI_API_KEY', wire: 'chat', url: () => 'https://api.openai.com/v1/chat/completions', headers: (k) => ({ Authorization: 'Bearer ' + k }) },
  { key: 'anthropic', env: 'ANTHROPIC_API_KEY', wire: 'anthropic', model: 'claude-opus-5-5', url: () => 'https://api.anthropic.com/v1/messages', headers: (k) => ({ 'x-api-key': k, 'anthropic-version': '2023-06-01' }) },
  { key: 'gemini', env: 'GEMINI_API_KEY', wire: 'gemini', url: (m, k) => 'https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + encodeURIComponent(k), headers: () => ({}) },
  { key: 'openrouter', env: 'OPENROUTER_API_KEY', wire: 'chat', url: () => 'https://openrouter.ai/api/v1/chat/completions', headers: (k) => ({ Authorization: 'Bearer ' + k }) }
];

function modelFor(provider) {
  const override = process.env['FSB_CACHE_CHECK_MODEL_' + provider.key.toUpperCase()];
  if (override) return override;
  if (provider.model) return provider.model;
  const shipped = FALLBACK_MODELS[provider.key] || [];
  return shipped.length ? shipped[0].id : null;
}

function pageText(step) {
  const line = 'Row ' + step + ': item ' + (step * 7919) + ' is listed at ' + (step * 13 + 5) + ' dollars with ' + (step * 3 + 1) + ' reviews. ';
  return 'Page ' + step + ' of the results. ' + line.repeat(14);
}

// The body for request number `count` (1-based): `count - 1` finished steps.
// history 'tools' replays each step as a tool call and result; 'text' replays
// it as plain turns, for providers that refuse a synthetic tool call.
export function buildRequest(provider, model, count, history = 'tools') {
  const system = buildSystemPrompt(TASK, PAGE);
  const tools = formatToolsForProvider(getPublicTools(), provider.key);
  const steps = Array.from({ length: count - 1 }, (_, i) => i + 1);
  if (provider.wire === 'anthropic') {
    const messages = [{ role: 'user', content: [{ type: 'text', text: TASK }] }];
    for (const n of steps) {
      if (history === 'tools') {
        messages.push({ role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_check_' + n, name: 'read_page', input: {} }] });
        messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_check_' + n, content: pageText(n) }] });
      } else {
        messages.push({ role: 'assistant', content: [{ type: 'text', text: 'Reading page ' + n + '.' }] });
        messages.push({ role: 'user', content: [{ type: 'text', text: pageText(n) }] });
      }
    }
    // Three cache marks: the tool list, the system prompt, and the newest block,
    // so each request can read everything the previous one wrote.
    const last = messages[messages.length - 1].content;
    last[last.length - 1] = { ...last[last.length - 1], cache_control: { type: 'ephemeral' } };
    return {
      model, max_tokens: OUTPUT_CAP,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      tools: tools.map((tool, i) => (i === tools.length - 1 ? { ...tool, cache_control: { type: 'ephemeral' } } : tool)),
      messages
    };
  }
  if (provider.wire === 'gemini') {
    const contents = [{ role: 'user', parts: [{ text: TASK }] }];
    for (const n of steps) {
      if (history === 'tools') {
        contents.push({ role: 'model', parts: [{ functionCall: { name: 'read_page', args: {} } }] });
        contents.push({ role: 'user', parts: [{ functionResponse: { name: 'read_page', response: { result: pageText(n) } } }] });
      } else {
        contents.push({ role: 'model', parts: [{ text: 'Reading page ' + n + '.' }] });
        contents.push({ role: 'user', parts: [{ text: pageText(n) }] });
      }
    }
    return { contents, tools, systemInstruction: { parts: [{ text: system }] }, generationConfig: { temperature: 0, maxOutputTokens: OUTPUT_CAP } };
  }
  const messages = [{ role: 'system', content: system }, { role: 'user', content: TASK }];
  for (const n of steps) {
    if (history === 'tools') {
      messages.push({ role: 'assistant', content: null, tool_calls: [{ id: 'call_check_' + n, type: 'function', function: { name: 'read_page', arguments: '{}' } }] });
      messages.push({ role: 'tool', tool_call_id: 'call_check_' + n, name: 'read_page', content: pageText(n) });
    } else {
      messages.push({ role: 'assistant', content: 'Reading page ' + n + '.' });
      messages.push({ role: 'user', content: pageText(n) });
    }
  }
  return normalizeProviderChatRequest(provider.key, model, { model, messages, tools, temperature: 0, max_tokens: OUTPUT_CAP });
}

// Input, cached and output tokens from one response. `cached` is null when the
// provider reports no cache field at all.
export function readUsage(wire, response) {
  if (wire === 'anthropic') {
    const u = response.usage || {};
    const read = u.cache_read_input_tokens || 0;
    const written = u.cache_creation_input_tokens || 0;
    return { input: (u.input_tokens || 0) + read + written, cached: read, written, output: u.output_tokens || 0 };
  }
  if (wire === 'gemini') {
    const u = response.usageMetadata || {};
    return { input: u.promptTokenCount || 0, cached: 'cachedContentTokenCount' in u ? u.cachedContentTokenCount : null, written: null, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
  }
  const u = response.usage || {};
  const details = u.prompt_tokens_details || {};
  const cached = 'cached_tokens' in details ? details.cached_tokens : ('cached_tokens' in u ? u.cached_tokens : ('cache_read_input_tokens' in u ? u.cache_read_input_tokens : null));
  return { input: u.prompt_tokens || 0, cached, written: null, output: u.completion_tokens || 0 };
}

async function send(provider, model, key, body) {
  const started = Date.now();
  const response = await fetch(provider.url(model, key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...provider.headers(key) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180000)
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error('HTTP ' + response.status + ': ' + text.slice(0, 300).replace(/\s+/g, ' '));
    error.status = response.status;
    throw error;
  }
  return { json: JSON.parse(text), ms: Date.now() - started };
}

const pad = (value, width) => String(value === null || value === undefined ? 'n/a' : value).padStart(width);

async function checkProvider(provider, key, steps, dryRun) {
  const model = modelFor(provider);
  if (!model) { console.log('\n' + provider.key + ': no model known, set FSB_CACHE_CHECK_MODEL_' + provider.key.toUpperCase()); return false; }
  console.log('\n' + provider.key + '  ' + model + (dryRun ? '  (dry run, nothing sent)' : ''));
  console.log('  step   input  cached  written  output      ms');
  for (const history of ['tools', 'text']) {
    const rows = [];
    try {
      for (let count = 1; count <= steps; count += 1) {
        const body = buildRequest(provider, model, count, history);
        if (dryRun) {
          console.log('  ' + pad(count, 4) + '  ' + pad(Math.round(JSON.stringify(body).length / 4), 6) + ' estimated input tokens, ' + JSON.stringify(body).length + ' bytes');
          continue;
        }
        const { json, ms } = await send(provider, model, key, body);
        const usage = readUsage(provider.wire, json);
        rows.push(usage);
        console.log('  ' + pad(count, 4) + '  ' + pad(usage.input, 6) + '  ' + pad(usage.cached, 6) + '  ' + pad(usage.written, 7) + '  ' + pad(usage.output, 6) + '  ' + pad(ms, 6));
        await new Promise((done) => setTimeout(done, 1000));
      }
    } catch (error) {
      if (history === 'tools' && error.status === 400) {
        console.log('  tool-call history was rejected (' + error.message + '); retrying with plain-text history');
        continue;
      }
      console.log('  failed: ' + error.message);
      return false;
    }
    if (dryRun) return true;
    const later = rows.slice(1);
    const hits = later.filter((row) => row.cached > 0).length;
    const last = rows[rows.length - 1];
    if (later.every((row) => row.cached === null)) console.log('  verdict: the provider reports no cached-token field');
    else if (hits === 0) console.log('  verdict: no cached tokens on any follow-up request');
    else console.log('  verdict: cached tokens on ' + hits + ' of ' + later.length + ' follow-up requests; ' + Math.round((100 * last.cached) / Math.max(1, last.input)) + '% of the last request\'s input came from cache');
    return true;
  }
  return false;
}

export async function main(argv, env) {
  const dryRun = argv.includes('--dry-run');
  const stepsAt = argv.indexOf('--steps');
  const steps = stepsAt >= 0 ? Math.max(2, Number.parseInt(argv[stepsAt + 1], 10) || 4) : 4;
  const chosen = PROVIDERS.filter((provider) => dryRun || (env[provider.env] || '').trim());
  if (chosen.length === 0) {
    console.log('No provider key set (' + PROVIDERS.map((p) => p.env).join(', ') + '). Skipping the live provider cache check.');
    return 0;
  }
  console.log('Provider cache check: ' + steps + ' requests per provider, run ' + randomUUID().slice(0, 8));
  let failed = 0;
  for (const provider of chosen) {
    if (!(await checkProvider(provider, (env[provider.env] || '').trim(), steps, dryRun))) failed += 1;
  }
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
