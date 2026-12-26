/**
 * Local storage for page recordings (video-style session playback).
 *
 * While an automation session runs, utils/page-recorder-host.js streams each
 * acted-on tab's DOM capture here in chunks. ui/recording-player.html reads it
 * back. Everything stays on this device, in IndexedDB.
 *
 * Model: one recording per session correlation, one track per tab, one segment
 * per document, chunks numbered within a segment. A chunk whose first event is
 * a snapshot is a keyframe; playback seeks from the nearest keyframe.
 *
 * Every keyframe carries the whole page again, so long strings (body HTML,
 * stylesheet text) are stored once per recording in the parts store and the
 * chunk keeps a marker in their place (see "Repeated text" below). Reads put
 * the strings back, so a recording reads as it was captured.
 *
 * Loaded by the service worker (importScripts) and by extension pages
 * (<script src>), so it only touches globalScope.indexedDB.
 */
(function (globalScope) {
  'use strict';

  var DB_NAME = 'fsb-page-recordings';
  var DB_VERSION = 3;
  var RECORDING_STORE = 'recordings';
  var CHUNK_STORE = 'chunks';
  var MARKER_STORE = 'markers';
  var META_STORE = 'meta';
  var POSTER_STORE = 'posters';
  var PART_STORE = 'parts';
  var TOTAL_BYTES_KEY = 'totalBytes';

  var MIB = 1024 * 1024;
  var DEFAULT_LIMITS = {
    maxRecordingBytes: 64 * MIB, // per recording; capture stops, markers continue
    maxTotalBytes: 1024 * MIB, // all recordings; oldest finished ones are evicted first
    unlinkedGraceMs: 60 * 60 * 1000, // finished but never linked to a history row
    staleLiveMs: 6 * 60 * 60 * 1000 // a live row this quiet was left behind by a crash
  };

  var STATUS_RECORDING = 'recording';
  var STATUS_FINISHED = 'finished';

  var _limits = Object.assign({}, DEFAULT_LIMITS);
  var _dbPromise = null;
  var _backendOverride = null;
  var _indexedDbBackend = null;
  var _writeTail = Promise.resolve();
  var _knownParts = new Map(); // recording id -> Set of part ids committed (write side)
  var _partCache = null; // { recordingId, texts: Map } of the recording read last

  function clone(value, fallback) {
    if (value === undefined) return fallback;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_error) {
      return fallback;
    }
  }

  function now() {
    return Date.now();
  }

  function randomSuffix() {
    try {
      if (globalScope.crypto && typeof globalScope.crypto.randomUUID === 'function') {
        return globalScope.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
      }
    } catch (_error) { /* fall through */ }
    return Math.random().toString(36).slice(2, 14);
  }

  function newRecordingId() {
    return 'rec_' + now().toString(36) + '_' + randomSuffix();
  }

  function eventsBytes(events) {
    try {
      return JSON.stringify(events || []).length;
    } catch (_error) {
      return 0;
    }
  }

  function enqueueWrite(fn) {
    var next = _writeTail.then(fn, fn);
    _writeTail = next.catch(function () {});
    return next;
  }

  // ---------------------------------------------------------------------------
  // IndexedDB backend
  // ---------------------------------------------------------------------------

  function requestResult(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('IndexedDB request failed')); };
    });
  }

  function transactionDone(transaction) {
    return new Promise(function (resolve, reject) {
      transaction.oncomplete = function () { resolve(); };
      transaction.onabort = function () { reject(transaction.error || new Error('IndexedDB transaction aborted')); };
      transaction.onerror = function () { reject(transaction.error || new Error('IndexedDB transaction failed')); };
    });
  }

  function ensureIndex(store, name, keyPath, options) {
    if (!store.indexNames.contains(name)) store.createIndex(name, keyPath, options || {});
  }

  function openDatabase() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise(function (resolve, reject) {
      if (!globalScope.indexedDB) {
        reject(new Error('IndexedDB is unavailable'));
        return;
      }
      var request = globalScope.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        var db = request.result;
        var recordings = db.objectStoreNames.contains(RECORDING_STORE)
          ? request.transaction.objectStore(RECORDING_STORE)
          : db.createObjectStore(RECORDING_STORE, { keyPath: 'id' });
        ensureIndex(recordings, 'byHistorySessionId', 'historySessionId');
        ensureIndex(recordings, 'byCorrelation', 'correlation');
        ensureIndex(recordings, 'byStatus', 'status');
        ensureIndex(recordings, 'byEndedAt', 'endedAt');

        var chunks = db.objectStoreNames.contains(CHUNK_STORE)
          ? request.transaction.objectStore(CHUNK_STORE)
          : db.createObjectStore(CHUNK_STORE, { keyPath: ['recordingId', 'trackId', 'segment', 'seq'] });
        ensureIndex(chunks, 'byRecording', 'recordingId');
        // Sparse: only keyframe chunks carry keyframeAt.
        ensureIndex(chunks, 'byKeyframe', ['recordingId', 'trackId', 'keyframeAt']);

        var markers = db.objectStoreNames.contains(MARKER_STORE)
          ? request.transaction.objectStore(MARKER_STORE)
          : db.createObjectStore(MARKER_STORE, { keyPath: ['recordingId', 't', 'mid'] });
        ensureIndex(markers, 'byRecording', 'recordingId');

        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(POSTER_STORE)) db.createObjectStore(POSTER_STORE);
        // Version 3. Rows written before it have no parts and read as they are.
        if (!db.objectStoreNames.contains(PART_STORE)) {
          db.createObjectStore(PART_STORE, { keyPath: ['recordingId', 'id'] });
        }
      };
      request.onsuccess = function () {
        var db = request.result;
        db.onversionchange = function () { db.close(); _dbPromise = null; };
        resolve(db);
      };
      request.onerror = function () {
        _dbPromise = null;
        reject(request.error || new Error('Could not open page recordings'));
      };
    });
    return _dbPromise;
  }

  // Every part of one recording. Ids are strings, which sort before an array.
  function partRange(recordingId) {
    return IDBKeyRange.bound([recordingId], [recordingId, []]);
  }

  function deleteByIndex(store, indexName, key) {
    return new Promise(function (resolve, reject) {
      var cursorRequest = store.index(indexName).openKeyCursor(IDBKeyRange.only(key));
      cursorRequest.onsuccess = function () {
        var cursor = cursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
      cursorRequest.onerror = function () { reject(cursorRequest.error); };
    });
  }

  function createIndexedDbBackend() {
    return {
      kind: 'indexeddb',
      async getRecording(id) {
        var db = await openDatabase();
        var tx = db.transaction(RECORDING_STORE, 'readonly');
        return clone(await requestResult(tx.objectStore(RECORDING_STORE).get(id)), null);
      },
      async listRecordings() {
        var db = await openDatabase();
        var tx = db.transaction(RECORDING_STORE, 'readonly');
        return clone(await requestResult(tx.objectStore(RECORDING_STORE).getAll()), []);
      },
      async hasChunkKeys(keys) {
        var db = await openDatabase();
        var chunks = db.transaction(CHUNK_STORE, 'readonly').objectStore(CHUNK_STORE);
        return Promise.all(keys.map(function (key) {
          return requestResult(chunks.getKey(key)).then(function (result) { return result !== undefined; });
        }));
      },
      async getChunks(recordingId, trackId) {
        var db = await openDatabase();
        var tx = db.transaction(CHUNK_STORE, 'readonly');
        var range = IDBKeyRange.bound(
          [recordingId, trackId, -Infinity, -Infinity],
          [recordingId, trackId, Infinity, Infinity]
        );
        // IndexedDB already gives each read its own structured clone.
        return requestResult(tx.objectStore(CHUNK_STORE).getAll(range));
      },
      async getPreviewChunk(recordingId, key) {
        var db = await openDatabase();
        var chunks = db.transaction(CHUNK_STORE, 'readonly').objectStore(CHUNK_STORE);
        if (key) return requestResult(chunks.get(key));
        var index = chunks.index('byKeyframe');
        // Track IDs are strings, which sort before an array in an IndexedDB key.
        var range = IDBKeyRange.bound([recordingId], [recordingId, []]);
        // Recordings made before posters have no saved frame key.
        var request = index.openCursor(range);
        var cursor = await requestResult(request);
        while (cursor && !hasPreviewFrame(cursor.value)) {
          cursor.continue();
          cursor = await requestResult(request);
        }
        return cursor?.value || null;
      },
      async getPoster(id) {
        var db = await openDatabase();
        return (await requestResult(db.transaction(POSTER_STORE).objectStore(POSTER_STORE).get(id))) || null;
      },
      async savePoster(id, blob) {
        var db = await openDatabase();
        // Deletion and a late render must never leave an orphan or overwrite a winner.
        var tx = db.transaction([RECORDING_STORE, POSTER_STORE], 'readwrite');
        var posters = tx.objectStore(POSTER_STORE);
        var done = transactionDone(tx);
        var recording = tx.objectStore(RECORDING_STORE).getKey(id);
        recording.onsuccess = function () {
          if (recording.result === undefined) return;
          var existing = posters.getKey(id);
          existing.onsuccess = function () {
            if (existing.result === undefined) posters.put(blob, id);
          };
        };
        await done;
        return recording.result !== undefined;
      },
      async getMarkers(recordingId) {
        var db = await openDatabase();
        var tx = db.transaction(MARKER_STORE, 'readonly');
        return clone(await requestResult(tx.objectStore(MARKER_STORE).index('byRecording').getAll(IDBKeyRange.only(recordingId))), []);
      },
      async getPartIds(recordingId) {
        var db = await openDatabase();
        var parts = db.transaction(PART_STORE, 'readonly').objectStore(PART_STORE);
        var keys = await requestResult(parts.getAllKeys(partRange(recordingId)));
        return keys.map(function (key) { return key[1]; });
      },
      // The parts named by ids that exist, or every part of the recording.
      async getParts(recordingId, ids) {
        var db = await openDatabase();
        var parts = db.transaction(PART_STORE, 'readonly').objectStore(PART_STORE);
        if (!ids) return requestResult(parts.getAll(partRange(recordingId)));
        var rows = await Promise.all(ids.map(function (id) {
          return requestResult(parts.get([recordingId, id]));
        }));
        return rows.filter(Boolean);
      },
      async listChunkRecordingIds() {
        var db = await openDatabase();
        var tx = db.transaction([CHUNK_STORE, MARKER_STORE, PART_STORE], 'readonly');
        var ids = new Set();
        async function collect(store) {
          await new Promise(function (resolve, reject) {
            var request = store.index('byRecording').openKeyCursor(null, 'nextunique');
            request.onsuccess = function () {
              var cursor = request.result;
              if (!cursor) {
                resolve();
                return;
              }
              ids.add(cursor.key);
              cursor.continue();
            };
            request.onerror = function () { reject(request.error); };
          });
        }
        await collect(tx.objectStore(CHUNK_STORE));
        await collect(tx.objectStore(MARKER_STORE));
        // Parts have no index: visit the first key of each recording and jump
        // past the rest of its range.
        await new Promise(function (resolve, reject) {
          var request = tx.objectStore(PART_STORE).openKeyCursor();
          request.onsuccess = function () {
            var cursor = request.result;
            if (!cursor) {
              resolve();
              return;
            }
            ids.add(cursor.key[0]);
            cursor.continue([cursor.key[0], []]);
          };
          request.onerror = function () { reject(request.error); };
        });
        return Array.from(ids);
      },
      async getMeta(key) {
        var db = await openDatabase();
        var tx = db.transaction(META_STORE, 'readonly');
        return clone(await requestResult(tx.objectStore(META_STORE).get(key)), null);
      },
      async commit(batch) {
        var db = await openDatabase();
        var parts = batch.parts || [];
        var stores = [RECORDING_STORE, CHUNK_STORE, MARKER_STORE, META_STORE];
        // Chunks and the parts they name land together or not at all.
        if (parts.length) stores.push(PART_STORE);
        var tx = db.transaction(stores, 'readwrite');
        var done = transactionDone(tx);
        (batch.recordings || []).forEach(function (row) { tx.objectStore(RECORDING_STORE).put(row); });
        (batch.chunks || []).forEach(function (row) { tx.objectStore(CHUNK_STORE).put(row); });
        (batch.markers || []).forEach(function (row) { tx.objectStore(MARKER_STORE).put(row); });
        (batch.meta || []).forEach(function (row) { tx.objectStore(META_STORE).put(row); });
        parts.forEach(function (row) { tx.objectStore(PART_STORE).put(row); });
        await done;
      },
      async deleteCascade(recordingIds, metaRows) {
        var db = await openDatabase();
        var tx = db.transaction([RECORDING_STORE, CHUNK_STORE, MARKER_STORE, META_STORE, POSTER_STORE, PART_STORE], 'readwrite');
        var done = transactionDone(tx);
        // Awaited below; the no-op handler keeps an early abort from surfacing
        // as an unhandled rejection while the cursor deletes are still pending.
        done.catch(function () {});
        var pending = [];
        (recordingIds || []).forEach(function (id) {
          tx.objectStore(RECORDING_STORE).delete(id);
          tx.objectStore(POSTER_STORE).delete(id);
          tx.objectStore(PART_STORE).delete(partRange(id));
          pending.push(deleteByIndex(tx.objectStore(CHUNK_STORE), 'byRecording', id));
          pending.push(deleteByIndex(tx.objectStore(MARKER_STORE), 'byRecording', id));
        });
        (metaRows || []).forEach(function (row) { tx.objectStore(META_STORE).put(row); });
        await Promise.all(pending);
        await done;
      }
    };
  }

  // ---------------------------------------------------------------------------
  // Memory backend (tests, and contexts without IndexedDB)
  // ---------------------------------------------------------------------------

  function createMemoryBackend() {
    var recordings = new Map();
    var chunks = new Map();
    var markers = new Map();
    var posters = new Map();
    var meta = new Map();
    var parts = new Map();
    function chunkKey(row) { return JSON.stringify([row.recordingId, row.trackId, row.segment, row.seq]); }
    function markerKey(row) { return JSON.stringify([row.recordingId, row.t, row.mid]); }
    function partKey(recordingId, id) { return JSON.stringify([recordingId, id]); }
    return {
      kind: 'memory',
      _state: { recordings: recordings, chunks: chunks, markers: markers, meta: meta, parts: parts },
      async getRecording(id) { return clone(recordings.get(id), null); },
      async listRecordings() { return clone(Array.from(recordings.values()), []); },
      async hasChunkKeys(keys) {
        return keys.map(function (key) { return chunks.has(JSON.stringify(key)); });
      },
      async getChunks(recordingId, trackId) {
        return clone(Array.from(chunks.values()).filter(function (row) {
          return row.recordingId === recordingId && row.trackId === trackId;
        }), []);
      },
      async getPreviewChunk(recordingId, key) {
        if (key) return clone(chunks.get(JSON.stringify(key)), null);
        return clone(Array.from(chunks.values()).find(row => row.recordingId === recordingId && hasPreviewFrame(row)), null);
      },
      async getPoster(id) { return posters.get(id) || null; },
      async savePoster(id, blob) {
        if (!recordings.has(id)) return false;
        if (!posters.has(id)) posters.set(id, blob);
        return true;
      },
      async getMarkers(recordingId) {
        return clone(Array.from(markers.values()).filter(function (row) {
          return row.recordingId === recordingId;
        }), []);
      },
      async getPartIds(recordingId) {
        var ids = [];
        parts.forEach(function (row) { if (row.recordingId === recordingId) ids.push(row.id); });
        return ids;
      },
      async getParts(recordingId, ids) {
        var rows = ids
          ? ids.map(function (id) { return parts.get(partKey(recordingId, id)); }).filter(Boolean)
          : Array.from(parts.values()).filter(function (row) { return row.recordingId === recordingId; });
        return clone(rows, []);
      },
      async listChunkRecordingIds() {
        var ids = new Set();
        chunks.forEach(function (row) { ids.add(row.recordingId); });
        markers.forEach(function (row) { ids.add(row.recordingId); });
        parts.forEach(function (row) { ids.add(row.recordingId); });
        return Array.from(ids);
      },
      async getMeta(key) { return clone(meta.get(key), null); },
      async commit(batch) {
        (batch.recordings || []).forEach(function (row) { recordings.set(row.id, clone(row, null)); });
        (batch.chunks || []).forEach(function (row) { chunks.set(chunkKey(row), clone(row, null)); });
        (batch.markers || []).forEach(function (row) { markers.set(markerKey(row), clone(row, null)); });
        (batch.meta || []).forEach(function (row) { meta.set(row.key, clone(row, null)); });
        (batch.parts || []).forEach(function (row) { parts.set(partKey(row.recordingId, row.id), clone(row, null)); });
      },
      async deleteCascade(recordingIds, metaRows) {
        var doomed = new Set(recordingIds || []);
        doomed.forEach(function (id) { recordings.delete(id); posters.delete(id); });
        Array.from(chunks.keys()).forEach(function (key) {
          if (doomed.has(chunks.get(key).recordingId)) chunks.delete(key);
        });
        Array.from(markers.keys()).forEach(function (key) {
          if (doomed.has(markers.get(key).recordingId)) markers.delete(key);
        });
        Array.from(parts.keys()).forEach(function (key) {
          if (doomed.has(parts.get(key).recordingId)) parts.delete(key);
        });
        (metaRows || []).forEach(function (row) { meta.set(row.key, clone(row, null)); });
      }
    };
  }

  function backend() {
    if (_backendOverride) return _backendOverride;
    if (!globalScope.indexedDB) {
      _backendOverride = createMemoryBackend();
      return _backendOverride;
    }
    if (!_indexedDbBackend) _indexedDbBackend = createIndexedDbBackend();
    return _indexedDbBackend;
  }

  // ---------------------------------------------------------------------------
  // Repeated text
  //
  // A keyframe follows nearly every action and page load, and each carries the
  // whole body HTML, the text of every stylesheet and a second copy of the head
  // styles, so consecutive keyframes are almost identical. A string of
  // PART_MIN_CHARS or more is cut into content-defined pieces. Each piece is
  // stored once per recording in the parts store under a hash of its text, and
  // the chunk keeps { $fsbParts: [ids] } in the string's place. Such a chunk
  // row carries enc: 1 and rawBytes, the size it would have had stored whole.
  // Rows without enc were stored whole and read as they are.
  // ---------------------------------------------------------------------------

  var CHUNK_ENCODING = 1;
  var PARTS_KEY = '$fsbParts';
  var PART_MIN_CHARS = 4096; // shorter strings stay in the chunk
  var PIECE_MIN_CHARS = 4096;
  var PIECE_MAX_CHARS = 28672;
  // The top 13 bits of the gear hash, which follow its last 20 to 32 chars:
  // about one cut per 8192 chars past the minimum.
  var PIECE_BOUNDARY_MASK = 0xfff80000 | 0;
  var GEAR_WINDOW = 32; // a 32-bit gear hash depends on its last 32 chars only
  var MAX_DEPTH = 64; // events nested deeper are stored whole
  var LONE_SURROGATE = /[\uD800-\uDFFF]/u;
  var _textEncoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  var _pieceBytes = null; // UTF-8 of the piece being hashed; 3 bytes per char at most

  // Fixed, so a recording that spans an update still cuts its text in the
  // same places. Boundaries only decide how much is shared, never what is read.
  var GEAR = (function () {
    var table = new Int32Array(256);
    var state = 0x2545f491;
    for (var i = 0; i < 256; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      table[i] = state;
    }
    return table;
  })();

  function isHighSurrogate(code) {
    return code >= 0xd800 && code <= 0xdbff;
  }

  /**
   * Cut text where the 32 chars before a position hash to a boundary, so an
   * edit changes only the pieces around it. Pieces hold PIECE_MIN_CHARS to
   * PIECE_MAX_CHARS chars (the last may hold fewer) and never end between
   * the halves of a surrogate pair.
   */
  function splitText(text) {
    var pieces = [];
    var length = text.length;
    var start = 0;
    while (length - start > PIECE_MIN_CHARS) {
      var end = Math.min(start + PIECE_MAX_CHARS, length);
      var cut = end;
      var hash = 0;
      var first = start + PIECE_MIN_CHARS - 1; // the last char of the shortest piece
      var i = first - GEAR_WINDOW + 1;
      for (; i < first; i++) hash = ((hash << 1) + GEAR[text.charCodeAt(i) & 0xff]) | 0;
      for (; i < end; i++) {
        var code = text.charCodeAt(i);
        hash = ((hash << 1) + GEAR[code & 0xff]) | 0;
        if ((hash & PIECE_BOUNDARY_MASK) === 0 && !isHighSurrogate(code)) {
          cut = i + 1;
          break;
        }
      }
      if (cut === end && end < length && isHighSurrogate(text.charCodeAt(end - 1))) cut = end - 1;
      pieces.push(text.slice(start, cut));
      start = cut;
    }
    if (start < length) pieces.push(text.slice(start));
    return pieces;
  }

  function hex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }

  // As utils/mcp-lattice-journal.js hashes (Web Crypto, else node:crypto in a
  // test runtime without it), copied so this file stays self-contained.
  async function sha256(bytes) {
    if (globalScope.crypto && globalScope.crypto.subtle) {
      return new Uint8Array(await globalScope.crypto.subtle.digest('SHA-256', bytes));
    }
    if (typeof require === 'function') {
      var crypto = require('node:crypto');
      return new Uint8Array(crypto.createHash('sha256').update(bytes).digest());
    }
    throw new Error('SHA-256 is unavailable');
  }

  // 128 bits of SHA-256 over the piece's UTF-8 bytes. A part is written once
  // and a recording spans sites, so no page may forge a matching piece.
  // Encoded into one reused buffer: digest() copies its input before it
  // returns, and the node:crypto fallback hashes at once.
  async function partId(text) {
    if (!_pieceBytes) _pieceBytes = new Uint8Array(PIECE_MAX_CHARS * 3);
    var encoded = _textEncoder.encodeInto(text, _pieceBytes);
    var bytes = encoded.read === text.length ? _pieceBytes.subarray(0, encoded.written) : _textEncoder.encode(text);
    return hex((await sha256(bytes)).subarray(0, 16));
  }

  // UTF-8 turns every lone surrogate into U+FFFD, so two different strings
  // could hash alike. Such a string stays in the chunk.
  function isWellFormedText(text) {
    return typeof text.isWellFormed === 'function' ? text.isWellFormed() : !LONE_SURROGATE.test(text);
  }

  // Defined rather than assigned, so an own "__proto__" key stays an own key.
  function defineData(target, key, value) {
    Object.defineProperty(target, key, { value: value, writable: true, enumerable: true, configurable: true });
  }

  function copyOwn(value) {
    if (Array.isArray(value)) return value.slice();
    var copy = {};
    Object.keys(value).forEach(function (key) { defineData(copy, key, value[key]); });
    return copy;
  }

  function isPlainObject(value) {
    var proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function isPartsMarker(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.prototype.hasOwnProperty.call(value, PARTS_KEY);
  }

  function isPartIdList(ids) {
    return Array.isArray(ids) && ids.length > 0 && ids.every(function (id) { return typeof id === 'string'; });
  }

  /**
   * value with every long string swapped for a marker, copying only the
   * objects on the way to one. state.refs collects each marker with its
   * pieces; state.whole means the chunk must be stored as it is.
   */
  function packValue(value, state, depth) {
    if (typeof value === 'string') {
      if (value.length < PART_MIN_CHARS || !isWellFormedText(value)) return value;
      var pieces = state.split.get(value);
      if (!pieces) state.split.set(value, pieces = splitText(value));
      var marker = {};
      state.refs.push({ marker: marker, pieces: pieces });
      return marker;
    }
    if (value === null || typeof value !== 'object') return value;
    var isArray = Array.isArray(value);
    // Plain data only: an object that owns the marker key would read back as
    // a marker, and other objects might not survive the copy.
    if (depth >= MAX_DEPTH ||
        (!isArray && (!isPlainObject(value) || Object.prototype.hasOwnProperty.call(value, PARTS_KEY)))) {
      state.whole = true;
      return value;
    }
    var keys = isArray ? null : Object.keys(value);
    var count = isArray ? value.length : keys.length;
    var copy = null;
    for (var i = 0; i < count; i++) {
      var key = isArray ? i : keys[i];
      var child = value[key];
      var packed = packValue(child, state, depth + 1);
      if (state.whole) return value;
      if (packed !== child) {
        if (!copy) copy = copyOwn(value);
        defineData(copy, key, packed);
      }
    }
    return copy || value;
  }

  // { events, refs } for a chunk with long strings, or null to store it whole.
  // split keeps the pieces of every string the batch has cut, so a string it
  // repeats (each snapshot carries the head styles twice) is cut only once.
  function dehydrateChunk(row, split) {
    if (!_textEncoder) return null;
    var state = { refs: [], whole: false, split: split };
    var events = packValue(row.events, state, 0);
    return state.whole || !state.refs.length ? null : { events: events, refs: state.refs };
  }

  // Names the pieces in every marker, hashing a repeated string once.
  async function hashPieces(plans) {
    var pending = new Map(); // pieces -> Promise of their ids
    plans.forEach(function (plan) {
      (plan ? plan.refs : []).forEach(function (ref) {
        if (!pending.has(ref.pieces)) pending.set(ref.pieces, Promise.all(ref.pieces.map(partId)));
      });
    });
    var lists = Array.from(pending.keys());
    var ids = await Promise.all(lists.map(function (pieces) { return pending.get(pieces); }));
    lists.forEach(function (pieces, index) { pending.set(pieces, ids[index]); });
    plans.forEach(function (plan) {
      (plan ? plan.refs : []).forEach(function (ref) {
        ref.ids = pending.get(ref.pieces);
        ref.marker[PARTS_KEY] = ref.ids.slice();
      });
    });
  }

  // The ids of the parts a recording already has: read once, then kept up to
  // date as commits land. A recording without chunks has no parts yet.
  async function knownPartIds(recordingId, row) {
    var known = _knownParts.get(recordingId);
    if (!row.chunkCount) known = new Set();
    else if (!known) known = new Set(await backend().getPartIds(recordingId));
    _knownParts.set(recordingId, known);
    return known;
  }

  /**
   * The row to store for a chunk with long strings, and the parts it adds:
   * those neither stored nor added earlier in the batch. It is charged what
   * it adds, and never more than storing it whole would cost.
   */
  function packedChunk(recordingId, chunk, plan, known, batchIds) {
    var parts = [];
    var adding = new Set();
    var addedChars = 0;
    plan.refs.forEach(function (ref) {
      ref.ids.forEach(function (id, index) {
        if (known.has(id) || batchIds.has(id) || adding.has(id)) return;
        adding.add(id);
        parts.push({ recordingId: recordingId, id: id, text: ref.pieces[index] });
        addedChars += ref.pieces[index].length;
      });
    });
    var row = Object.assign({}, chunk, {
      events: plan.events,
      bytes: Math.min(chunk.bytes, eventsBytes(plan.events) + addedChars),
      enc: CHUNK_ENCODING,
      rawBytes: chunk.bytes
    });
    return { row: row, parts: parts };
  }

  function isPackedRow(row) {
    if (!row || row.enc === undefined) return false;
    if (row.enc !== CHUNK_ENCODING) throw new Error('Unsupported recording chunk encoding');
    return true;
  }

  // Every marker in value, with the object or array that holds it.
  function collectMarkers(value, found, depth) {
    if (value === null || typeof value !== 'object') return found;
    if (depth >= MAX_DEPTH) throw new Error('Recording chunk is nested too deeply');
    var isArray = Array.isArray(value);
    var keys = isArray ? null : Object.keys(value);
    var count = isArray ? value.length : keys.length;
    for (var i = 0; i < count; i++) {
      var key = isArray ? i : keys[i];
      var child = value[key];
      if (child === null || typeof child !== 'object') continue;
      if (!isPartsMarker(child)) collectMarkers(child, found, depth + 1);
      else if (isPartIdList(child[PARTS_KEY])) found.push({ holder: value, key: key, ids: child[PARTS_KEY] });
      else throw new Error('Recording chunk has a damaged part marker');
    }
    return found;
  }

  function uniquePartIds(found) {
    var ids = new Set();
    found.forEach(function (entry) { entry.ids.forEach(function (id) { ids.add(id); }); });
    return Array.from(ids);
  }

  function textsById(parts) {
    var texts = new Map();
    (parts || []).forEach(function (part) {
      if (part && typeof part.id === 'string' && typeof part.text === 'string') texts.set(part.id, part.text);
    });
    return texts;
  }

  function hasEveryPart(texts, ids) {
    return ids.every(function (id) { return texts.has(id); });
  }

  // Concatenation rather than join: engines keep the result as a rope over
  // the shared pieces until its characters are read, so a typeof check copies
  // nothing, and the copy a reader makes is dropped once it is done.
  function joinedText(pieces) {
    var text = pieces[0];
    for (var i = 1; i < pieces.length; i++) text += pieces[i];
    return text;
  }

  /**
   * Put a stored string back. One piece is the part's own string, shared by
   * every keyframe that repeats it. Several are joined on each read, so the
   * player holds each piece once instead of a full copy per keyframe; for
   * typeof, property reads, Object.assign, spread, JSON and structured
   * clones the getter reads as the value. Assigning makes it a plain value.
   */
  function installText(holder, key, pieces) {
    if (pieces.length === 1) {
      defineData(holder, key, pieces[0]);
      return;
    }
    Object.defineProperty(holder, key, {
      enumerable: true,
      configurable: true,
      get: function () { return joinedText(pieces); },
      set: function (value) { defineData(this, key, value); }
    });
  }

  function installMarkers(found, texts) {
    found.forEach(function (entry) {
      installText(entry.holder, entry.key, entry.ids.map(function (id) { return texts.get(id); }));
    });
  }

  // Texts of a recording's parts by id. Keeps the recording read last, as the
  // player reads one track after another, and reads again once on a miss,
  // as a live recording grows; still missing ids fail the read.
  async function loadParts(recordingId, ids) {
    var cached = _partCache && _partCache.recordingId === recordingId ? _partCache.texts : null;
    if (cached && hasEveryPart(cached, ids)) return cached;
    var texts = textsById(await backend().getParts(recordingId));
    _partCache = { recordingId: recordingId, texts: texts };
    if (!hasEveryPart(texts, ids)) throw new Error('Recording parts are missing');
    return texts;
  }

  // Rows written with parts get their strings back, in place. Every id is
  // resolved before any getter is installed, so none can fail during playback.
  async function hydrateRows(recordingId, rows) {
    var packed = rows.filter(isPackedRow);
    var found = [];
    packed.forEach(function (row) { collectMarkers(row.events, found, 0); });
    if (found.length) installMarkers(found, await loadParts(recordingId, uniquePartIds(found)));
    packed.forEach(function (row) { delete row.enc; });
    return rows;
  }

  // Only the parts one event names; false when any is missing.
  async function hydrateEvent(recordingId, event) {
    var found = collectMarkers(event, [], 1);
    if (!found.length) return true;
    var ids = uniquePartIds(found);
    var texts = textsById(await backend().getParts(recordingId, ids));
    if (!hasEveryPart(texts, ids)) return false;
    installMarkers(found, texts);
    return true;
  }

  function forgetRecordingCaches(recordingId) {
    _knownParts.delete(recordingId);
    if (_partCache && _partCache.recordingId === recordingId) _partCache = null;
  }

  // ---------------------------------------------------------------------------
  // Store policy
  // ---------------------------------------------------------------------------

  async function readTotalBytes() {
    var row = await backend().getMeta(TOTAL_BYTES_KEY);
    return row && Number.isFinite(row.value) ? row.value : 0;
  }

  function totalRow(value) {
    return { key: TOTAL_BYTES_KEY, value: Math.max(0, value) };
  }

  function normalizeTrack(track) {
    var t = track || {};
    return {
      trackId: String(t.trackId || 'primary'),
      tabId: Number.isFinite(t.tabId) ? t.tabId : null,
      logicalTab: typeof t.logicalTab === 'string' ? t.logicalTab : null,
      startedAt: Number.isFinite(t.startedAt) ? t.startedAt : now(),
      endedAt: Number.isFinite(t.endedAt) ? t.endedAt : null,
      segments: Number.isFinite(t.segments) ? t.segments : 0
    };
  }

  async function createRecording(input) {
    var source = input || {};
    var row = {
      id: typeof source.id === 'string' && source.id ? source.id : newRecordingId(),
      correlation: String(source.correlation || ''),
      driver: source.driver === 'autopilot' ? 'autopilot' : 'mcp',
      agentId: typeof source.agentId === 'string' ? source.agentId : null,
      recordingRunId: typeof source.recordingRunId === 'string' ? source.recordingRunId : null,
      historySessionId: typeof source.historySessionId === 'string' && source.historySessionId ? source.historySessionId : null,
      status: STATUS_RECORDING,
      truncated: false,
      startedAt: Number.isFinite(source.startedAt) ? source.startedAt : now(),
      endedAt: null,
      updatedAt: now(),
      bytes: 0,
      chunkCount: 0,
      markerCount: 0,
      tracks: {}
    };
    return enqueueWrite(async function () {
      await backend().commit({ recordings: [row] });
      return clone(row, null);
    });
  }

  function getRecording(id) {
    return backend().getRecording(id);
  }

  async function listRecordings() {
    var rows = await backend().listRecordings();
    return rows.sort(function (a, b) { return (a.startedAt || 0) - (b.startedAt || 0); });
  }

  async function findRecordingByCorrelation(correlation, options) {
    var wantStatus = options && options.status;
    var rows = (await listRecordings()).filter(function (row) {
      return row.correlation === correlation && (!wantStatus || row.status === wantStatus);
    });
    return rows.length ? rows[rows.length - 1] : null;
  }

  async function findRecordingsByHistorySessionId(historySessionId) {
    return (await listRecordings()).filter(function (row) {
      return row.historySessionId === historySessionId;
    });
  }

  /**
   * Read-modify-write one recording row. `mutate(row)` edits the copy in place
   * or returns a replacement; returning false cancels the write.
   */
  function updateRecording(id, mutate) {
    return enqueueWrite(async function () {
      var row = await backend().getRecording(id);
      if (!row) return null;
      var result = typeof mutate === 'function' ? mutate(row) : Object.assign(row, mutate || {});
      if (result === false) return row;
      var next = result && typeof result === 'object' ? result : row;
      next.updatedAt = now();
      await backend().commit({ recordings: [next] });
      return clone(next, null);
    });
  }

  function upsertTrack(recordingId, track) {
    var normalized = normalizeTrack(track);
    return updateRecording(recordingId, function (row) {
      var existing = row.tracks[normalized.trackId];
      row.tracks[normalized.trackId] = existing
        ? Object.assign({}, existing, track, { trackId: normalized.trackId })
        : normalized;
    });
  }

  function linkHistorySession(recordingId, historySessionId) {
    return updateRecording(recordingId, function (row) {
      if (!historySessionId || row.historySessionId === historySessionId) return false;
      row.historySessionId = String(historySessionId);
      row.linkedAt = now();
    });
  }

  // `reason` is kept as endReason so the host can tell a recording it closed on
  // purpose (a history rollover) from one that only went idle.
  function finishRecording(recordingId, endedAt, reason) {
    return updateRecording(recordingId, function (row) {
      // It takes no chunks until it reopens; its part ids are read again then.
      _knownParts.delete(recordingId);
      if (row.status === STATUS_FINISHED) return false;
      row.status = STATUS_FINISHED;
      row.endedAt = Number.isFinite(endedAt) ? endedAt : now();
      if (typeof reason === 'string' && reason) row.endReason = reason;
      Object.keys(row.tracks || {}).forEach(function (trackId) {
        if (!Number.isFinite(row.tracks[trackId].endedAt)) row.tracks[trackId].endedAt = row.endedAt;
      });
    });
  }

  function normalizeChunk(recordingId, chunk) {
    var c = chunk || {};
    var events = Array.isArray(c.events) ? c.events : [];
    var row = {
      recordingId: recordingId,
      trackId: String(c.trackId || 'primary'),
      segment: Number.isFinite(c.segment) ? c.segment : 0,
      seq: Number.isFinite(c.seq) ? c.seq : 0,
      t0: Number.isFinite(c.t0) ? c.t0 : (events[0] && events[0].t) || 0,
      t1: Number.isFinite(c.t1) ? c.t1 : (events.length ? events[events.length - 1].t : 0),
      keyframe: c.keyframe === true,
      bytes: Number.isFinite(c.bytes) && c.bytes >= 0 ? c.bytes : eventsBytes(events),
      events: events
    };
    if (row.keyframe) row.keyframeAt = row.t0;
    return row;
  }

  /**
   * Append capture chunks to a live recording. Stops accepting once the
   * recording would pass maxRecordingBytes and marks it truncated; markers
   * keep working after that. Long strings go to the parts store (see
   * "Repeated text"), and the cap counts what is stored.
   */
  function appendChunks(recordingId, chunks, batch) {
    var incoming = (Array.isArray(chunks) ? chunks : []).map(function (chunk) {
      return normalizeChunk(recordingId, chunk);
    });
    return enqueueWrite(async function () {
      var row = await backend().getRecording(recordingId);
      if (!row) {
        forgetRecordingCaches(recordingId);
        return { accepted: 0, truncated: false, missing: true };
      }
      if (row.truncated) return { accepted: 0, truncated: true };
      var segmentKey = batch && JSON.stringify([batch.trackId, batch.segment]);
      var committed = batch && row.batchSequences && row.batchSequences[segmentKey];
      if (batch) {
        var previous = Number.isSafeInteger(committed) ? committed : batch.lastAckedSeq;
        if (batch.seq <= previous) return { accepted: 0, truncated: false };
        if (batch.seq !== previous + 1) throw new Error('Recording batch sequence gap');
      }
      // Older recordings have chunks but no batch checkpoint. A lost ACK
      // may resend those same keys after an upgrade or worker restart.
      if (incoming.length && row.chunkCount && !Number.isSafeInteger(committed)) {
        var exists = await backend().hasChunkKeys(incoming.map(function (chunk) {
          return [recordingId, chunk.trackId, chunk.segment, chunk.seq];
        }));
        incoming = incoming.filter(function (_, index) { return !exists[index]; });
      }
      // Chunks without a long string take the path they always took, with no
      // extra await before the ACK.
      var split = new Map();
      var plans = incoming.map(function (chunk) { return dehydrateChunk(chunk, split); });
      var known = null;
      if (plans.some(Boolean)) {
        try {
          await hashPieces(plans);
        } catch (_error) {
          // No Web Crypto in this context: store these chunks whole.
          plans = incoming.map(function () { return null; });
        }
        if (plans.some(Boolean)) known = await knownPartIds(recordingId, row);
      }
      var accepted = [];
      var acceptedRaw = [];
      var newParts = [];
      var batchIds = new Set();
      var addedBytes = 0;
      var addedRawBytes = 0;
      var truncated = false;
      for (var i = 0; i < incoming.length; i++) {
        var packed = plans[i] ? packedChunk(recordingId, incoming[i], plans[i], known, batchIds) : null;
        var stored = packed ? packed.row : incoming[i];
        if (row.bytes + addedBytes + stored.bytes > _limits.maxRecordingBytes) {
          truncated = true;
          break;
        }
        addedBytes += stored.bytes;
        addedRawBytes += incoming[i].bytes;
        accepted.push(stored);
        acceptedRaw.push(incoming[i]);
        (packed ? packed.parts : []).forEach(function (part) {
          batchIds.add(part.id);
          newParts.push(part);
        });
      }
      if (Number.isFinite(row.rawBytes) || accepted.some(isPackedRow)) {
        // What the recording would weigh stored whole. Until its first packed
        // chunk, everything was stored whole, so that starts at bytes.
        row.rawBytes = (Number.isFinite(row.rawBytes) ? row.rawBytes : row.bytes) + addedRawBytes;
      }
      row.bytes += addedBytes;
      row.chunkCount += accepted.length;
      var firstFrame = !row.posterFrameKey && acceptedRaw.find(hasPreviewFrame);
      if (firstFrame) row.posterFrameKey = [recordingId, firstFrame.trackId, firstFrame.segment, firstFrame.seq];
      row.updatedAt = now();
      if (truncated) row.truncated = true;
      if (batch && !truncated) {
        if (!row.batchSequences) row.batchSequences = {};
        row.batchSequences[segmentKey] = batch.seq;
      }
      var total = (await readTotalBytes()) + addedBytes;
      try {
        await backend().commit({ recordings: [row], chunks: accepted, parts: newParts, meta: [totalRow(total)] });
      } catch (error) {
        // The next write reads the recording's part ids back from storage.
        _knownParts.delete(recordingId);
        throw error;
      }
      if (known) newParts.forEach(function (part) { known.add(part.id); });
      if (total > _limits.maxTotalBytes) await evictForBudget(recordingId);
      var result = { accepted: accepted.length, truncated: truncated, bytes: row.bytes };
      if (firstFrame) result.posterFrameKey = row.posterFrameKey;
      return result;
    });
  }

  function appendMarkers(recordingId, markers) {
    var rows = (Array.isArray(markers) ? markers : []).map(function (marker, index) {
      var m = marker || {};
      return {
        recordingId: recordingId,
        t: Number.isFinite(m.t) ? m.t : now(),
        mid: typeof m.mid === 'string' && m.mid ? m.mid : (now().toString(36) + '-' + index + '-' + randomSuffix()),
        trackId: typeof m.trackId === 'string' ? m.trackId : null,
        kind: String(m.kind || 'note'),
        data: clone(m.data, {})
      };
    });
    return enqueueWrite(async function () {
      var row = await backend().getRecording(recordingId);
      if (!row) return { accepted: 0, missing: true };
      row.markerCount += rows.length;
      row.updatedAt = now();
      await backend().commit({ recordings: [row], markers: rows });
      return { accepted: rows.length };
    });
  }

  async function readTrackChunks(recordingId, trackId) {
    var rows = await backend().getChunks(recordingId, trackId);
    rows.sort(function (a, b) { return (a.segment - b.segment) || (a.seq - b.seq); });
    return rows.some(isPackedRow) ? hydrateRows(recordingId, rows) : rows;
  }

  function hasPreviewFrame(chunk) {
    var event = chunk?.events?.[0];
    if (!chunk?.keyframe || event?.type !== 'ext:dom-snapshot') return false;
    var html = event.payload?.html;
    if (typeof html === 'string') return html.length > 0;
    // A long body stored as parts; a marker always names at least one.
    return chunk.enc === CHUNK_ENCODING && isPartsMarker(html) && isPartIdList(html[PARTS_KEY]);
  }

  async function readPreviewFrame(recordingId, key) {
    if (!key) key = (await backend().getRecording(recordingId))?.posterFrameKey;
    if (key && key[0] !== recordingId) return null;
    var chunk = await backend().getPreviewChunk(recordingId, key);
    if (!hasPreviewFrame(chunk)) return null;
    var event = chunk.events[0];
    if (isPackedRow(chunk) && !(await hydrateEvent(recordingId, event))) return null;
    return { key: [recordingId, chunk.trackId, chunk.segment, chunk.seq], event: event };
  }

  async function readMarkers(recordingId) {
    var rows = await backend().getMarkers(recordingId);
    return rows.sort(function (a, b) { return (a.t - b.t) || (a.mid < b.mid ? -1 : a.mid > b.mid ? 1 : 0); });
  }

  /** Flatten a track into playback events ordered by time. */
  async function readTrackEvents(recordingId, trackId) {
    var chunks = await readTrackChunks(recordingId, trackId);
    var events = [];
    chunks.forEach(function (chunk) {
      (chunk.events || []).forEach(function (event) { events.push(event); });
    });
    events.sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
    return events;
  }

  // Deletion runs inside the write queue; callers that already hold it use the
  // *Now variant to avoid queueing behind themselves.
  async function deleteRecordingsNow(ids) {
    var unique = Array.from(new Set((ids || []).filter(Boolean)));
    if (unique.length === 0) return 0;
    unique.forEach(forgetRecordingCaches);
    var freed = 0;
    for (var i = 0; i < unique.length; i++) {
      var row = await backend().getRecording(unique[i]);
      if (row && Number.isFinite(row.bytes)) freed += row.bytes;
    }
    var total = Math.max(0, (await readTotalBytes()) - freed);
    await backend().deleteCascade(unique, [totalRow(total)]);
    return unique.length;
  }

  function deleteRecordings(ids) {
    return enqueueWrite(function () { return deleteRecordingsNow(ids); });
  }

  async function deleteByHistorySessionIds(historySessionIds) {
    var wanted = new Set((historySessionIds || []).map(String));
    if (wanted.size === 0) return 0;
    var rows = await listRecordings();
    return deleteRecordings(rows.filter(function (row) {
      return row.historySessionId && wanted.has(row.historySessionId);
    }).map(function (row) { return row.id; }));
  }

  async function clearAll(options) {
    var keepLive = !!(options && options.keepLive);
    var rows = await listRecordings();
    return deleteRecordings(rows.filter(function (row) {
      return !(keepLive && row.status === STATUS_RECORDING);
    }).map(function (row) { return row.id; }));
  }

  async function pruneOlderThan(cutoffMs, options) {
    if (!Number.isFinite(cutoffMs)) return 0;
    var driver = options && options.driver;
    var rows = await listRecordings();
    return deleteRecordings(rows.filter(function (row) {
      return row.status === STATUS_FINISHED && Number.isFinite(row.endedAt) && row.endedAt < cutoffMs &&
        (!driver || row.driver === driver);
    }).map(function (row) { return row.id; }));
  }

  // An agent that comes back to the same history run continues its recording
  // instead of starting a second one for the same history row.
  function reopenRecording(recordingId) {
    return updateRecording(recordingId, function (row) {
      if (row.status === STATUS_RECORDING || row.truncated) return false;
      row.status = STATUS_RECORDING;
      row.endedAt = null;
      delete row.endReason;
    });
  }

  // Oldest finished recordings go first; a live recording is never evicted.
  async function evictForBudget(protectedId) {
    var total = await readTotalBytes();
    if (total <= _limits.maxTotalBytes) return 0;
    var rows = (await backend().listRecordings())
      .filter(function (row) { return row.status === STATUS_FINISHED && row.id !== protectedId; })
      .sort(function (a, b) { return (a.endedAt || a.startedAt || 0) - (b.endedAt || b.startedAt || 0); });
    var doomed = [];
    for (var i = 0; i < rows.length && total > _limits.maxTotalBytes; i++) {
      doomed.push(rows[i].id);
      total -= rows[i].bytes || 0;
    }
    return deleteRecordingsNow(doomed);
  }

  /**
   * Housekeeping. Removes:
   *  - finished recordings whose history row is gone (when knownHistoryIds is given),
   *  - finished recordings that never got linked within unlinkedGraceMs,
   *  - chunks, markers and parts whose recording row is missing.
   * Live rows that stopped updating long ago are closed as finished.
   */
  function sweepOrphans(options) {
    var opts = options || {};
    var at = Number.isFinite(opts.now) ? opts.now : now();
    var known = Array.isArray(opts.knownHistoryIds) ? new Set(opts.knownHistoryIds.map(String)) : null;
    return enqueueWrite(async function () {
      var rows = await backend().listRecordings();
      var byId = new Set(rows.map(function (row) { return row.id; }));
      var doomed = [];
      var closed = [];
      rows.forEach(function (row) {
        if (row.status === STATUS_RECORDING) {
          if (at - (row.updatedAt || row.startedAt || 0) > _limits.staleLiveMs) {
            row.status = STATUS_FINISHED;
            row.endedAt = row.updatedAt || row.startedAt || at;
            closed.push(row);
          }
          return;
        }
        if (row.historySessionId) {
          if (known && !known.has(row.historySessionId)) doomed.push(row.id);
          return;
        }
        if (at - (row.endedAt || row.startedAt || 0) > _limits.unlinkedGraceMs) doomed.push(row.id);
      });
      if (closed.length) await backend().commit({ recordings: closed });
      var orphanIds = (await backend().listChunkRecordingIds()).filter(function (id) { return !byId.has(id); });
      var removed = await deleteRecordingsNow(doomed.concat(orphanIds));
      return { removed: removed, closed: closed.length, orphanChunkSets: orphanIds.length };
    });
  }

  function durationOf(row) {
    var end = Number.isFinite(row.endedAt) ? row.endedAt : row.updatedAt;
    return Math.max(0, (end || row.startedAt || 0) - (row.startedAt || 0));
  }

  /**
   * Summary keyed by history session id, for the Watch button of a conversation.
   * The newest recording wins when one history row has several. A live
   * recording has no duration yet: one that grew with every chunk would make
   * the summary, and so the stored index, change several times a second.
   */
  async function buildIndexSummary() {
    var rows = await listRecordings();
    var summary = {};
    rows.forEach(function (row) {
      if (!row.historySessionId || row.chunkCount <= 0) return;
      summary[row.historySessionId] = {
        recordingId: row.id,
        durationMs: row.status === STATUS_RECORDING ? null : durationOf(row),
        tracks: Object.keys(row.tracks || {}).length,
        state: row.status === STATUS_RECORDING ? 'recording' : (row.truncated ? 'truncated' : 'ready'),
        startedAt: row.startedAt
      };
    });
    return summary;
  }

  function configure(limits) {
    Object.keys(limits || {}).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_LIMITS, key) && Number.isFinite(limits[key]) && limits[key] > 0) {
        _limits[key] = limits[key];
      }
    });
    return Object.assign({}, _limits);
  }

  var api = {
    DB_NAME: DB_NAME,
    STATUS_RECORDING: STATUS_RECORDING,
    STATUS_FINISHED: STATUS_FINISHED,
    DEFAULT_LIMITS: Object.freeze(Object.assign({}, DEFAULT_LIMITS)),
    configure: configure,
    createRecording: createRecording,
    getRecording: getRecording,
    listRecordings: listRecordings,
    findRecordingByCorrelation: findRecordingByCorrelation,
    findRecordingsByHistorySessionId: findRecordingsByHistorySessionId,
    updateRecording: updateRecording,
    upsertTrack: upsertTrack,
    linkHistorySession: linkHistorySession,
    finishRecording: finishRecording,
    reopenRecording: reopenRecording,
    appendChunks: appendChunks,
    appendMarkers: appendMarkers,
    readTrackChunks: readTrackChunks,
    readPreviewFrame: readPreviewFrame,
    getPoster: function (id) { return backend().getPoster(id); },
    savePoster: function (id, blob) {
      if (!(blob instanceof Blob) || blob.type !== 'image/webp' || !blob.size) return Promise.resolve(false);
      return backend().savePoster(id, blob);
    },
    readTrackEvents: readTrackEvents,
    readMarkers: readMarkers,
    deleteRecordings: deleteRecordings,
    deleteByHistorySessionIds: deleteByHistorySessionIds,
    clearAll: clearAll,
    pruneOlderThan: pruneOlderThan,
    sweepOrphans: sweepOrphans,
    buildIndexSummary: buildIndexSummary,
    _createMemoryBackend: createMemoryBackend,
    _setBackendForTests: function (value) {
      _backendOverride = value || null;
      _writeTail = Promise.resolve();
      _knownParts.clear();
      _partCache = null;
    },
    _resetLimitsForTests: function () { _limits = Object.assign({}, DEFAULT_LIMITS); },
    _splitTextForTests: splitText
  };

  globalScope.FsbPageRecordingStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
