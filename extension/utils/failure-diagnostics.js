(() => {
  'use strict';

  const endpoint = 'https://full-selfbrowsing.com/api/telemetry/failures/v1';
  const countsKey = 'fsbFailureCounts';
  const storedGenerationKey = 'fsbFailureCountsGeneration';
  const schema = globalThis.FsbFailureDiagnosticsSchema;
  const consent = globalThis.FsbEnterpriseMode;
  const storage = globalThis.chrome?.storage?.local;
  const manifest = globalThis.chrome?.runtime?.getManifest?.();
  const version = manifest?.version;
  // The store build, a development copy and the Safari build share a version,
  // so a batch also says which of them sent it. Only a store build of the
  // Chrome extension has update_url (config.js isDevelopment makes the same
  // test). Safari's manifest never has it, so there the channel is left out.
  const platform = ['chrome', 'safari'].includes(globalThis.FsbPlatform?.id) ? globalThis.FsbPlatform.id : undefined;
  const channel = platform !== 'chrome' || !manifest ? undefined : 'update_url' in manifest ? 'store' : 'development';
  const maxBatches = 4;
  let work = Promise.resolve();
  let epoch = 0;
  let sending = null;

  function enabled() {
    return consent?.current?.values.fsbFailureDiagnosticsOptOut === false &&
      globalThis.navigator?.globalPrivacyControl !== true;
  }

  function consentGeneration() {
    return consent?.current?.failureDiagnosticsGeneration ?? null;
  }

  async function permitted(observed, generation) {
    if (observed !== epoch || !enabled() || generation !== consentGeneration()) return false;
    const allowed = await consent.canReportFailures(generation);
    return allowed === true && observed === epoch && enabled() && generation === consentGeneration();
  }

  function serialize(operation) {
    // A failed storage write must neither send an unclaimed batch nor block the next operation.
    work = work.then(operation).catch(() => undefined);
    return work;
  }

  async function clear() {
    await storage.remove([countsKey, storedGenerationKey]);
  }

  consent?.subscribe((state, previous) => {
    if (!enabled() || (previous && (
      previous.values.fsbFailureDiagnosticsOptOut !== state.values.fsbFailureDiagnosticsOptOut ||
      previous.failureDiagnosticsGeneration !== state.failureDiagnosticsGeneration))) {
      epoch++;
      sending?.abort();
      void serialize(clear);
    }
  });

  async function readBatches() {
    const saved = await storage.get([countsKey, storedGenerationKey]);
    const batches = saved[countsKey];
    if (!batches) return [];
    if ((saved[storedGenerationKey] ?? null) === consentGeneration() && Array.isArray(batches) &&
        batches.length <= maxBatches && batches.every(schema.validateBatch)) return batches;
    await clear();
    return [];
  }

  function sameFailure(a, b) {
    return a.stage === b.stage && a.tool === b.tool && a.reason === b.reason && a.recovery === b.recovery &&
      a.target_method === b.target_method && a.active_close_override === b.active_close_override &&
      a.surface === b.surface;
  }

  function record(input) {
    if (!enabled() || !input || (input.count !== undefined && input.count !== 1)) return;
    const row = { ...input, count: 1 };
    if (!schema.validRow(row)) return;

    const observed = epoch;
    const generation = consentGeneration();
    return serialize(async () => {
      if (observed !== epoch || !enabled()) return;
      const batches = await readBatches();
      if (!await permitted(observed, generation)) return;
      const matching = batches.filter(batch => batch.fsb_version === version &&
        batch.platform === platform && batch.channel === channel);
      const existing = matching.flatMap(batch => batch.failures).find(other => sameFailure(other, row));
      if (existing) {
        existing.count = Math.min(schema.maxCount, existing.count + 1);
      } else {
        let batch = matching.find(candidate => candidate.failures.length < schema.maxRows);
        if (!batch) {
          if (batches.length >= maxBatches) return;
          batch = { schema_version: 1, fsb_version: version, failures: [] };
          if (platform) batch.platform = platform;
          if (channel) batch.channel = channel;
          batches.push(batch);
        }
        batch.failures.push(row);
      }
      await storage.set({ [countsKey]: batches, [storedGenerationKey]: generation });
    });
  }

  async function flush() {
    // Alarms can wake an evicted worker before its initial privacy settings have loaded.
    if (!consent?.current) {
      try { await consent?.ready; } catch { return; }
    }
    if (!enabled()) {
      if (consent?.current) await serialize(clear);
      return;
    }
    if (sending || globalThis.navigator?.onLine === false) return;
    const observed = epoch;
    const generation = consentGeneration();
    const controller = new AbortController();
    sending = controller;
    let timer;
    try {
      const attempt = await serialize(async () => {
        if (observed !== epoch || !enabled()) return;
        const batches = await readBatches();
        if (!batches.length || !await permitted(observed, generation) || globalThis.navigator?.onLine === false) return;
        // Claim durably before POST. A lost acknowledgement or worker restart cannot count it twice.
        const [first, ...rest] = batches;
        await storage.set({ [countsKey]: rest, [storedGenerationKey]: generation });
        if (!await permitted(observed, generation)) return;
        if (globalThis.navigator?.onLine === false) {
          // No POST was attempted. Restore before another record can update the queue.
          await storage.set({ [countsKey]: batches, [storedGenerationKey]: generation });
          return;
        }
        timer = setTimeout(() => controller.abort(), 15000);
        const delivery = fetch(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error',
          signal: controller.signal, body: JSON.stringify(first)
        });
        return { delivery, batch: first };
      });
      // Release the storage lock while the network request is in flight.
      const response = await attempt?.delivery;
      // 429 comes from a rate limiter in front of the store, so this batch was
      // not counted: put it back for the next flush. No other answer says for
      // certain that nothing was counted, and counting twice is worse than a gap.
      if (response?.status === 429) {
        await serialize(async () => {
          if (!await permitted(observed, generation)) return;
          const batches = await readBatches();
          if (batches.length >= maxBatches) return;
          await storage.set({ [countsKey]: [attempt.batch, ...batches], [storedGenerationKey]: generation });
        });
      }
    } catch {
      // Delivery is best effort, including when the response is lost.
    } finally {
      clearTimeout(timer);
      sending = null;
    }
  }

  globalThis.fsbFailureDiagnostics = Object.freeze({ record, flush });
})();
