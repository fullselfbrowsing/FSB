'use strict';

// Page recording store: chunk/marker storage, caps, eviction, linking,
// summaries and housekeeping, exercised through the in-memory backend.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');

const store = require('../extension/utils/page-recording-store.js');

function fresh(limits) {
  const backend = store._createMemoryBackend();
  store._setBackendForTests(backend);
  store._resetLimitsForTests();
  if (limits) store.configure(limits);
  return backend;
}

function snapshotEvent(t, html) {
  return { t, type: 'ext:dom-snapshot', payload: { html: html || '<p>x</p>', streamSessionId: 's1', snapshotId: t } };
}

function mutationEvent(t) {
  return { t, type: 'ext:dom-mutations', payload: { mutations: [], streamSessionId: 's1', snapshotId: 1 } };
}

function chunk(trackId, segment, seq, events, extra) {
  return Object.assign({ trackId, segment, seq, events, keyframe: events[0] && events[0].type === 'ext:dom-snapshot' }, extra || {});
}

test('creates a live recording and reads it back', async () => {
  fresh();
  const row = await store.createRecording({ correlation: 'ap:session_1', driver: 'autopilot', historySessionId: 'session_1' });
  assert.match(row.id, /^rec_/);
  assert.equal(row.status, store.STATUS_RECORDING);
  assert.equal(row.driver, 'autopilot');
  const again = await store.getRecording(row.id);
  assert.deepEqual(again, row);
  assert.equal((await store.findRecordingByCorrelation('ap:session_1')).id, row.id);
  assert.equal(await store.findRecordingByCorrelation('ap:session_1', { status: store.STATUS_FINISHED }), null);
});

test('upserts tracks and merges later fields', async () => {
  fresh();
  const row = await store.createRecording({ correlation: 'mcp:a:r' });
  await store.upsertTrack(row.id, { trackId: 'primary', tabId: 7, logicalTab: 'primary', startedAt: 10 });
  await store.upsertTrack(row.id, { trackId: 'primary', segments: 2 });
  await store.upsertTrack(row.id, { trackId: 'tab-2', tabId: 9 });
  const read = await store.getRecording(row.id);
  assert.equal(read.tracks.primary.tabId, 7);
  assert.equal(read.tracks.primary.segments, 2);
  assert.equal(read.tracks['tab-2'].tabId, 9);
});

test('appends chunks in order, marks keyframes, and flattens a track', async () => {
  const backend = fresh();
  const row = await store.createRecording({ correlation: 'mcp:a:r' });
  const result = await store.appendChunks(row.id, [
    chunk('primary', 1, 0, [snapshotEvent(1000)]),
    chunk('primary', 0, 1, [mutationEvent(600)]),
    chunk('primary', 0, 0, [snapshotEvent(500), mutationEvent(550)]),
    chunk('tab-2', 0, 0, [snapshotEvent(700)])
  ]);
  assert.equal(result.accepted, 4);
  const chunks = await store.readTrackChunks(row.id, 'primary');
  assert.deepEqual(chunks.map((c) => [c.segment, c.seq]), [[0, 0], [0, 1], [1, 0]]);
  assert.equal(chunks[0].keyframe, true);
  assert.equal(chunks[0].keyframeAt, 500);
  assert.equal(Object.prototype.hasOwnProperty.call(chunks[1], 'keyframeAt'), false);
  const events = await store.readTrackEvents(row.id, 'primary');
  assert.deepEqual(events.map((e) => e.t), [500, 550, 600, 1000]);
  const after = await store.getRecording(row.id);
  assert.equal(after.chunkCount, 4);
  assert.ok(after.bytes > 0);
  assert.equal(backend._state.meta.get('totalBytes').value, after.bytes);
});

test('retrying a batch across a lost ACK or an upgrade does not charge the budget twice', async () => {
  const backend = fresh({ maxRecordingBytes: 100 });
  const row = await store.createRecording({ correlation: 'retry' });
  const first = { ...chunk('primary', 0, 0, [snapshotEvent(1)]), bytes: 60 };
  const second = { ...chunk('primary', 0, 1, [mutationEvent(2)]), bytes: 40 };
  // A pre-checkpoint worker stored a chunk and lost its ACK.
  await store.appendChunks(row.id, [first]);
  const batch = seq => ({ trackId: 'primary', segment: 0, seq, lastAckedSeq: -1 });
  const resumed = await store.appendChunks(row.id, [first], batch(0));
  assert.equal(resumed.truncated, false);
  assert.equal(resumed.accepted, 0);
  await assert.rejects(store.appendChunks(row.id, [second], batch(2)), /sequence gap/);
  await store.appendChunks(row.id, [second], batch(1));
  const duplicate = await store.appendChunks(row.id, [second], batch(1));
  assert.equal(duplicate.accepted, 0);
  assert.equal(duplicate.truncated, false);
  const final = await store.getRecording(row.id);
  assert.equal(final.chunkCount, 2);
  assert.equal(final.bytes, 100);
  assert.equal(backend._state.meta.get('totalBytes').value, 100);
});

test('a preview selects one keyframe and can read it again after other tabs append', async () => {
  fresh();
  const row = await store.createRecording({ correlation: 'preview' });
  const other = await store.createRecording({ correlation: 'other' });
  await store.appendChunks(row.id, [chunk('left', 0, 1, [mutationEvent(10)])]);
  assert.equal(await store.readPreviewFrame(row.id), null);
  await store.appendChunks(row.id, [chunk('left', 0, 2, [snapshotEvent(20, 'left'), mutationEvent(21)])]);
  const first = await store.readPreviewFrame(row.id);
  assert.deepEqual(first.key, [row.id, 'left', 0, 2]);
  assert.equal(first.event.payload.html, 'left');
  await store.appendChunks(row.id, [chunk('right', 2, 0, [snapshotEvent(30, 'right')])]);
  assert.deepEqual(await store.readPreviewFrame(row.id, first.key), first);
  assert.equal((await store.readPreviewFrame(row.id, [row.id, 'right', 2, 0])).event.payload.html, 'right');
  assert.equal(await store.readPreviewFrame(other.id, first.key), null);
  await store.deleteRecordings([row.id]);
  assert.equal(await store.readPreviewFrame(row.id, first.key), null);
});

test('only the first committed usable frame requests a poster and legacy rows skip unusable frames', async () => {
  const backend = fresh();
  const row = await store.createRecording({ correlation: 'frames' });
  const invalid = chunk('primary', 0, 0, [mutationEvent(1)], { keyframe: true });
  const valid = chunk('primary', 0, 1, [snapshotEvent(2)]);
  assert.equal((await store.appendChunks(row.id, [invalid])).posterFrameKey, undefined);
  assert.deepEqual((await store.appendChunks(row.id, [valid])).posterFrameKey, [row.id, 'primary', 0, 1]);
  assert.equal((await store.appendChunks(row.id, [chunk('a', 0, 0, [snapshotEvent(3)])])).posterFrameKey, undefined);
  assert.equal((await store.readPreviewFrame(row.id)).event.t, 2);
  delete backend._state.recordings.get(row.id).posterFrameKey;
  assert.equal((await store.readPreviewFrame(row.id)).event.t, 2);
});

test('persisted posters are immutable and follow history deletion and expiry', async () => {
  fresh();
  const a = await store.createRecording({ historySessionId: 'one' });
  const b = await store.createRecording({ historySessionId: 'two' });
  const poster = new Blob(['first'], { type: 'image/webp' });
  const other = new Blob(['later'], { type: 'image/webp' });
  assert.equal(await store.savePoster(a.id, new Blob([])), false);
  assert.equal(await store.getPoster(a.id), null);
  await Promise.all([store.savePoster(a.id, poster), store.savePoster(a.id, other), store.savePoster(b.id, poster)]);
  assert.equal(await (await store.getPoster(a.id)).text(), 'first');
  await store.deleteByHistorySessionIds(['one']);
  assert.equal(await store.savePoster(a.id, other), false);
  assert.equal(await store.getPoster(a.id), null);
  assert.equal((await store.getPoster(b.id)).size, poster.size);
  await store.finishRecording(b.id, 100);
  await store.pruneOlderThan(200);
  assert.equal(await store.getPoster(b.id), null);
});

test('stops taking chunks past the per-recording cap but keeps markers', async () => {
  fresh({ maxRecordingBytes: 300 });
  const row = await store.createRecording({ correlation: 'mcp:a:r' });
  const big = 'x'.repeat(200);
  const first = await store.appendChunks(row.id, [chunk('primary', 0, 0, [snapshotEvent(1, big)])]);
  assert.equal(first.accepted, 1);
  const second = await store.appendChunks(row.id, [chunk('primary', 0, 1, [snapshotEvent(2, big)])]);
  assert.equal(second.accepted, 0);
  assert.equal(second.truncated, true);
  const third = await store.appendChunks(row.id, [chunk('primary', 0, 2, [mutationEvent(3)])]);
  assert.equal(third.accepted, 0);
  assert.equal(third.truncated, true);
  const marks = await store.appendMarkers(row.id, [{ t: 4, kind: 'action-start', data: { tool: 'click' } }]);
  assert.equal(marks.accepted, 1);
  assert.equal((await store.getRecording(row.id)).truncated, true);
  assert.equal((await store.readMarkers(row.id)).length, 1);
});

test('evicts the oldest finished recordings past the total budget, never a live one', async () => {
  const payload = 'y'.repeat(250);
  // Room for three one-snapshot chunks: the fourth pushes the total over by
  // about one chunk, so evicting the oldest finished recording is enough.
  const unit = JSON.stringify([snapshotEvent(1, payload)]).length;
  fresh({ maxTotalBytes: unit * 3 + 5 });
  const oldest = await store.createRecording({ correlation: 'c1', startedAt: 1 });
  await store.appendChunks(oldest.id, [chunk('primary', 0, 0, [snapshotEvent(1, payload)])]);
  await store.finishRecording(oldest.id, 10);
  const middle = await store.createRecording({ correlation: 'c2', startedAt: 2 });
  await store.appendChunks(middle.id, [chunk('primary', 0, 0, [snapshotEvent(2, payload)])]);
  await store.finishRecording(middle.id, 20);
  const live = await store.createRecording({ correlation: 'c3', startedAt: 3 });
  await store.appendChunks(live.id, [chunk('primary', 0, 0, [snapshotEvent(3, payload)])]);
  // Pushes the total over 900 bytes: the oldest finished one goes first.
  await store.appendChunks(live.id, [chunk('primary', 0, 1, [snapshotEvent(4, payload)])]);
  const ids = (await store.listRecordings()).map((row) => row.id);
  assert.equal(ids.includes(oldest.id), false);
  assert.equal(ids.includes(middle.id), true);
  assert.equal(ids.includes(live.id), true);
});

test('links history sessions and summarizes playable recordings', async () => {
  fresh();
  const linked = await store.createRecording({ correlation: 'mcp:a:r1', startedAt: 1000 });
  await store.appendChunks(linked.id, [chunk('primary', 0, 0, [snapshotEvent(1000)])]);
  await store.upsertTrack(linked.id, { trackId: 'primary', tabId: 1 });
  await store.linkHistorySession(linked.id, 'hist-1');
  await store.finishRecording(linked.id, 4000);
  const live = await store.createRecording({ correlation: 'mcp:a:r2', historySessionId: 'hist-2' });
  await store.appendChunks(live.id, [chunk('primary', 0, 0, [snapshotEvent(5)])]);
  const empty = await store.createRecording({ correlation: 'mcp:a:r3', historySessionId: 'hist-3' });
  const summary = await store.buildIndexSummary();
  assert.deepEqual(Object.keys(summary).sort(), ['hist-1', 'hist-2']);
  assert.equal(summary['hist-1'].state, 'ready');
  assert.equal(summary['hist-1'].durationMs, 3000);
  assert.equal(summary['hist-1'].tracks, 1);
  assert.equal(summary['hist-2'].state, 'recording');
  assert.equal(summary['hist-2'].durationMs, null, 'a live recording has no duration yet, so the index holds still while it grows');
  assert.equal(empty.historySessionId, 'hist-3');
});

test('deletes by history id, including chunks, markers and byte totals', async () => {
  const backend = fresh();
  const keep = await store.createRecording({ correlation: 'k', historySessionId: 'keep' });
  await store.appendChunks(keep.id, [chunk('primary', 0, 0, [snapshotEvent(1)])]);
  const drop = await store.createRecording({ correlation: 'd', historySessionId: 'drop' });
  await store.appendChunks(drop.id, [chunk('primary', 0, 0, [snapshotEvent(2)])]);
  await store.appendMarkers(drop.id, [{ t: 2, kind: 'action-start' }]);
  const removed = await store.deleteByHistorySessionIds(['drop']);
  assert.equal(removed, 1);
  assert.equal(await store.getRecording(drop.id), null);
  assert.deepEqual(await store.readTrackChunks(drop.id, 'primary'), []);
  assert.deepEqual(await store.readMarkers(drop.id), []);
  assert.equal(backend._state.meta.get('totalBytes').value, (await store.getRecording(keep.id)).bytes);
});

test('clear-all can keep live recordings; pruning only removes old finished ones', async () => {
  fresh();
  const live = await store.createRecording({ correlation: 'live' });
  const done = await store.createRecording({ correlation: 'done' });
  await store.finishRecording(done.id, 100);
  await store.clearAll({ keepLive: true });
  assert.ok(await store.getRecording(live.id));
  assert.equal(await store.getRecording(done.id), null);

  const old = await store.createRecording({ correlation: 'old' });
  await store.finishRecording(old.id, 1000);
  const recent = await store.createRecording({ correlation: 'recent' });
  await store.finishRecording(recent.id, 5000);
  assert.equal(await store.pruneOlderThan(2000), 1);
  assert.equal(await store.getRecording(old.id), null);
  assert.ok(await store.getRecording(recent.id));
  assert.ok(await store.getRecording(live.id), 'a live recording is never pruned by age');
});

test('sweeps orphans, unlinked leftovers and stale live rows', async () => {
  const backend = fresh({ unlinkedGraceMs: 1000, staleLiveMs: 5000 });
  const gone = await store.createRecording({ correlation: 'g', historySessionId: 'deleted-history' });
  await store.finishRecording(gone.id, 100);
  const kept = await store.createRecording({ correlation: 'k', historySessionId: 'present-history' });
  await store.finishRecording(kept.id, 100);
  const unlinked = await store.createRecording({ correlation: 'u' });
  await store.finishRecording(unlinked.id, 100);
  const stale = await store.createRecording({ correlation: 's' });
  // A chunk whose recording row no longer exists.
  await backend.commit({ chunks: [{ recordingId: 'rec_missing', trackId: 'primary', segment: 0, seq: 0, events: [], bytes: 0 }] });
  const at = Date.now() + 60_000;
  const result = await store.sweepOrphans({ knownHistoryIds: ['present-history'], now: at });
  assert.equal(await store.getRecording(gone.id), null);
  assert.ok(await store.getRecording(kept.id));
  assert.equal(await store.getRecording(unlinked.id), null);
  assert.equal(result.orphanChunkSets, 1);
  assert.equal((await store.getRecording(stale.id)).status, store.STATUS_FINISHED);
  assert.deepEqual(await backend.listChunkRecordingIds(), []);
});

test('finishing closes open tracks and is idempotent', async () => {
  fresh();
  const row = await store.createRecording({ correlation: 'f' });
  await store.upsertTrack(row.id, { trackId: 'primary', startedAt: 1 });
  const finished = await store.finishRecording(row.id, 99);
  assert.equal(finished.status, store.STATUS_FINISHED);
  assert.equal(finished.tracks.primary.endedAt, 99);
  const again = await store.finishRecording(row.id, 500);
  assert.equal(again.endedAt, 99);
});

test('a finish reason is kept until the recording reopens', async () => {
  fresh();
  const row = await store.createRecording({ correlation: 'r' });
  const finished = await store.finishRecording(row.id, 10, 'history-rolled-over');
  assert.equal(finished.endReason, 'history-rolled-over');
  const reopened = await store.reopenRecording(row.id);
  assert.equal(reopened.status, store.STATUS_RECORDING);
  assert.equal('endReason' in reopened, false);
  const plain = await store.finishRecording(row.id, 20);
  assert.equal('endReason' in plain, false, 'no reason given, none stored');
});

test('parallel appends keep byte totals consistent', async () => {
  const backend = fresh();
  const row = await store.createRecording({ correlation: 'p' });
  await Promise.all(Array.from({ length: 20 }, (_, i) =>
    store.appendChunks(row.id, [chunk('primary', 0, i, [mutationEvent(i)])])));
  const after = await store.getRecording(row.id);
  assert.equal(after.chunkCount, 20);
  assert.equal(backend._state.meta.get('totalBytes').value, after.bytes);
  assert.equal((await store.readTrackChunks(row.id, 'primary')).length, 20);
});

// ---------------------------------------------------------------------------
// Repeated text: strings of 4096 chars or more are stored once per recording
// in the parts store, and reads put them back.
// ---------------------------------------------------------------------------

// Markup that differs everywhere, so its pieces only repeat where the text does.
function pageText(size, seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state;
  };
  const tags = ['div', 'span', 'a', 'li', 'p', 'section'];
  const parts = [];
  let length = 0;
  while (length < size) {
    const tag = tags[next() % tags.length];
    const piece = '<' + tag + ' class="c' + (next() % 500) + '">item ' + next().toString(36) + '</' + tag + '>\n';
    parts.push(piece);
    length += piece.length;
  }
  return parts.join('').slice(0, size);
}

function pageSnapshot(t, html, css) {
  return {
    t,
    type: 'ext:dom-snapshot',
    payload: {
      html,
      inlineStyles: [css, 'b { color: red }'],
      styleSources: [{ sourceId: 'head-1', order: 0, scope: { kind: 'document' }, cssText: css }],
      streamSessionId: 's1',
      snapshotId: t,
      nodeIds: ['1', '2', '3'],
      viewportWidth: 1280
    }
  };
}

function storedChunk(backend, recordingId, trackId, segment, seq) {
  return backend._state.chunks.get(JSON.stringify([recordingId, trackId, segment, seq]));
}

function isMarker(value) {
  return !!value && typeof value === 'object' && Array.isArray(value.$fsbParts) && value.$fsbParts.length > 0;
}

test('repeated long strings are stored once per recording and read back unchanged', async () => {
  const backend = fresh();
  const row = await store.createRecording({ correlation: 'dedupe' });
  const css = pageText(100_000, 7).replace(/</g, '.');
  const html = pageText(200_000, 1);
  const edited = html.slice(0, 100_000) + '<b>added to cart</b>' + html.slice(100_020);
  const first = chunk('primary', 0, 0, [pageSnapshot(1, html, css)]);
  const second = chunk('primary', 0, 1, [pageSnapshot(2, edited, css), mutationEvent(3)]);
  assert.equal((await store.appendChunks(row.id, [first])).accepted, 1);
  assert.equal((await store.appendChunks(row.id, [second])).accepted, 1);

  const a = storedChunk(backend, row.id, 'primary', 0, 0);
  const b = storedChunk(backend, row.id, 'primary', 0, 1);
  assert.equal(a.enc, 1);
  assert.equal(b.enc, 1);
  assert.ok(isMarker(a.events[0].payload.html) && isMarker(a.events[0].payload.styleSources[0].cssText));
  assert.equal(a.events[0].payload.inlineStyles[1], 'b { color: red }', 'short strings stay in the chunk');
  assert.equal(a.rawBytes, JSON.stringify(first.events).length);
  assert.ok(a.bytes < a.rawBytes, 'the head styles carried twice are stored once');
  assert.ok(b.bytes * 5 < a.bytes, 'the near-identical keyframe costs a fraction of the first: ' + b.bytes + ' vs ' + a.bytes);
  const recording = await store.getRecording(row.id);
  assert.equal(recording.bytes, a.bytes + b.bytes);
  assert.equal(recording.rawBytes, a.rawBytes + b.rawBytes);
  assert.ok(recording.bytes * 2 < recording.rawBytes);
  assert.equal(backend._state.meta.get('totalBytes').value, recording.bytes);
  for (const part of backend._state.parts.values()) {
    assert.equal(part.recordingId, row.id);
    assert.equal(part.id, crypto.createHash('sha256').update(part.text, 'utf8').digest('hex').slice(0, 32),
      'a part id is the first 128 bits of the SHA-256 of its UTF-8 text');
  }

  const chunks = await store.readTrackChunks(row.id, 'primary');
  assert.deepEqual(chunks.map(c => c.events), [first.events, second.events]);
  assert.equal(JSON.stringify(chunks[1].events), JSON.stringify(second.events));
  assert.equal('enc' in chunks[0], false, 'a read row holds plain values');
  const events = await store.readTrackEvents(row.id, 'primary');
  assert.deepEqual(events, [first.events[0], second.events[0], second.events[1]]);

  // A string of several pieces reads as its value however the player reads it.
  const payload = events[1].payload;
  assert.equal(typeof payload.html, 'string');
  assert.equal(Object.assign({}, payload).html, edited);
  assert.equal({ ...payload }.styleSources[0].cssText, css);
  assert.deepEqual(payload.inlineStyles.map(text => text.length), [css.length, 16]);
  assert.equal(structuredClone(payload).html, edited);
  payload.html = '<p>replaced</p>';
  assert.equal(payload.html, '<p>replaced</p>', 'assigning gives a plain value');
  assert.equal(Object.getOwnPropertyDescriptor(payload, 'html').value, '<p>replaced</p>');
});

test('chunks without long strings are stored and charged exactly as before', async () => {
  const backend = fresh();
  const row = await store.createRecording({ correlation: 'small' });
  const small = chunk('primary', 0, 0, [snapshotEvent(1, '<p>' + 'x'.repeat(4000) + '</p>'), mutationEvent(2)]);
  await store.appendChunks(row.id, [small]);
  const stored = storedChunk(backend, row.id, 'primary', 0, 0);
  assert.equal('enc' in stored, false);
  assert.equal('rawBytes' in stored, false);
  assert.equal(stored.bytes, JSON.stringify(small.events).length);
  assert.deepEqual(stored.events, small.events);
  assert.equal(backend._state.parts.size, 0);
  const recording = await store.getRecording(row.id);
  assert.equal(recording.bytes, stored.bytes);
  assert.equal('rawBytes' in recording, false, 'a recording that never stored parts gains no field');
  assert.deepEqual((await store.readTrackChunks(row.id, 'primary'))[0], stored);
});

test('the cap counts stored bytes, and a rejected or failed chunk is charged once', async () => {
  const html = pageText(200_000, 2);
  const nearly = html.slice(0, 150_000) + '<i>new</i>' + html.slice(150_010);
  const keyframe = (seq, text) => chunk('primary', 0, seq, [snapshotEvent(seq + 1, text)]);

  // Stored whole, these two would not fit under a 300 KB cap.
  let backend = fresh({ maxRecordingBytes: 300_000 });
  let row = await store.createRecording({ correlation: 'cap' });
  await store.appendChunks(row.id, [keyframe(0, html)]);
  const fits = await store.appendChunks(row.id, [keyframe(1, nearly)]);
  assert.equal(fits.accepted, 1);
  assert.equal(fits.truncated, false);
  const cappedBytes = (await store.getRecording(row.id)).bytes;
  assert.ok(cappedBytes < 300_000);

  // A chunk the cap refuses leaves no parts behind.
  backend = fresh({ maxRecordingBytes: 50_000 });
  row = await store.createRecording({ correlation: 'refused' });
  const refused = await store.appendChunks(row.id, [keyframe(0, html)]);
  assert.equal(refused.accepted, 0);
  assert.equal(refused.truncated, true);
  assert.equal(backend._state.parts.size, 0);
  assert.equal(backend._state.chunks.size, 0);

  // A commit that fails is charged once when the batch comes again.
  backend = fresh();
  row = await store.createRecording({ correlation: 'retry-parts' });
  const control = await store.createRecording({ correlation: 'control' });
  const batch = seq => ({ trackId: 'primary', segment: 0, seq, lastAckedSeq: -1 });
  await store.appendChunks(row.id, [keyframe(0, html)], batch(0));
  await store.appendChunks(control.id, [keyframe(0, html)], batch(0));
  await store.appendChunks(control.id, [keyframe(1, nearly)], batch(1));
  const commit = backend.commit;
  let failures = 1;
  backend.commit = async function (input) {
    if (failures > 0 && (input.parts || []).length) {
      failures--;
      throw new Error('transient IndexedDB failure');
    }
    return commit.call(this, input);
  };
  await assert.rejects(store.appendChunks(row.id, [keyframe(1, nearly)], batch(1)), /transient/);
  const retried = await store.appendChunks(row.id, [keyframe(1, nearly)], batch(1));
  assert.equal(retried.accepted, 1);
  const [after, reference] = await Promise.all([store.getRecording(row.id), store.getRecording(control.id)]);
  assert.equal(after.bytes, reference.bytes);
  assert.equal(after.rawBytes, reference.rawBytes);
  assert.equal(backend._state.meta.get('totalBytes').value, after.bytes + reference.bytes);
  const partsOf = id => Array.from(backend._state.parts.values()).filter(part => part.recordingId === id).length;
  assert.equal(partsOf(row.id), partsOf(control.id));

  // Appends racing for the same recording store each piece once.
  backend = fresh();
  row = await store.createRecording({ correlation: 'parallel-parts' });
  const results = await Promise.all([keyframe(0, html), keyframe(1, html), keyframe(2, html)]
    .map(item => store.appendChunks(row.id, [item])));
  assert.deepEqual(results.map(result => result.accepted), [1, 1, 1]);
  assert.equal(backend._state.parts.size, new Set(store._splitTextForTests(html)).size);
  for (const seq of [1, 2]) {
    const repeat = storedChunk(backend, row.id, 'primary', 0, seq);
    assert.equal(repeat.bytes, JSON.stringify(repeat.events).length, 'a repeat costs only its markers');
  }
});

test('surrogate pairs stay whole; lone surrogates, marker-like objects and own __proto__ keys round-trip', async () => {
  // Supplementary-plane CJK ideographs, two UTF-16 units each, with ASCII between.
  let astral = '';
  for (let i = 0; astral.length < 120_000; i++) {
    astral += String.fromCodePoint(0x20000 + ((i * 7919) % 20000)) + (i % 5 === 0 ? ' x' : '');
  }
  const pieces = store._splitTextForTests(astral);
  assert.ok(pieces.length > 3);
  assert.equal(pieces.join(''), astral);
  for (const piece of pieces) {
    assert.ok(piece.isWellFormed(), 'no piece ends or starts between the halves of a pair');
  }
  // A long run of pairs reaches the largest piece size without a boundary.
  const pairs = 'a' + '\u{20000}'.repeat(20_000);
  const forced = store._splitTextForTests(pairs);
  assert.equal(forced.join(''), pairs);
  assert.ok(forced.every(piece => piece.isWellFormed() && piece.length <= 28672));

  const backend = fresh();
  const row = await store.createRecording({ correlation: 'edge' });
  const lone = 'a'.repeat(5000) + '\uD800' + 'b'.repeat(5000);
  const page = pageText(20_000, 4);
  const odd = JSON.parse('{"__proto__": {"polluted": true}, "streamSessionId": "s1", "snapshotId": 1}');
  odd.html = page;
  odd.title = lone;
  const events = [
    { t: 1, type: 'ext:dom-snapshot', payload: odd },
    { t: 2, type: 'ext:dom-mutations', payload: { mutations: [{ op: 'text', nid: '4', text: astral }] } }
  ];
  await store.appendChunks(row.id, [chunk('primary', 0, 0, events)]);
  const packed = storedChunk(backend, row.id, 'primary', 0, 0);
  assert.equal(packed.enc, 1);
  assert.equal(packed.events[0].payload.title, lone, 'a string UTF-8 cannot carry exactly stays in the chunk');
  assert.ok(isMarker(packed.events[0].payload.html) && isMarker(packed.events[1].payload.mutations[0].text));
  assert.ok(Object.prototype.hasOwnProperty.call(packed.events[0].payload, '__proto__'), 'the copy keeps an own __proto__ key');

  // An object that already owns the marker key keeps the whole chunk as it is.
  const collision = [{ t: 3, type: 'ext:dom-snapshot', payload: {
    html: page, htmlAttrs: JSON.parse('{"$fsbParts": ["0123456789abcdef0123456789abcdef"]}'), streamSessionId: 's1', snapshotId: 3
  } }];
  await store.appendChunks(row.id, [chunk('primary', 0, 1, collision)]);
  const whole = storedChunk(backend, row.id, 'primary', 0, 1);
  assert.equal('enc' in whole, false);
  assert.deepEqual(whole.events, collision);

  const read = await store.readTrackChunks(row.id, 'primary');
  assert.deepEqual(read[0].events, events);
  assert.equal(read[0].events[0].payload.title, lone);
  assert.equal(read[0].events[1].payload.mutations[0].text, astral);
  assert.ok(Object.prototype.hasOwnProperty.call(read[0].events[0].payload, '__proto__'));
  assert.equal(Object.getPrototypeOf(read[0].events[0].payload), Object.prototype);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(read[1].events, collision);
});

test('a poster frame reads from a keyframe stored in parts, with and without a saved key', async () => {
  const backend = fresh();
  const row = await store.createRecording({ correlation: 'poster-parts' });
  const html = pageText(60_000, 5);
  const result = await store.appendChunks(row.id, [chunk('primary', 0, 0, [snapshotEvent(1, html), mutationEvent(2)])]);
  assert.deepEqual(result.posterFrameKey, [row.id, 'primary', 0, 0]);
  assert.ok(isMarker(storedChunk(backend, row.id, 'primary', 0, 0).events[0].payload.html));
  const frame = await store.readPreviewFrame(row.id);
  assert.deepEqual(frame.key, [row.id, 'primary', 0, 0]);
  assert.equal(frame.event.payload.html, html);
  delete backend._state.recordings.get(row.id).posterFrameKey;
  assert.equal((await store.readPreviewFrame(row.id)).event.payload.html, html, 'legacy rows find the frame by scanning');
  assert.equal((await store.readPreviewFrame(row.id, frame.key)).event.payload.html, html);
  backend._state.parts.delete(backend._state.parts.keys().next().value);
  assert.equal(await store.readPreviewFrame(row.id, frame.key), null, 'a frame with a missing part has no preview');
});

test('deletion, eviction and sweeps remove parts; old rows mix with new ones; a missing part fails the read', async () => {
  const html = pageText(120_000, 6);
  const keyframe = (seq, text) => chunk('primary', 0, seq, [snapshotEvent(seq + 1, text)]);
  const partsOf = (backend, id) => Array.from(backend._state.parts.values()).filter(part => part.recordingId === id);

  // Each recording keeps its own copy, so deleting one leaves the other whole.
  let backend = fresh();
  const keep = await store.createRecording({ correlation: 'keep', historySessionId: 'keep' });
  const drop = await store.createRecording({ correlation: 'drop', historySessionId: 'drop' });
  await store.appendChunks(keep.id, [keyframe(0, html)]);
  await store.appendChunks(drop.id, [keyframe(0, html)]);
  assert.equal(partsOf(backend, keep.id).length, partsOf(backend, drop.id).length);
  await store.deleteByHistorySessionIds(['drop']);
  assert.deepEqual(partsOf(backend, drop.id), []);
  assert.ok(partsOf(backend, keep.id).length > 0);
  assert.equal((await store.readTrackEvents(keep.id, 'primary'))[0].payload.html, html);

  // Eviction for the total budget takes the parts with the recording.
  const stored = (await store.getRecording(keep.id)).bytes;
  backend = fresh({ maxTotalBytes: Math.round(stored * 1.5) });
  const oldest = await store.createRecording({ correlation: 'oldest', startedAt: 1 });
  await store.appendChunks(oldest.id, [keyframe(0, html)]);
  await store.finishRecording(oldest.id, 10);
  const live = await store.createRecording({ correlation: 'live', startedAt: 2 });
  await store.appendChunks(live.id, [keyframe(0, pageText(120_000, 8))]);
  assert.equal(await store.getRecording(oldest.id), null);
  assert.deepEqual(partsOf(backend, oldest.id), []);
  assert.ok(partsOf(backend, live.id).length > 0);

  // Stray parts without a recording are swept.
  backend = fresh();
  await backend.commit({ parts: [{ recordingId: 'rec_missing', id: '00', text: 'stray' }] });
  const swept = await store.sweepOrphans({ now: Date.now() });
  assert.equal(swept.orphanChunkSets, 1);
  assert.equal(backend._state.parts.size, 0);

  // A row stored whole before this change and a new one share a track.
  backend = fresh();
  const mixed = await store.createRecording({ correlation: 'mixed' });
  const legacy = keyframe(0, html);
  await backend.commit({ chunks: [Object.assign({ recordingId: mixed.id, t0: 1, t1: 1, keyframeAt: 1, bytes: 9 }, legacy)] });
  const next = html.slice(0, 60_000) + '<em>later</em>' + html.slice(60_014);
  await store.appendChunks(mixed.id, [keyframe(1, next)]);
  assert.equal('enc' in storedChunk(backend, mixed.id, 'primary', 0, 0), false);
  assert.equal(storedChunk(backend, mixed.id, 'primary', 0, 1).enc, 1);
  assert.deepEqual((await store.readTrackChunks(mixed.id, 'primary')).map(c => c.events), [legacy.events, keyframe(1, next).events]);

  // A part that went missing fails the read instead of playing wrong text.
  store._setBackendForTests(backend);
  backend._state.parts.delete(backend._state.parts.keys().next().value);
  await assert.rejects(store.readTrackChunks(mixed.id, 'primary'), /parts are missing/);
});

test('text is cut the same way every time, within bounds, and mostly the same after a small edit', () => {
  const text = pageText(400_000, 3);
  const pieces = store._splitTextForTests(text);
  assert.deepEqual(store._splitTextForTests(text), pieces);
  assert.equal(pieces.join(''), text);
  assert.ok(pieces.length > 10);
  pieces.forEach((piece, index) => {
    assert.ok(piece.length <= 28672, 'at most the largest piece size');
    if (index < pieces.length - 1) assert.ok(piece.length >= 4096, 'only the last piece may be shorter');
  });
  const edited = text.slice(0, 200_000) + 'one small edit' + text.slice(200_008);
  const after = store._splitTextForTests(edited);
  const before = new Set(pieces);
  const shared = after.filter(piece => before.has(piece)).length;
  assert.ok(shared >= after.length - 3, shared + ' of ' + after.length + ' pieces repeat');
  assert.deepEqual(store._splitTextForTests('y'.repeat(4096)), ['y'.repeat(4096)]);
  assert.deepEqual(store._splitTextForTests('short'), ['short']);
});
