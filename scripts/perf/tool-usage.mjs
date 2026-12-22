#!/usr/bin/env node
// Counts how FSB's MCP tools are used in Claude Code sessions on this
// computer, from the session transcripts under ~/.claude/projects. It reads
// tool names, argument names and the size of each call, never what an
// argument or a result says. npm test does not run it.
//
//   node scripts/perf/tool-usage.mjs [--since 2026-12-03] [--until 2026-12-21]
//   node scripts/perf/tool-usage.mjs --ts > table.txt
//
// Options:
//   --root <dir>     where the transcripts are (default ~/.claude/projects)
//   --since <date>   first day counted, inclusive (default 2026-12-03)
//   --until <date>   last day counted, inclusive (default 2026-12-21)
//   --ts             print the table mcp/src/compact/usage.ts keeps, not the summary
//   --json           print every count as JSON
//
// A call is a tool_use block whose name is mcp__<server>__<tool> with "fsb"
// in the server name. The same block can appear in two files when a session
// is resumed, so each is counted once, by its id. A session is a transcript
// file with at least one such call in the window.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FSB_TOOL = /^mcp__(?:plugin_)?[A-Za-z0-9_-]*fsb[A-Za-z0-9_-]*__(.+)$/u;
// Arguments every page action takes. The compact index explains them once.
const SHARED_ARGUMENTS = new Set(['tab_id', 'visual_reason', 'client', 'is_final']);
const LABEL_ARGUMENTS = ['visual_reason', 'client', 'is_final'];

function parseArgs(argv) {
  const options = {
    root: path.join(os.homedir(), '.claude', 'projects'),
    since: '2026-12-03',
    until: '2026-12-21',
    ts: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') options.root = argv[++i];
    else if (arg === '--since') options.since = argv[++i];
    else if (arg === '--until') options.until = argv[++i];
    else if (arg === '--ts') options.ts = true;
    else if (arg === '--json') options.json = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  return options;
}

function* transcripts(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* transcripts(full);
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield full;
  }
}

function inWindow(timestamp, since, until) {
  if (typeof timestamp !== 'string') return false;
  const day = timestamp.slice(0, 10);
  return day >= since && day <= until;
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function collect(options) {
  const seen = new Set();
  const sessions = new Map();
  const tools = new Map();
  let argumentCharacters = 0;
  let labelCharacters = 0;
  for (const file of transcripts(options.root)) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (!text.includes('fsb')) continue;
    for (const line of text.split('\n')) {
      if (!line.includes('"tool_use"') || !line.includes('fsb')) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (record?.type !== 'assistant' || !inWindow(record.timestamp, options.since, options.until)) continue;
      const blocks = Array.isArray(record.message?.content) ? record.message.content : [];
      for (const block of blocks) {
        if (block?.type !== 'tool_use' || typeof block.name !== 'string') continue;
        const match = FSB_TOOL.exec(block.name);
        if (!match || seen.has(block.id)) continue;
        seen.add(block.id);
        const name = match[1];
        const input = block.input && typeof block.input === 'object' ? block.input : {};
        let session = sessions.get(file);
        if (!session) sessions.set(file, session = new Map());
        session.set(name, (session.get(name) ?? 0) + 1);
        let tool = tools.get(name);
        if (!tool) tools.set(name, tool = { calls: 0, sessions: new Set(), args: new Map() });
        tool.calls += 1;
        tool.sessions.add(file);
        for (const key of Object.keys(input)) tool.args.set(key, (tool.args.get(key) ?? 0) + 1);
        const size = JSON.stringify(input).length;
        argumentCharacters += size;
        for (const key of LABEL_ARGUMENTS) {
          if (Object.hasOwn(input, key)) labelCharacters += JSON.stringify(key).length + 1 + JSON.stringify(input[key]).length + 1;
        }
      }
    }
  }
  return { sessions, tools, argumentCharacters, labelCharacters };
}

function summary(options, data) {
  const calls = [...data.tools.values()].reduce((sum, tool) => sum + tool.calls, 0);
  const ranked = [...data.tools].sort((a, b) => b[1].calls - a[1].calls);
  const top13 = ranked.slice(0, 13).reduce((sum, [, tool]) => sum + tool.calls, 0);
  const entropy = -ranked.reduce((sum, [, tool]) => {
    const share = tool.calls / calls;
    return sum + share * Math.log2(share);
  }, 0);
  const perSession = [...data.sessions.values()].map((session) => session.size);
  const lines = [
    `FSB tool use in Claude Code sessions, ${options.since} to ${options.until}`,
    '',
    `Sessions that called FSB      ${data.sessions.size}`,
    `Calls                         ${calls}`,
    `Tools ever used               ${data.tools.size}`,
    `Tools used, median session    ${median(perSession)}`,
    `Share of calls, top 13 tools  ${calls ? Math.round((top13 / calls) * 100) : 0}%`,
    `Entropy of tool choice        ${entropy.toFixed(2)} bits (behaves like ${(2 ** entropy).toFixed(0)} tools)`,
    `Argument characters on visual_reason, client, is_final  ${data.argumentCharacters ? Math.round((data.labelCharacters / data.argumentCharacters) * 100) : 0}%`,
    '',
    'tool                     calls  sessions  arguments by use',
  ];
  for (const [name, tool] of ranked) {
    const args = [...tool.args].sort((a, b) => b[1] - a[1]).map(([key, count]) => `${key} ${count}`).join(', ');
    lines.push(`${name.padEnd(24)} ${String(tool.calls).padStart(5)}  ${String(tool.sessions.size).padStart(8)}  ${args}`);
  }
  return lines.join('\n');
}

function table(options, data) {
  const ranked = [...data.tools].sort((a, b) => a[0].localeCompare(b[0]));
  const lines = [
    `// node scripts/perf/tool-usage.mjs --ts --since ${options.since} --until ${options.until}`,
    `export const USAGE_SESSIONS = ${data.sessions.size};`,
    '',
    'export const OP_USAGE: Readonly<Record<string, OpUsage>> = Object.freeze({',
  ];
  for (const [name, tool] of ranked) {
    const args = [...tool.args]
      .filter(([key]) => !SHARED_ARGUMENTS.has(key))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6)
      .map(([key]) => `'${key}'`);
    lines.push(`  ${name}: { sessions: ${tool.sessions.size}, calls: ${tool.calls}, args: [${args.join(', ')}] },`);
  }
  lines.push('});');
  return lines.join('\n');
}

const options = parseArgs(process.argv.slice(2));
const data = collect(options);
if (options.json) {
  const tools = Object.fromEntries([...data.tools].map(([name, tool]) => [name, {
    calls: tool.calls,
    sessions: tool.sessions.size,
    args: Object.fromEntries(tool.args),
  }]));
  console.log(JSON.stringify({ since: options.since, until: options.until, sessions: data.sessions.size, tools }, null, 2));
} else if (options.ts) {
  console.log(table(options, data));
} else {
  console.log(summary(options, data));
}
