// Whole-task telemetry. Only numeric features and opaque correlation IDs reach storage.
(() => {
  'use strict';
  const KEY = 'fsbTaskAccountingV1';
  const IDLE = 30 * 60_000;
  const WEEK = 7 * 86400_000;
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

  function create({ storage, model, enabled, now = Date.now, uuid = () => crypto.randomUUID() }) {
    let chain = Promise.resolve();
    let epoch = 0;
    let post = null;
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
      return serialize(() => storage.remove(KEY));
    }

    function close(t, at, usage) {
      if (t.report?.source === 'measured') return;
      if (t.report && !usage) {
        if (t.report.task_type === 'unknown' && t.kind !== 'unknown') {
          t.report = { ...t.report, task_type: t.kind };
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
      t.pending = true;
    }

    function sweep(state, at) {
      for (const t of Object.values(state)) {
        if (t.compact) continue;
        for (const c of Object.values(t.calls)) {
          if (c.open && c.worker !== worker && c.until <= at) {
            c.open = false;
            t.last = Math.max(t.last, c.until);
          }
        }
        const open = Object.values(t.calls).some((c) => c.open);
        if (!t.finished && !open && (t.closing || (!t.explicit && at - t.last >= IDLE))) close(t, t.last, null);
        if ((t.finished || !open) && at - (t.finished ?? t.last) >= WEEK) {
          if (!t.explicit || !t.finished) {
            delete state[t.id];
          } else {
            // Explicit IDs can receive corrections long after their raw features expire.
            const day = Math.floor(t.finished / 86400_000) * 86400_000;
            state[t.id] = {
              id: t.id,
              scope: t.scope,
              explicit: true,
              client: t.client,
              kind: t.kind,
              finished: day,
              compact: true,
              report: { ...t.report, completed_minute: day },
              pending: false,
              ...(t.finalUsage ? { finalUsage: t.finalUsage, included: t.included } : {}),
            };
          }
        }
      }
    }

    function update(operation) {
      const generation = epoch;
      return serialize(async () => {
        if (generation !== epoch || !(await enabled())) return;
        const state = (await storage.get(KEY))[KEY] ?? {};
        const at = now();
        sweep(state, at);
        const result = await operation(state, at);
        if (generation === epoch && (await enabled())) await storage.set({ [KEY]: state });
        return result;
      });
    }

    function task(state, scope, client, explicit, at) {
      let t = Object.values(state).find((x) => x.scope === scope && (explicit || !x.finished));
      if (!t) {
        const id = uuid();
        t = state[id] = {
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
      return update((state, at) => {
        const t = task(state, key, client, true, at);
        if (alias) (t.aliases ??= {})[alias] = true;
      });
    }

    async function begin({ scope, explicit, client, callId, tool, args, lease }) {
      const [key, call] = await Promise.all([digest(scope), digest(callId)]);
      return update((state, at) => {
        const owner = Object.values(state).find((t) => t.aliases?.[key]);
        const seen = Object.values(state).find((t) => (t.scope === key || t === owner) && t.calls?.[call]);
        if (seen) {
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
          }
          return { id: seen.id, call };
        }
        const t = owner ?? task(state, key, client, explicit, at);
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
        return { id: t.id, call };
      });
    }

    function end(handle, result, terminal = false) {
      if (!handle) return;
      return update((state, at) => {
        const t = state[handle.id];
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
        if (!retry) t.features[4] += byteLength(result);
        t.last = at;
        if (terminal && !t.explicit) t.closing = true;
        if (!Object.values(t.calls).some((c) => c.open)) {
          t.features[5] += Math.max(0, at - t.activeSince) / 1000;
          if (t.closing) close(t, at, null);
        }
      });
    }

    // Only Autopilot owns both the complete provider loop and its tool inventory.
    async function response(sid, iteration, provider, data) {
      const scope = await digest('autopilot:' + sid);
      const id = await digest(String(data?.id || data?.responseId || iteration));
      const counts = normalize(provider, data?.usage ?? data?.usageMetadata);
      return update((state, at) => {
        const t = task(state, scope, 'Autopilot', true, at);
        if (t.finished) return;
        t.kind = 'fsb_only';
        t.last = at;
        t.iterations[iteration] = true;
        if (counts) t.responses[id] = counts;
        else t.incomplete = true;
      });
    }

    async function finishAutopilot(sid, iterations) {
      const scope = await digest('autopilot:' + sid);
      return update((state, at) => {
        const t = Object.values(state).find((x) => x.scope === scope);
        if (!t || t.finished) return;
        const counts = Object.values(t.responses);
        const complete = counts.length && !t.incomplete && Object.keys(t.iterations).length === iterations;
        close(
          t,
          at,
          complete
            ? {
                tokens: counts.reduce((n, r) => n + r.tokens, 0),
                cached: counts.every((r) => r.cached !== null)
                  ? counts.reduce((n, r) => n + r.cached, 0)
                  : null,
              }
            : null
        );
        settleMeasurements(state, at);
      });
    }

    // A cooperating client may report cumulative usage only after its final response.
    // Inclusive parent totals explicitly identify separately metered child contributions.
    async function complete(scope, evidence, usage, includedChildren = []) {
      const key = await digest(scope);
      const children = await Promise.all([...new Set(includedChildren)].map(digest));
      return update((state, at) => {
        const t = Object.values(state).find((x) => x.scope === key);
        if (!t || t.report?.source === 'measured') return;
        const measured =
          usage &&
          valid(usage.tokens) &&
          (usage.cached === null || (valid(usage.cached) && usage.cached <= usage.tokens));
        if (['fsb_only', 'mixed'].includes(evidence)) t.kind = evidence;
        if (measured) {
          t.finalUsage = { tokens: usage.tokens, cached: usage.cached };
          t.included = children;
        }
        close(t, at, null);
        settleMeasurements(state, at);
      });
    }

    function settleMeasurements(state, at) {
      const tasks = Object.values(state);
      // A child final may arrive after its parent or a nested delegated run.
      let changed;
      do {
        changed = false;
        for (const t of tasks) {
          if (!t.finalUsage) continue;
          const children = t.included.map((key) => tasks.find((c) => c.scope === key)?.report);
          if (children.some((c) => c?.source !== 'measured')) continue;
          const tokens = t.finalUsage.tokens - children.reduce((n, c) => n + c.tokens, 0);
          const cached =
            t.finalUsage.cached === null || children.some((c) => c.cached === null)
              ? null
              : t.finalUsage.cached - children.reduce((n, c) => n + c.cached, 0);
          delete t.finalUsage;
          delete t.included;
          if (!valid(tokens) || (cached !== null && (!valid(cached) || cached > tokens))) continue;
          close(t, at, { tokens, cached });
          changed = true;
        }
      } while (changed);
    }

    async function flush(install, endpoint, fetchFn) {
      if (post) return;
      const generation = epoch;
      const controller = new AbortController();
      post = controller;
      try {
        const batch = await update((state) =>
          Object.values(state)
            .filter((t) => t.pending)
            .slice(0, 25)
            .map((t) => t.report)
        );
        for (const r of batch ?? []) {
          if (generation !== epoch || !(await enabled())) break;
          const res = await fetchFn(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ ...r, install_uuid: install }),
          });
          if (!res.ok && ![400, 422].includes(res.status)) break;
          await update((state) => {
            const t = state[r.task_id];
            if (t?.report?.source === r.source && t.report.task_type === r.task_type) t.pending = false;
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
