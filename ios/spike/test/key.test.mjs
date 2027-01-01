import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { contentKey } from '../harness/key.mjs';

const ROW = ['staticText', 'row-250', 'Row 250', ''];

test('the key is the first 16 hex digits of the SHA-256 of the four parts joined by a bar', () => {
  const whole = createHash('sha256').update('staticText|row-250|Row 250|').digest('hex');
  assert.equal(contentKey(ROW), whole.slice(0, 16));
  assert.equal(contentKey(['', '', '', '']), createHash('sha256').update('|||').digest('hex').slice(0, 16));
  assert.equal(contentKey(['cell', 'Zeile', 'Gr\u00fc\u00dfe', '']), createHash('sha256').update('cell|Zeile|Gr\u00fc\u00dfe|', 'utf8').digest('hex').slice(0, 16));
});

test('the same input gives the same key, and a change of any part another', () => {
  assert.equal(contentKey(ROW), contentKey([...ROW]));
  const keys = ROW.map((_, place) => contentKey(ROW.map((part, index) => (index === place ? `${part}x` : part))));
  assert.equal(new Set([contentKey(ROW), ...keys]).size, 5);
});

test('a frame is not an input', () => {
  assert.throws(() => contentKey([...ROW, '{{0, 100}, {402, 44}}']), /four/);
  assert.throws(() => contentKey(ROW.slice(1)), /four/);
  assert.throws(() => contentKey([...ROW.slice(0, 3), { x: 0, y: 100 }]), /four/);
});
