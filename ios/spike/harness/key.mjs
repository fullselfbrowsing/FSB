// The content key of a row (S6). The runner computes the same in Reads.swift, and `buildLine` compares the two.
import { createHash } from 'node:crypto';

/** The first 16 hex digits of the SHA-256 of element type, identifier, label and value, joined by a bar. */
export function contentKey(parts) {
  const isWhole = Array.isArray(parts) && parts.length === 4 && parts.every((part) => typeof part === 'string');
  if (!isWhole) throw new Error('a key has four parts of text: element type, identifier, label and value');
  return createHash('sha256').update(parts.join('|'), 'utf8').digest('hex').slice(0, 16);
}
