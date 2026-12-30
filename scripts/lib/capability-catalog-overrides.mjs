import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const editable = new Set(['backing', 'description', 'params', 'provenance']);
const backings = new Set(['dom', 'handler', 'learn', 'recipe']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateDescriptorOverrides(input) {
  if (input?.schemaVersion !== 1 || !isObject(input.overrides)) {
    throw new Error('Capability descriptor overrides must use schema version 1.');
  }
  for (const [slug, override] of Object.entries(input.overrides)) {
    const changes = override?.changes;
    const fields = isObject(changes) ? Object.keys(changes) : [];
    if (!/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/.test(slug) || !override
      || typeof override.reason !== 'string' || !override.reason.trim()
      || !fields.length || fields.some(field => !editable.has(field))
      || Object.keys(override).some(key => key !== 'reason' && key !== 'changes')) {
      throw new Error('Invalid reviewed descriptor override for ' + slug);
    }
    if (Object.hasOwn(changes, 'backing') && !backings.has(changes.backing)) {
      throw new Error('Invalid backing override for ' + slug);
    }
    if (Object.hasOwn(changes, 'description') && typeof changes.description !== 'string') {
      throw new Error('Invalid description override for ' + slug);
    }
    if (Object.hasOwn(changes, 'params') && (!isObject(changes.params)
      || changes.params.type !== 'object' || changes.params.additionalProperties !== false)) {
      throw new Error('Parameter override must be a closed object for ' + slug);
    }
    if (Object.hasOwn(changes, 'provenance')) {
      const provenance = changes.provenance;
      if (!isObject(provenance) || provenance.source !== 'fsb'
        || !/^catalog\/handlers\/[a-z0-9_-]+\.js$/.test(provenance.sourcePath)
        || Object.keys(provenance).some(key => key !== 'source' && key !== 'sourcePath')) {
        throw new Error('Invalid local provenance override for ' + slug);
      }
    }
  }
  return input.overrides;
}

export function readDescriptorOverrides(root) {
  const path = join(root, 'catalog/descriptor-overrides.json');
  return validateDescriptorOverrides(JSON.parse(readFileSync(path, 'utf8')));
}

export function applyDescriptorOverride(descriptor, override) {
  if (!override) return descriptor;
  const { changes } = override;
  const result = { ...descriptor, ...changes };
  if (changes.provenance && descriptor.provenance?.signals) {
    result.provenance = { ...changes.provenance, signals: descriptor.provenance.signals };
  }
  return result;
}

export function verifyDescriptorOverrides(descriptors, overrides) {
  const bySlug = new Map(descriptors.map(descriptor => [descriptor.slug, descriptor]));
  return Object.entries(overrides).flatMap(([slug, override]) => {
    const descriptor = bySlug.get(slug);
    if (!descriptor) return [slug + ': reviewed descriptor override no longer has a descriptor'];
    const expected = applyDescriptorOverride(descriptor, override);
    return isDeepStrictEqual(descriptor, expected) ? [] : [slug + ': descriptor does not match its reviewed override'];
  });
}
