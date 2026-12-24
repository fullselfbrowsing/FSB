import { createHash } from 'node:crypto';

// Throwaway local serializer. Not a product module.

const BOOLEAN_FIELDS = [
  'isClickable',
  'isLongClickable',
  'isCheckable',
  'isChecked',
  'isEnabled',
  'isFocusable',
  'isFocused',
  'isPassword',
  'isScrollable',
  'isSelected',
  'isVisibleToUser',
];

export function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function textForKey(node) {
  const text = String(node.text ?? '');
  if (text.trim() !== '') return text;
  return String(node.contentDescription ?? '');
}

export function primaryKey(node) {
  return [
    node.windowId ?? '',
    node.resourceId ?? '',
    node.className ?? '',
    normalizeText(textForKey(node)),
  ].join('|');
}

export function primaryHash(key) {
  return createHash('sha256').update(String(key), 'utf8').digest('hex');
}

export function maskNode(node) {
  const masked = {
    windowId: node.windowId ?? '',
    className: node.className ?? '',
    resourceId: node.resourceId ?? '',
    text: node.text ?? '',
    contentDescription: node.contentDescription ?? '',
    uniqueId: node.uniqueId ?? null,
    boundsInScreen: {
      left: node.boundsInScreen?.left ?? 0,
      top: node.boundsInScreen?.top ?? 0,
      right: node.boundsInScreen?.right ?? 0,
      bottom: node.boundsInScreen?.bottom ?? 0,
    },
    children: (node.children || []).map((child) => maskNode(child)),
  };
  for (const field of BOOLEAN_FIELDS) {
    masked[field] = Boolean(node[field]);
  }
  if (masked.isPassword) {
    masked.text = '';
    masked.contentDescription = '';
  }
  return masked;
}

export function classSuffix(className) {
  const parts = String(className || '').split('.');
  return parts[parts.length - 1] || '';
}

export function roleFor(node) {
  const suffix = classSuffix(node.className);
  if (suffix === 'ImageButton' || suffix === 'Button') return 'button';
  if (suffix === 'EditText') return 'textbox';
  if (suffix === 'CheckBox') return 'checkbox';
  if (suffix === 'Switch') return 'switch';
  if (suffix === 'RadioButton') return 'radio';
  if (suffix === 'Spinner') return 'combobox';
  if (suffix === 'SeekBar') return 'slider';
  if (suffix === 'WebView') return 'generic';
  if (suffix === 'RecyclerView' || suffix === 'ScrollView') return 'list';
  if (node.isClickable) return 'button';
  return 'text';
}

export function isInteractive(node) {
  return Boolean(
    node.isClickable
    || node.isCheckable
    || node.isScrollable
    || String(node.className || '').endsWith('EditText'),
  );
}

export function flattenNodes(nodes) {
  const flat = [];
  function walk(list) {
    for (const node of list || []) {
      flat.push(node);
      walk(node.children);
    }
  }
  walk(nodes);
  return flat;
}

function tieBreak(node, ancestors) {
  const bounds = node.boundsInScreen || { left: 0, top: 0 };
  const bucketX = Math.floor(Number(bounds.left || 0) / 50);
  const bucketY = Math.floor(Number(bounds.top || 0) / 50);
  return `${ancestors.join('/')}|${bucketX},${bucketY}`;
}

export function createSession() {
  return { next: 1, byKey: new Map() };
}

export function assignRefs(nodes, session = createSession()) {
  const counts = new Map();
  function tally(list) {
    for (const node of list || []) {
      const key = primaryKey(node);
      const hash = primaryHash(key);
      node.primaryKey = key;
      node.primaryHash = hash;
      counts.set(hash, (counts.get(hash) || 0) + 1);
      tally(node.children);
    }
  }
  tally(nodes);

  function assign(list, ancestors) {
    for (const node of list || []) {
      const collided = (counts.get(node.primaryHash) || 0) > 1;
      const sessionKey = collided
        ? `${node.primaryHash}|tie:${tieBreak(node, ancestors)}`
        : node.primaryHash;
      const seen = session.byKey.get(sessionKey);
      if (seen) {
        node.eN = seen;
      } else {
        node.eN = `e${session.next}`;
        session.next += 1;
        session.byKey.set(sessionKey, node.eN);
      }
      assign(node.children || [], ancestors.concat(node.className || ''));
    }
  }
  assign(nodes, []);
  return { nodes, counts };
}

export function projectionName(node) {
  if (node.isPassword) return 'password';
  const text = String(node.text ?? '').trim();
  if (text !== '') return text;
  return String(node.contentDescription ?? '').trim();
}

export function projectText(fixture, nodes) {
  const viewport = fixture.viewport || { width: 0, height: 0 };
  const lines = [
    `# ${fixture.appLabel}`,
    `> App: ${fixture.packageName} (${fixture.appLabel}) | Activity: ${fixture.activity} | Keyboard: hidden | Viewport: ${viewport.width}x${viewport.height}`,
    '',
    '## Main Content',
  ];
  for (const node of flattenNodes(nodes)) {
    if (!node.isVisibleToUser) continue;
    const name = projectionName(node);
    if (!name && !isInteractive(node)) continue;
    let line = `${node.eN}: ${roleFor(node)} "${name}"`;
    if (node.isScrollable) line += ' [scrollable]';
    if (node.isPassword) line += ' [password]';
    lines.push(line);
  }
  return lines.join('\n');
}

export function estimateTokens(projection) {
  return {
    tokens: Math.ceil(String(projection).length / 4),
    method: 'chars-div-4',
    label: 'estimate',
  };
}

export function serializeFixture(fixture, session = createSession()) {
  const nodes = (fixture.nodes || []).map((node) => maskNode(node));
  assignRefs(nodes, session);
  const projection = projectText(fixture, nodes);
  const estimate = estimateTokens(projection);
  return {
    fixtureId: fixture.id,
    framework: fixture.framework,
    viewport: fixture.viewport,
    projection,
    tokens: estimate.tokens,
    token_method: estimate.method,
    token_label: estimate.label,
    nodes,
  };
}

export function collisionCount(nodes) {
  const counts = new Map();
  for (const node of flattenNodes(nodes)) {
    const hash = node.primaryHash;
    if (!hash) continue;
    counts.set(hash, (counts.get(hash) || 0) + 1);
  }
  let groups = 0;
  for (const count of counts.values()) {
    if (count > 1) groups += 1;
  }
  return groups;
}

export function measureFixture(fixture, session = createSession()) {
  const start = process.hrtime.bigint();
  const document = serializeFixture(fixture, session);
  const elapsedMs = Number((process.hrtime.bigint() - start) / 1_000_000n);
  return { document, elapsedMs };
}

export function fidelityFor(nodes) {
  const all = flattenNodes(nodes);
  const interactive = all.filter((node) => isInteractive(node));
  if (interactive.length === 0) return 'empty-tree';
  if (all.some((node) => node.uniqueId)) return 'unique-ids-present';
  const missing = interactive.every((node) => String(node.resourceId || '') === '');
  if (missing) return 'resource-ids-absent';
  const present = interactive.every((node) => String(node.resourceId || '') !== '');
  if (present) return 'resource-ids-present';
  return 'mixed-resource-ids';
}

export function fixtureRow({ framework, document, elapsedMs, fidelity, refStability }) {
  return {
    framework,
    tokens: String(document.tokens),
    token_method: 'chars-div-4',
    token_label: 'estimate',
    fidelity,
    latency: `fixture-local:${elapsedMs}`,
    ref_stability: refStability,
    device_gap: 'n/a-fixture',
  };
}

export function renderMeasurements(rows) {
  const header = [
    '# Measurements',
    '',
    'Local fixture measurements. Not a phone dump.',
    '',
    '## Token method',
    '',
    'name: chars-div-4',
    'label: estimate',
    'formula: ceil(character length of the filtered projection / 4)',
    'api: none',
    '',
    '## Ref scheme',
    '',
    'Primary key fields are window id, resource id, class name, and normalized text. Bounds and ancestor path are tie-break only. vendor_hash: not used',
    '',
    'grammar_change: none',
    '',
    'These fixture token counts are not the mainstream-app bar and are not evidence about mainstream apps. A missing Pixel or Samsung is a gap, not a grammar change, and a device gap is not a reason to change FSB\'s grammar.',
    '',
    'unmodified FSB pass not run',
    '',
    '| framework | tokens | token_method | token_label | fidelity | latency | ref_stability | device_gap |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const body = rows.map((row) => [
    row.framework,
    row.tokens,
    row.token_method,
    row.token_label,
    row.fidelity,
    row.latency,
    row.ref_stability,
    row.device_gap,
  ].join(' | '));
  const table = body.map((line) => `| ${line} |`);
  return `${header.concat(table).join('\n')}\n`;
}
