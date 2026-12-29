const REF_SELECTOR = /^e\d+$/;

export function normalizeRefSelector<T extends Record<string, unknown>>(params: T): T {
  const next: Record<string, unknown> = { ...params };
  if (typeof next.selector === 'string' && REF_SELECTOR.test(next.selector) && next.ref === undefined) {
    next.ref = next.selector;
    delete next.selector;
  }
  return next as T;
}

export function buildGetDomPayload(params: Record<string, unknown>): Record<string, unknown> {
  const maxElements = typeof params.maxElements === 'number' && Number.isFinite(params.maxElements)
    ? params.maxElements
    : 2000;
  const payload: Record<string, unknown> = {
    maxElements,
    options: { maxElements },
  };
  if (params.tab_id !== undefined) payload.tab_id = params.tab_id;
  return payload;
}
