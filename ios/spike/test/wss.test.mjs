import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { pinOf, selfSigned } from '../harness/cert.mjs';
import { checkAddress, startServer } from '../harness/wss.mjs';
import { clientFrame, connect } from './client.mjs';
import { RUNNER_EVIDENCE } from './lines.mjs';

const { key, cert } = selfSigned();
const pin = pinOf(cert);
const token = 'ab'.repeat(32);
const CONTINUATION = 0x0;
const TEXT = 0x1;
const BINARY = 0x2;
const PING = 0x9;
const PONG = 0xa;

/** Starts a server on a free port, keeps what it reports and stops it at the end. `more` are further options of it. */
async function withServer(body, more = {}) {
  const seen = { hellos: [], messages: [], closes: [] };
  let wake = () => {};
  const note = (list) => (...args) => {
    list.push(args.length === 1 ? args[0] : args);
    wake();
  };
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    key,
    cert,
    token,
    onHello: note(seen.hellos),
    onMessage: note(seen.messages),
    onClose: note(seen.closes),
    ...more,
  });
  /** Waits until `list` holds `count` entries. */
  const filled = async (list, count) => {
    const deadline = Date.now() + 15_000;
    while (list.length < count) {
      assert.ok(Date.now() < deadline, `only ${list.length} of ${count} arrived`);
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 200);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  };
  const clients = [];
  const open = async (options = {}) => {
    const client = await connect({ port: server.port, pin, ...options });
    clients.push(client);
    return client;
  };
  /** A connection that has said a right hello, once the server has seen it. */
  const openRunner = async (run = '0a1b2c3d') => {
    const client = await open();
    const count = seen.hellos.length + 1;
    client.sendJson({ cmd: 'hello', token, run, rseq: 0, evidence: RUNNER_EVIDENCE });
    await filled(seen.hellos, count);
    return client;
  };
  try {
    await body({ server, seen, filled, open, openRunner });
  } finally {
    for (const client of clients) client.destroy();
    await server.stop();
  }
}

test('pinOf is the SHA-256 of the certificate DER in base64url', () => {
  const expected = createHash('sha256').update(new X509Certificate(cert).raw).digest('base64url');
  assert.equal(pin, expected);
  assert.match(pin, /^[A-Za-z0-9_-]{43}$/);
});

test('the certificate is a P-256 one named fsb-spike, valid for 30 days', () => {
  const read = new X509Certificate(cert);
  assert.equal(read.subject, 'CN=fsb-spike');
  assert.equal(read.publicKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.ok(read.verify(read.publicKey));
  const left = (Date.parse(read.validTo) - Date.now()) / 86_400_000;
  assert.ok(left > 29 && left <= 30, `${left} days left`);
  assert.notEqual(pinOf(selfSigned().cert), pin);
});

test('the handshake answers 101 with the right accept key and the pinned certificate', async () => {
  await withServer(async ({ server, open }) => {
    const client = await open({ headers: { Upgrade: 'WebSocket' } });
    assert.equal(client.status, 101);
    const accept = createHash('sha1').update(`${client.key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    assert.equal(client.accept, accept);
    await assert.rejects(connect({ port: server.port, pin: pinOf(selfSigned().cert) }), /pin does not match/);
  });
});

test('a request that is no WebSocket handshake on /spike is refused', async () => {
  await withServer(async ({ open }) => {
    assert.equal((await open({ path: '/other' })).status, 404);
    assert.equal((await open({ omit: ['Sec-WebSocket-Key'] })).status, 400);
    assert.equal((await open({ omit: ['Upgrade'] })).status, 400);
  });
});

test('text of 5, 200 and 70000 characters arrives whole both ways', async () => {
  await withServer(async ({ server, seen, filled, openRunner }) => {
    const client = await openRunner();
    for (const [index, length] of [5, 200, 70_000].entries()) {
      const up = { text: 'u'.repeat(length - 1) + '\u00e9' };
      client.sendJson(up);
      await filled(seen.messages, index + 1);
      assert.deepEqual(seen.messages[index], up);
      const down = { text: 'd'.repeat(length - 1) + '\u00e9' };
      assert.equal(server.send(down), true);
      assert.deepEqual(await client.nextJson(), down);
    }
  });
});

test('send says false when no runner is connected', async () => {
  await withServer(async ({ server, open }) => {
    await open();
    assert.equal(server.send({ cmd: 'stop' }), false);
  });
});

test('a frame with no mask is closed with 1002', async () => {
  await withServer(async ({ openRunner }) => {
    const client = await openRunner();
    client.sendFrame(TEXT, Buffer.from('{}'), { mask: false });
    assert.equal((await client.nextClose()).code, 1002);
    await client.ended();
  });
});

test('a message in continuation frames is reassembled, with a ping between them', async () => {
  await withServer(async ({ seen, filled, openRunner }) => {
    const client = await openRunner();
    // The cut goes through the two bytes of the last character.
    const text = Buffer.from('{"text":"one two thr\u00e9"}', 'utf8');
    client.sendFrame(TEXT, text.subarray(0, 10), { fin: false });
    client.sendFrame(CONTINUATION, text.subarray(10, 21), { fin: false });
    client.sendFrame(PING, Buffer.from('between'));
    client.sendFrame(CONTINUATION, text.subarray(21));
    await filled(seen.messages, 1);
    assert.deepEqual(seen.messages, [{ text: 'one two thr\u00e9' }]);
    assert.equal((await client.nextFrame()).opcode, PONG);
    client.sendFrame(CONTINUATION, Buffer.from('{}'));
    assert.equal((await client.nextClose()).code, 1002, 'a continuation of nothing');
  });
});

test('a message of the size limit arrives whole, and one over it is closed with 1009', async () => {
  const limit = 8 * 1024 * 1024;
  await withServer(async ({ seen, filled, openRunner }) => {
    const largest = await openRunner('00000000');
    const text = 'x'.repeat(limit - '{"text":""}'.length);
    largest.sendJson({ text });
    await filled(seen.messages, 1);
    assert.ok(seen.messages.pop().text === text, 'the message of 8 MB came changed');
    const oneFrame = await openRunner('00000001');
    oneFrame.sendFrame(TEXT, Buffer.alloc(0), { declared: limit + 1 });
    assert.equal((await oneFrame.nextClose()).code, 1009);

    const inParts = await openRunner('00000002');
    inParts.sendFrame(TEXT, Buffer.alloc(1024, 0x20), { fin: false });
    inParts.sendFrame(CONTINUATION, Buffer.alloc(0), { declared: limit });
    assert.equal((await inParts.nextClose()).code, 1009);
    assert.deepEqual(seen.messages, []);
  });
});

test('a stranger is cut off after 64 KB, whatever the frames hold', async () => {
  const floods = {
    'empty fragments': clientFrame(CONTINUATION, Buffer.alloc(0), { fin: false }),
    pings: clientFrame(PING, Buffer.alloc(125)),
  };
  await withServer(async ({ seen, open }) => {
    for (const [name, one] of Object.entries(floods)) {
      const client = await open();
      client.sendFrame(TEXT, Buffer.alloc(0), { fin: false });
      client.socket.write(Buffer.concat(Array(Math.ceil((256 * 1024) / one.length)).fill(one)));
      // The right hello after all that comes too late.
      client.sendFrame(CONTINUATION, Buffer.from(JSON.stringify({ cmd: 'hello', token, run: '0a1b2c3d', rseq: 0, evidence: RUNNER_EVIDENCE })));
      await client.ended();
      assert.deepEqual(seen.hellos, [], name);
    }
  });
});

test('a runner cannot fill the memory with fragments, or with pongs it does not read', async () => {
  await withServer(async ({ seen, filled, openRunner }) => {
    const fragments = await openRunner('00000001');
    fragments.sendFrame(TEXT, Buffer.alloc(0), { fin: false });
    fragments.socket.write(Buffer.concat(Array(5000).fill(clientFrame(CONTINUATION, Buffer.alloc(0), { fin: false }))));
    assert.equal((await fragments.nextClose()).code, 1009);
    await filled(seen.closes, 1);

    const deaf = await openRunner('00000002');
    deaf.socket.pause();
    const pings = Buffer.concat(Array(1000).fill(clientFrame(PING, Buffer.alloc(125))));
    const deadline = Date.now() + 30_000;
    while (seen.closes.length < 2) {
      assert.ok(Date.now() < deadline, 'the server still keeps pongs for a runner that does not read');
      if (deaf.socket.writableLength < pings.length * 8) deaf.socket.write(pings);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  });
});

test('a runner that says nothing is taken for gone, one that pings is not', async () => {
  const more = { silentAfterMs: 6000 };
  await withServer(async (pinging) => {
    const client = await pinging.openRunner('00000001');
    const pings = setInterval(() => client.sendFrame(PING, Buffer.from('alive')), 250);
    try {
      await withServer(async ({ seen, filled, openRunner }) => {
        await openRunner('00000002');
        await filled(seen.closes, 1);
        assert.deepEqual(seen.closes, [{ run: '00000002', replaced: false }]);
      }, more);
    } finally {
      clearInterval(pings);
    }
    assert.deepEqual(pinging.seen.closes, []);
    assert.equal(pinging.server.send({ cmd: 'evidence' }), true);
  }, more);
});

test('a handler that throws gets each message once', async () => {
  const given = [];
  const thrown = [];
  const caught = (error) => thrown.push(error.message);
  const others = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', caught);
  try {
    await withServer(async ({ filled, openRunner }) => {
      const client = await openRunner();
      for (const n of [1, 2, 3]) {
        client.sendJson({ n });
        await filled(given, n);
      }
    }, {
      onMessage({ n }) {
        given.push(n);
        if (n < 3) throw new Error(`no room for ${n}`);
      },
    });
  } finally {
    process.off('uncaughtException', caught);
    for (const other of others) process.on('uncaughtException', other);
  }
  assert.deepEqual(given, [1, 2, 3]);
  assert.deepEqual(thrown, ['no room for 1', 'no room for 2']);
});

test('a binary frame and text that is no JSON object are refused by code', async () => {
  await withServer(async ({ openRunner }) => {
    const binary = await openRunner('00000001');
    binary.sendFrame(BINARY, Buffer.from('{}'));
    assert.equal((await binary.nextClose()).code, 1003);
    const text = await openRunner('00000002');
    text.sendText('not json');
    assert.equal((await text.nextClose()).code, 1007);
  });
});

test('a ping gets a pong with the same payload', async () => {
  await withServer(async ({ openRunner }) => {
    const client = await openRunner();
    client.sendFrame(PING, Buffer.from('spike-ping'));
    const pong = await client.nextFrame();
    assert.equal(pong.opcode, PONG);
    assert.equal(pong.payload.toString('utf8'), 'spike-ping');
  });
});

test('a close with 1013 and busy reaches the client as those bytes', async () => {
  await withServer(async ({ server, seen, filled, openRunner }) => {
    const client = await openRunner();
    server.closeRunner(1013, 'busy');
    const frame = await client.nextFrame();
    assert.equal(frame.opcode, 0x8);
    assert.deepEqual([...frame.payload], [1013 >> 8, 1013 & 0xff, ...Buffer.from('busy')]);
    await client.ended();
    await filled(seen.closes, 1);
    assert.deepEqual(seen.closes, [{ run: '0a1b2c3d', replaced: false }]);
  });
});

test('a hello with a wrong token is closed with 1008 and reported to nobody', async () => {
  await withServer(async ({ server, seen, open, openRunner }) => {
    const runner = await openRunner();
    const wrong = [
      { cmd: 'hello', token: 'ba'.repeat(32), run: '99999999', rseq: 0, evidence: RUNNER_EVIDENCE },
      { cmd: 'hello', token: 'ab', run: '99999999', rseq: 0, evidence: RUNNER_EVIDENCE },
      { cmd: 'hello', run: '99999999', rseq: 0, evidence: RUNNER_EVIDENCE },
      { cmd: 'evidence', token, run: '99999999', rseq: 0, evidence: RUNNER_EVIDENCE },
    ];
    for (const message of wrong) {
      const client = await open();
      client.sendJson(message);
      assert.equal((await client.nextClose()).code, 1008);
      await client.ended();
    }
    assert.equal(seen.hellos.length, 1);
    assert.deepEqual(seen.closes, []);
    assert.equal(server.send({ cmd: 'evidence' }), true, 'the runner lost its place to a stranger');
    assert.deepEqual(await runner.nextJson(), { cmd: 'evidence' });
  });
});

test('a hello with the right token is reported once, without the token', async () => {
  await withServer(async ({ seen, openRunner }) => {
    await openRunner();
    assert.deepEqual(seen.hellos, [{ cmd: 'hello', run: '0a1b2c3d', rseq: 0, evidence: RUNNER_EVIDENCE }]);
  });
});

test('a second runner with the right token takes the place of the first', async () => {
  await withServer(async ({ server, seen, openRunner }) => {
    const first = await openRunner('00000001');
    const second = await openRunner('00000002');
    assert.ok((await first.nextClose()).code >= 4000);
    await first.ended();
    assert.deepEqual(seen.closes, [{ run: '00000001', replaced: true }]);
    server.send({ cmd: 'evidence' });
    assert.deepEqual(await second.nextJson(), { cmd: 'evidence' });
  });
});

test('startServer refuses every open address and the ports of FSB', async () => {
  const options = { host: '127.0.0.1', port: 0, key, cert, token, onHello() {}, onMessage() {}, onClose() {} };
  /** One that starts by mistake is stopped again, so that the test fails instead of never ending. */
  const started = (more) => startServer({ ...options, ...more }).then((server) => server.stop());
  for (const host of ['0.0.0.0', '::', '0:0:0:0:0:0:0:0', '::0.0.0.0', '::%lo0', '::ffff:0.0.0.0', '::ffff:0:0', '0::ffff:0.0.0.0',
    '0:0:0:0:0:ffff:0.0.0.0', '0000:0000:0000:0000:0000:FFFF:0000:0000', '', undefined, 'localhost']) {
    await assert.rejects(started({ host }), /host/, `host ${host}`);
  }
  // FSB may be listening on its ports right now, so no server is started on them, not even by mistake.
  for (const port of [7225, 7226, 7227, -1, 70_000, undefined]) {
    assert.throws(() => checkAddress('127.0.0.1', port), /port/, `port ${port}`);
  }
  for (const host of ['127.0.0.1', '::1', 'fe80::1%lo0', '::ffff:127.0.0.1']) checkAddress(host, 18443);
  await assert.rejects(started({ token: '' }), /token/);
});
