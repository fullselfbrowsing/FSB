import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SCRIPTS, checksum, markerText, windowOf } from '../harness/typing.mjs';

const characters = (text) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].map(({ segment }) => segment);

test('there are four scripts of 40 characters each, as a reader counts them', () => {
  assert.deepEqual(Object.keys(SCRIPTS), ['ascii', 'accented', 'korean', 'emoji']);
  for (const [name, text] of Object.entries(SCRIPTS)) assert.equal(characters(text).length, 40, name);
});

test('each script is of its kind', () => {
  assert.match(SCRIPTS.ascii, /^[\x20-\x7e]+$/);
  assert.ok([...SCRIPTS.accented].filter((letter) => /[\u00c0-\u00ff]/.test(letter)).length >= 8);
  assert.ok([...SCRIPTS.korean].filter((letter) => /[\uac00-\ud7a3]/.test(letter)).length >= 30);
  const emoji = characters(SCRIPTS.emoji);
  assert.ok(emoji.every((one) => /\p{RGI_Emoji}/v.test(one)));
  assert.ok(emoji.some((one) => /^[\u{1f1e6}-\u{1f1ff}]{2}$/u.test(one)), 'no flag');
  assert.ok(emoji.some((one) => /[\u{1f3fb}-\u{1f3ff}]/u.test(one)), 'no skin tone');
  assert.ok(emoji.some((one) => one.includes('\u200d')), 'no joined sequence');
});

test('no source file holds a character outside ASCII', () => {
  for (const file of ['../harness/typing.mjs', '../Runner/Typing.swift', './typing.test.mjs']) {
    assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /^[\x00-\x7f]*$/, file);
  }
});

test('the checksum is the first 16 hex digits of the SHA-256 of the UTF-8 bytes', () => {
  assert.equal(checksum(''), 'e3b0c44298fc1c14');
  assert.equal(checksum('abc'), 'ba7816bf8f01cfea');
  for (const text of Object.values(SCRIPTS)) assert.equal(checksum(text), createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex').slice(0, 16));
  assert.equal(new Set(Object.values(SCRIPTS).map(checksum)).size, 4);
});

test('the marker is a word nobody else types, followed by its eight digits', () => {
  assert.equal(markerText('0a1b2c3d'), 'FSBSPIKEMARK0a1b2c3d');
});

test('the window comes from the minutes since the last restart', () => {
  for (const [minutes, name] of [[0, 'early'], [9.99, 'early'], [10, 'between'], [30, 'between'], [30.01, 'late'], [4000, 'late'], [null, 'unknown'], [undefined, 'unknown']]) {
    assert.equal(windowOf(minutes), name, `${minutes}`);
  }
});
