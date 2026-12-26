# Tokens in FSB-assisted tasks

The public counter starts with the first task receipt. It covers model usage from the user's request through the final response, including planning, tool calls and the final answer. Reused context is counted on each model request. Cache hits are reported as a fraction of tokens in measurements with a known cache count. Legacy browser-call counters remain available separately.

A client that tracks the whole task can send an opaque ID of up to 128 characters in the MCP tool request's `_meta["fsb/task-id"]`. FSB also recognizes the SDK's related-task ID. After the final response, send `notifications/fsb/task-completed` with the same `task_id`, optional target `browser`, `all_tools_observed`, `non_fsb_tool_count` and optional `usage: {tokens, cached}`. Both counters are nonnegative integers. Use null for an unknown cache count. Count input including cache and output including reasoning exactly once. If the provider includes separately metered child tasks in that total, supply their distinct IDs in `included_child_task_ids`. Use `included_children` entries with a `kind` of `autopilot` or `delegate` and the run's `id` for FSB-launched work. List direct children only. The collector waits for their inclusive measurements and subtracts them from the parent’s contribution so nested tasks count once.

Autopilot observes its own provider responses. For Claude the total includes uncached input, cache creation, cache reads and output. For Gemini the collector uses the provider's total. For OpenAI-compatible responses it prefers total usage, falling back to input plus output when available. Output detail counters are subsets of output. A partial usage stream qualifies only for estimation. An FSB-launched Claude or Grok run uses its provider's terminal usage when available.

For ordinary external MCP clients the extension sees only browser calls. It groups these by agent across tabs and finishes on an accepted task-status signal or after 30 minutes idle with no call in flight. This boundary and the whole-task token count are approximate. An observed non-FSB tool makes a task mixed. FSB-only attribution requires a complete tool inventory. Browser calls alone yield unknown attribution.

## Offline calibration

From the repository root, with Python 3.14 or later, run

```sh
python3 scripts/session-tokens/calibrate.py --output extension/utils/session-token-model.js
```

The command reads local Claude Code projects and the latest 1,200 Codex rollout files, including Zstandard-compressed files. It checks Grok session records and Cursor's read-only database for coverage. Use `--home` for an alternate local profile tree. Only coefficients, feature names and aggregate validation statistics are written. Production installations use the shipped model without access to transcripts.

Calibration uses completed request-to-final tasks with provider totals. It fits ridge regression on log-transformed counts of read, script and action calls, request/result bytes and seconds spent inside observed calls. Concurrent calls contribute their union of active time. Transcript and bridge representations of tool payloads can differ. A multiplicative training correction targets aggregate usage. Sparse clients use the pooled model. Client-specific models must improve mean absolute error on a separate conversation split. Two additional splits calibrate a nominal 90% interval and evaluate both predictors. The per-call baseline learns one token rate from the training conversations.

| Initial held-out validation | Whole-task estimator | Per-call baseline |
|---|---:|---:|
| Tasks / conversations | 90 / 46 | 90 / 46 |
| Mean absolute error | 7,110,862 tokens | 8,371,673 tokens |
| Aggregate bias | +2.5% | +25.3% |
| Interval coverage | 81.1% | 88.9% |

Version 1 used 470 tasks across 216 conversations. Most were mixed. The earlier pilot identified only eight strictly FSB-only Claude tasks and two Codex tasks. The current rolling sample contains eight and one respectively. Cursor had 217 conversations with FSB calls and no measured token counts on those calls. Two Grok conversations had usage records. Neither client has enough comparable timed examples for a client-specific fit. Single-task estimates and intervals should be interpreted with that limitation.

## Rollout and retention

1. Deploy the additive server schema, receipt endpoint and disclosure. Verify that both public endpoints still serve the legacy token fields and that the new totals start empty.
2. Release the collector. Run `node scripts/session-tokens/verify.mjs` to verify both public windows and the series on the first real receipt. Exit status 2 means the server is ready and waiting for data. Use only genuine activity in production.
3. Release the stats view. The headline shows the rolling 24-hour count. The Tokens view shows both the cumulative and 24-hour counts, with a daily chart and accessible data from the same session snapshot. Client, task type and source breakdowns remain available at `/api/public-stats/global` under `session_tokens`. Earlier browser-call totals are excluded.

Completion minutes expire after seven days. Day-level receipts remain until installation erasure to allow an eventual provider total to replace an estimate on its original day. The opt-out and forget endpoints remove installation-linked receipts. Anonymous public aggregates follow the existing indefinite retention policy.

Installation-level daily rollups collected through the UTC day of the retention migration keep their original 365-day expiry. The following UTC day begins indefinite retention until installation erasure.
