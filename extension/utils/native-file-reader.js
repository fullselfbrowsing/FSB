/**
 * Safari upload_file support -- read a local file through the container app.
 *
 * Chrome populates an <input type="file"> with CDP DOM.setFileInputFiles, which
 * hands the browser process an absolute path and lets IT do the disk read. That
 * command does not exist in Safari, and page JavaScript is forbidden from
 * reading the filesystem, so the bytes have to come from native code.
 *
 * TWO INDEPENDENT CONSTRAINTS APPLY, and this module is only the second one:
 *
 *   1. extension/background.js executeUploadFile() runs the sensitive-path
 *      denylist + audit chokepoint FIRST, in the service worker, before any
 *      native message is sent. That is unchanged from Chrome. The same rules
 *      then run on the symlink-resolved path the host reports, before any
 *      bytes are fetched (screenResolvedPath below).
 *   2. The container app will only serve files inside a folder the user
 *      explicitly granted (security-scoped bookmark, see GrantedRoots.swift).
 *      App Sandbox forbids reading arbitrary absolute paths -- this is true for
 *      the direct-download build too, not just the App Store one, because the
 *      extension target is sandboxed either way.
 *
 * A path must satisfy BOTH to be read.
 *
 * Safari caps a single native message near 1 MB, so a read is a handshake plus
 * N chunk fetches. sendNativeMessage (one-shot) is the right primitive here:
 * each step is a discrete request/response with no server-initiated push, which
 * is the opposite of the MCP bridge's needs (see ws/mcp-native-transport.js for
 * why THAT one uses connectNative instead).
 */

'use strict';

(function (globalScope) {
  const NATIVE_APP_ID = 'com.fullselfbrowsing.fsb';
  // Mirrors FileReadService.maxFileBytes. Enforced on both sides: the app so a
  // huge file is never read into memory, here so a misreporting host cannot
  // make the service worker reassemble something unbounded.
  const MAX_FILE_BYTES = 32 * 1024 * 1024;
  const MAX_CHUNKS = 512;

  /**
   * Human-readable text for each typed reason the native host can return.
   *
   * KNOWN LIMITATION: no_granted_folders is expected even after the user grants a folder.
   * The FSB app saves each grant as an app-scoped bookmark, and Apple lets only the
   * program that created one open it, so the extension process cannot. The text names the
   * limitation, so an agent does not keep sending the user back to "Grant Folder Access".
   * Not yet confirmed on a device; see safari/README.md, "Known gaps" and V8.
   */
  const REASON_TEXT = {
    no_granted_folders:
      'no granted folder could be opened. If no folder has been granted, open the FSB app and use "Grant Folder Access". ' +
      'Known limitation: in this version FSB for Safari can refuse even after a folder is granted, because the extension ' +
      'cannot open the grants the FSB app saves. A later update fixes this. Until then, ask the user to attach the file, ' +
      'or use drop_file for text content on a drop zone.',
    outside_granted_folders:
      'the file is outside every folder granted to FSB. Open the FSB app to grant the folder that contains it.',
    path_not_absolute: 'the path is not absolute.',
    not_a_file: 'the path is not a readable file.',
    file_too_large: 'the file exceeds the upload size limit.',
    read_failed: 'the file could not be read.',
    unknown_token: 'the read handle expired; retry the upload.',
    chunk_out_of_range: 'the native host returned an unexpected chunk index.',
    unverified_path: 'the native host did not report which file it opened, so the sensitive-path check could not run.',
    'denylist-error': 'the sensitive-path denylist failed while checking the resolved file.',
    native_unavailable:
      'the FSB companion app is not reachable. Make sure the FSB app has been launched at least once.'
  };

  function describeReason(reason, detail) {
    const base = REASON_TEXT[reason] || ('the native host reported "' + reason + '".');
    return detail ? base + ' (' + detail + ')' : base;
  }

  function sendNative(message) {
    const runtime = (globalScope.chrome && globalScope.chrome.runtime)
      || (globalScope.browser && globalScope.browser.runtime)
      || null;
    if (!runtime || typeof runtime.sendNativeMessage !== 'function') {
      return Promise.reject(Object.assign(new Error('native messaging unavailable'), { reason: 'native_unavailable' }));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        const lastErr = runtime.lastError;
        if (lastErr) {
          reject(Object.assign(new Error(lastErr.message || String(lastErr)), { reason: 'native_unavailable' }));
          return;
        }
        resolve(value);
      };
      let out;
      try {
        out = runtime.sendNativeMessage(NATIVE_APP_ID, message, done);
      } catch (err) {
        settled = true;
        reject(Object.assign(err, { reason: 'native_unavailable' }));
        return;
      }
      if (out && typeof out.then === 'function') {
        out.then((v) => { if (!settled) { settled = true; resolve(v); } },
                 (e) => { if (!settled) { settled = true; reject(Object.assign(e, { reason: 'native_unavailable' })); } });
      }
    });
  }

  async function releaseHandle(token) {
    try { await sendNative({ v: 1, t: 'readRelease', token: token }); } catch (_e) { /* best effort */ }
  }

  /**
   * The caller's denylist cleared the path it was GIVEN. A symlink inside a
   * granted folder can carry a harmless name while the host opened
   * ~/.ssh/id_rsa, so the same rules run again on the path the host resolved.
   * Fails closed: no reported path, or a screen that throws, refuses the read.
   */
  function screenResolvedPath(screen, resolvedPath) {
    if (typeof resolvedPath !== 'string' || !resolvedPath) {
      return { ok: false, reason: 'unverified_path', message: describeReason('unverified_path') };
    }
    let verdict;
    try {
      verdict = screen(resolvedPath);
    } catch (_e) {
      return { ok: false, reason: 'denylist-error', message: describeReason('denylist-error') };
    }
    if (verdict && verdict.denied) {
      const reason = verdict.reason || 'sensitive-path';
      return {
        ok: false,
        reason: reason,
        message: 'the file resolves to a path that matches a sensitive-path denylist rule (' + reason +
          '); uploading secrets is not permitted.'
      };
    }
    return null;
  }

  /**
   * Read a file for upload.
   *
   * @param {string} path absolute path, already cleared by the denylist gate
   * @param {{screenResolvedPath?: function(string): {denied:boolean, reason?:string}}} [options]
   *        screenResolvedPath re-runs the denylist on the path the host actually
   *        opened, before any chunk is fetched.
   * @returns {Promise<{ok:boolean, name?:string, mime?:string, size?:number,
   *                    dataB64?:string, reason?:string, message?:string}>}
   *          Never throws: every failure is a typed {ok:false, reason, message}
   *          so executeUploadFile can audit it like any other refusal.
   */
  async function readFile(path, options) {
    let opened;
    try {
      opened = await sendNative({ v: 1, t: 'readFile', path: path });
    } catch (err) {
      const reason = err && err.reason ? err.reason : 'native_unavailable';
      return { ok: false, reason: reason, message: describeReason(reason) };
    }

    if (!opened || opened.ok !== true || !opened.token) {
      const reason = (opened && opened.reason) || 'read_failed';
      return { ok: false, reason: reason, message: describeReason(reason, opened && opened.detail) };
    }

    const size = Number(opened.size) || 0;
    const chunks = Number(opened.chunks) || 0;
    if (size > MAX_FILE_BYTES || chunks > MAX_CHUNKS || chunks < 1) {
      // Do not trust the host's own bounds; release the handle and refuse.
      await releaseHandle(opened.token);
      return {
        ok: false,
        reason: 'file_too_large',
        message: describeReason('file_too_large', size + ' bytes / ' + chunks + ' chunks')
      };
    }

    if (options && typeof options.screenResolvedPath === 'function') {
      const refusal = screenResolvedPath(options.screenResolvedPath, opened.resolvedPath);
      if (refusal) {
        await releaseHandle(opened.token);
        return refusal;
      }
    }

    const parts = [];
    // The host frees a handle by itself only after serving the chunk marked
    // `last`. Every other exit -- a throw, a not-ok chunk, a host that never
    // marks the end -- must release it, or up to MAX_FILE_BYTES stays pinned
    // in the host until its TTL and each retry pins another copy.
    let drained = false;
    try {
      for (let i = 0; i < chunks; i += 1) {
        let chunk;
        try {
          chunk = await sendNative({ v: 1, t: 'readChunk', token: opened.token, i: i });
        } catch (err) {
          const reason = err && err.reason ? err.reason : 'read_failed';
          return { ok: false, reason: reason, message: describeReason(reason) };
        }
        if (!chunk || chunk.ok !== true || typeof chunk.data !== 'string') {
          const reason = (chunk && chunk.reason) || 'read_failed';
          return { ok: false, reason: reason, message: describeReason(reason, chunk && chunk.detail) };
        }
        parts.push(chunk.data);
        if (chunk.last === true) { drained = true; break; }
      }
    } finally {
      if (!drained) await releaseHandle(opened.token);
    }

    return {
      ok: true,
      name: String(opened.name || ''),
      mime: String(opened.mime || 'application/octet-stream'),
      size: size,
      // Base64 stays base64 all the way to the content script: it survives
      // structured-clone to the page context without any binary marshalling.
      dataB64: parts.join('')
    };
  }

  /** Granted roots, for diagnostics and for actionable error text. */
  async function grantStatus() {
    try {
      const res = await sendNative({ v: 1, t: 'grantStatus' });
      return { ok: res && res.ok === true, roots: (res && res.roots) || [] };
    } catch (_e) {
      return { ok: false, roots: [] };
    }
  }

  const api = { readFile: readFile, grantStatus: grantStatus, describeReason: describeReason,
                MAX_FILE_BYTES: MAX_FILE_BYTES, NATIVE_APP_ID: NATIVE_APP_ID };

  globalScope.FsbNativeFileReader = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
