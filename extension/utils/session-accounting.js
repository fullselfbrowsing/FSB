// Whole-task telemetry. Only numeric features and opaque correlation IDs reach storage.
(() => {
  'use strict';
  const storeFactory = globalThis.FsbTaskAccountingStore || require('./task-accounting-store');
  const { quietFor, WEEK } = storeFactory;
  const valid = (n) => Number.isSafeInteger(n) && n >= 0;
  const clients = new Set([
    'Claude',
    'Codex',
    'Cursor',
    'Grok',
    'Autopilot',
    'ChatGPT',
    'Gemini',
    'Perplexity',
    'Antigravity',
    'OpenCode',
    'OpenClaw',
    'OpenClaw 🦀',
    'Hermes',
    'Cline',
    'Muse',
    'Grok Bot',
    'Dots',
  ]);
  const safeClient = (name) => (clients.has(name) ? name : 'unknown');
  // A closed call stays in its task only so that a replay of it is not counted
  // twice, and a replay follows its call closely. Keeping every call made the
  // record, and its index of call keys, grow with the session, so each call
  // cost more than the one before it: about 0.02 ms more per earlier call,
  // twice per call, which is 120 ms by the 3,000th (scripts/perf/mcp-bench.mjs).
  const CLOSED_CALLS_KEPT = 64;
  function forgetOldCalls(t) {
    const closed = [];
    for (const [key, c] of Object.entries(t.calls)) if (!c.open && !c.retry) closed.push(key);
    // Keys keep the order the calls began in.
    for (let i = 0; i < closed.length - CLOSED_CALLS_KEPT; i++) delete t.calls[closed[i]];
  }
  const byteLength = (value) => new TextEncoder().encode(JSON.stringify(value ?? {})).length;
  const digest = async (value) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');

  function normalize(provider, u) {
    if (!u) return null;
    let total, cached;
    if (provider === 'anthropic') {
      if (!valid(u.input_tokens) || !valid(u.output_tokens)) return null;
      const creation = u.cache_creation_input_tokens ?? 0;
      cached = u.cache_read_input_tokens ?? 0;
      if (!valid(creation) || !valid(cached)) return null;
      total = u.input_tokens + creation + cached + u.output_tokens;
    } else if (provider === 'gemini') {
      total = u.totalTokenCount;
      cached = u.cachedContentTokenCount ?? null;
    } else {
      total = u.total_tokens ?? u.totalTokens;
      if (total == null) {
        const input = u.prompt_tokens ?? u.input_tokens;
        const output = u.completion_tokens ?? u.output_tokens;
        if (!valid(input) || !valid(output)) return null;
        total = input + output;
      }
      cached =
        u.prompt_tokens_details?.cached_tokens ??
        u.input_tokens_details?.cached_tokens ??
        u.cached_input_tokens ??
        u.cachedReadTokens ??
        u.cachedReadInputTokens ??
        null;
    }
    return valid(total) && (cached === null || (valid(cached) && cached <= total))
      ? { tokens: total, cached }
      : null;
  }

  function estimate(model, t) {
    const weights = model.coefficients[t.client] ?? model.coefficients.pooled;
    const logTotal = t.features.reduce((n, x, i) => n + weights[i + 1] * Math.log1p(x), weights[0]);
    const tokens = Math.round(Math.exp(Math.max(0, Math.min(20.7, logTotal))));
    return {
      source: 'estimated',
      tokens,
      cached: null,
      estimator_version: model.version,
      low: Math.floor(tokens * Math.min(1, model.range_factors[0])),
      high: Math.ceil(tokens * Math.max(1, model.range_factors[1])),
    };
  }

  function create({ storage, model, enabled, canSend = enabled, reportingSince, now = Date.now, uuid = () => crypto.randomUUID(), indexedDB = globalThis.indexedDB }) {
    const ledger = storeFactory.create(storage, indexedDB);
    let chain = Promise.resolve();
    let epoch = 0;
    let post = null;
    let ledgerSince;
    const liveCalls = new Map();
    const worker = uuid();

    function serialize(fn) {
      const next = chain.then(fn);
      chain = next.catch(() => {});
      return chain;
    }

    function clear() {
      epoch++;
      post?.abort();
      liveCalls.clear();
      return serialize(() => ledger.clear());
    }

    function close(t, at, usage) {
      if (t.report?.source === 'measured') return;
      if (t.report && !usage) {
        if (t.report.task_type === 'unknown' && t.kind !== 'unknown') {
          t.report = { ...t.report, task_type: t.kind };
          t.revision = (t.revision || 0) + 1;
          t.pending = true;
        }
        return;
      }
      t.finished ??= at;
      const counts = usage
        ? { source: 'measured', ...usage, low: null, high: null, estimator_version: null }
        : estimate(model, t);
      t.report = {
        version: 1,
        task_id: t.id,
        completed_minute: Math.floor(t.finished / 60000) * 60000,
        client: t.client,
        task_type: t.kind,
        ...counts,
      };
      t.revision = (t.revision || 0) + 1;
      t.pending = true;
    }

    async function maintain(records, t, at) {
      if (t.compact) return t;
      let changed = false;
      for (const c of Object.values(t.calls)) {
        if (c.open && c.worker !== worker && c.until <= at) {
          c.open = false;
          t.last = Math.max(t.last, c.until);
          changed = true;
        }
      }
      const open = Object.values(t.calls).some(c => c.open);
      const inferred = !t.explicit || t.client === 'Autopilot';   // nobody will say that it ended
      if (!t.finished && !open && (t.closing || (inferred && at - t.last >= quietFor(t)))) {
        close(t, t.last, null);
        changed = true;
      }
      if ((t.finished != null || !open) && at - (t.finished ?? t.last) >= WEEK) {
        if (!t.explicit || !t.finished) {
          await records.remove(t.id);
          return null;
        }
        const day = Math.floor(t.finished / 86400_000) * 86400_000;
        t = {
          id: t.id, scope: t.scope, explicit: true, client: t.client, kind: t.kind,
          finished: day, compact: true, revision: t.revision, pending: t.pending,
          report: { ...t.report, completed_minute: day },
          inclusiveUsage: t.inclusiveUsage, included: t.included
        };
        changed = true;
      }
      if (changed) await records.put(t);
      return t;
    }

    function update(operation) {
      const generation = epoch;
      return serialize(async () => {
        if (!(await enabled()) || generation !== epoch) return;
        // A preference can change while the worker is asleep and the ledger is closed.
        const since = reportingSince?.();
        if (since !== undefined && since !== ledgerSince) {
          const saved = await storage.get('fsbTaskReportingSince');
          if ((saved.fsbTaskReportingSince ?? 0) !== since) {
            await ledger.clear();
            await storage.set({ fsbTaskReportingSince: since });
          }
          ledgerSince = since;
          if (generation !== epoch) return;
        }
        return ledger.run(async records => {
          if (generation !== epoch) return;
          const value = await operation(records, now());
          // Roll back a write that crossed an opt-out or identity reset.
          if (generation !== epoch) throw new Error('Task accounting reset');
          return value;
        });
      });
    }

    async function task(records, scope, client, explicit, at) {
      let t = await records.find(explicit ? 'scope' : 'activeScope', scope);
      if (t) t = await maintain(records, t, at);
      if (!explicit && t?.finished) t = null;
      if (!t) {
        const id = uuid();
        t = {
          id,
          scope,
          explicit,
          client: safeClient(client),
          kind: 'unknown',
          last: at,
          calls: {},
          features: [0, 0, 0, 0, 0, 0],
          responses: {},
          iterations: {},
          incomplete: false,
        };
      }
      if (t.client === 'unknown') t.client = safeClient(client);
      return t;
    }

    async function openDelegation(id, client, agentId) {
      const key = await digest('delegate:' + id);
      const alias = agentId && (await digest('agent:' + agentId));
      return update(async (records, at) => {
        const t = await task(records, key, client, true, at);
        if (alias) (t.aliases ??= {})[alias] = true;
        await records.put(t);
      });
    }

    async function begin({ scope, explicit, client, callId, tool, args, lease }) {
      const [key, call] = await Promise.all([digest(scope), digest(callId)]);
      return update(async (records, at) => {
        const owner = await records.find('aliasKeys', key);
        const scoped = owner?.scope || key;
        const previousTask = await records.find('replayKeys', [scoped, call]);
        const seen = previousTask && await maintain(records, previousTask, at);
        if (seen?.calls?.[call]) {
          const previous = seen.calls[call];
          if (previous.retry && !seen.finished) {
            previous.open = true;
            delete previous.retry;
            seen.activeSince = at;
          }
          if (previous.open) {
            previous.worker = worker;
            previous.until = at + Math.max(60000, Number(lease) || 0);
            const key = seen.id + ':' + call;
            liveCalls.set(key, (liveCalls.get(key) ?? 0) + 1);
            await records.put(seen);
          }
          return { id: seen.id, call };
        }
        const t = await task(records, scoped, client, !!owner || explicit, at);
        if (t.finished) return;
        // Older MCP hosts send dispatcher aliases such as getText and executeJS.
        const name = tool.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
        const family = /^(read|get|list|search|capture|inspect|find)_/.test(name) || name === 'readsheet'
          ? 0
          : ['execute_js', 'execute_script', 'execute_java_script'].includes(name)
            ? 1
            : 2;
        t.features[family]++;
        t.features[3] += byteLength(args);
        if (!Object.values(t.calls).some((c) => c.open)) t.activeSince = at;
        liveCalls.set(t.id + ':' + call, 1);
        t.calls[call] = { open: true, worker, until: at + Math.max(60000, Number(lease) || 0) };
        t.last = at;
        await records.put(t);
        return { id: t.id, call };
      });
    }

    function end(handle, result, terminal = false) {
      if (!handle) return;
      return update(async (records, at) => {
        const t = await records.get(handle.id);
        const c = t?.calls?.[handle.call];
        if (!c?.open || t.finished) return;
        const key = t.id + ':' + handle.call;
        const remaining = (liveCalls.get(key) ?? 1) - 1;
        if (remaining > 0) {
          liveCalls.set(key, remaining);
          return;
        }
        liveCalls.delete(key);
        const retry = (result?.errorCode ?? result?.code) === 'AGENT_NOT_REGISTERED';
        t.calls[handle.call] = retry ? { open: false, retry: true } : { open: false };
        forgetOldCalls(t);
        if (!retry) t.features[4] += byteLength(result);
        t.last = at;
        if (terminal && !t.explicit) t.closing = true;
        if (!Object.values(t.calls).some((c) => c.open)) {
          t.features[5] += Math.max(0, at - t.activeSince) / 1000;
          if (t.closing) close(t, at, null);
        }
        await records.put(t);
      });
    }

    // Only Autopilot owns both the complete provider loop and its tool inventory.
    async function response(sid, iteration, provider, data) {
      const scope = await digest('autopilot:' + sid);
      const id = await digest(String(data?.id || data?.responseId || iteration));
      const counts = normalize(provider, data?.usage ?? data?.usageMetadata);
      return update(async (records, at) => {
        const t = await task(records, scope, 'Autopilot', true, at);
        if (t.finished) return;
        t.kind = 'fsb_only';
        t.last = at;
        t.iterations[iteration] = true;
        if (counts) t.responses[id] = counts;
        else t.incomplete = true;
        await records.put(t);
      });
    }

    async function finishAutopilot(sid, iterations) {
      const scope = await digest('autopilot:' + sid);
      return update(async (records, at) => {
        const t = await records.find('scope', scope);
        if (!t || t.finished) return;
        const counts = Object.values(t.responses);
        const complete = counts.length && !t.incomplete && Object.keys(t.iterations).length === iterations;
        if (complete) {
          t.inclusiveUsage = {
            tokens: counts.reduce((n, r) => n + r.tokens, 0),
            cached: counts.every(r => r.cached !== null) ? counts.reduce((n, r) => n + r.cached, 0) : null
          };
        }
        close(t, at, t.inclusiveUsage);
        await records.put(t);
        if (complete) await settleWaitingParents(records, t.scope, at);
      });
    }

    // A cooperating client may report cumulative usage only after its final response.
    // Inclusive parent totals explicitly identify separately metered child contributions.
    async function complete(scope, evidence, usage, includedChildren = []) {
      const key = await digest(scope);
      const children = await Promise.all([...new Set(includedChildren)].map(digest));
      return update(async (records, at) => {
        const t = await records.find('scope', key);
        if (!t) return;
        const measured = usage && valid(usage.tokens) &&
          (usage.cached === null || (valid(usage.cached) && usage.cached <= usage.tokens));
        if (t.report?.source === 'measured') {
          // V1 retained only the exclusive contribution. A replayed provider
          // total can supply the missing inclusive usage without another upload.
          if (measured && !t.inclusiveUsage) {
            t.inclusiveUsage = { tokens: usage.tokens, cached: usage.cached };
            await records.put(t);
            await settleWaitingParents(records, key, at);
          }
          return;
        }
        if (['fsb_only', 'mixed'].includes(evidence)) t.kind = evidence;
        if (measured && !t.inclusiveUsage) {
          t.inclusiveUsage = { tokens: usage.tokens, cached: usage.cached };
          t.included = children;
        }
        close(t, at, null);
        await settleMeasurement(records, t, at);
        await records.put(t);
        if (t.inclusiveUsage) await settleWaitingParents(records, key, at);
      });
    }

    async function settleMeasurement(records, t, at) {
      if (!t.inclusiveUsage || !t.included) return false;
      const children = await Promise.all(t.included.map(scope => records.find('scope', scope)));
      if (children.some(child => !child?.inclusiveUsage)) return false;
      const total = t.inclusiveUsage;
      const tokens = total.tokens - children.reduce((n, child) => n + child.inclusiveUsage.tokens, 0);
      const cached = total.cached === null || children.some(child => child.inclusiveUsage.cached === null)
        ? null : total.cached - children.reduce((n, child) => n + child.inclusiveUsage.cached, 0);
      if (!valid(tokens) || (cached !== null && (!valid(cached) || cached > tokens))) return false;
      delete t.included;
      close(t, at, { tokens, cached });
      return true;
    }

    async function settleWaitingParents(records, scope, at) {
      const ready = [scope];
      while (ready.length) {
        for (const parent of await records.list('included', ready.pop())) {
          if (await settleMeasurement(records, parent, at)) {
            await records.put(parent);
            ready.push(parent.scope);
          }
        }
      }
    }

    async function flush(install, endpoint, fetchFn) {
      if (post) return;
      const generation = epoch;
      const controller = new AbortController();
      post = controller;
      try {
        const batch = await update(async (records, at) => {
          for (const task of await records.due(at)) await maintain(records, task, at);
          return records.list('queued', 1, 25);
        });
        for (const task of batch ?? []) {
          const r = task.report;
          const permitted = await canSend();
          if (generation !== epoch) break;
          if (!permitted) {
            await clear();
            break;
          }
          const res = await fetchFn(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ ...r, install_uuid: install }),
          });
          if (!res.ok && ![400, 422].includes(res.status)) break;
          await update(async records => {
            const t = await records.get(r.task_id);
            if (t && t.revision === task.revision) {
              t.pending = false;
              await records.put(t);
            }
          });
        }
      } catch {
        /* Durable receipts retry on the next beat. */
      } finally {
        post = null;
      }
    }
    return { openDelegation, begin, end, response, finishAutopilot, complete, flush, clear };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { create, normalize, estimate };
  if (!globalThis.chrome?.storage?.local || !globalThis.crypto?.subtle || !globalThis.FsbSessionModel) return;
  const storage = chrome.storage.local;
  const policy = globalThis.FsbEnterpriseMode;
  const accounting = create({
    storage,
    model: globalThis.FsbSessionModel,
    reportingSince: () => policy?.current?.usageReportingSince,
    canSend: policy ? () => globalThis.navigator?.globalPrivacyControl !== true &&
      policy.canReportUsage(policy.current?.usageReportingSince) : undefined,
    enabled: async () => {
      await policy?.ready;
      if (globalThis.navigator?.globalPrivacyControl === true) return false;
      if (policy) return policy.current?.values.fsbTelemetryOptOut === false;
      const [local, managed] = await Promise.all([
        storage.get(['fsbTelemetryOptOut', 'fsbEnterpriseMode']),
        chrome.runtime.getManifest().storage?.managed_schema
          ? chrome.storage.managed.get('EnterpriseMode')
          : {},
      ]);
      return local.fsbTelemetryOptOut !== true && (managed.EnterpriseMode ?? local.fsbEnterpriseMode) !== true;
    },
  });
  policy?.subscribe((s, p) => {
    if (s.values.fsbTelemetryOptOut || p?.values.fsbTelemetryOptOut) accounting.clear();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      (area === 'local' &&
        (changes.fsbTelemetryOptOut ||
          changes.fsbInstallUuid?.oldValue ||
          (!policy && changes.fsbEnterpriseMode))) ||
      (area === 'managed' && !policy && changes.EnterpriseMode)
    )
      accounting.clear();
  });
  globalThis.fsbTaskTokens = { ...accounting, normalize };
})();
