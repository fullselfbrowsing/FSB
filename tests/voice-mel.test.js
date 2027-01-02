'use strict';

/**
 * The picture of a sound the voice lock's model looks at (offscreen/voice-mel.js)
 * against the code the model was trained with. The sounds and pictures are those
 * of the Android app's LogMelTest: computed sounds, and what ReDimNet2's own
 * features_tf.py makes of them (android/scripts/voice-lock/fixtures.py).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Mel = require('../extension/offscreen/voice-mel.js');

const STORED = path.join(__dirname, '..', 'android', 'app', 'src', 'test', 'resources', 'voicelock');
const PIECE = 24000;
const STEPS = 149;

const numbers = (name, size, read) => {
  const bytes = fs.readFileSync(path.join(STORED, name));
  return Float32Array.from({ length: bytes.length / size }, (_, i) => read(bytes, i * size));
};
const sound = (name) => numbers(`${name}.s16`, 2, (bytes, at) => bytes.readInt16LE(at) / 32768);
const picture = (name) => numbers(`${name}.f32`, 4, (bytes, at) => bytes.readFloatLE(at));
const furthest = (a, b) => a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0);

test('it draws what the model was trained on', () => {
  for (const name of ['hum', 'hiss']) {
    const mine = Mel.of(sound(name));
    const theirs = picture(name);
    assert.ok(mine instanceof Float32Array);
    assert.equal(sound(name).length, PIECE);
    assert.equal(theirs.length, Mel.BANDS * STEPS);
    assert.equal(mine.length, theirs.length);
    const off = furthest(mine, theirs);
    assert.ok(off < 0.01, `${name} is off by ${off}`);
  }
});

test('a piece has 149 steps of 72 bands', () => {
  assert.equal(Mel.BANDS, 72);
  assert.equal(Mel.steps(PIECE), STEPS);
});

test('loudness changes nothing, and silence is a picture too', () => {
  const loud = sound('hum');
  const off = furthest(Mel.of(loud), Mel.of(loud.map((value) => value / 50)));
  assert.ok(off < 0.01, `off by ${off}`);
  assert.ok(Mel.of(new Float32Array(PIECE)).every(Number.isFinite));
});

test('drawing leaves the sound as it was, and one drawing leaves nothing behind for the next', () => {
  const hum = sound('hum');
  const before = hum.slice();
  const first = Mel.of(hum);
  Mel.of(sound('hiss'));
  assert.deepEqual(hum, before);
  assert.deepEqual(Mel.of(hum), first);
});
