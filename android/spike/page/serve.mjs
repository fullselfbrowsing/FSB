import { createServer } from 'node:http';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pageDir = dirname(fileURLToPath(import.meta.url));
const spikeDir = dirname(pageDir);
const HOST = '127.0.0.1';
const BODY_LIMIT = 2048;

export function outputRoot(env = process.env) {
  return env.SPIKE_ROOT || spikeDir;
}

export function parsePort(argv) {
  const index = argv.indexOf('--port');
  if (index === -1) return 7391;
  const port = Number(argv[index + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('invalid port');
  }
  return port;
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function paths(root) {
  return {
    html: join(pageDir, 'index.html'),
    snapshot: join(root, 'serialized', 'views.a11y.json'),
    taps: join(root, 'out', 'taps.jsonl'),
  };
}

function send(res, status, body, type) {
  const payload = body == null ? '' : body;
  res.writeHead(status, {
    'content-type': type || 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

function knownRefs(snapshotPath) {
  const raw = readFileSync(snapshotPath, 'utf8');
  const doc = JSON.parse(raw);
  const refs = new Map();
  function walk(nodes) {
    for (const node of nodes || []) {
      if (node.eN) refs.set(node.eN, node.primaryHash || '');
      walk(node.children);
    }
  }
  walk(doc.nodes);
  return refs;
}

function stale(res) {
  send(res, 409, '{"error":"refStale"}\n', 'application/json; charset=utf-8');
}

async function handle(req, res, root) {
  const address = req.socket?.remoteAddress || '';
  if (!isLoopback(address)) {
    send(res, 403, 'forbidden\n');
    return;
  }
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const file = paths(root);
  if (req.method === 'GET' && url.pathname === '/') {
    send(res, 200, readFileSync(file.html), 'text/html; charset=utf-8');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/snapshot.json') {
    send(res, 200, readFileSync(file.snapshot), 'application/json; charset=utf-8');
    return;
  }
  if (req.method === 'POST' && url.pathname === '/tap') {
    let body;
    try {
      body = await readBody(req);
    } catch (error) {
      send(res, error.status || 400, 'bad request\n');
      return;
    }
    let posted;
    try {
      posted = JSON.parse(body.toString('utf8') || '{}');
    } catch {
      send(res, 400, 'bad request\n');
      return;
    }
    let refs;
    try {
      refs = knownRefs(file.snapshot);
    } catch {
      stale(res);
      return;
    }
    const ref = String(posted.ref || '');
    const hash = String(posted.hash || '');
    if (!refs.has(ref) || refs.get(ref) !== hash) {
      stale(res);
      return;
    }
    const line = `${JSON.stringify({
      ref,
      hash,
      fixtureId: posted.fixtureId,
      kind: 'recorded-fixture-tap',
    })}\n`;
    mkdirSync(dirname(file.taps), { recursive: true });
    appendFileSync(file.taps, line);
    send(res, 204, '');
    return;
  }
  send(res, 404, 'not found\n');
}

export function start({ port = 7391, hostname = HOST, spikeRoot } = {}) {
  if (hostname !== HOST) {
    throw new Error('listen host must be loopback');
  }
  const root = spikeRoot || outputRoot();
  const server = createServer((req, res) => {
    handle(req, res, root).catch(() => {
      if (!res.headersSent) send(res, 500, 'error\n');
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, hostname, () => resolve(server));
  });
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(entry).href;
}

if (isDirectRun()) {
  const port = parsePort(process.argv);
  start({ port }).then((server) => {
    const address = server.address();
    process.stdout.write(`listening ${address.address}:${address.port}\n`);
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
