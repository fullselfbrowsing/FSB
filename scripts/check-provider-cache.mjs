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
// picks the model. The default is the first model in the extension's shipped
// list for that provider; for Anthropic it is claude-opus-5-5.
//   --dry-run          build the requests and print their sizes without sending
//   --steps N          number of requests per provider (default 4, at least 3)
//   --shape next|legacy   whose requests to send (default next)
//
// Each provider gets one sequence that grows the way a run does: one more tool
// call and tool result per request. The bodies come from the extension's own
// request builder, so they are what a run sends:
//   next    the next loop (ai/agent-loop-next.js): a fixed system prompt, the
//           task as the first user message, 51 tools, a cache mark on the
//           newest block for Anthropic, and from the third request on a
//           harness note after one step's tool results (see NOTE_STEP)
//   legacy  today's loop (ai/agent-loop.js): the task inside the system
//           prompt, 57 tools, and from the second request on a history that
//           opens with the assistant's turn for Anthropic and Gemini. Whether
//           those two APIs accept that is one of the things this shows. The
//           sequence stays under the old loop's 12-message window, so its
//           summary message is not part of it.
// The requests are real and are billed to the key's account; the content is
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
const Context = require('../extension/ai/loop-context.js');
const Provider = require('../extension/ai/loop-provider.js');
const Tools = require('../extension/ai/loop-tools.js');
const { FALLBACK_MODELS } = require('../extension/ai/model-discovery.js');

const OUTPUT_CAP = 4096;
// In the next shape the results of this step carry a harness note, so
// request NOTE_STEP + 1 is the first to carry it. It is a counter note (the
// one for an action repeated without effect): those travel with the tool
// results (Provider.resultMessages), in the same user turn for Anthropic, in
// a user message after the tool messages for the chat shape, and in a user
// turn of its own after the turn of function responses for Gemini, which
// makes two user turns in a row. Whether each provider accepts that is one of
// the things this shows. The notes for a moved page or a new tab are sent as
// a user message of their own instead; for Gemini and the chat shape that is
// the same wire shape, and Anthropic reads two user messages in a row as one
// turn.
export const NOTE_STEP = 2;
export const NOTE = Context.NOTES.repeats(3, '"Clicking Next page"');
const TASK = 'This is a cache check, not a real task. Reply with the single word OK and do not call any tool.';
const PAGE = 'https://example.com/';

// Endpoints and headers mirror computeUrl and computeHeaders in
// extension/offscreen/lattice-host.js, which is what the extension sends.
export const PROVIDERS = [
  { key: 'xai', env: 'XAI_API_KEY', wire: 'chat', url: () => 'https://api.x.ai/v1/chat/completions', headers: (k) => ({ Authorization: 'Bearer ' + k }) },
  { key: 'openai', env: 'OPENAI_API_KEY', wire: 'chat', url: () => 'https://api.openai.com/v1/chat/completions', headers: (k) => ({ Authorization: 'Bearer ' + k }) },
  { key: 'anthropic', env: 'ANTHROPIC_API_KEY', wire: 'anthropic', model: 'claude-opus-5-5', url: () => 'https://api.anthropic.com/v1/messages', headers: (k) => ({ 'x-api-key': k, 'anthropic-version': '2023-06-01' }) },
  { key: 'gemini', env: 'GEMINI_API_KEY', wire: 'gemini', url: (m, k) => 'https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + encodeURIComponent(k), headers: () => ({}) },
  { key: 'openrouter', env: 'OPENROUTER_API_KEY', wire: 'chat', url: () => 'https://openrouter.ai/api/v1/chat/completions', headers: (k) => ({ Authorization: 'Bearer ' + k }) }
];

export function modelFor(provider) {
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

// One finished step in the history, the way the loops store it for this wire.
// A note is sent only with tool-call history; the plain-text fallback has none.
function stepMessages(provider, n, history, note) {
  if (history === 'text') return [{ role: provider.wire === 'gemini' ? 'model' : 'assistant', ...(provider.wire === 'gemini' ? { parts: [{ text: 'Reading page ' + n + '.' }] } : { content: 'Reading page ' + n + '.' }) }, Provider.userMessage(pageText(n))];
  const id = (provider.wire === 'anthropic' ? 'toolu_check_' : 'call_check_') + n;
  let assistant = { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'read_page', arguments: '{}' } }] };
  if (provider.wire === 'anthropic') assistant = { role: 'assistant', content: [{ type: 'tool_use', id, name: 'read_page', input: {} }] };
  if (provider.wire === 'gemini') assistant = { role: 'model', parts: [{ functionCall: { name: 'read_page', args: {} } }] };
  return [assistant].concat(Provider.resultMessages(provider.key, [{ id, name: 'read_page', text: pageText(n), isError: false }], note || ''));
}

// Whether request number `count` carries the harness note.
export function carriesNote(count, history = 'tools', shape = 'next') {
  return shape === 'next' && history === 'tools' && count > NOTE_STEP;
}

// The body for request number `count` (1-based): `count - 1` finished steps.
// history 'tools' replays each step as a tool call and result; 'text' replays
// it as plain turns, for providers that refuse a synthetic tool call.
// `withNote: false` leaves the harness note out, to tell a rejected note from
// a rejected history.
export function buildRequest(provider, model, count, history = 'tools', shape = 'next', { withNote = true } = {}) {
  const noted = withNote && carriesNote(count, history, shape);
  const steps = Array.from({ length: count - 1 }, (_, i) => i + 1).reduce((all, n) => all.concat(stepMessages(provider, n, history, noted && n === NOTE_STEP ? NOTE : '')), []);
  if (shape === 'legacy') {
    const messages = [{ role: 'system', content: buildSystemPrompt(TASK, PAGE) }].concat(steps);
    return Provider.buildRequestBody(model, messages, getPublicTools(), provider.key);
  }
  const messages = [{ role: 'system', content: Context.systemPrompt({ capabilities: true }) }, Provider.userMessage(Context.firstMessage({ task: TASK, url: PAGE, title: 'Example Domain' }))].concat(steps);
  return Provider.buildRequestBody(model, messages, Tools.project({ capabilities: true }), provider.key, { outputCap: OUTPUT_CAP });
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
    // Gemini leaves the field out on a miss, so absent means zero here.
    return { input: u.promptTokenCount || 0, cached: u.cachedContentTokenCount || 0, written: null, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
  }
  const u = response.usage || {};
  const details = u.prompt_tokens_details || {};
  const cached = 'cached_tokens' in details ? details.cached_tokens : ('cached_tokens' in u ? u.cached_tokens : ('cache_read_input_tokens' in u ? u.cache_read_input_tokens : null));
  return { input: u.prompt_tokens || 0, cached, written: null, output: u.completion_tokens || 0 };
}

export async function send(provider, model, key, body) {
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

const NOTE_PLACE = { anthropic: 'in the turn of tool results', gemini: 'as a user turn of its own after the function responses', chat: 'as a user message after the tool messages' };

export async function checkProvider(provider, key, steps, dryRun, shape, { pause = 1000 } = {}) {
  const model = modelFor(provider);
  if (!model) { console.log('\n' + provider.key + ': no model known, set FSB_CACHE_CHECK_MODEL_' + provider.key.toUpperCase()); return false; }
  console.log('\n' + provider.key + '  ' + model + (dryRun ? '  (dry run, nothing sent)' : ''));
  console.log('  step   input  cached  written  output      ms');
  for (const history of ['tools', 'text']) {
    const rows = [];
    let count = 0;
    try {
      for (count = 1; count <= steps; count += 1) {
        const body = buildRequest(provider, model, count, history, shape);
        if (dryRun) {
          console.log('  ' + pad(count, 4) + '  ' + pad(Math.round(JSON.stringify(body).length / 4), 6) + ' estimated input tokens, ' + JSON.stringify(body).length + ' bytes' + (carriesNote(count, history, shape) ? ', with the harness note' : ''));
          continue;
        }
        const { json, ms } = await send(provider, model, key, body);
        const usage = readUsage(provider.wire, json);
        rows.push(usage);
        console.log('  ' + pad(count, 4) + '  ' + pad(usage.input, 6) + '  ' + pad(usage.cached, 6) + '  ' + pad(usage.written, 7) + '  ' + pad(usage.output, 6) + '  ' + pad(ms, 6));
        if (pause) await new Promise((done) => setTimeout(done, pause));
      }
    } catch (error) {
      // A rejected request that carries the note is sent again without it. If
      // that one is accepted, the note is what the provider refused, and a
      // next-loop run that adds a note would fail the same way. Only a 400 on
      // the retry as well means the history itself was refused; any other
      // failure of the retry (overload, rate limit, network) settles nothing.
      if (error.status === 400 && carriesNote(count, history, shape)) {
        let retryError = null;
        try {
          await send(provider, model, key, buildRequest(provider, model, count, history, shape, { withNote: false }));
        } catch (caught) {
          retryError = caught;
        }
        if (!retryError) {
          console.log('  verdict: request ' + count + ' was rejected with the harness note ' + NOTE_PLACE[provider.wire] + ' and accepted without it (' + error.message + ')');
          return false;
        }
        if (retryError.status !== 400) {
          console.log('  inconclusive: request ' + count + ' was rejected with the harness note (' + error.message + '), and the same request without it then failed for another reason (' + retryError.message + ')');
          return false;
        }
      }
      // Only a request that carries history can have had its history rejected.
      if (history === 'tools' && error.status === 400 && rows.length > 0) {
        console.log('  the request with tool-call history was rejected (' + error.message + '); starting again with plain-text history' + (shape === 'next' ? ', which carries no harness note' : ''));
        continue;
      }
      console.log('  failed on request ' + (rows.length + 1) + ': ' + error.message);
      return false;
    }
    if (dryRun) return true;
    if (carriesNote(steps, history, shape)) console.log('  note: requests ' + (NOTE_STEP + 1) + ' to ' + steps + ' carried a harness note ' + NOTE_PLACE[provider.wire] + ', and the provider accepted it');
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
  const steps = stepsAt >= 0 ? Math.max(NOTE_STEP + 1, Number.parseInt(argv[stepsAt + 1], 10) || 4) : 4;
  const shapeAt = argv.indexOf('--shape');
  const shape = shapeAt >= 0 ? argv[shapeAt + 1] : 'next';
  if (shape !== 'next' && shape !== 'legacy') {
    console.error('Usage: node scripts/check-provider-cache.mjs [--dry-run] [--steps N] [--shape next|legacy]');
    return 2;
  }
  const chosen = PROVIDERS.filter((provider) => dryRun || (env[provider.env] || '').trim());
  if (chosen.length === 0) {
    console.log('No provider key set (' + PROVIDERS.map((p) => p.env).join(', ') + '). Skipping the live provider cache check.');
    return 0;
  }
  console.log('Provider cache check: ' + steps + ' requests per provider, ' + shape + ' loop shape, run ' + randomUUID().slice(0, 8));
  let failed = 0;
  for (const provider of chosen) {
    if (!(await checkProvider(provider, (env[provider.env] || '').trim(), steps, dryRun, shape))) failed += 1;
  }
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
