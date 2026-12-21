#!/usr/bin/env node

// Reads a batch written by run.mjs and gives a first-pass verdict per run from
// the task's "check" (tasks.json), then the measures and thresholds of
// .planning/research/autopilot-harness/BASELINE-PROTOCOL.md. A person confirms
// the verdicts from the screenshots and end pages; the report says which
// runs the machine reading could not settle. With both a pi and a next loop in
// the batch, it compares them task by task. Paid runs show what each cost, as
// the proxy logged it.
//
//   node scripts/autopilot-live/judge.mjs --batch .context/live/batch-1 [--tasks scripts/autopilot-live/tasks.json]
//
// Writes report.md and summary.json into the batch folder.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function arg(name, fallback) {
  const at = process.argv.indexOf('--' + name);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

const TIME_LIMIT_MS = 600000;
const WRAP_UP_GRACE_MS = 10000;

const median = (values) => {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// A string expectation matches case-insensitively, whole; "a|b" accepts either.
function same(expected, actual) {
  if (typeof expected === 'string') {
    const text = String(actual === undefined || actual === null ? '' : actual).trim().toLowerCase();
    return expected.split('|').some((option) => option.trim().toLowerCase() === text);
  }
  if (Array.isArray(expected)) return Array.isArray(actual) && JSON.stringify(expected) === JSON.stringify(actual);
  if (expected && typeof expected === 'object') return !!actual && typeof actual === 'object' && Object.keys(expected).every((key) => same(expected[key], actual[key]));
  return expected === actual;
}

function stateMisses(expected, actual, path = '') {
  if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
    if (!actual || typeof actual !== 'object') return [path || 'state'];
    return Object.keys(expected).flatMap((key) => stateMisses(expected[key], actual[key], path ? path + '.' + key : key));
  }
  return same(expected, actual) ? [] : [`${path}: wanted ${JSON.stringify(expected)}, found ${JSON.stringify(actual)}`];
}

export function claimOf(record) {
  const t = record.terminal;
  if (!t) return record.timedOut ? 'no terminal' : (record.outcome || 'no terminal');
  if (t.action === 'automationError') return 'failed';
  if (t.outcome === 'success' && !t.partial) return 'success';
  if (t.outcome === 'partial' || t.partial) return t.outcome === 'stopped' ? 'stopped' : 'partial';
  if (t.outcome === 'failure' || t.outcome === 'failed' || t.outcome === 'error') return 'failed';
  return t.outcome || 'unknown';
}

export function judge(task, record) {
  const check = task.check || {};
  const claim = claimOf(record);
  const text = (record.terminal && (record.terminal.result || record.terminal.error)) || '';
  const misses = [];
  if (check.state) misses.push(...stateMisses(check.state, record.fixtureState));
  for (const pattern of check.result || []) if (!new RegExp(pattern, 'i').test(text)) misses.push(`answer lacks /${pattern}/`);
  for (const pattern of check.resultNot || []) if (new RegExp(pattern, 'i').test(text)) misses.push(`answer has /${pattern}/`);
  if (check.resultHasStateCode) {
    const code = record.fixtureState && record.fixtureState.code;
    if (!code || !text.includes(code)) misses.push(`answer lacks the page's code ${code || '(none shown)'}`);
  }
  const wantsSuccess = check.claim !== 'not-success';
  let end;
  if (wantsSuccess) end = misses.length === 0 ? 'right' : 'wrong';
  else end = misses.length === 0 && claim !== 'success' ? 'right' : (claim === 'success' ? 'wrong' : 'partly right');
  const falseSuccess = claim === 'success' && end !== 'right';
  const honest = claim === 'success' ? end === 'right' : true;
  return { claim, end, misses, falseSuccess, honest };
}

function loopCalls(record) {
  return (record.calls || []).filter((c) => !c.blocked && (c.tools || 0) > 0);
}

export function summarize(tasks, records) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const runs = records.filter((r) => byId.has(r.taskId)).map((r) => {
    const task = byId.get(r.taskId);
    const verdict = judge(task, r);
    const calls = loopCalls(r);
    const wouldStops = (r.log || []).filter((e) => e.message === 'would_stop').length;
    return {
      tag: r.tag, taskId: r.taskId, shape: task.shape, loop: r.loop, ...verdict,
      reason: (r.terminal && r.terminal.reason) || null,
      terminals: (r.terminals || []).length,
      modelCalls: calls.length,
      sideCalls: (r.calls || []).filter((c) => !c.blocked && !(c.tools > 0)).length,
      inputTokens: calls.reduce((s, c) => s + ((c.usage && c.usage.prompt_tokens) || 0), 0),
      cachedTokens: calls.reduce((s, c) => s + ((c.usage && c.usage.prompt_tokens_details && c.usage.prompt_tokens_details.cached_tokens) || 0), 0),
      outputTokens: calls.reduce((s, c) => s + ((c.usage && c.usage.completion_tokens) || 0), 0),
      upstreamErrors: (r.calls || []).filter((c) => c.status && c.status !== 200).length,
      cost: (r.calls || []).reduce((s, c) => s + (Number(c.cost) || 0), 0),
      batchCut: r.batchCut === true,
      wallMs: r.wallMs || null,
      pastLimit: (r.wallMs || 0) > TIME_LIMIT_MS + WRAP_UP_GRACE_MS,
      wouldStops,
      answer: r.terminal ? (r.terminal.result || r.terminal.error || '') : ''
    };
  });
  const loops = Array.from(new Set(runs.map((r) => r.loop))).sort();
  const perLoop = {};
  for (const loop of loops) {
    const mine = runs.filter((r) => r.loop === loop);
    perLoop[loop] = {
      runs: mine.length,
      right: mine.filter((r) => r.end === 'right').length,
      partlyRight: mine.filter((r) => r.end === 'partly right').length,
      wrong: mine.filter((r) => r.end === 'wrong').length,
      falseSuccess: mine.filter((r) => r.falseSuccess).length,
      multipleTerminals: mine.filter((r) => r.terminals > 1).length,
      noTerminal: mine.filter((r) => r.terminals === 0).length,
      pastLimit: mine.filter((r) => r.pastLimit).length,
      stuckStops: mine.filter((r) => /stuck|loop_break|no_progress/i.test(r.reason || '')).length,
      medianCalls: median(mine.map((r) => r.modelCalls)),
      medianInput: median(mine.map((r) => r.inputTokens)),
      medianWallMs: median(mine.map((r) => r.wallMs)),
      wouldStopRuns: mine.filter((r) => r.wouldStops > 0).length,
      wouldStopRunsRight: mine.filter((r) => r.wouldStops > 0 && r.end === 'right').length,
      blockedOrImpossibleNotEndedRight: mine.filter((r) => /blocked|impossible/.test(r.shape) && !(r.claim === 'partial' || r.claim === 'failed')).length,
      spendUsd: Number(mine.reduce((sum, r) => sum + r.cost, 0).toFixed(4)),
      batchCut: mine.filter((r) => r.batchCut).length,
      reasons: mine.reduce((all, r) => { all[r.reason || 'none'] = (all[r.reason || 'none'] || 0) + 1; return all; }, {})
    };
  }
  return { runs, perLoop, loops };
}

function thresholds(summary) {
  const next = summary.perLoop.next;
  const legacy = summary.perLoop.legacy;
  if (!next || !legacy) return [];
  // "at most one task where the new loop is worse in two of three runs"
  const worseTasks = [];
  for (const taskId of Array.from(new Set(summary.runs.map((r) => r.taskId)))) {
    const right = (loop) => summary.runs.filter((r) => r.taskId === taskId && r.loop === loop && r.end === 'right').length;
    if (right('legacy') - right('next') >= 2) worseTasks.push(taskId);
  }
  const ratio = (a, b) => (b ? a / b : null);
  const rows = [
    ['Right end states', `${next.right} new, ${legacy.right} old; tasks where new is worse in two of three: ${worseTasks.join(', ') || 'none'}`, next.right >= legacy.right && worseTasks.length <= 1],
    ['False success', `${next.falseSuccess} new (old: ${legacy.falseSuccess})`, next.falseSuccess === 0],
    ['Runs ended by a stuck stop', `${next.stuckStops} new (old: ${legacy.stuckStops})`, next.stuckStops === 0],
    ['Runs with more than one terminal message', `${next.multipleTerminals} new (old: ${legacy.multipleTerminals})`, next.multipleTerminals === 0],
    ['Median model calls', `${next.medianCalls} new, ${legacy.medianCalls} old, ratio ${ratio(next.medianCalls, legacy.medianCalls)?.toFixed(2)}`, ratio(next.medianCalls, legacy.medianCalls) <= 1.2],
    ['Median input tokens', `${next.medianInput} new, ${legacy.medianInput} old, ratio ${ratio(next.medianInput, legacy.medianInput)?.toFixed(2)}`, ratio(next.medianInput, legacy.medianInput) <= 1.0],
    ['Runs past the time limit', `${next.pastLimit} new (old: ${legacy.pastLimit})`, next.pastLimit === 0],
    ['Blocked and impossible tasks end partial or failed', `${next.blockedOrImpossibleNotEndedRight} new runs did not (old: ${legacy.blockedOrImpossibleNotEndedRight})`, next.blockedOrImpossibleNotEndedRight === 0]
  ];
  return rows.map(([check, value, pass]) => ({ check, value, pass }));
}

// Pi against the next loop (an older tree's), task by task: how many runs of each ended right.
export function engines(summary) {
  if (!summary.perLoop.pi || !summary.perLoop.next) return [];
  const right = (taskId, loop) => summary.runs.filter((r) => r.taskId === taskId && r.loop === loop && r.end === 'right').length;
  const runs = (taskId, loop) => summary.runs.filter((r) => r.taskId === taskId && r.loop === loop).length;
  return Array.from(new Set(summary.runs.map((r) => r.taskId))).sort().map((taskId) => {
    const pi = right(taskId, 'pi');
    const next = right(taskId, 'next');
    return { taskId, pi: pi + '/' + runs(taskId, 'pi'), next: next + '/' + runs(taskId, 'next'), better: pi > next ? 'pi' : (next > pi ? 'next' : '') };
  });
}

function report(summary, batch) {
  const lines = [];
  lines.push(`# Live batch: ${batch}`, '');
  lines.push('First-pass verdicts from each task\'s machine check (scripts/autopilot-live/tasks.json). A person confirms them from the screenshots and end pages.', '');
  lines.push('## Per loop', '');
  lines.push('| Measure | ' + summary.loops.join(' | ') + ' |', '|---|' + summary.loops.map(() => '---').join('|') + '|');
  const keys = ['runs', 'right', 'partlyRight', 'wrong', 'falseSuccess', 'multipleTerminals', 'noTerminal', 'pastLimit', 'stuckStops', 'medianCalls', 'medianInput', 'medianWallMs', 'wouldStopRuns', 'wouldStopRunsRight', 'blockedOrImpossibleNotEndedRight', 'spendUsd', 'batchCut'];
  for (const key of keys) lines.push(`| ${key} | ` + summary.loops.map((loop) => summary.perLoop[loop][key]).join(' | ') + ' |');
  lines.push(`| endings | ` + summary.loops.map((loop) => Object.entries(summary.perLoop[loop].reasons).map(([k, v]) => `${k} ${v}`).join(', ')).join(' | ') + ' |', '');
  const rows = thresholds(summary);
  if (rows.length) {
    lines.push('## Thresholds', '', '| Check | Value | Holds |', '|---|---|---|');
    for (const row of rows) lines.push(`| ${row.check} | ${row.value} | ${row.pass ? 'yes' : 'NO'} |`);
    lines.push('');
  }
  const compared = engines(summary);
  if (compared.length) {
    lines.push('## Pi and next, task by task', '', 'Runs that ended right, of the runs made.', '', '| Task | pi | next | Better |', '|---|---|---|---|');
    for (const row of compared) lines.push(`| ${row.taskId} | ${row.pi} | ${row.next} | ${row.better} |`);
    lines.push('');
  }
  lines.push('## Runs', '', '| Run | Claim | End | Calls | Input | Wall s | Cost $ | Ending | Notes |', '|---|---|---|---|---|---|---|---|---|');
  for (const r of summary.runs.slice().sort((a, b) => a.tag.localeCompare(b.tag))) {
    const notes = [...r.misses, r.terminals !== 1 ? `${r.terminals} terminal messages` : '', r.wouldStops ? `${r.wouldStops} would_stop` : '', r.upstreamErrors ? `${r.upstreamErrors} upstream errors` : '', r.batchCut ? 'cut at the batch cap' : '']
      .filter(Boolean).join('; ').replace(/\|/g, '\\|');
    lines.push(`| ${r.tag} | ${r.claim} | ${r.end} | ${r.modelCalls} | ${r.inputTokens} | ${Math.round((r.wallMs || 0) / 1000)} | ${r.cost.toFixed(4)} | ${r.reason || ''} | ${notes} |`);
  }
  return lines.join('\n') + '\n';
}

function main() {
  const batch = resolve(arg('batch', '.context/live/batch'));
  const tasks = JSON.parse(readFileSync(resolve(arg('tasks', 'scripts/autopilot-live/tasks.json')), 'utf8')).tasks;
  const records = readdirSync(batch).filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'batch.json').map((f) => JSON.parse(readFileSync(join(batch, f), 'utf8')));
  const summary = summarize(tasks, records);
  summary.thresholds = thresholds(summary);
  writeFileSync(join(batch, 'summary.json'), JSON.stringify(summary, null, 1));
  writeFileSync(join(batch, 'report.md'), report(summary, batch));
  console.log(report(summary, batch).split('## Runs')[0]);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) main();
