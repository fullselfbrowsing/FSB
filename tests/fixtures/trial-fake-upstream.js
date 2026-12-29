'use strict';

/**
 * A loopback stand-in for OpenRouter, for the free trial tests.
 *
 * startFakeUpstream({ mode, ... }) listens on 127.0.0.1 port 0 and serves
 *   POST /api/v1/chat/completions       a chat completion, streamed or whole
 *   POST /api/v1/audio/transcriptions   a transcription of a multipart upload
 * and records every request: kind ('chat' or 'speech'), method, path, headers,
 * rawBody, and for a chat request the parsed JSON `body`, for a transcription
 * `fields` (the form's text fields) and `audio` (the uploaded file's bytes, so
 * tests can compare them exactly). `closed` turns true when the connection of
 * a request ends, and `finished` says whether its answer was whole by then.
 *
 * Modes (they apply to whichever path is called):
 *   ok           chat: the pieces of state.pieces, then a usage chunk, then
 *                [DONE] (as one JSON completion when the request asked for no
 *                stream); speech: { text, language, segments, usage }
 *   ok-no-usage  the same answer without a usage
 *   error-200    200 { error: { code, message } } (state.errorCode, .errorMessage)
 *   status       state.status with state.errorBody (JSON or text)
 *   hang         never answers
 *   stall        chat stream only: the first piece, then nothing more
 *   break        chat stream only: the first piece, then the socket is cut
 *   echo         answers with the Authorization header in the content (in a
 *                stream as one event sent in two pieces; or, with
 *                state.echoStatus, in an error body), so tests can prove it
 *                never reaches a caller
 *   garbage      200 with a body that is not what was asked for
 * state.delayMs delays any answering mode; state.pieceDelayMs waits between
 * the pieces of a stream.
 */

const http = require('http');

const HOST = '127.0.0.1';
const BASE_PATH = '/api/v1';
const CHAT_PATH = BASE_PATH + '/chat/completions';
const SPEECH_PATH = BASE_PATH + '/audio/transcriptions';
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;

const MODES = Object.freeze(['ok', 'ok-no-usage', 'error-200', 'status', 'hang', 'stall', 'break', 'echo', 'garbage']);
const DEFAULT_PIECES = Object.freeze(['Opening ', 'the page ', 'now.']);
const DEFAULT_USAGE = Object.freeze({ prompt_tokens: 1200, completion_tokens: 34, total_tokens: 1234, cost: 0.0000274 });
const DEFAULT_TEXT = 'Book a table for two at seven.';
const DEFAULT_SECONDS = 4.2;
const DEFAULT_SPEECH_COST = 0.0000126;
const PROVIDER_MARKER = 'FAKEPROVIDER-DeepInfra';
const GENERATION_MARKER = 'gen-FAKE-TRIAL-0001';
const SEGMENT_TEXT_MARKER = 'SEGMENT-TEXT-MARKER';

function readAll(request) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    const done = () => resolve(Buffer.concat(chunks));
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total <= MAX_REQUEST_BYTES) chunks.push(chunk);
    });
    request.on('end', done);
    request.on('error', done);
    request.on('aborted', done);
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The parts of a multipart/form-data body: { fields: { name: text }, files: { name: Buffer } }. */
function parseMultipart(raw, contentType) {
  const out = { fields: {}, files: {} };
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType || ''));
  if (!match) return out;
  const boundary = Buffer.from('--' + (match[1] || match[2]).trim(), 'latin1');
  let at = raw.indexOf(boundary);
  while (at >= 0) {
    const next = raw.indexOf(boundary, at + boundary.length);
    if (next < 0) break;
    // Between two boundaries: CRLF, the part's headers, CRLF CRLF, its bytes, CRLF.
    const part = raw.subarray(at + boundary.length + 2, next - 2);
    const split = part.indexOf('\r\n\r\n');
    if (split >= 0) {
      const head = part.subarray(0, split).toString('utf8');
      const bytes = part.subarray(split + 4);
      const name = /name="([^"]*)"/i.exec(head);
      if (name) {
        if (/filename="/i.test(head)) out.files[name[1]] = Buffer.from(bytes);
        else out.fields[name[1]] = bytes.toString('utf8');
      }
    }
    at = next;
  }
  return out;
}

function send(response, status, body, contentType) {
  if (response.headersSent || response.destroyed) return;
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  response.writeHead(status, {
    'content-type': contentType || 'application/json',
    'content-length': Buffer.byteLength(text),
    'x-generation-id': GENERATION_MARKER,
  });
  response.end(text);
}

const chunkOf = (delta, extra) => Object.assign({
  id: GENERATION_MARKER,
  object: 'chat.completion.chunk',
  model: 'fake/model',
  provider: PROVIDER_MARKER,
  choices: [{ index: 0, delta, finish_reason: null }],
}, extra || {});

const event = (value) => 'data: ' + (typeof value === 'string' ? value : JSON.stringify(value)) + '\n\n';

async function startFakeUpstream(options = {}) {
  const state = Object.assign({ mode: 'ok' }, options);
  const requests = [];
  const open = new Set();

  async function streamChat(response, pieces, usage) {
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      'x-generation-id': GENERATION_MARKER,
    });
    response.write(': OPENROUTER PROCESSING\n\n');
    for (let i = 0; i < pieces.length; i += 1) {
      if (response.destroyed) return;
      response.write(event(chunkOf(i === 0 ? { role: 'assistant', content: pieces[i] } : { content: pieces[i] })));
      if (state.mode === 'stall' && i === 0) return;
      if (state.mode === 'break' && i === 0) {
        // Once the first piece has had time to leave.
        await delay(40);
        response.destroy();
        return;
      }
      if (Number.isFinite(state.pieceDelayMs) && state.pieceDelayMs > 0) await delay(state.pieceDelayMs);
    }
    response.write(event(Object.assign(chunkOf({}), { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })));
    if (usage) response.write(event(Object.assign(chunkOf({}), { choices: [], usage })));
    response.write(event('[DONE]'));
    response.end();
  }

  async function handle(request, response) {
    const raw = await readAll(request);
    const rawBody = raw.toString('utf8');
    const urlPath = String(request.url || '').split('?')[0];
    const kind = urlPath === CHAT_PATH ? 'chat' : urlPath === SPEECH_PATH ? 'speech' : 'other';
    const record = { kind, method: request.method, path: request.url, headers: { ...request.headers }, rawBody, body: null, fields: null, audio: null,
      closed: false, finished: false };
    // closed without finished: the caller went away before the answer was whole.
    response.on('close', () => {
      record.closed = true;
      record.finished = response.writableFinished;
    });
    if (kind === 'chat') {
      try {
        record.body = JSON.parse(rawBody);
      } catch (_error) {
        record.body = null;
      }
    } else if (kind === 'speech') {
      const parts = parseMultipart(raw, request.headers['content-type']);
      record.fields = parts.fields;
      record.audio = parts.files.file || null;
    }
    requests.push(record);

    const mode = state.mode;
    if (mode === 'hang') return;
    if (Number.isFinite(state.delayMs) && state.delayMs > 0) await delay(state.delayMs);
    if (kind === 'other') {
      send(response, 404, { error: { message: 'fake upstream: no such path' } });
      return;
    }
    const authorization = request.headers.authorization || '';
    const streaming = kind === 'chat' && !!record.body && record.body.stream === true;

    switch (mode) {
      case 'ok':
      case 'ok-no-usage':
      case 'stall':
      case 'break': {
        const withUsage = mode !== 'ok-no-usage';
        if (kind === 'speech') {
          const body = { text: state.text === undefined ? DEFAULT_TEXT : state.text, provider: PROVIDER_MARKER };
          if (record.fields.response_format === 'verbose_json') {
            body.language = state.language === undefined ? 'english' : state.language;
            body.segments = state.segments === undefined ? [
              { id: 0, text: SEGMENT_TEXT_MARKER, tokens: [1, 2, 3], no_speech_prob: 0.02, avg_logprob: -0.21 },
              { id: 1, text: SEGMENT_TEXT_MARKER, tokens: [4], no_speech_prob: 0.4, avg_logprob: -0.9 },
            ] : state.segments;
          }
          if (withUsage) {
            body.usage = {
              seconds: state.seconds === undefined ? DEFAULT_SECONDS : state.seconds,
              total_tokens: 0,
              cost: state.cost === undefined ? DEFAULT_SPEECH_COST : state.cost,
            };
          }
          send(response, 200, body);
          return;
        }
        const pieces = Array.isArray(state.pieces) ? state.pieces : DEFAULT_PIECES;
        const usage = withUsage ? Object.assign({}, DEFAULT_USAGE, state.usage || {}) : null;
        if (streaming) {
          await streamChat(response, pieces, usage);
          return;
        }
        const whole = {
          id: GENERATION_MARKER,
          object: 'chat.completion',
          model: 'fake/model',
          provider: PROVIDER_MARKER,
          choices: [{ index: 0, message: { role: 'assistant', content: pieces.join('') }, finish_reason: 'stop' }],
        };
        if (usage) whole.usage = usage;
        send(response, 200, whole);
        return;
      }
      case 'error-200':
        send(response, 200, state.errorBody !== undefined ? state.errorBody : {
          error: {
            code: state.errorCode === undefined ? 502 : state.errorCode,
            message: state.errorMessage === undefined ? 'Provider returned error' : state.errorMessage,
          },
        });
        return;
      case 'status': {
        const status = Number.isSafeInteger(state.status) ? state.status : 500;
        const errorBody = state.errorBody === undefined ? { error: { message: 'fake upstream error' } } : state.errorBody;
        send(response, status, errorBody, typeof errorBody === 'string' && !/^\s*[[{]/.test(errorBody)
          ? 'text/plain; charset=utf-8'
          : 'application/json');
        return;
      }
      case 'echo': {
        const status = Number.isSafeInteger(state.echoStatus) ? state.echoStatus : 200;
        if (status !== 200) {
          if (status === 401) send(response, 401, `Unauthorized: ${authorization}\n${rawBody.slice(0, 2000)}`, 'text/plain; charset=utf-8');
          else send(response, status, { error: { message: `echo ${authorization}`, request: rawBody.slice(0, 2000) } });
          return;
        }
        if (state.echoAsError) {
          send(response, 200, { error: { code: 500, message: `echo ${authorization} ${rawBody.slice(0, 2000)}` } });
          return;
        }
        if (kind === 'speech') {
          send(response, 200, { text: `echo ${authorization}`, usage: { seconds: 1, cost: 0.000003 } });
          return;
        }
        if (streaming) {
          // One event that carries the credential, sent as two pieces of the
          // connection, so no single piece holds all of it.
          const line = event(chunkOf({ role: 'assistant', content: `echo ${authorization}` }));
          const at = line.indexOf(authorization) + Math.floor(authorization.length / 2);
          response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
          response.write(line.slice(0, at));
          await delay(40);
          if (response.destroyed) return;
          response.write(line.slice(at));
          response.write(event(Object.assign(chunkOf({}), { choices: [], usage: DEFAULT_USAGE })));
          response.write(event('[DONE]'));
          response.end();
        } else {
          send(response, 200, {
            choices: [{ index: 0, message: { role: 'assistant', content: `echo ${authorization}` }, finish_reason: 'stop' }],
            usage: DEFAULT_USAGE,
          });
        }
        return;
      }
      case 'garbage':
        send(response, 200, 'this is <not> json {"text":', 'application/json');
        return;
      default:
        send(response, 500, { error: { message: 'fake upstream: unknown mode' } });
    }
  }

  const server = http.createServer((request, response) => {
    response.on('error', () => {});
    handle(request, response).catch(() => {
      if (!response.headersSent) send(response, 500, { error: { message: 'fake upstream fault' } });
      else response.destroy();
    });
  });
  server.on('connection', (socket) => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
  });
  server.on('clientError', (_error, socket) => {
    socket.destroy();
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port: 0, host: HOST }, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const port = server.address().port;

  let closing = null;
  function close() {
    if (!closing) {
      closing = new Promise((resolve) => {
        server.close(() => resolve());
        for (const socket of open) socket.destroy();
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    }
    return closing;
  }

  function setMode(partial) {
    if (partial && typeof partial === 'object') Object.assign(state, partial);
  }

  return {
    baseUrl: `http://${HOST}:${port}${BASE_PATH}`,
    chatUrl: `http://${HOST}:${port}${CHAT_PATH}`,
    speechUrl: `http://${HOST}:${port}${SPEECH_PATH}`,
    port,
    requests,
    openSockets: () => open.size,
    setMode,
    close,
  };
}

/** A 16 kHz, 16-bit, one-channel WAV file of `seconds`, its samples filled with `fill`. */
function makeWav(seconds, fill = 0x11) {
  const data = Math.round(seconds * 32000);
  const wav = Buffer.alloc(44 + data, fill);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(36 + data, 4);
  wav.write('WAVEfmt ', 8, 'latin1');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'latin1');
  wav.writeUInt32LE(data, 40);
  return wav;
}

module.exports = {
  startFakeUpstream,
  parseMultipart,
  makeWav,
  MODES,
  DEFAULT_PIECES,
  DEFAULT_USAGE,
  DEFAULT_TEXT,
  DEFAULT_SECONDS,
  DEFAULT_SPEECH_COST,
  PROVIDER_MARKER,
  GENERATION_MARKER,
  SEGMENT_TEXT_MARKER,
};
