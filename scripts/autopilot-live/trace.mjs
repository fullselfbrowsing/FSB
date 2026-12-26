#!/usr/bin/env node

// Prints what one run said to the model and what it got back, from the bodies
// free-proxy.mjs saved: each assistant turn's text and calls, and each tool
// result (clipped). The last request of a run holds the whole history; its
// response is the final turn.
//
//   node scripts/autopilot-live/trace.mjs <run tag> [--log-dir .context/live/proxy] [--chars 300]

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

function arg(name, fallback) {
  const at = process.argv.indexOf('--' + name);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

const tag = process.argv[2];
if (!tag || tag.startsWith('--')) { console.error('usage: trace.mjs <run tag>'); process.exit(1); }
const dir = resolve(arg('log-dir', '.context/live/proxy'));
const chars = Number(arg('chars', 300));
const clip = (text) => { const s = String(text || '').replace(/\s+/g, ' ').trim(); return s.length > chars ? s.slice(0, chars) + ' [...]' : s; };

// A tag is "<batch>/<run tag>", or a bare run tag. The calls of one run sit
// together in the log, so when a bare tag ran in several batches only the
// latest stretch of it counts.
const matches = (run) => run === tag || String(run || '').endsWith('/' + tag);
const stretches = [];
for (const entry of readFileSync(join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) {
  if (!matches(entry.run)) continue;
  const open = stretches[stretches.length - 1];
  if (open && open.run === entry.run && entry.id === open.next) { open.calls.push(entry); open.next = entry.id + 1; }
  else stretches.push({ run: entry.run, next: entry.id + 1, calls: [entry] });
}
const calls = (stretches.length ? stretches[stretches.length - 1].calls : []).filter((c) => !c.blocked);
const loopCalls = calls.filter((c) => (c.tools || 0) > 0);
if (!loopCalls.length) { console.error('no loop calls for ' + tag); process.exit(1); }
const read = (id, kind) => {
  const file = join(dir, 'bodies', `${String(id).padStart(5, '0')}-${kind}`);
  return existsSync(file) ? gunzipSync(readFileSync(file)).toString('utf8') : null;
};
const last = loopCalls[loopCalls.length - 1];
const body = JSON.parse(read(last.id, 'request.json.gz'));
console.log(`${tag}: ${loopCalls.length} loop calls, ${calls.length - loopCalls.length} side calls, ${body.tools.length} tools`);
for (const m of body.messages) {
  if (m.role === 'system') continue;
  const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
  if (m.role === 'assistant') {
    const calls = (m.tool_calls || []).map((c) => `${c.function.name}(${clip(c.function.arguments)})`).join(', ');
    console.log(`  A: ${clip(content)}${calls ? ' -> ' + calls : ''}${m.reasoning ? ' [reasoning kept]' : ''}`);
  } else if (m.role === 'tool') {
    console.log(`  R: ${clip(content)}`);
  } else {
    console.log(`  ${m.role === 'user' ? 'U' : m.role}: ${clip(content)}`);
  }
}
const response = read(last.id, 'response.txt.gz');
if (response) {
  let final = null;
  try { final = JSON.parse(response); } catch (_error) { /* a stream */ }
  const message = final && final.choices && final.choices[0] && final.choices[0].message;
  if (message) {
    const calls = (message.tool_calls || []).map((c) => `${c.function.name}(${clip(c.function.arguments)})`).join(', ');
    console.log(`  A (final): ${clip(message.content)}${calls ? ' -> ' + calls : ''}`);
  } else {
    console.log('  final response: ' + clip(response));
  }
}
