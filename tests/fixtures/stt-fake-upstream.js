'use strict';

/**
 * A loopback stand-in for OpenRouter's transcription endpoint, for the hosted
 * voice transcription tests.
 *
 * startFakeUpstream({ mode, ... }) listens on 127.0.0.1 port 0 at
 * /api/v1/audio/transcriptions and records every request: method, path,
 * headers, the parsed JSON body, and `audio`, the decoded input_audio.data as
 * a Buffer so tests can compare bytes exactly.
 *
 * Modes:
 *   ok           200 { text, usage: { seconds, cost } } (state.text, .seconds, .cost)
 *   ok-no-usage  200 { text } with no usage object
 *   error-200    200 { error: { code, message } } (state.errorCode, .errorMessage)
 *   status       state.status with state.errorBody (JSON or text)
 *   hang         never answers
 *   echo         answers with the Authorization header and the raw body in
 *                the text field, the error message or a plain-text body
 *                (state.echoStatus), so tests can prove none of it leaks
 *   garbage      200 with a body that is not JSON
 * state.delayMs delays any answering mode.
 */

const http = require('http');

const HOST = '127.0.0.1';
const UPSTREAM_PATH = '/api/v1/audio/transcriptions';
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;

const MODES = Object.freeze(['ok', 'ok-no-usage', 'error-200', 'status', 'hang', 'echo', 'garbage']);
const DEFAULT_TEXT = 'Book a table for two at seven.';
const DEFAULT_SECONDS = 4.2;
const DEFAULT_COST = 0.0000126;
const PROVIDER_MARKER = 'FAKEPROVIDER-DeepInfra';
const GENERATION_MARKER = 'gen-FAKE-STT-0001';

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

async function startFakeUpstream(options = {}) {
  const state = Object.assign({ mode: 'ok' }, options);
  const requests = [];

  async function handle(request, response) {
    const raw = await readAll(request);
    const rawBody = raw.toString('utf8');
    let body = null;
    try {
      body = JSON.parse(rawBody);
    } catch (_error) {
      body = null;
    }
    let audio = null;
    if (body && body.input_audio && typeof body.input_audio.data === 'string') {
      audio = Buffer.from(body.input_audio.data, 'base64');
    }
    requests.push({ method: request.method, path: request.url, headers: { ...request.headers }, body, rawBody, audio });

    const mode = state.mode;
    if (mode === 'hang') return;
    if (Number.isFinite(state.delayMs) && state.delayMs > 0) await delay(state.delayMs);

    switch (mode) {
      case 'ok':
        send(response, 200, {
          text: state.text === undefined ? DEFAULT_TEXT : state.text,
          usage: {
            seconds: state.seconds === undefined ? DEFAULT_SECONDS : state.seconds,
            total_tokens: 0,
            cost: state.cost === undefined ? DEFAULT_COST : state.cost,
          },
          provider: PROVIDER_MARKER,
        });
        return;
      case 'ok-no-usage':
        send(response, 200, { text: state.text === undefined ? DEFAULT_TEXT : state.text });
        return;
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
        const authorization = request.headers.authorization || '';
        const status = Number.isSafeInteger(state.echoStatus) ? state.echoStatus : 200;
        if (status === 200 && state.echoAsError) {
          send(response, 200, { error: { code: 500, message: `echo ${authorization} ${rawBody.slice(0, 2000)}` } });
        } else if (status === 200) {
          send(response, 200, { text: `echo ${authorization}`, usage: { seconds: 1, cost: 0.000003 } });
        } else if (status === 401) {
          send(response, 401, `Unauthorized: ${authorization}\n${rawBody.slice(0, 2000)}`, 'text/plain; charset=utf-8');
        } else {
          send(response, status, { error: { message: `echo ${authorization}`, request: rawBody.slice(0, 2000) } });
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
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    }
    return closing;
  }

  function setMode(partial) {
    if (partial && typeof partial === 'object') Object.assign(state, partial);
  }

  return {
    url: `http://${HOST}:${port}${UPSTREAM_PATH}`,
    port,
    requests,
    setMode,
    close,
  };
}

module.exports = {
  startFakeUpstream,
  MODES,
  DEFAULT_TEXT,
  DEFAULT_SECONDS,
  DEFAULT_COST,
  PROVIDER_MARKER,
  GENERATION_MARKER,
};
